from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import math, re, time, urllib.parse, xml.etree.ElementTree as ET
import numpy as np, requests, yfinance as yf

APEWISDOM_URL = "https://" + "apewisdom.io/api/v1.0/filter/all-stocks/page/1"
_SOCIAL_CACHE: dict[str, dict] | None = None
_HEADERS = {"User-Agent": "MarketTelemetryHypeBot/2.0 (contact@example.com)"}

AMBIGUOUS_BASE = {"A", "B", "C", "D", "E", "F", "G", "H", "I", "K", "L", "M", "O", "R", "S", "T", "U", "V", "W", "X", "Y", "Z", "COST", "LOW", "ALL", "NOW", "CAR", "DIR", "WELL", "O"}
PROMO_RE = re.compile(r"\b(market awareness|investor relations (agreement|services|contract|retainer)|sponsored (content|article|profile)|paid promotion|compensated by|equity research coverage)\b", re.I)
BULL_RE = re.compile(r"\b(beat[s]?|upgrade[sd]?|surge[sd]?|soar[s]?|record high|raises guidance|outperform|buy rating|breakout|approval|contract win|dividend hike|buyback|bullish|rally|rallies|dismissed|cleared)\b", re.I)
BEAR_RE = re.compile(r"\b(miss(es|ed)?|downgrade[sd]?|plunge[sd]?|slump[s]?|cuts guidance|lowers guidance|underperform|sell rating|lawsuit|investigation|subpoena|recall|default|dilution|offering|bearish|crash|warning|fraud)\b", re.I)
NEGATE_RE = re.compile(r"\b(no|not|avoids?|dismissed|clears?|without|denies?|unlikely)\s+\w*\s*$", re.I)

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

def _clean_search_term(ticker: str, company_name: str = "") -> tuple[str, bool]:
    base = ticker.upper().split(".")[0].split("-")[0]
    is_ambig = base in AMBIGUOUS_BASE or len(base) <= 2
    if is_ambig and company_name:
        clean_co = re.sub(r"\b(Inc|Corp|Corporation|Ltd|Limited|Holdings|Group|Company|Co|PLC|LP)\b\.?", "", company_name, flags=re.I).strip(" ,.-")
        if len(clean_co) >= 3:
            return clean_co, True
    return base, is_ambig

def _fetch_stocktwits(ticker: str) -> dict | None:
    clean = ticker.upper()
    st_sym = (clean[:-3] if clean.endswith(".TO") else clean[:-2]).replace("-", ".") + ".CA" if clean.endswith((".TO", ".V")) else clean
    url = "/".join(["https:", "", "api." + "stocktwits.com", "api", "2", "streams", "symbol", f"{urllib.parse.quote(st_sym)}.json"])
    try:
        resp = requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=7)
        if not resp.ok: return None
        msgs = resp.json().get("messages") or []
        if not msgs: return None
        bull = bear = recent_24h = 0
        cutoff = datetime.now(timezone.utc) - timedelta(hours=24)
        for m in msgs:
            sent = ((m.get("entities") or {}).get("sentiment") or {}).get("basic")
            if sent == "Bullish": bull += 1
            elif sent == "Bearish": bear += 1
            if m.get("created_at"):
                try:
                    if datetime.fromisoformat(m["created_at"].replace("Z", "+00:00")) >= cutoff: recent_24h += 1
                except Exception: pass
        tagged = bull + bear
        return {"bull": bull, "bear": bear, "tagged": tagged, "bull_pct": round((bull / tagged) * 100) if tagged > 0 else None, "msgs_24h": recent_24h}
    except Exception:
        return None

def _fetch_reddit_sub_buzz(ticker: str, company_name: str = "") -> dict | None:
    is_ca = ticker.upper().endswith((".TO", ".V"))
    base = ticker.upper().split(".")[0]
    term, is_ambig = _clean_search_term(ticker, company_name)
    subs = "CanadianInvestor+BayStreetBets+stocks" if is_ca else "stocks+wallstreetbets+investing"
    q = f'"${base}" OR "{term}"' if is_ambig else base
    url = "https://" + "www." + "reddit." + f"com/r/{subs}/search.json?q={urllib.parse.quote(q)}&restrict_sr=1&t=week&sort=new&limit=25"
    try:
        time.sleep(0.2)
        resp = requests.get(url, headers=_HEADERS, timeout=7)
        if not resp.ok: return None
        posts = score_sum = 0
        pat = re.compile(rf"(\${re.escape(base)}\b|\b{re.escape(term)}\b)", re.I) if is_ambig else re.compile(rf"(?<![A-Z0-9]){re.escape(base)}(?![A-Z0-9])", re.I)
        for c in ((resp.json().get("data") or {}).get("children")) or []:
            d = c.get("data") or {}
            if pat.search(f"{d.get('title', '')} {str(d.get('selftext', ''))[:400]}"):
                posts += 1
                score_sum += int(d.get("score") or 0)
        return {"posts_7d": posts, "upvotes": score_sum} if posts > 0 else None
    except Exception:
        return None
def _score_headline(title: str) -> int:
    score = 0
    for m in BULL_RE.finditer(title):
        prefix = title[max(0, m.start() - 25):m.start()]
        score += -1 if NEGATE_RE.search(prefix) else 1
    for m in BEAR_RE.finditer(title):
        prefix = title[max(0, m.start() - 25):m.start()]
        score += 1 if NEGATE_RE.search(prefix) else -1
    return score

def _fetch_news_sentiment(ticker: str, company_name: str = "") -> dict:
    promo_hits, headlines = [], []
    recent_48h = 0
    try:
        for item in (yf.Ticker(ticker).news or [])[:12]:
            c = item.get("content") if isinstance(item.get("content"), dict) else item
            title, summary = str(c.get("title") or ""), str(c.get("summary") or "")
            if title: headlines.append(title)
            pub = str(c.get("pubDate") or "")
            if pub:
                try:
                    if datetime.fromisoformat(pub.replace("Z", "+00:00")) >= datetime.now(timezone.utc) - timedelta(hours=48):
                        recent_48h += 1
                except Exception: pass

            m = PROMO_RE.search(f"{title} {summary}")
            if m and len(promo_hits) < 2:
                promo_hits.append(f"Promo/IR ({m.group(0)}): {title[:70]}")
    except Exception:
        pass

    gl, ceid = ("CA", "CA:en") if ticker.upper().endswith((".TO", ".V")) else ("US", "US:en")
    term, is_ambig = _clean_search_term(ticker, company_name)
    q = f'"{term}" stock' if is_ambig else f"{ticker} stock"
    rss_url = "https://" + "news." + "google." + f"com/rss/search?q={urllib.parse.quote(q)}&hl=en-{gl}&gl={gl}&ceid={ceid}"
    cutoff_48h = datetime.now(timezone.utc) - timedelta(hours=48)
    try:
        resp = requests.get(rss_url, headers={"User-Agent": "Mozilla/5.0"}, timeout=7)
        if resp.ok:
            for item in ET.fromstring(resp.text).findall(".//item")[:15]:
                t_el, p_el = item.find("title"), item.find("pubDate")
                if t_el is not None and t_el.text: headlines.append(t_el.text.strip())
                if p_el is not None and p_el.text:
                    try:
                        if parsedate_to_datetime(p_el.text.strip()) >= cutoff_48h: recent_48h += 1
                    except Exception: pass
    except Exception:
        pass

    bull_hits = bear_hits = 0
    seen = set()
    for title in headlines:
        key = title.lower()[:60]
        if key in seen: continue
        seen.add(key)
        s = _score_headline(title)
        if s > 0: bull_hits += 1
        elif s < 0: bear_hits += 1
    return {"promo_hits": promo_hits, "recent_48h": recent_48h, "bull_hits": bull_hits, "bear_hits": bear_hits, "net_tone": bull_hits - bear_hits}

def check_hype_signals(ticker: str, hist_df, recent_filings: list[dict] | None = None, company_name: str = "", options_chain: dict | None = None, wyckoff_signal: str = "", safety_passed: bool = True) -> dict:
    is_ca = ticker.upper().endswith((".TO", ".V"))
    social = _load_social_map().get(ticker.upper().split(".")[0])
    st_data = _fetch_stocktwits(ticker)
    reddit_sub = _fetch_reddit_sub_buzz(ticker, company_name)
    news_info = _fetch_news_sentiment(ticker, company_name)
    promo_hits = news_info["promo_hits"]

    vol_ratio, ret_5d, hv20 = 1.0, 0.0, None
    if hist_df is not None and len(hist_df) >= 21:
        closes, vols = hist_df["Close"].dropna(), hist_df["Volume"].dropna()
        if len(vols) >= 21 and vols.iloc[-21:-1].mean() > 0:
            vol_ratio = round(float(vols.iloc[-1] / vols.iloc[-21:-1].mean()), 2)
        if len(closes) >= 6 and closes.iloc[-6] > 0:
            ret_5d = round(float(((closes.iloc[-1] / closes.iloc[-6]) - 1.0) * 100), 1)
        log_r = np.log(closes / closes.shift(1)).dropna().tail(20)
        if len(log_r) >= 10:
            hv20 = round(float(log_r.std() * math.sqrt(252) * 100), 1)

    signed_score, reasons = 0, []
    if promo_hits:
        signed_score += 30
        reasons.extend(promo_hits)

    price_dir, abs_ret, tape_pts = (-1 if ret_5d < 0 else 1), abs(ret_5d), 0
    for thresh, pts in [(3.0, 26), (2.0, 17), (1.4, 9)]:
        if vol_ratio >= thresh:
            tape_pts += pts; reasons.append(f"Volume {vol_ratio}x 20d avg"); break
    for thresh, pts in [(18.0, 24), (10.0, 15), (5.0, 8)]:
        if abs_ret >= thresh:
            tape_pts += pts; reasons.append(f"{ret_5d:+.1f}% in 5d"); break
    signed_score += price_dir * tape_pts

    if social:
        buzz_pts = 18 if social["rank"] <= 25 else (12 if social["rank"] <= 75 else (6 if social["mentions"] >= 5 else 0))
        if buzz_pts: reasons.append(f"Reddit Top #{social['rank']} ({social['mentions']} mentions)")
        if social["mention_change_pct"] >= 150 and social["mentions"] >= 15:
            buzz_pts += 10; reasons.append(f"Mentions +{social['mention_change_pct']}% in 24h")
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
            signed_score += (1 if (bp or 50) >= 50 else -1) * 10; reasons.append(f"StockTwits Surge ({st_data['msgs_24h']} msgs/24h)")

    iv_skew_str = None
    if options_chain and options_chain.get("call") and options_chain.get("put"):
        c_iv = float(options_chain["call"].get("iv_pct") or 0)
        c_oi, p_oi = int(options_chain["call"].get("oi") or 0), int(options_chain["put"].get("oi") or 0)
        if c_iv > 0:
            iv_skew_str = f"IV {c_iv:.0f}% vs HV {hv20:.0f}%" if hv20 else f"Call IV {c_iv:.0f}%"
            iv_spread = round(c_iv - hv20, 1) if hv20 else 0
            if iv_spread >= 15:
                signed_score += price_dir * 10; reasons.append(f"Options IV Spike ({iv_skew_str})")
        if c_oi + p_oi >= 500:
            if c_oi > p_oi * 2.5: signed_score += 8; reasons.append(f"Call Gamma Skew ({c_oi:,}C vs {p_oi:,}P)")
            elif p_oi > c_oi * 2.0: signed_score -= 8; reasons.append(f"Put Hedge Surge ({p_oi:,}P vs {c_oi:,}C)")

    net_tone = news_info["net_tone"]
    if net_tone >= 2: signed_score += min(16, net_tone * 5); reasons.append(f"Bullish Headlines (+{news_info['bull_hits']})")
    elif net_tone <= -2: signed_score -= min(16, abs(net_tone) * 5); reasons.append(f"Bearish Headlines (-{news_info['bear_hits']})")
    if news_info["recent_48h"] >= 6:
        signed_score += (1 if net_tone > 0 else (-1 if net_tone < 0 else price_dir)) * 8
        reasons.append(f"Media Spike ({news_info['recent_48h']} articles/48h)")

    cutoff_5d = (date.today() - timedelta(days=5)).isoformat()
    recent_5d = [f for f in (recent_filings or []) if str((f.get("date") or f.get("filed")) if isinstance(f, dict) else f)[:10] >= cutoff_5d]
    empty_catalyst = (not is_ca) and (vol_ratio >= 2.0 or abs_ret >= 12.0) and not recent_5d and news_info["recent_48h"] < 2
    if empty_catalyst:
        signed_score += price_dir * 10
        reasons.append("No SEC filing or major news in 5d")

    total_recent = max(news_info.get("recent_48h", 0), news_info.get("bull_hits", 0) + news_info.get("bear_hits", 0))
    norm_polarity = net_tone / (total_recent + 5)
    media_raw = max(-65, min(65, norm_polarity * 100))

    if news_info["recent_48h"] >= 5 and net_tone != 0:
        hit_ratio = min(1.0, abs(net_tone) / news_info["recent_48h"])
        surge = min(25, news_info["recent_48h"] * 1.5) * (0.35 + 0.65 * hit_ratio)
        media_raw += surge if net_tone > 0 else -surge
    if len(promo_hits) > 0:
        media_raw += min(25, len(promo_hits) * 12)
    media_score = max(-100, min(100, int(round(media_raw))))


    vol_conv = min(1.5, max(0.85, float(vol_ratio or 1.0) / 1.25))
    crowd_raw = (signed_score * vol_conv) - (min(16, abs(net_tone) * 5) * (1 if net_tone >= 2 else (-1 if net_tone <= -2 else 0)))
    if news_info["recent_48h"] >= 6:
        crowd_raw -= (1 if net_tone > 0 else (-1 if net_tone < 0 else price_dir)) * 8
    crowd_score = max(-100, min(100, int(round(crowd_raw))))


    def _sub_band(s):
        if s >= 65:
            return "EXTREME FRENZY"
        if s >= 30:
            return "ELEVATED HYPE"
        if s <= -65:
            return "EXTREME DOOM"
        if s <= -30:
            return "HEAVY FEAR"
        return "NORMAL (UP)" if s >= 12 else ("NORMAL (DOWN)" if s <= -12 else "DEAD QUIET")

    score = max(-100, min(100, int(round(signed_score))))
    level, status = (
        ("CROWD FRENZY", "red") if score >= 70
        else ("HEAVY BUZZ", "yellow") if score >= 45
        else ("MILD OPTIMISM", "blue") if score >= 20
        else ("NORMAL (UP)", "green") if score > 10
        else ("DEAD QUIET", "slate") if score >= -10
        else ("NORMAL (DOWN)", "green") if score > -20
        else ("MILD GLOOM", "indigo") if score > -45
        else ("HEAVY FEAR", "orange") if score > -70
        else ("DOOM", "purple")
    )

    divergence = None
    wyck = str(wyckoff_signal or "").upper()
    if score >= 45 and (wyck.startswith("DISTRIBUTION") or not safety_passed):
        divergence = {"type": "trap", "label": "⚠️ RETAIL TRAP • SMART MONEY DISTRIBUTING"}
    elif score <= -45 and safety_passed and wyck.startswith("ACCUMULATION"):
        divergence = {"type": "contrarian", "label": "💎 CONTRARIAN BUY • SMART MONEY ACCUMULATING"}

    return {
        "score": score,
        "media_score": media_score,
        "crowd_score": crowd_score,
        "media_level": _sub_band(media_score),
        "crowd_level": _sub_band(crowd_score),
        "level": level,
        "status": status,
        "reasons": reasons[:6],
        "vol_ratio": vol_ratio,
        "ret_5d": ret_5d,
        "iv_skew": iv_skew_str,
        "news_48h": news_info["recent_48h"],
        "bull_hits": news_info["bull_hits"],
        "bear_hits": news_info["bear_hits"],
        "reddit_rank": social["rank"] if social else None,
        "reddit_mentions": social["mentions"] if social else 0,
        "divergence": divergence,
    }
