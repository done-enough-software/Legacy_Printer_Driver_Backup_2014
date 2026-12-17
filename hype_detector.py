from datetime import date, timedelta
import re
import requests
import yfinance as yf

APEWISDOM_URL = "https://" + "apewisdom.io/api/v1.0/filter/all-stocks/page/1"
_SOCIAL_CACHE: dict[str, dict] | None = None

PROMO_RE = re.compile(
    r"\b(market awareness|investor relations (agreement|services|contract|retainer)|"
    r"sponsored (content|article|profile)|paid promotion|compensated by|equity research coverage)\b",
    re.I,
)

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
                    m_now = int(row.get("mentions") or 0)
                    m_prev = int(row.get("mentions_24h_ago") or 0)
                    pct = round(((m_now - m_prev) / m_prev) * 100, 1) if m_prev > 0 else (100.0 if m_now > 0 else 0.0)
                    out[tk] = {
                        "rank": int(row.get("rank") or 999),
                        "mentions": m_now,
                        "mentions_24h_ago": m_prev,
                        "mention_change_pct": pct,
                        "upvotes": int(row.get("upvotes") or 0),
                    }
    except Exception:
        pass
    _SOCIAL_CACHE = out
    return out

def _check_promo_headlines(ticker: str) -> list[str]:
    hits = []
    try:
        news = yf.Ticker(ticker).news or []
        for item in news[:12]:
            content = item.get("content") if isinstance(item.get("content"), dict) else item
            title = str(content.get("title") or "")
            summary = str(content.get("summary") or "")
            blob = f"{title} {summary}"
            m = PROMO_RE.search(blob)
            if m:
                hits.append(f"Promo/IR keyword ({m.group(0)}): {title[:90]}")
                if len(hits) >= 2:
                    break
    except Exception:
        pass
    return hits

def check_hype_signals(ticker: str, hist_df, recent_filings: list[dict] | None = None) -> dict:
    clean_tk = ticker.upper().split(".")[0]
    social = _load_social_map().get(clean_tk)
    promo_hits = _check_promo_headlines(ticker)

    vol_ratio = 1.0
    ret_5d = 0.0
    if hist_df is not None and len(hist_df) >= 21:
        closes = hist_df["Close"].dropna()
        vols = hist_df["Volume"].dropna()
        if len(vols) >= 21 and vols.iloc[-21:-1].mean() > 0:
            vol_ratio = round(float(vols.iloc[-1] / vols.iloc[-21:-1].mean()), 2)
        if len(closes) >= 6 and closes.iloc[-6] > 0:
            ret_5d = round(float(((closes.iloc[-1] / closes.iloc[-6]) - 1.0) * 100), 1)

    cutoff_5d = (date.today() - timedelta(days=5)).isoformat()
    recent_5d = [
        f for f in (recent_filings or [])
        if str((f.get("date") or f.get("filed")) if isinstance(f, dict) else f)[:10] >= cutoff_5d
    ]
    empty_catalyst = (vol_ratio >= 2.0 or abs(ret_5d) >= 12.0) and len(recent_5d) == 0

    direction = -1 if (ret_5d < 0 and not promo_hits) else 1
    abs_ret = abs(ret_5d)
    magnitude = 0
    reasons = []

    if promo_hits:
        magnitude += 30
        reasons.extend(promo_hits)

    if vol_ratio >= 3.0:
        magnitude += 35
        reasons.append(f"Volume {vol_ratio}x 20d avg")
    elif vol_ratio >= 2.0:
        magnitude += 22
        reasons.append(f"Volume {vol_ratio}x 20d avg")
    elif vol_ratio >= 1.4:
        magnitude += 12
        reasons.append(f"Volume {vol_ratio}x 20d avg")

    if abs_ret >= 18.0:
        magnitude += 30
        reasons.append(f"{ret_5d:+.1f}% in 5d")
    elif abs_ret >= 10.0:
        magnitude += 18
        reasons.append(f"{ret_5d:+.1f}% in 5d")
    elif abs_ret >= 5.0:
        magnitude += 10
        reasons.append(f"{ret_5d:+.1f}% in 5d")

    if social:
        if social["rank"] <= 25:
            magnitude += 22
            reasons.append(f"Reddit Top #{social['rank']} ({social['mentions']} mentions)")
        elif social["rank"] <= 75:
            magnitude += 14
            reasons.append(f"Reddit #{social['rank']} ({social['mentions']} mentions)")
        elif social["mentions"] >= 5:
            magnitude += 7
            reasons.append(f"Reddit #{social['rank']} ({social['mentions']} mentions)")

        if social["mention_change_pct"] >= 150 and social["mentions"] >= 15:
            magnitude += 13
            reasons.append(f"Mentions +{social['mention_change_pct']}% in 24h")

    if empty_catalyst:
        magnitude += 12
        reasons.append("No SEC filing in past 5d")

    score = max(-100, min(100, direction * magnitude))

    if score >= 70:
        level, status = "CROWD FRENZY", "red"
    elif score >= 45:
        level, status = "HEAVY BUZZ", "yellow"
    elif score >= 20:
        level, status = "MILD OPTIMISM", "blue"
    elif score > 10:
        level, status = "NORMAL (UP)", "green"
    elif score >= -10:
        level, status = "DEAD QUIET", "slate"
    elif score > -20:
        level, status = "NORMAL (DOWN)", "green"
    elif score > -45:
        level, status = "MILD GLOOM", "indigo"
    elif score > -70:
        level, status = "HEAVY FEAR", "orange"
    else:
        level, status = "DOOM", "purple"

    return {
        "score": score,
        "level": level,
        "status": status,
        "vol_ratio": vol_ratio,
        "ret_5d_pct": ret_5d,
        "social": social,
        "empty_catalyst": empty_catalyst,
        "promo_detected": bool(promo_hits),
        "reasons": reasons,
    }
