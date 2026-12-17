from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import re, time, urllib.parse, xml.etree.ElementTree as ET
import requests, yfinance as yf

APEWISDOM_URL = "https://" + "apewisdom.io/api/v1.0/filter/all-stocks/page/1"
_SOCIAL_CACHE: dict[str, dict] | None = None
_HEADERS = {"User-Agent": "MarketTelemetryHypeBot/1.1 (contact@example.com)"}

PROMO_RE = re.compile(r"\b(market awareness|investor relations (agreement|services|contract|retainer)|sponsored (content|article|profile)|paid promotion|compensated by|equity research coverage)\b", re.I)
BULL_NEWS_RE = re.compile(r"\b(beat[s]?|upgrade[sd]?|surge[sd]?|soar[s]?|record high|raises guidance|outperform|buy rating|breakout|approval|contract win|dividend hike|buyback|bullish|rally|rallies)\b", re.I)
BEAR_NEWS_RE = re.compile(r"\b(miss(es|ed)?|downgrade[sd]?|plunge[sd]?|slump[s]?|cuts guidance|lowers guidance|underperform|sell rating|lawsuit|investigation|subpoena|recall|default|dilution|offering|bearish|crash|warning)\b", re.I)

def _load_social_map() -> dict[str, dict]:
    global _SOCIAL_CACHE
    if _SOCIAL_CACHE is not None:
        return _SOCIAL_CACHE
    out: dict[str, dict] = {}
    try:
        resp = requests.get(APEWISDOM_URL, headers={"User-Agent": "Mozilla/5.0"}, timeout=15)
        if resp.ok:
            for row in resp.json().get("results", []):
                tk = str(row.get("ticker", "")).upper().strip()
                if tk:
                    m_now, m_prev = int(row.get("mentions") or 0), int(row.get("mentions_24h_ago") or 0)
                    pct = round(((m_now - m_prev) / m_prev) * 100, 1) if m_prev > 0 else (100.0 if m_now > 0 else 0.0)
                    out[tk] = {"rank": int(row.get("rank") or 999), "mentions": m_now, "mention_change_pct": pct}
    except Exception:
        pass
    _SOCIAL_CACHE = out
    return out

def _fetch_stocktwits(ticker: str) -> dict | None:
    clean = ticker.upper()
    st_sym = (clean[:-3] if clean.endswith(".TO") else clean[:-2]).replace("-", ".") + ".CA" if clean.endswith((".TO", ".V")) else clean
    url = "https://" + f"https://stocktwits.com{urllib.parse.quote(st_sym)}.json"
    try:
        resp = requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=8)
        if not resp.ok:
            return None
        msgs = resp.json().get("messages") or []
        if not msgs:
            return None
        bull = bear = recent_24h = 0
        cutoff_24h = datetime.now(timezone.utc) - timedelta(hours=24)
        for m in msgs:
            sent = ((m.get("entities") or {}).get("sentiment") or {}).get("basic")
            if sent == "Bullish": bull += 1
            elif sent == "Bearish": bear += 1
            if m.get("created_at"):
                try:
                    if datetime.fromisoformat(m["created_at"].replace("Z", "+00:00")) >= cutoff_24h:
                        recent_24h += 1
                except Exception:
                    pass
        tagged = bull + bear
        return {"bull": bull, "bear": bear, "tagged": tagged, "bull_pct": round((bull / tagged) * 100) if tagged > 0 else None, "msgs_24h": recent_24h}
    except Exception:
        return None

def _fetch_reddit_sub_buzz(ticker: str) -> dict | None:
    is_ca = ticker.upper().endswith((".TO", ".V"))
    base_tk = ticker.upper().split(".")[0]
    subs = "CanadianInvestor+BayStreetBets+stocks" if is_ca else "stocks+wallstreetbets+investing"
    url = "https://" + f"https://reddit.com{subs}/search.json?q={urllib.parse.quote(base_tk)}&restrict_sr=1&t=week&sort=new&limit=25"
    try:
        time.sleep(0.25)
        resp = requests.get(url, headers=_HEADERS, timeout=8)
        if not resp.ok:
            return None
        posts = score_sum = 0
        word_re = re.compile(rf"(?<![A-Z0-9]){re.escape(base_tk)}(?![A-Z0-9])", re.I)
        for c in ((resp.json().get("data") or {}).get("children")) or []:
            d = c.get("data") or {}
            if word_re.search(f"{d.get('title', '')} {str(d.get('selftext', ''))[:400]}"):
                posts += 1
                score_sum += int(d.get("score") or 0)
        return {"posts_7d": posts, "upvotes": score_sum} if posts > 0 else None
    except Exception:
        return None


def _fetch_news_sentiment(ticker: str) -> dict:
    promo_hits, headlines = [], []
    try:
        for item in (yf.Ticker(ticker).news or [])[:12]:
            c = item.get("content") if isinstance(item.get("content"), dict) else item
            title, summary = str(c.get("title") or ""), str(c.get("summary") or "")
            if title: headlines.append(title)
            m = PROMO_RE.search(f"{title} {summary}")
            if m and len(promo_hits) < 2:
                promo_hits.append(f"Promo/IR keyword ({m.group(0)}): {title[:80]}")
    except Exception:
        pass

    gl, ceid = ("CA", "CA:en") if ticker.upper().endswith((".TO", ".V")) else ("US", "US:en")
    rss_url = "https://" + f"https://google.com{urllib.parse.quote(ticker + ' stock')}&hl=en-{gl}&gl={gl}&ceid={ceid}"
    recent_48h = 0
    cutoff_48h = datetime.now(timezone.utc) - timedelta(hours=48)
    try:
        resp = requests.get(rss_url, headers={"User-Agent": "Mozilla/5.0"}, timeout=8)
        if resp.ok:
            for item in ET.fromstring(resp.text).findall(".//item")[:15]:
                t_el, p_el = item.find("title"), item.find("pubDate")
                if t_el is not None and t_el.text: headlines.append(t_el.text.strip())
                if p_el is not None and p_el.text:
                    try:
                        if parsedate_to_datetime(p_el.text.strip()) >= cutoff_48h: recent_48h += 1
                    except Exception:
                        pass
    except Exception:
        pass

    bull_hits = bear_hits = 0
    seen = set()
    for title in headlines:
        key = title.lower()[:60]
        if key in seen: continue
        seen.add(key)
        if BULL_NEWS_RE.search(title): bull_hits += 1
        if BEAR_NEWS_RE.search(title): bear_hits += 1
    return {"promo_hits": promo_hits, "recent_48h": recent_48h, "bull_hits": bull_hits, "bear_hits": bear_hits, "net_tone": bull_hits - bear_hits}

def check_hype_signals(ticker: str, hist_df, recent_filings: list[dict] | None = None) -> dict:
    is_ca = ticker.upper().endswith((".TO", ".V"))
    social = _load_social_map().get(ticker.upper().split(".")[0])
    st_data, reddit_sub, news_info = _fetch_stocktwits(ticker), _fetch_reddit_sub_buzz(ticker), _fetch_news_sentiment(ticker)
    promo_hits = news_info["promo_hits"]

    vol_ratio, ret_5d = 1.0, 0.0
    if hist_df is not None and len(hist_df) >= 21:
        closes, vols = hist_df["Close"].dropna(), hist_df["Volume"].dropna()
        if len(vols) >= 21 and vols.iloc[-21:-1].mean() > 0:
            vol_ratio = round(float(vols.iloc[-1] / vols.iloc[-21:-1].mean()), 2)
        if len(closes) >= 6 and closes.iloc[-6] > 0:
            ret_5d = round(float(((closes.iloc[-1] / closes.iloc[-6]) - 1.0) * 100), 1)

    signed_score, reasons = 0, []
    if promo_hits:
        signed_score += 30
        reasons.extend(promo_hits)

    price_dir, abs_ret, tape_pts = (-1 if ret_5d < 0 else 1), abs(ret_5d), 0
    for thresh, pts in [(3.0, 28), (2.0, 18), (1.4, 10)]:
        if vol_ratio >= thresh:
            tape_pts += pts
            reasons.append(f"Volume {vol_ratio}x 20d avg")
            break
    for thresh, pts in [(18.0, 26), (10.0, 16), (5.0, 8)]:
        if abs_ret >= thresh:
            tape_pts += pts
            reasons.append(f"{ret_5d:+.1f}% in 5d")
            break
    signed_score += price_dir * tape_pts

    if social:
        buzz_pts = 18 if social["rank"] <= 25 else (12 if social["rank"] <= 75 else (6 if social["mentions"] >= 5 else 0))
        if buzz_pts: reasons.append(f"Reddit #{social['rank']} ({social['mentions']} mentions)")
        if social["mention_change_pct"] >= 150 and social["mentions"] >= 15:
            buzz_pts += 10
            reasons.append(f"Mentions +{social['mention_change_pct']}% in 24h")
        signed_score += price_dir * buzz_pts

    if reddit_sub and reddit_sub["posts_7d"] >= 2:
        signed_score += price_dir * min(14, reddit_sub["posts_7d"] * 2 + (4 if reddit_sub["upvotes"] >= 100 else 0))
        reasons.append(f"Reddit 7d: {reddit_sub['posts_7d']} posts ({reddit_sub['upvotes']} upvotes)")

    if st_data:
        bp = st_data["bull_pct"]
        if st_data["tagged"] >= 4 and bp is not None:
            if bp >= 75: signed_score += 18; reasons.append(f"StockTwits {bp}% Bullish")
            elif bp >= 60: signed_score += 9; reasons.append(f"StockTwits {bp}% Bullish")
            elif bp <= 25: signed_score -= 18; reasons.append(f"StockTwits {100 - bp}% Bearish")
            elif bp <= 40: signed_score -= 9; reasons.append(f"StockTwits {100 - bp}% Bearish")
        if st_data["msgs_24h"] >= 15:
            signed_score += (1 if (bp or 50) >= 50 else -1) * 10
            reasons.append(f"StockTwits High Velocity ({st_data['msgs_24h']} msgs/24h)")

    net_tone = news_info["net_tone"]
    if net_tone >= 2: signed_score += min(16, net_tone * 5); reasons.append(f"Bullish News Catalysts (+{news_info['bull_hits']})")
    elif net_tone <= -2: signed_score -= min(16, abs(net_tone) * 5); reasons.append(f"Bearish News Headlines (-{news_info['bear_hits']})")
    if news_info["recent_48h"] >= 6:
        signed_score += (1 if net_tone > 0 else (-1 if net_tone < 0 else price_dir)) * 8
        reasons.append(f"Media Spike ({news_info['recent_48h']} articles in 48h)")

    cutoff_5d = (date.today() - timedelta(days=5)).isoformat()
    recent_5d = [f for f in (recent_filings or []) if str((f.get("date") or f.get("filed")) if isinstance(f, dict) else f)[:10] >= cutoff_5d]
    empty_catalyst = (not is_ca) and (vol_ratio >= 2.0 or abs_ret >= 12.0) and not recent_5d and news_info["recent_48h"] < 2
    if empty_catalyst:
        signed_score += price_dir * 10
        reasons.append("No SEC filing or major news in 5d")

    score = max(-100, min(100, int(round(signed_score))))
    level, status = ("CROWD FRENZY", "red") if score >= 70 else ("HEAVY BUZZ", "yellow") if score >= 45 else ("MILD OPTIMISM", "blue") if score >= 20 else ("NORMAL (UP)", "green") if score > 10 else ("DEAD QUIET", "slate") if score >= -10 else ("NORMAL (DOWN)", "green") if score > -20 else ("MILD GLOOM", "indigo") if score > -45 else ("HEAVY FEAR", "orange") if score > -70 else ("DOOM", "purple")

    return {"score": score, "level": level, "status": status, "vol_ratio": vol_ratio, "ret_5d_pct": ret_5d, "social": social, "stocktwits": st_data, "reddit_sub": reddit_sub, "news_sentiment": {"recent_48h": news_info["recent_48h"], "bull_hits": news_info["bull_hits"], "bear_hits": news_info["bear_hits"]}, "empty_catalyst": empty_catalyst, "promo_detected": bool(promo_hits), "reasons": reasons}
