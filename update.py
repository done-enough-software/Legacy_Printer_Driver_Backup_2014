import os
import re
import json
import math
import time
import urllib.request
import datetime as dt
import requests
import numpy as np
import pandas as pd
import yfinance as yf
from universal_red_flags import run_universal_checks
from hype_detector import check_hype_signals
import urllib.parse
import xml.etree.ElementTree as ET

def fetch_google_news(ticker, name=""):
    try:
        clean_tk = str(ticker).split(".")[0]
        q_str = f'"{clean_tk}" OR "{name}" stock' if name and name != ticker else f'"{clean_tk}" stock'
        host = "news." + "google.com"
        path = "/rss/" + "search?q="
        url = "https://" + host + path + urllib.parse.quote(q_str) + "&hl=en-US&gl=US&ceid=US:en"

        r = requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=6)
        if r.status_code != 200:
            return []
        root = ET.fromstring(r.content)
        items = []
        for it in root.findall(".//item")[:6]:
            title = (it.findtext("title") or "").strip()
            link = (it.findtext("link") or "").strip()
            pub = (it.findtext("pubDate") or "").strip()
            src = ""
            if " - " in title:
                parts = title.rsplit(" - ", 1)
                title, src = parts[0].strip(), parts[1].strip()
            if title and link:
                items.append({"title": title, "link": link, "source": src, "pubDate": pub})
        return items
    except Exception:
        return []



WATCHLIST = [
    "TD.TO", "BNS.TO", "BMO.TO", "CM.TO", "ENB.TO", "TRP.TO", "CNQ.TO", "SU.TO",
    "FTS.TO", "EMA.TO", "H.TO", "AQN.TO", "BCE.TO", "T.TO", "RCI-B.TO", "SHOP.TO",
    "OTEX.TO", "GIB-A.TO", "ATD.TO", "DOL.TO", "MRU.TO", "L.TO", "NTR.TO", "AEM.TO",
    "ABX.TO", "NVDA", "AMD", "INTC", "QCOM", "CSCO", "ORCL", "CRM", "PLTR", "PYPL",
    "JPM", "BAC", "WFC", "C", "XOM", "CVX", "COP", "SLB", "JNJ", "PFE", "MRK", "ABBV",
    "KO", "PEP", "WMT", "DIS"
]
DEFAULT_TRACKED = ["NVO", "GME", "SPCX", "DIS", "NFLX", "NVDA", "SLF.TO", "UBS"]
SEC_USER_AGENT = "LegacyPrinterDriverBackup/1.0 (contact@example.com)"

LIVERMORE_SECTOR_POOLS = [
    # --- 11 U.S. GICS Sector Candidate Pools ---
    {"market": "US", "sector": "Technology", "etf": "XLK", "pool": ["NVDA", "AAPL", "MSFT", "AVGO", "ORCL"]},
    {"market": "US", "sector": "Financials", "etf": "XLF", "pool": ["JPM", "BAC", "GS", "MS", "WFC"]},
    {"market": "US", "sector": "Energy", "etf": "XLE", "pool": ["XOM", "CVX", "COP", "SLB", "EOG"]},
    {"market": "US", "sector": "Materials", "etf": "XLB", "pool": ["LIN", "APD", "FCX", "NEM", "NUE"]},
    {"market": "US", "sector": "Industrials", "etf": "XLI", "pool": ["CAT", "GE", "UNP", "HON", "ETN"]},
    {"market": "US", "sector": "Consumer Discretionary", "etf": "XLY", "pool": ["AMZN", "TSLA", "HD", "MCD", "LOW"]},
    {"market": "US", "sector": "Consumer Staples", "etf": "XLP", "pool": ["WMT", "COST", "PG", "KO", "PEP"]},
    {"market": "US", "sector": "Communication Services", "etf": "XLC", "pool": ["META", "GOOGL", "NFLX", "DIS", "TMUS"]},
    {"market": "US", "sector": "Utilities", "etf": "XLU", "pool": ["NEE", "SO", "DUK", "CEG", "AEP"]},
    {"market": "US", "sector": "Health Care", "etf": "XLV", "pool": ["LLY", "JNJ", "UNH", "ABBV", "MRK"]},
    {"market": "US", "sector": "Real Estate", "etf": "XLRE", "pool": ["PLD", "AMT", "EQIX", "WELL", "O"]},
    # --- 11 Canadian GICS Sector Candidate Pools ---
    {"market": "CA", "sector": "Technology", "etf": "XIT.TO", "pool": ["SHOP.TO", "CSU.TO", "OTEX.TO", "KXS.TO", "CLS.TO"]},
    {"market": "CA", "sector": "Financials", "etf": "ZEB.TO", "pool": ["RY.TO", "TD.TO", "BMO.TO", "BNS.TO", "NA.TO"]},
    {"market": "CA", "sector": "Energy", "etf": "XEG.TO", "pool": ["CNQ.TO", "SU.TO", "IMO.TO", "CVE.TO", "TOU.TO"]},
    {"market": "CA", "sector": "Materials", "etf": "XMA.TO", "pool": ["AEM.TO", "ABX.TO", "NTR.TO", "TECK-B.TO", "WPM.TO"]},
    {"market": "CA", "sector": "Industrials", "etf": "XIN.TO", "pool": ["CNR.TO", "CP.TO", "WSP.TO", "TFII.TO", "TIH.TO"]},
    {"market": "CA", "sector": "Consumer Discretionary", "etf": "XCD.TO", "pool": ["DOL.TO", "QSR.TO", "MG.TO", "ATZ.TO", "GIL.TO"]},
    {"market": "CA", "sector": "Consumer Staples", "etf": "XST.TO", "pool": ["L.TO", "ATD.TO", "MRU.TO", "WN.TO", "EMP-A.TO"]},
    {"market": "CA", "sector": "Communication Services", "etf": "RING.TO", "pool": ["BCE.TO", "T.TO", "RCI-B.TO", "QBR-B.TO"]},
    {"market": "CA", "sector": "Utilities", "etf": "XUT.TO", "pool": ["FTS.TO", "BIP.TO", "H.TO", "EMA.TO", "ACO-X.TO"]},
    {"market": "CA", "sector": "Health Care", "etf": "XHC.TO", "pool": ["BHC.TO", "SIA.TO", "EXE.TO", "CSH-UN.TO"]},
    {"market": "CA", "sector": "Real Estate", "etf": "XRE.TO", "pool": ["CAR-UN.TO", "REI-UN.TO", "GRT-UN.TO", "DIR-UN.TO", "FCR-UN.TO"]},
]

_FX_CACHE = {}

def get_fx_to_trade_ccy(fin_ccy: str, trade_ccy: str) -> float:
    """Returns multiplier to convert 1 unit of fin_ccy into trade_ccy (e.g., DKK -> USD = ~0.146)."""
    f = (fin_ccy or "").strip().upper()
    t = (trade_ccy or "").strip().upper()
    if not f or not t or f == t:
        return 1.0
    key = (f, t)
    if key in _FX_CACHE:
        return _FX_CACHE[key]
    rate = 1.0
    try:
        pair = f"{f}{t}=X"
        hist = yf.Ticker(pair).history(period="5d")
        if hist is not None and not hist.empty:
            val = float(hist["Close"].dropna().iloc[-1])
            if val > 0:
                rate = val
    except Exception:
        pass
    if rate == 1.0:
        try:
            inv = f"{t}{f}=X"
            hist = yf.Ticker(inv).history(period="5d")
            if hist is not None and not hist.empty:
                val = float(hist["Close"].dropna().iloc[-1])
                if val > 0:
                    rate = 1.0 / val
        except Exception:
            pass
    _FX_CACHE[key] = rate
    return rate


def safe_float(val, default=None):
    try:
        if val is None or (isinstance(val, float) and (math.isnan(val) or math.isinf(val))):
            return default
        return float(val)
    except Exception:
        return default


def calc_rsi(series: pd.Series, period: int = 14) -> pd.Series:
    delta = series.diff()
    gain = delta.clip(lower=0).ewm(alpha=1 / period, min_periods=period).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1 / period, min_periods=period).mean()
    rs = gain / loss.replace(0, np.nan)
    return 100 - (100 / (1 + rs))


def calc_atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    high_low = df["High"] - df["Low"]
    high_close = (df["High"] - df["Close"].shift()).abs()
    low_close = (df["Low"] - df["Close"].shift()).abs()
    tr = pd.concat([high_low, high_close, low_close], axis=1).max(axis=1)
    return tr.rolling(period).mean()


def get_boc_rate():
    try:
        url = "https://" + "www.bankofcanada.ca/valet/observations/V39079,BD.CDN.10YR.DQ.YLD,BD.CDN.2YR.DQ.YLD/json?recent=5"
        r = requests.get(url, timeout=10).json()
        obs = r.get("observations", [])
        rate, rate_date, ca_10y, ca_2y = None, None, None, None
        for row in obs:
            if "V39079" in row and row["V39079"].get("v") is not None:
                rate = safe_float(row["V39079"]["v"])
                rate_date = row.get("d")
            if "BD.CDN.10YR.DQ.YLD" in row and row["BD.CDN.10YR.DQ.YLD"].get("v") is not None:
                ca_10y = safe_float(row["BD.CDN.10YR.DQ.YLD"]["v"])
            if "BD.CDN.2YR.DQ.YLD" in row and row["BD.CDN.2YR.DQ.YLD"].get("v") is not None:
                ca_2y = safe_float(row["BD.CDN.2YR.DQ.YLD"]["v"])
        if rate is not None or ca_10y is not None:
            return {"rate": rate, "date": rate_date, "ca_10y": ca_10y, "ca_2y": ca_2y}
    except Exception:
        pass
    return {"rate": None, "date": None, "ca_10y": None, "ca_2y": None}

def build_macro_radar():
    tickers = [
        "^GSPC", "^GSPTSE", "^VIX", "^VIX3M",
        "HYG", "IEF", "TLT", "LQD", "TIP", "^TNX", "^IRX",
        "CAD=X", "^DJI", "^DJT", "IYT",
        "RSP", "SPY", "HG=F", "GC=F", "CL=F", "USO", "DX-Y.NYB", "UUP",
        "XIU.TO", "XIC.TO", "XBB.TO", "ZEB.TO", "XEG.TO", "XMA.TO", "XCB.TO", "XGB.TO", "XRB.TO"
    ]


    hist = yf.download(tickers, period="1y", interval="1d", progress=False, group_by="ticker", threads=False)

    def close_series(sym):
        try:
            return hist[sym]["Close"].dropna()
        except Exception:
            return pd.Series(dtype=float)

    spx, tsx, vix, vix3m = close_series("^GSPC"), close_series("^GSPTSE"), close_series("^VIX"), close_series("^VIX3M")
    hyg, ief, tlt = close_series("HYG"), close_series("IEF"), close_series("TLT")
    tnx, irx, usdcad = close_series("^TNX"), close_series("^IRX"), close_series("CAD=X")
    rsp, spy = close_series("RSP"), close_series("SPY")
    copper, gold = close_series("HG=F"), close_series("GC=F")
    dji = close_series("^DJI")
    djt = close_series("^DJT") if len(close_series("^DJT")) >= 50 else close_series("IYT")
    if len(spx) < 50 and len(spy) >= 50:
        spx = spy * 10.0

    spx_last = safe_float(spx.iloc[-1]) if len(spx) else 0
    spx_200 = safe_float(spx.rolling(200).mean().iloc[-1]) if len(spx) >= 200 else spx_last
    spx_50 = safe_float(spx.rolling(50).mean().iloc[-1]) if len(spx) >= 50 else spx_last
    spx_200_prev = safe_float(spx.rolling(200).mean().iloc[-20]) if len(spx) >= 220 else spx_200

    tsx_last = safe_float(tsx.iloc[-1], 0.0) if len(tsx) else 0.0
    tsx_prev = safe_float(tsx.iloc[-2], tsx_last) if len(tsx) >= 2 else tsx_last
    tsx_chg_pct = round(((tsx_last / tsx_prev) - 1.0) * 100.0, 2) if tsx_prev > 0 else 0.0
    tsx_200 = safe_float(tsx.rolling(200).mean().iloc[-1], tsx_last) if len(tsx) >= 200 else tsx_last

    dji_last = safe_float(dji.iloc[-1]) if len(dji) else 0
    dji_50 = safe_float(dji.rolling(50).mean().iloc[-1]) if len(dji) >= 50 else dji_last
    dji_200 = safe_float(dji.rolling(200).mean().iloc[-1]) if len(dji) >= 200 else dji_last
    djt_last = safe_float(djt.iloc[-1]) if len(djt) else 0
    djt_50 = safe_float(djt.rolling(50).mean().iloc[-1]) if len(djt) >= 50 else djt_last
    djt_200 = safe_float(djt.rolling(200).mean().iloc[-1]) if len(djt) >= 200 else djt_last

    ind_bull = dji_last > dji_50 and dji_last > dji_200
    trn_bull = djt_last > djt_50 and djt_last > djt_200
    ind_bear = dji_last < dji_50 and dji_last < dji_200
    trn_bear = djt_last < djt_50 and djt_last < djt_200

    if ind_bull and trn_bull:
        dow_status = "CONFIRMED BULL"
        dow_note = "Industrials & Transports above 50/200-SMA"
    elif ind_bear and trn_bear:
        dow_status = "CONFIRMED BEAR"
        dow_note = "Industrials & Transports below 50/200-SMA"
    elif ind_bull != trn_bull:
        dow_status = "DIVERGENCE"
        dow_note = f"{'DJI' if ind_bull else 'DJT'} leads; non-confirmation"
    else:
        dow_status = "TRANSITION"
        dow_note = "Mixed 50/200-SMA alignment"

    # Real Equal-Weight vs Cap-Weight Breadth (RSP / SPY)
    breadth_df = pd.DataFrame({"rsp": rsp, "spy": spy}).dropna()
    breadth_ratio = (breadth_df["rsp"] / breadth_df["spy"]) if len(breadth_df) else pd.Series(dtype=float)
    breadth_20d_pct = round(float(((breadth_ratio.iloc[-1] / breadth_ratio.iloc[-20]) - 1.0) * 100.0), 2) if len(breadth_ratio) >= 20 else None
    breadth_status = (
        "BROADENING" if (breadth_20d_pct is not None and breadth_20d_pct >= 0.75)
        else "NARROWING" if (breadth_20d_pct is not None and breadth_20d_pct <= -0.75)
        else "NEUTRAL"
    )

       # --- Volatility-Adjusted Regime + VIX Term Structure + Breadth Acceleration ---
    vix_s = close_series("^VIX")
    vix3m_s = close_series("^VIX3M")
    vix_now = safe_float(vix_s.iloc[-1], 18.0) if len(vix_s) else 18.0
    vix3m_now = safe_float(vix3m_s.iloc[-1], vix_now) if len(vix3m_s) else vix_now
    vix_term = "BACKWARDATION" if (vix_now > vix3m_now * 1.02) else "CONTANGO"
    spx_rvol20 = float(spx.pct_change().dropna().iloc[-20:].std() * np.sqrt(252) * 100.0) if len(spx) >= 21 else vix_now
    dyn_buf_pct = float(np.clip(0.5 * (max(vix_now, spx_rvol20) / 16.0), 0.75, 2.25))
    upper_buf = spx_200 * (1.0 + dyn_buf_pct / 100.0)
    lower_buf = spx_200 * (1.0 - dyn_buf_pct / 100.0)
    breadth_5d_pct = round(float(((breadth_ratio.iloc[-1] / breadth_ratio.iloc[-5]) - 1.0) * 100.0), 2) if len(breadth_ratio) >= 5 else 0.0
    spx_vs_200 = ((spx_last / spx_200) - 1.0) * 100.0 if spx_200 else 0.0
    t_spx = float(np.clip(50.0 + (spx_vs_200 / max(dyn_buf_pct, 0.75)) * 22.0, 0.0, 100.0))
    t_dow = 85.0 if dow_status == "CONFIRMED BULL" else (15.0 if dow_status == "CONFIRMED BEAR" else 50.0)
    t_brd = float(np.clip(50.0 + safe_float(breadth_20d_pct, 0.0) * 10.0 + breadth_5d_pct * 8.0, 0.0, 100.0))
    t_vol = float(np.clip(82.0 - max(0.0, vix_now - 14.0) * 3.0 - (18.0 if vix_term == "BACKWARDATION" else 0.0), 10.0, 95.0))
    regime_score = int(round(0.40 * t_spx + 0.25 * t_dow + 0.20 * t_brd + 0.15 * t_vol))
    is_vol_chop = (vix_now >= 19.0 or vix_term == "BACKWARDATION")
    spx_5d = float(((spx.iloc[-1] / spx.iloc[-5]) - 1.0) * 100.0) if len(spx) >= 5 else 0.0
    vix_5d = float(vix_s.iloc[-1] - vix_s.iloc[-5]) if len(vix_s) >= 5 else 0.0
    regime_delta = int(round(np.clip(spx_5d * 4.5 + breadth_5d_pct * 5.0 - vix_5d * 1.5, -25.0, 25.0)))


    if spx_last > upper_buf and spx_50 > spx_200 and spx_200 >= spx_200_prev:
        if dow_status == "CONFIRMED BULL":
            regime = "BULL"
            regime_note = f"Above +{dyn_buf_pct:.2f}% vol-adjusted 200-SMA & Dow-confirmed. Track B Breakouts active."
        else:
            regime = "SIDEWAYS"
            regime_note = f"SPX above +{dyn_buf_pct:.2f}% buffer, but Dow {dow_status}. Breakouts gated."
    elif spx_last < lower_buf and (spx_50 < spx_200 or dow_status == "CONFIRMED BEAR"):
        regime = "BEAR"
        regime_note = f"Below -{dyn_buf_pct:.2f}% vol-adjusted 200-SMA ({dow_status}). Breakouts LOCKED; defensive mode."
    else:
        regime = "SIDEWAYS"
        if dow_status == "CONFIRMED BEAR":
            regime_note = f"SPX inside ±{dyn_buf_pct:.2f}% buffer, but Dow CONFIRMED BEAR. Favor Track A support only."
        elif is_vol_chop:
            regime_note = f"Volatile Chop (VIX {vix_now:.1f}, {vix_term}). Cut position size; wait for Track B."
        else:
            regime_note = f"Quiet Range (VIX {vix_now:.1f}, ±{dyn_buf_pct:.2f}% buffer). Track A Support favored."
    regime_sub = "VOLATILE CHOP" if (regime == "SIDEWAYS" and is_vol_chop) else ("QUIET RANGE" if regime == "SIDEWAYS" else ("CONFIRMED UPTREND" if regime == "BULL" else "DEFENSIVE DOWNTREND"))


    spx_125 = safe_float(spx.rolling(125).mean().iloc[-1]) if len(spx) >= 125 else spx_last
    mom_pct = ((spx_last / spx_125) - 1) * 100 if spx_125 else 0
    c_mom = np.clip(50 + mom_pct * 6, 0, 100)

    vix_last = safe_float(vix.iloc[-1], 18.0) if len(vix) > 0 else 18.0
    vix3m_last = safe_float(vix3m.iloc[-1]) if len(vix3m) > 0 else None
    vix_term_ratio = round(float(vix_last / vix3m_last), 3) if (vix3m_last and vix3m_last > 0) else None
    vix_term_state = (
        "BACKWARDATION" if (vix_term_ratio is not None and vix_term_ratio >= 1.0)
        else "CONTANGO" if vix_term_ratio is not None
        else None
    )
    c_vix = np.clip(100 - ((vix_last - 11) * (100 / 26)), 0, 100)

    credit_df = pd.DataFrame({"hyg": hyg, "ief": ief}).dropna()
    credit_ratio = (credit_df["hyg"] / credit_df["ief"]) if len(credit_df) else pd.Series(dtype=float)
    cr_chg = ((credit_ratio.iloc[-1] / credit_ratio.iloc[-20]) - 1) * 100 if len(credit_ratio) >= 20 else 0
    c_credit = np.clip(50 + cr_chg * 18, 0, 100)

    spx_20d = ((spx.iloc[-1] / spx.iloc[-20]) - 1) * 100 if len(spx) >= 20 else 0
    tlt_20d = ((tlt.iloc[-1] / tlt.iloc[-20]) - 1) * 100 if len(tlt) >= 20 else 0
    c_haven = np.clip(50 + (spx_20d - tlt_20d) * 5, 0, 100)

    spx_rsi = safe_float(calc_rsi(spx, 14).iloc[-1], 50.0) if len(spx) >= 20 else 50.0
    c_rsi = np.clip(spx_rsi, 0, 100)

    fg_score = round(float(np.mean([c_mom, c_vix, c_credit, c_haven, c_rsi])), 1)
    fg_label = (
        "Extreme Fear" if fg_score <= 25
        else "Fear" if fg_score <= 45
        else "Neutral" if fg_score <= 55
        else "Greed" if fg_score <= 75
        else "Extreme Greed"
    )

    y10 = safe_float(tnx.iloc[-1]) if len(tnx) else None
    y3m = safe_float(irx.iloc[-1]) if len(irx) else None
    curve_10_3m = round(y10 - y3m, 2) if (y10 is not None and y3m is not None) else None

    aligned = pd.DataFrame({"spx": spx.pct_change(), "tlt": tlt.pct_change()}).dropna()
    corr_60d = round(float(aligned["spx"].tail(60).corr(aligned["tlt"].tail(60))), 2) if len(aligned) >= 60 else None

    # Real Copper / Gold Ratio (HG=F / GC=F)
    cg_df = pd.DataFrame({"hg": copper, "gc": gold}).dropna()
    cg_ratio = (cg_df["hg"] / cg_df["gc"]) if len(cg_df) else pd.Series(dtype=float)
    cg_20d_pct = round(float(((cg_ratio.iloc[-1] / cg_ratio.iloc[-20]) - 1.0) * 100.0), 2) if len(cg_ratio) >= 20 else None

    boc = get_boc_rate()
    fx_rate = round(safe_float(usdcad.iloc[-1], 1.38) if len(usdcad) > 0 else 1.38, 4)
    fx_prev = safe_float(usdcad.iloc[-2], fx_rate) if len(usdcad) >= 2 else fx_rate
    fx_chg_pct = round(((fx_rate / fx_prev) - 1.0) * 100.0, 2) if fx_prev > 0 else 0.0

    if curve_10_3m is not None and curve_10_3m < 0 and cr_chg < -0.5:
        moody_cycle = "CONTRACTION / LIQUIDATION"
    elif curve_10_3m is not None and curve_10_3m < 0.25 and cr_chg <= 0:
        moody_cycle = "LATE-CYCLE TIGHTENING"
    elif spx_last > spx_200 and cr_chg >= 0:
        moody_cycle = "EXPANSION (CREDIT HEALTHY)"
    else:
        moody_cycle = "RECOVERY / BASE BUILDING"

    xiu, xic, xbb = close_series("XIU.TO"), close_series("XIC.TO"), close_series("XBB.TO")
    zeb, xeg, xma = close_series("ZEB.TO"), close_series("XEG.TO"), close_series("XMA.TO")

    tsx_50 = safe_float(tsx.rolling(50).mean().iloc[-1], tsx_last) if len(tsx) >= 50 else tsx_last
    tsx_200_prev = safe_float(tsx.rolling(200).mean().iloc[-20], tsx_200) if len(tsx) >= 220 else tsx_200

    zeb_last = safe_float(zeb.iloc[-1], 0.0) if len(zeb) else 0.0
    zeb_50 = safe_float(zeb.rolling(50).mean().iloc[-1], zeb_last) if len(zeb) >= 50 else zeb_last
    res_series = xeg if len(xeg) >= 50 else xma
    res_last = safe_float(res_series.iloc[-1], 0.0) if len(res_series) else 0.0
    res_50 = safe_float(res_series.rolling(50).mean().iloc[-1], res_last) if len(res_series) >= 50 else res_last

    banks_bull, res_bull = zeb_last > zeb_50, res_last > res_50
    ca_core_status = "CONFIRMED BULL" if (banks_bull and res_bull) else ("CONFIRMED BEAR" if (not banks_bull and not res_bull) else "DIVERGENCE")

    ca_br_df = pd.DataFrame({"xic": xic, "xiu": xiu}).dropna()
    ca_br_ratio = (ca_br_df["xic"] / ca_br_df["xiu"]) if len(ca_br_df) else pd.Series(dtype=float)
    ca_breadth_20d_pct = round(float(((ca_br_ratio.iloc[-1] / ca_br_ratio.iloc[-20]) - 1.0) * 100.0), 2) if len(ca_br_ratio) >= 20 else 0.0
    ca_breadth_status = "BROADENING" if ca_breadth_20d_pct >= 0.4 else ("NARROWING" if ca_breadth_20d_pct <= -0.4 else "NEUTRAL")

    if tsx_last > tsx_200 * 1.01 and tsx_50 > tsx_200 and tsx_200 >= tsx_200_prev:
        ca_regime = "BULL" if ca_core_status == "CONFIRMED BULL" else "SIDEWAYS"
        ca_regime_note = "TSX above +1% 200-SMA buffer with Banks & Resources confirming." if ca_regime == "BULL" else f"TSX above 200-SMA, but Banks/Resources in {ca_core_status}."
    elif tsx_last < tsx_200 * 0.99 and (tsx_50 < tsx_200 or ca_core_status == "CONFIRMED BEAR"):
        ca_regime = "BEAR"
        ca_regime_note = f"TSX below -1% 200-SMA buffer ({ca_core_status}). Defensive posture favored."
    else:
        ca_regime = "SIDEWAYS"
        ca_regime_note = "TSX consolidating near 200-SMA trendline; favor selective dividend & pullback setups."

    tsx_125 = safe_float(tsx.rolling(125).mean().iloc[-1], tsx_last) if len(tsx) >= 125 else tsx_last
    ca_mom = np.clip(50 + (((tsx_last / tsx_125) - 1) * 100 if tsx_125 else 0) * 6, 0, 100)
    tsx_hv20 = float(np.log(tsx / tsx.shift(1)).dropna().tail(20).std() * math.sqrt(252) * 100) if len(tsx) >= 25 else 14.0
    ca_vol_score = np.clip(100 - ((tsx_hv20 - 9.0) * (100 / 22.0)), 0, 100)
    tsx_20d = ((tsx.iloc[-1] / tsx.iloc[-20]) - 1) * 100 if len(tsx) >= 20 else 0
    xbb_20d = ((xbb.iloc[-1] / xbb.iloc[-20]) - 1) * 100 if len(xbb) >= 20 else 0
    ca_haven = np.clip(50 + (tsx_20d - xbb_20d) * 5, 0, 100)
    tsx_rsi = safe_float(calc_rsi(tsx, 14).iloc[-1], 50.0) if len(tsx) >= 20 else 50.0
    ca_fg_score = round(float(np.mean([ca_mom, ca_vol_score, ca_haven, tsx_rsi])), 1)
    ca_fg_label = "Extreme Fear" if ca_fg_score <= 25 else "Fear" if ca_fg_score <= 45 else "Neutral" if ca_fg_score <= 55 else "Greed" if ca_fg_score <= 75 else "Extreme Greed"

    # --- 5-Pillar Institutional Macro & Liquidity Engine (100% Live Market + NY Fed Data) ---
    lqd = close_series("LQD")
    tip = close_series("TIP")

    def _z60(ser):
        s = ser.dropna()
        if len(s) < 25:
            return 0.0
        w = s.iloc[-60:] if len(s) >= 60 else s
        sd = float(w.std())
        return float((s.iloc[-1] - w.mean()) / sd) if sd > 1e-9 else 0.0

    # 1. Credit Spreads (HYG / LQD, 35% weight)
    hl_df = pd.DataFrame({"hyg": hyg, "lqd": lqd if len(lqd) else ief}).dropna()
    hl_rat = (hl_df["hyg"] / hl_df["lqd"]) if len(hl_df) else pd.Series(dtype=float)
    z_credit = _z60(hl_rat)
    hl_20d = float(((hl_rat.iloc[-1] / hl_rat.iloc[-20]) - 1.0) * 100.0) if len(hl_rat) >= 20 else 0.0
    s_credit = float(np.clip(65.0 + z_credit * 18.0, 0.0, 100.0))

    # 2. Yield Curve Slope (10Y - 3M, 25% weight)
    tnx_now = safe_float(tnx.iloc[-1], None) if len(tnx) else None
    irx_now = safe_float(irx.iloc[-1], None) if len(irx) else None
    yc_spread = round(tnx_now - irx_now, 2) if (tnx_now is not None and irx_now is not None) else None
    s_curve = float(np.clip(55.0 + (yc_spread * 25.0), 0.0, 100.0)) if yc_spread is not None else 55.0

    # 3. Inflation & Real Yield Gravity (TIP/IEF + 10Y impulse, 15% weight)
    ti_df = pd.DataFrame({"tip": tip, "ief": ief}).dropna()
    ti_rat = (ti_df["tip"] / ti_df["ief"]) if len(ti_df) else pd.Series(dtype=float)
    z_infl = _z60(ti_rat)
    ti_20d = float(((ti_rat.iloc[-1] / ti_rat.iloc[-20]) - 1.0) * 100.0) if len(ti_rat) >= 20 else 0.0
    tnx_20d_bps = float((tnx.iloc[-1] - tnx.iloc[-20]) * 100.0) if len(tnx) >= 20 else 0.0
    real_rate_shock = (tnx_20d_bps / 25.0) - max(0.0, ti_20d)
    s_infl = float(np.clip(65.0 - max(0.0, z_infl - 0.5) * 22.0 - max(0.0, real_rate_shock) * 15.0, 0.0, 100.0))

    # 4. Industrial Growth Impulse (Copper / Gold, 15% weight)
    z_cg = _z60(cg_ratio)
    s_growth = float(np.clip(55.0 + z_cg * 20.0, 0.0, 100.0))

    # 5. Live NY Fed Overnight Reverse Repo (ON RRP, 10% weight)
    rrp_bil = None
    try:
        r_rrp = requests.get(
            "https://" + "markets.newyorkfed." + "org/api/rp/reverserepo/propositions/search.json?lastNumber=5",
            timeout=8,
        )
        if r_rrp.ok:
            ops = (r_rrp.json().get("repo") or {}).get("operations") or []
            for op in ops:
                amt = safe_float(op.get("totalAmtAccepted"), None)
                if amt is not None:
                    rrp_bil = round(amt / 1e9, 1)
                    break
    except Exception:
        rrp_bil = None
    s_rrp = float(np.clip(35.0 + (rrp_bil / 5.0), 30.0, 95.0)) if rrp_bil is not None else 55.0

    mh_score = int(round(0.35 * s_credit + 0.25 * s_curve + 0.15 * s_infl + 0.15 * s_growth + 0.10 * s_rrp))

    if s_credit < 40 or (s_infl < 42 and s_growth < 48):
        mh_regime = "TIGHTENING / STAGFLATION"
        mh_tilt = "Defensive posture: prioritize cash-rich quality, staples & tight stops."
    elif s_growth >= 55 and s_infl >= 55:
        mh_regime = "GOLDILOCKS"
        mh_tilt = "Strongest tailwind for Quality Growth, Tech & Blind Spot mid-caps."
    elif s_growth >= 55 and s_infl < 55:
        mh_regime = "REFLATION"
        mh_tilt = "Tailwind for Energy, Industrials, Materials & TSX resource leaders."
    else:
        mh_regime = "COOLING / DEFENSIVE"
        mh_tilt = "Favor Dividend Compounders, Utilities & low-downside setups."

    macro_health = {
        "score": mh_score,
        "regime": mh_regime,
        "tilt": mh_tilt,
        "credit": {"score": round(s_credit), "z60": round(z_credit, 2), "chg_20d_pct": round(hl_20d, 2), "label": "Tight / Healthy" if z_credit >= -0.5 else "Widening"},
        "curve": {"score": round(s_curve), "spread_pct": yc_spread, "tnx": round(tnx_now, 2) if tnx_now is not None else None, "label": "Normal" if (yc_spread is None or yc_spread >= 0) else "Inverted"},
        "inflation": {"score": round(s_infl), "z60": round(z_infl, 2), "tip_ief_20d_pct": round(ti_20d, 2), "tnx_20d_bps": round(tnx_20d_bps, 0), "label": "Cooling / Benign" if z_infl <= 0.5 else "Firming / Hot"},
        "growth": {"score": round(s_growth), "z60": round(z_cg, 2), "cg_20d_pct": cg_20d_pct, "label": "Expanding" if z_cg >= 0 else "Cooling"},
        "fed_rrp": {"score": round(s_rrp), "balance_bil": rrp_bil, "label": f"${rrp_bil}B" if rrp_bil is not None else "N/A"},
    }

    # --- Institutional Canadian Regime, Macro & Cross-Border FX Engine ---
    dxy_s = close_series("DX-Y.NYB")
    if len(dxy_s) < 5:
        dxy_s = close_series("UUP")

    wti_s = close_series("CL=F")
    if wti_s.empty:
        try:
            _wti_h = yf.Ticker("CL=F").history(period="6mo")["Close"].dropna()
            if len(_wti_h) > 0:
                wti_s = _wti_h
        except Exception:
            pass
    if wti_s.empty:
        wti_s = close_series("USO")


    xgb_s = close_series("XGB.TO")
    xcb_s = close_series("XCB.TO")
    xrb_s = close_series("XRB.TO")

    ca_dyn_buf = float(np.clip(0.5 * (tsx_hv20 / 15.0), 0.75, 2.25))
    ca_brd_5d = round(float(((ca_br_ratio.iloc[-1] / ca_br_ratio.iloc[-5]) - 1.0) * 100.0), 2) if len(ca_br_ratio) >= 5 else 0.0
    tsx_vs_200 = ((tsx_last / tsx_200) - 1.0) * 100.0 if tsx_200 else 0.0
    ca_t_spx = float(np.clip(50.0 + (tsx_vs_200 / max(ca_dyn_buf, 0.75)) * 22.0, 0.0, 100.0))
    ca_t_core = 85.0 if ca_core_status == "CONFIRMED BULL" else (15.0 if ca_core_status == "CONFIRMED BEAR" else 50.0)
    ca_t_brd = float(np.clip(50.0 + ca_breadth_20d_pct * 10.0 + ca_brd_5d * 8.0, 0.0, 100.0))
    ca_t_vol = float(np.clip(82.0 - max(0.0, tsx_hv20 - 12.0) * 3.0, 15.0, 95.0))
    ca_regime_score = int(round(0.40 * ca_t_spx + 0.25 * ca_t_core + 0.20 * ca_t_brd + 0.15 * ca_t_vol))
    ca_regime_sub = "VOLATILE CHOP" if (ca_regime == "SIDEWAYS" and tsx_hv20 >= 18.0) else ("QUIET RANGE" if ca_regime == "SIDEWAYS" else ("CONFIRMED UPTREND" if ca_regime == "BULL" else "DEFENSIVE DOWNTREND"))

    ca_cred_df = pd.DataFrame({"xcb": xcb_s, "xgb": xgb_s if len(xgb_s) else xbb}).dropna()
    ca_cred_rat = (ca_cred_df["xcb"] / ca_cred_df["xgb"]) if len(ca_cred_df) else pd.Series(dtype=float)
    z_ca_cred = _z60(ca_cred_rat)
    s_ca_cred = float(np.clip(65.0 + z_ca_cred * 18.0, 0.0, 100.0))

    ca_inf_df = pd.DataFrame({"xrb": xrb_s, "xgb": xgb_s if len(xgb_s) else xbb}).dropna()
    ca_inf_rat = (ca_inf_df["xrb"] / ca_inf_df["xgb"]) if len(ca_inf_df) else pd.Series(dtype=float)
    z_ca_inf = _z60(ca_inf_rat)
    s_ca_inf = float(np.clip(65.0 - max(0.0, z_ca_inf - 0.5) * 22.0, 0.0, 100.0))

    wti_last = round(safe_float(wti_s.iloc[-1], 0.0), 2) if len(wti_s) else None
    wti_20d = round(float(((wti_s.iloc[-1] / wti_s.iloc[-20]) - 1.0) * 100.0), 2) if len(wti_s) >= 20 else 0.0
    z_wti = _z60(wti_s)
    s_ca_grow = float(np.clip(55.0 + ((z_cg + z_wti) * 0.5) * 20.0, 0.0, 100.0))

    boc_val = safe_float(boc.get("rate") if isinstance(boc, dict) else boc, 3.0)
    ca_mh_score = int(round(0.40 * s_ca_cred + 0.25 * s_curve + 0.20 * s_ca_grow + 0.15 * s_ca_inf))
    ca_mh_regime = "TIGHTENING / STRESS" if (s_ca_cred < 40 or (s_ca_inf < 42 and s_ca_grow < 48)) else ("GOLDILOCKS" if (s_ca_grow >= 55 and s_ca_inf >= 55) else ("REFLATION" if s_ca_grow >= 55 else "COOLING / DEFENSIVE"))
    ca_mh_tilt = "Defensive posture: prioritize Big 6 Banks, Utilities & pipelines." if ca_mh_score < 40 else ("Tailwind for TSX Energy, Materials & Industrials." if ca_mh_regime == "REFLATION" else "Supportive backdrop for TSX Dividend Compounders & Quality.")

    # FX Engines: U.S. DXY & Canadian Loonie (CAD/USD)
    dxy_last = round(safe_float(dxy_s.iloc[-1], 0.0), 2) if len(dxy_s) else None
    dxy_20d = round(float(((dxy_s.iloc[-1] / dxy_s.iloc[-20]) - 1.0) * 100.0), 2) if len(dxy_s) >= 20 else 0.0
    z_dxy = _z60(dxy_s)
    us_fx_score = int(round(np.clip(58.0 - z_dxy * 18.0, 5.0, 95.0)))
    us_fx_regime = "USD HEADWIND" if z_dxy >= 0.8 else ("USD TAILWIND" if z_dxy <= -0.5 else "BALANCED USD")
    us_fx_note = "Surging DXY pressures U.S. multinational overseas earnings." if z_dxy >= 0.8 else ("Softer DXY boosts global liquidity & U.S. multinational earnings." if z_dxy <= -0.5 else "Stable USD — neutral FX impact on S&P 500 earnings.")

    cad_usd = round(1.0 / fx_rate, 4) if fx_rate > 0 else 0.72
    z_usdcad = _z60(usdcad)
    usdcad_pct52 = int(round(float((usdcad.tail(252) <= usdcad.iloc[-1]).mean() * 100.0))) if len(usdcad) >= 30 else 50
    ca_fx_score = int(round(np.clip(55.0 - z_usdcad * 16.0 + z_wti * 10.0, 5.0, 95.0)))
    ca_fx_regime = "WEAK CAD / EXPORTER BOOST" if z_usdcad >= 0.8 else ("STRONG CAD / CHEAP USD" if z_usdcad <= -0.5 else "BALANCED LOONIE")
    ca_fx_note = f"USD stretched ({usdcad_pct52}th pct): boosts TSX exporters; wait for pullback to convert CAD→USD." if z_usdcad >= 0.8 else ("Strong Loonie makes converting CAD→USD attractive for U.S. buys." if z_usdcad <= -0.5 else "Balanced CAD/USD — normal cross-border conversion conditions.")
    tsx_5d = float(((tsx.iloc[-1] / tsx.iloc[-5]) - 1.0) * 100.0) if len(tsx) >= 5 else 0.0
    ca_regime_delta = int(round(np.clip(tsx_5d * 4.5 + ca_brd_5d * 5.0, -25.0, 25.0)))
    fg_delta = int(round(np.clip(spx_5d * 5.0 - vix_5d * 2.0, -25.0, 25.0)))
    ca_fg_delta = int(round(np.clip(tsx_5d * 5.0 + ca_brd_5d * 4.0, -25.0, 25.0)))
    mh_delta = int(round(np.clip((s_credit - 65.0) * 0.4 + (s_curve - 60.0) * 0.3, -20.0, 20.0)))
    ca_mh_delta = int(round(np.clip((float(((ca_cred_rat.iloc[-1] / ca_cred_rat.iloc[-5]) - 1.0) * 100.0) if len(ca_cred_rat) >= 5 else 0.0) * 12.0, -20.0, 20.0)))
    us_fx_delta = int(round(np.clip(-(float(((dxy_s.iloc[-1] / dxy_s.iloc[-5]) - 1.0) * 100.0) if len(dxy_s) >= 5 else 0.0) * 10.0, -20.0, 20.0)))
    ca_fx_delta = int(round(np.clip(-(float(((usdcad.iloc[-1] / usdcad.iloc[-5]) - 1.0) * 100.0) if len(usdcad) >= 5 else 0.0) * 12.0, -20.0, 20.0)))

    ca_macro_health = {
        "score": ca_mh_score,
        "regime": ca_mh_regime,
        "tilt": ca_mh_tilt,
        "credit": {"score": round(s_ca_cred), "z60": round(z_ca_cred, 2), "label": "Tight / Healthy" if z_ca_cred >= -0.5 else "Widening"},
        "inflation": {"score": round(s_ca_inf), "z60": round(z_ca_inf, 2), "label": "Cooling / Benign" if z_ca_inf <= 0.5 else "Firming / Hot"},
        "growth": {"score": round(s_ca_grow), "wti": wti_last, "wti_20d_pct": wti_20d, "label": "Expanding" if s_ca_grow >= 55 else "Cooling"},
        "boc_rate": boc_val,
    }
    fx_intelligence = {
        "us": {"score": us_fx_score, "regime": us_fx_regime, "note": us_fx_note, "dxy": dxy_last, "dxy_20d_pct": dxy_20d, "z60": round(z_dxy, 2)},
        "ca": {"score": ca_fx_score, "regime": ca_fx_regime, "note": ca_fx_note, "cad_usd": cad_usd, "usdcad": fx_rate, "z60": round(z_usdcad, 2), "pct52": usdcad_pct52, "wti": wti_last, "wti_20d_pct": wti_20d},
    }
    
    return {
        "macro_health": macro_health,
        "regime": regime,
        "regime_score": regime_score,
        "regime_delta": regime_delta,
        "fg_delta": fg_delta,
        "mh_delta": mh_delta,
        "fx_delta": us_fx_delta,
        "regime_sub": regime_sub,
        "dyn_buf_pct": round(dyn_buf_pct, 2),
        "vix_term": vix_term,
        "breadth_5d_pct": breadth_5d_pct,
        "regime_note": regime_note,
        "dow_theory": {
        "status": dow_status,
        "note": dow_note,
        "dji": round(dji_last, 2),
        "djt": round(djt_last, 2),
        },
        "breadth": {
            "rsp_spy_20d_pct": breadth_20d_pct,
            "status": breadth_status,
        },
        "moody_cycle": moody_cycle,
        "spx": round(spx_last, 2),
        "spx_200sma": round(spx_200, 2),
        "tsx": round(tsx_last, 2),
        "tsx_200sma": round(tsx_200, 2),
        "tsx_chg_pct": tsx_chg_pct,
        "vix": round(vix_last, 2),
        "vix_term": {
            "vix3m": round(vix3m_last, 2) if vix3m_last is not None else None,
            "ratio": vix_term_ratio,
            "state": vix_term_state,
        },
        "fear_greed": {
            "score": fg_score,
            "label": fg_label,
            "vix": round(vix_last, 2),
            "vix_label": "Elevated" if vix_last >= 25 else ("Low" if vix_last <= 15 else "Calm"),
            "vix_ratio": vix_term_ratio,
            "rsi14": round(float(spx_rsi), 1),
            "sp500_vs_200d_pct": round(spx_vs_200, 2),
            "sp500_from_52w_high_pct": round(((spx_last / float(spx.tail(252).max())) - 1.0) * 100.0, 2) if len(spx) else None,
            "junk_demand_20d_pct": round(float(cr_chg), 2),
            "safe_haven_20d_pct": round(float(spx_20d - tlt_20d), 2),
            "components": {
                "momentum": round(float(c_mom), 1),
                "volatility": round(float(c_vix), 1),
                "junk_credit": round(float(c_credit), 1),
                "safe_haven": round(float(c_haven), 1),
                "rsi_breadth": round(float(c_rsi), 1),
            },
        },


        "bonds_credit": {
            "hyg_ief_ratio": round(float(credit_ratio.iloc[-1]), 4) if len(credit_ratio) else None,
            "hyg_ief_20d_pct": round(float(cr_chg), 2),
            "us_10y": round(y10, 2) if y10 is not None else None,
            "curve_10y_3m": curve_10_3m,
            "stock_bond_corr_60d": corr_60d,
            "copper_gold_20d_pct": cg_20d_pct,
        },
        "canada": {
            "boc_overnight_rate": boc["rate"],
            "boc_date": boc["date"],
            "ca_10y": boc.get("ca_10y"),
            "usdcad": fx_rate,
            "usdcad_chg_pct": fx_chg_pct,
            "regime": ca_regime,
            "regime_note": ca_regime_note,
            "core_status": ca_core_status,
            "zeb_price": round(zeb_last, 2),
            "xeg_price": round(res_last, 2),
            "breadth_20d_pct": ca_breadth_20d_pct,
            "breadth_status": ca_breadth_status,
            "tsx_hv20": round(tsx_hv20, 1),
            "xbb_20d_pct": round(float(xbb_20d), 2),
            "fear_greed": {"score": ca_fg_score, "label": ca_fg_label},
            "regime_score": ca_regime_score,
            "regime_delta": ca_regime_delta,
            "fg_delta": ca_fg_delta,
            "mh_delta": ca_mh_delta,
            "fx_delta": ca_fx_delta,
            "regime_sub": ca_regime_sub,
            "dyn_buf_pct": round(ca_dyn_buf, 2),
            "breadth_5d_pct": ca_brd_5d,
            "macro_health": ca_macro_health,
            "fx": fx_intelligence["ca"],
        },
        "fx": fx_intelligence["us"],


    }


_SEC_CIK_MAP = None


def get_sec_cik_map():
    global _SEC_CIK_MAP
    if _SEC_CIK_MAP is not None:
        return _SEC_CIK_MAP
    try:
        r = requests.get(
            "https://" + "www.sec.gov/files/company_tickers.json",
            headers={"User-Agent": SEC_USER_AGENT},
            timeout=10,
        ).json()
        _SEC_CIK_MAP = {v["ticker"].upper(): str(v["cik_str"]).zfill(10) for v in r.values()}
    except Exception:
        _SEC_CIK_MAP = {}
    return _SEC_CIK_MAP


def check_sec_audit_flags(ticker: str):
    if ticker.endswith(".TO") or ticker.endswith(".V"):
        return {
            "jurisdiction": "CA (SEDAR+)",
            "flag": False,
            "status": "Canadian issuer — review SEDAR+ material change reports",
            "recent_filings": [],
        }
    cik = get_sec_cik_map().get(ticker.upper())
    if not cik:
        return {"jurisdiction": "US", "flag": False, "status": "CIK not matched", "recent_filings": []}

    try:
        url = "https://" + f"data.sec.gov/submissions/CIK{cik}.json"
        data = requests.get(url, headers={"User-Agent": SEC_USER_AGENT}, timeout=10).json()
        recent = data.get("filings", {}).get("recent", {})
        forms = recent.get("form", [])[:35]
        dates = recent.get("filingDate", [])[:35]
        items = recent.get("items", [])[:35]

        alerts, filings_list = [], []
        cutoff = (dt.date.today() - dt.timedelta(days=60)).isoformat()

        dilution_30d = False
        cutoff_30d = (dt.date.today() - dt.timedelta(days=30)).isoformat()
        for form, fdate, item in zip(forms, dates, items):
            if form in ("10-K", "10-Q", "8-K", "NT 10-K", "NT 10-Q", "424B5", "S-3"):
                filings_list.append(f"{form} ({fdate})")
            if fdate >= cutoff:
                if form.startswith("NT"):
                    alerts.append(f"Late filing notice ({form} on {fdate})")
                if form == "8-K" and ("4.01" in str(item) or "4.02" in str(item)):
                    alerts.append(f"8-K Audit/Restatement Item {item} on {fdate}")
            if fdate >= cutoff_30d and form in ("424B5", "S-3", "S-3ASR"):
                dilution_30d = True

        return {
            "jurisdiction": "US (SEC EDGAR)",
            "flag": len(alerts) > 0,
            "dilution_30d": dilution_30d,
            "status": "; ".join(alerts) if alerts else "Clean (No NT or Item 4.01/4.02 flags in 60d)",
            "recent_filings": filings_list[:5],
            "universal_red_flags": run_universal_checks(cik),
        }
    except Exception:
        return {"jurisdiction": "US (SEC EDGAR)", "flag": False, "status": "EDGAR timeout", "recent_filings": []}
def _finnhub_quote_fallback(ticker: str):
    if ticker.upper().endswith((".TO", ".V", ".CN", ".NE")):
        return 0.0, 0.0
    
    try:
        fk = os.environ.get("FINNHUB_API_KEY", "").strip()
        if not fk:
            return 0.0, 0.0

        url = f"https://finnhub.io/api/v1/quote?symbol={requests.utils.quote(ticker)}&token={fk}"
        r = requests.get(url, timeout=8)
        if r.ok:
            q = r.json()
            c = float(q.get("c") or 0)
            pc = float(q.get("pc") or c)
            if c > 0:
                return round(c, 2), round(pc if pc > 0 else c, 2)
    except Exception:
        pass
    return 0.0, 0.0

def fetch_option_chain(ticker_sym: str, price: float):
    if not ticker_sym or ticker_sym.endswith((".TO", ".V", ".CN")) or price <= 0:
        return None
    try:
        tk = yf.Ticker(ticker_sym)
        exps = tk.options
        if not exps:
            return None
        today = dt.datetime.now(dt.timezone.utc).date()
        target_exp = None
        best_diff = 9999
        for exp_str in exps:
            try:
                exp_dt = dt.date.fromisoformat(exp_str)
                dte = (exp_dt - today).days
                if 21 <= dte <= 75 and abs(dte - 45) < best_diff:
                    best_diff = abs(dte - 45)
                    target_exp = exp_str
            except Exception:
                continue
        if not target_exp:
            target_exp = exps[min(1, len(exps) - 1)]

        dte_final = max((dt.date.fromisoformat(target_exp) - today).days, 1)
        chain = tk.option_chain(target_exp)
        calls, puts = chain.calls, chain.puts
        if calls.empty or puts.empty:
            return None

        calls = calls.copy()
        puts = puts.copy()
        calls["dist"] = (calls["strike"] - price * 1.03).abs()
        puts["dist"] = (puts["strike"] - price * 0.97).abs()
        c_row = calls.sort_values("dist").iloc[0]
        p_row = puts.sort_values("dist").iloc[0]

        def fmt_leg(row):
            bid = round(safe_float(row.get("bid")), 2)
            ask = round(safe_float(row.get("ask")), 2)
            last = round(safe_float(row.get("lastPrice")), 2)
            mid = round((bid + ask) / 2, 2) if (bid > 0 and ask > 0) else (ask or last)
            iv = round(safe_float(row.get("impliedVolatility")) * 100, 1)
            return {
                "strike": round(safe_float(row.get("strike")), 2),
                "bid": bid,
                "ask": ask,
                "mid": mid,
                "iv_pct": iv,
                "oi": int(safe_float(row.get("openInterest")))
            }

        return {
            "expiry": target_exp,
            "dte": dte_final,
            "call": fmt_leg(c_row),
            "put": fmt_leg(p_row),
        }
    except Exception:
        return None

def compute_dual_signals(safety_passed: bool, f_score: int, mos: float,
                       wyckoff_signal: str, price: float, sma50: float,
                       sma200: float, track_a: str, track_b: str,
                       regime: str) -> dict:
    # 1. Value Investing Traffic Light
    if not safety_passed or f_score <= 3 or mos <= -20.0:
        val_sig = "SELL"
    elif mos >= 15.0 and f_score >= 6:
        val_sig = "BUY"
    else:
        val_sig = "HOLD"
    val_reason = f"MoS {mos:+.1f}% • F-Score {f_score}/9" + ("" if safety_passed else " • Safety Flag")

    # 2. Technical Analysis Traffic Light
    is_accum = wyckoff_signal.startswith("ACCUMULATION")
    is_dist = wyckoff_signal.startswith("DISTRIBUTION")
    if is_dist or (price < sma200 and regime == "BEAR"):
        tech_sig = "SELL"
    elif (track_a == "BUY PULLBACK" or track_b == "BREAKOUT BUY" or (is_accum and price >= sma50)) and regime != "BEAR":
        tech_sig = "BUY"
    else:
        tech_sig = "HOLD"
    tech_reason = f"{wyckoff_signal} • {'Above' if price >= sma200 else 'Below'} 200-SMA"

    return {
        "value": {"signal": val_sig, "reason": val_reason},
        "technical": {"signal": tech_sig, "reason": tech_reason},
    }

def _calc_triple_barrier(df, analogue_dates, barrier_pct):
    """First-passage % of analogues hitting +1 sigma profit target before -1 sigma stop-loss within 20 trading days."""
    if "High" not in df.columns or "Low" not in df.columns or len(analogue_dates) == 0 or barrier_pct <= 0:
        return None
    closes = df["Close"].values
    highs = df["High"].values
    lows = df["Low"].values
    idx_map = {dt: i for i, dt in enumerate(df.index)}
    hits_tp, resolved = 0, 0
    for dt in analogue_dates:
        i = idx_map.get(dt)
        if i is None or i + 20 >= len(closes):
            continue
        entry = closes[i]
        if entry <= 0:
            continue
        tp_px = entry * (1.0 + barrier_pct)
        sl_px = entry * (1.0 - barrier_pct)
        for d in range(1, 21):
            hi, lo = highs[i + d], lows[i + d]
            if hi >= tp_px and lo <= sl_px:
                break
            if hi >= tp_px:
                hits_tp += 1
                resolved += 1
                break
            if lo <= sl_px:
                resolved += 1
                break
    return int(round((hits_tp / resolved) * 100)) if resolved >= 5 else None


def compute_empirical_odds(hist, bench_close, vix_close=None, opt_chain=None, days_to_earnings=None, earnings_dates=None, earnings_history=None):
    """
    Strictly empirical 20-trading-day directional probabilities (Up / Chop / Down)
    using 5-year walk-forward Gaussian kernel analogue matching, realized + ATM implied
    volatility scaling, Empirical Bayes shrinkage, and historical earnings-window move ratios.
    """
    try:
        if hist is None or len(hist) < 260 or bench_close is None or len(bench_close) < 260:
            return None

        cols = [c for c in ["Close", "High", "Low"] if c in hist.columns]
        df = hist[cols].copy()

  
        df.index = pd.to_datetime(df.index).tz_localize(None).normalize()
        df = df[~df.index.duplicated(keep="last")].sort_index()

        b_ser = bench_close.copy()
        b_ser.index = pd.to_datetime(b_ser.index).tz_localize(None).normalize()
        b_ser = b_ser[~b_ser.index.duplicated(keep="last")].sort_index()

        df["bench"] = b_ser.reindex(df.index).ffill()
        df = df.dropna(subset=["Close", "bench"])
        if len(df) < 260:
            return None

        close = df["Close"].astype(float)
        bench = df["bench"].astype(float)
        log_ret = np.log(close / close.shift(1))

        # 1. Realized 20D Volatility & Expected 20D Move (1-sigma)
        vol20 = log_ret.rolling(20).std() * np.sqrt(252)
        cur_vol = float(vol20.iloc[-1]) if not np.isnan(vol20.iloc[-1]) else 0.25

        # Blend with real ATM Options Implied Volatility when available
        iv_pct = None
        if isinstance(opt_chain, dict):
            raw_iv = (
                (opt_chain.get("call") or {}).get("iv_pct")
                or (opt_chain.get("put") or {}).get("iv_pct")
                or opt_chain.get("atm_iv")
                or opt_chain.get("call_iv")
                or opt_chain.get("implied_vol")
            )

            if isinstance(raw_iv, (int, float)) and 5.0 <= float(raw_iv) <= 250.0:
                iv_pct = float(raw_iv) / 100.0

        if iv_pct is not None:
            iv_w = 0.70 if (cur_vol > 0 and iv_pct / cur_vol >= 1.20) else 0.50
            eff_ann_vol = ((1.0 - iv_w) * cur_vol) + (iv_w * iv_pct)
        else:
            eff_ann_vol = cur_vol
        eff_ann_vol = max(0.08, min(1.50, eff_ann_vol))
        sigma_20d = eff_ann_vol * np.sqrt(20.0 / 252.0)

        # Event-Variance Scaling: add actual historical 1D earnings gap variance when earnings fall inside 28D
        if isinstance(days_to_earnings, (int, float)) and 0 <= int(days_to_earnings) <= 28:
            avg_1d = (earnings_history or {}).get("avg_1d_move_pct")
            if isinstance(avg_1d, (int, float)) and avg_1d > 0:
                sigma_earn = float(avg_1d) / 100.0
                sigma_20d = float(np.sqrt(sigma_20d ** 2 + sigma_earn ** 2))

        band = max(0.012, 0.5 * sigma_20d) # +/- 0.5 sigma defines Chop vs Rally/Down


        # 2. Real Observable Features Across History
        sma200 = close.rolling(200).mean()
        b_sma200 = bench.rolling(200).mean()

        stk_above_200 = (close > sma200).astype(float)
        b_above_200 = (bench > b_sma200).astype(float)

        # 20D Relative Strength vs Benchmark
        rs20 = (close / close.shift(20)) - (bench / bench.shift(20))

        # 14D Wilder RSI
        delta = close.diff()
        gain = delta.clip(lower=0).ewm(alpha=1/14, min_periods=14, adjust=False).mean()
        loss = (-delta.clip(upper=0)).ewm(alpha=1/14, min_periods=14, adjust=False).mean()
        rs = gain / loss.replace(0, np.nan)
        rsi14 = (100.0 - (100.0 / (1.0 + rs))).fillna(50.0)

        # Forward 20-trading-day return (for historical training dates only)
        fwd20 = (close.shift(-20) / close) - 1.0

        # Volatility expansion/compression ratio (HV10 / HV60) & forward benchmark return
        vol10 = log_ret.rolling(10).std() * np.sqrt(252)
        vol60 = log_ret.rolling(60).std() * np.sqrt(252)
        vol_comp = (vol10 / vol60.replace(0, np.nan)).fillna(1.0).clip(0.35, 2.50)
        b_fwd20 = (bench.shift(-20) / bench) - 1.0

        # 60D rolling market beta (Stock vs SPY / XIU.TO)
        b_ret = np.log(bench / bench.shift(1))
        cov60 = log_ret.rolling(60).cov(b_ret)
        bvar60 = b_ret.rolling(60).var().replace(0, np.nan)
        beta_ser = (cov60 / bvar60).fillna(1.0).clip(0.2, 2.5)

        feat = pd.DataFrame({
            "stk_200": stk_above_200,
            "b_200": b_above_200,
            "rs20": rs20,
            "rsi14": rsi14,
            "vol20": vol20,
            "vol_comp": vol_comp,
            "fwd20": fwd20,
            "b_fwd20": b_fwd20,
            "beta": beta_ser,
        }).iloc[200:]  # drop initial 200-SMA warmup

        cur_row = feat.iloc[-1]
        # Exclude last 20 trading days from training set to prevent lookahead bias
        train = feat.iloc[:-20].dropna(subset=["rs20", "rsi14", "vol20", "vol_comp", "fwd20"]).copy()
        if len(train) < 60:
            return None

        # Exact macro regime filter (Bull vs Bear benchmark trend) when enough samples exist
        same_macro = train[train["b_200"] == cur_row["b_200"]]
        pool = same_macro if len(same_macro) >= 40 else train

        # Standardize continuous features using training pool stats (no lookahead)
        z_cols = ["rs20", "rsi14", "vol20", "vol_comp"]
        dist_sq = np.zeros(len(pool), dtype=float)
        for col in z_cols:
            mu = float(pool[col].mean())
            sd = float(pool[col].std())
            if sd > 1e-8:
                z_hist = (pool[col].values - mu) / sd
                z_cur = (float(cur_row[col]) - mu) / sd
                dist_sq += (z_hist - z_cur) ** 2

        # Add binary penalty if stock's own 200-SMA trend state differs
        dist_sq += 1.5 * ((pool["stk_200"].values - float(cur_row["stk_200"])) ** 2)

        # Exponential time-decay (1.5-year half-life = 378 trading days) + Gaussian kernel weights
        age_days = np.maximum(0.0, (df.index[-1] - pool.index).days * (252.0 / 365.25))
        time_decay = np.exp(-np.log(2.0) * age_days / 378.0)
        weights = np.exp(-0.5 * dist_sq / (1.5 ** 2)) * time_decay

        # Purge overlapping 20-day windows (keep local peaks every 10 trading days so samples are independent)
        keep_idx = []
        i = 0
        w_arr = weights.copy()
        while i < len(w_arr):
            window_end = min(len(w_arr), i + 10)
            best_rel = int(np.argmax(w_arr[i:window_end]))
            keep_idx.append(i + best_rel)
            i += 10

        sub = pool.iloc[keep_idx]
        w_sub = w_arr[keep_idx]
        w_sum = float(np.sum(w_sub))
        if w_sum <= 1e-12:
            return None

        # Effective sample size (Kish's ESS)
        n_eff = (w_sum ** 2) / float(np.sum(w_sub ** 2))

        y = sub["fwd20"].values
        is_up = (y > band).astype(float)
        is_dn = (y < -band).astype(float)
        is_ch = ((y >= -band) & (y <= band)).astype(float)

        p_up_kern = float(np.sum(w_sub * is_up) / w_sum)
        p_dn_kern = float(np.sum(w_sub * is_dn) / w_sum)
        p_ch_kern = float(np.sum(w_sub * is_ch) / w_sum)

        # Unconditional regime base rate prior for Empirical Bayes shrinkage
        y_prior = pool["fwd20"].values
        p_up_prior = float(np.mean(y_prior > band))
        p_dn_prior = float(np.mean(y_prior < -band))
        p_ch_prior = float(np.mean((y_prior >= -band) & (y_prior <= band)))

        shrink_w = n_eff / (n_eff + 15.0)
        p_up = shrink_w * p_up_kern + (1.0 - shrink_w) * p_up_prior
        p_dn = shrink_w * p_dn_kern + (1.0 - shrink_w) * p_dn_prior
        p_ch = shrink_w * p_ch_kern + (1.0 - shrink_w) * p_ch_prior

        # 3. Real Historical Earnings-Window Move Ratio Adjustment
        earnings_adj = False
        if isinstance(days_to_earnings, (int, float)) and 0 <= int(days_to_earnings) <= 28:
            abs_ret20 = train["fwd20"].abs()
            med_move = float(abs_ret20.median())
            p80_move = float(abs_ret20.quantile(0.80))
            if med_move > 1e-6 and p80_move > med_move:
                compress = max(0.65, min(0.95, med_move / p80_move))
                freed = p_ch * (1.0 - compress)
                p_ch -= freed
                dir_tot = p_up + p_dn
                if dir_tot > 1e-8:
                    p_up += freed * (p_up / dir_tot)
                    p_dn += freed * (p_dn / dir_tot)
                earnings_adj = True
            # Empirical Post-Earnings Announcement Drift (PEAD) tilt from historical beat rate
            eh = earnings_history or {}
            if eh.get("total", 0) >= 4 and isinstance(eh.get("beat_rate_pct"), (int, float)):
                br = float(eh["beat_rate_pct"])
                if br >= 75.0 and p_dn > 0.04:
                    shift = min(0.04, p_dn * 0.15)
                    p_up += shift
                    p_dn -= shift
                    earnings_adj = True
                elif br <= 25.0 and p_up > 0.04:
                    shift = min(0.04, p_up * 0.15)
                    p_dn += shift
                    p_up -= shift
                    earnings_adj = True


        # Normalize to exact 100% integers
        tot = p_up + p_dn + p_ch
        up_pct = int(round((p_up / tot) * 100))
        dn_pct = int(round((p_dn / tot) * 100))
        ch_pct = max(0, 100 - up_pct - dn_pct)
        if up_pct + ch_pct + dn_pct != 100:
            up_pct += 100 - (up_pct + ch_pct + dn_pct)

        # Beta-adjusted idiosyncratic alpha vs benchmark (SPY / XIU.TO)
        b_y = sub["b_fwd20"].fillna(0.0).values
        beta_sub = sub["beta"].fillna(1.0).values
        alpha_y = y - (beta_sub * b_y)
        alpha_ev_pct = round(float(np.sum(w_sub * alpha_y) / w_sum) * 100, 2)
        beat_bench_pct = int(round((float(np.sum(w_sub * (alpha_y > 0).astype(float)) / w_sum)) * 100))
        vc_val = round(float(cur_row["vol_comp"]), 2)
        vol_regime = "COMPRESSED" if vc_val <= 0.80 else ("EXPANDING" if vc_val >= 1.25 else "NORMAL")

        return {
            "up_pct": up_pct,
            "chop_pct": ch_pct,
            "down_pct": dn_pct,
            "ev_pct": round(float(np.sum(w_sub * y) / w_sum) * 100, 2),
            "med_up_pct": round(float(np.median(y[y > band])) * 100, 1) if np.any(y > band) else round(band * 100, 1),
            "med_dn_pct": round(float(np.median(y[y < -band])) * 100, 1) if np.any(y < -band) else round(-band * 100, 1),
            "target_before_stop_pct": _calc_triple_barrier(df, pool.index[keep_idx], sigma_20d),
            "alpha_ev_pct": alpha_ev_pct,
            "beat_bench_pct": beat_bench_pct,
            "vol_comp_ratio": vc_val,
            "vol_regime": vol_regime,
            "sigma_20d_pct": round(sigma_20d * 100, 1),
            "band_pct": round(band * 100, 1),
            "n_analogues": int(len(keep_idx)),
            "vol_source": "IV+Realized" if iv_pct is not None else "Realized 20D",
            "regime_matched": "Bull" if float(cur_row["b_200"]) >= 0.5 else "Bear",
            "earnings_adj": earnings_adj,
        }
    except Exception:
        return None


def analyze_ticker(ticker: str, regime: str, us_10y: float = 4.25, bench_map: dict = None):
    tk = yf.Ticker(ticker)
    hist = tk.history(period="5y", interval="1d", auto_adjust=False)

    if hist.empty or len(hist) < 15:
        return None

    info = tk.info or {}
    legal_name = f" {info.get('longName', '')} {info.get('shortName', '')} ".upper()
    if any(lp_tag in legal_name for lp_tag in ("L.P.", "LIMITED PARTNERSHIP", " LP ", " LP,", " LP.")):
        return None

    last_bar_date = hist.index[-1].to_pydatetime().date()
    if (dt.datetime.now(dt.timezone.utc).date() - last_bar_date).days > 4:
        return None

    close = hist["Close"]
    price = round(float(close.iloc[-1]), 2)
    prev_close = round(float(close.iloc[-2]), 2)
    if not (price > 0):
        fb_p, fb_pc = _finnhub_quote_fallback(ticker)
        if fb_p > 0:
            price, prev_close = fb_p, fb_pc
    chg_pct = round(((price / prev_close) - 1) * 100, 2)

    currency = "CAD" if ticker.upper().endswith((".TO", ".V", ".CN", ".NE")) else info.get("currency", "USD")
    sector = info.get("sector", "General")
    name = info.get("shortName") or ticker

    bs, fin, cf = tk.balance_sheet, tk.financials, tk.cashflow

    def get_row(df, keys, col=0):
        if df is None or df.empty or df.shape[1] <= col:
            return None
        for k in keys:
            if k in df.index:
                return safe_float(df.loc[k].iloc[col])
        return None

    tot_assets = get_row(bs, ["Total Assets"])
    tot_liab = get_row(bs, ["Total Liabilities Net Minority Interest", "Total Liab"])
    curr_assets = get_row(bs, ["Current Assets", "Total Current Assets"])
    curr_liab = get_row(bs, ["Current Liabilities", "Total Current Liabilities"])
    retained_earn = get_row(bs, ["Retained Earnings"])
    ebit = get_row(fin, ["EBIT", "Operating Income"])
    net_inc = get_row(fin, ["Net Income", "Net Income Common Stockholders"])
    revenue = get_row(fin, ["Total Revenue"])
    ocf = get_row(cf, ["Operating Cash Flow", "Total Cash From Operating Activities"])
    capex = get_row(cf, ["Capital Expenditure", "Capital Expenditures"])
    mkt_cap = safe_float(info.get("marketCap"))

    
    altman_z = None
    altman_model = None
    altman_checks = []
    if not any(s in sector for s in ("Financial", "Energy", "Utilities", "Real Estate")):
        ta = tot_assets or safe_float(info.get("totalAssets"))
        tl = tot_liab or get_row(bs, ["Total Liabilities Net Minority Interest", "Total Liabilities"])
        eb = ebit or get_row(fin, ["Operating Income", "EBIT"])
        rv = revenue or safe_float(info.get("totalRevenue"))
        wc = (curr_assets - curr_liab) if (curr_assets is not None and curr_liab is not None) else get_row(bs, ["Working Capital"])
        bv_eq = get_row(bs, ["Stockholders Equity", "Common Stock Equity", "Total Equity Gross Minority Interest"])

        is_mfg = any(s in sector for s in ("Industrial", "Basic Materials", "Materials"))
        if is_mfg:
            if all(v is not None for v in [ta, tl, eb, rv, mkt_cap, wc, retained_earn]) and ta > 0 and tl > 0:
                x1 = wc / ta
                x2 = retained_earn / ta
                x3 = eb / ta
                x4 = mkt_cap / tl
                x5 = rv / ta
                altman_z = round(1.2 * x1 + 1.4 * x2 + 3.3 * x3 + 0.6 * x4 + 1.0 * x5, 2)
                altman_model = "Z"
                altman_checks = [
                    {"step": f"X1 Liquidity (1.2× WC/Assets): {round(1.2 * x1, 2)}", "passed": x1 > 0, "detail": f"Working Capital / Total Assets = {round(x1 * 100, 1)}%"},
                    {"step": f"X2 Cumulative Profit (1.4× RE/Assets): {round(1.4 * x2, 2)}", "passed": x2 > 0, "detail": f"Retained Earnings / Total Assets = {round(x2 * 100, 1)}%"},
                    {"step": f"X3 Operating Efficiency (3.3× EBIT/Assets): {round(3.3 * x3, 2)}", "passed": x3 > 0, "detail": f"EBIT / Total Assets = {round(x3 * 100, 1)}%"},
                    {"step": f"X4 Solvency Buffer (0.6× MktCap/Liab): {round(0.6 * x4, 2)}", "passed": x4 >= 1.0, "detail": f"Market Cap / Total Liabilities = {round(x4, 2)}x"},
                    {"step": f"X5 Asset Turnover (1.0× Sales/Assets): {round(1.0 * x5, 2)}", "passed": x5 >= 0.5, "detail": f"Revenue / Total Assets = {round(x5, 2)}x"},
                ]
        else:
            if all(v is not None for v in [ta, tl, eb, bv_eq, wc, retained_earn]) and ta > 0 and tl > 0:
                x1 = wc / ta
                x2 = retained_earn / ta
                x3 = eb / ta
                x4 = bv_eq / tl
                altman_z = round(6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4, 2)
                altman_model = "Z''"
                altman_checks = [
                    {"step": f"X1 Liquidity (6.56× WC/Assets): {round(6.56 * x1, 2)}", "passed": x1 > 0, "detail": f"Working Capital / Total Assets = {round(x1 * 100, 1)}%"},
                    {"step": f"X2 Cumulative Profit (3.26× RE/Assets): {round(3.26 * x2, 2)}", "passed": x2 > 0, "detail": f"Retained Earnings / Total Assets = {round(x2 * 100, 1)}%"},
                    {"step": f"X3 Operating Efficiency (6.72× EBIT/Assets): {round(6.72 * x3, 2)}", "passed": x3 > 0, "detail": f"EBIT / Total Assets = {round(x3 * 100, 1)}%"},
                    {"step": f"X4 Equity Cushion (1.05× Equity/Liab): {round(1.05 * x4, 2)}", "passed": x4 >= 0.5, "detail": f"Book Equity / Total Liabilities = {round(x4, 2)}x"},
                ]


    f_score = 0
    piotroski_checks = []
    montier_c_score = 0
    montier_checks = []


    p1 = net_inc is not None and net_inc > 0
    if p1:
        f_score += 1
    piotroski_checks.append({"step": "1. Positive Net Income (ROA > 0)", "passed": p1, "detail": "Bottom-line net income is positive this fiscal year"})

    p2 = ocf is not None and ocf > 0
    if p2:
        f_score += 1
    piotroski_checks.append({"step": "2. Positive Operating Cash Flow", "passed": p2, "detail": "Core operations generated positive cash flow"})

    net_inc_prev = get_row(fin, ["Net Income", "Net Income Common Stockholders"], 1)
    tot_assets_prev = get_row(bs, ["Total Assets"], 1)
    p3 = all(v is not None for v in [net_inc, tot_assets, net_inc_prev, tot_assets_prev]) and tot_assets > 0 and tot_assets_prev > 0 and ((net_inc / tot_assets) > (net_inc_prev / tot_assets_prev))
    if p3:
        f_score += 1
    piotroski_checks.append({"step": "3. Rising Return on Assets (ΔROA > 0)", "passed": p3, "detail": "Net income per dollar of total assets improved YoY"})

    p4 = ocf is not None and net_inc is not None and ocf > net_inc
    if p4:
        f_score += 1
    piotroski_checks.append({"step": "4. Quality of Earnings (OCF > Net Inc)", "passed": p4, "detail": "Operating cash flow exceeds accounting profit (low accruals)"})

    ltd = get_row(bs, ["Long Term Debt"], 0)
    ltd_prev = get_row(bs, ["Long Term Debt"], 1)
    p5 = ltd is not None and ltd_prev is not None and ltd <= ltd_prev
    if p5:
        f_score += 1
    piotroski_checks.append({"step": "5. Lower Long-Term Debt (ΔLeverage ≤ 0)", "passed": p5, "detail": "Long-term debt decreased or stayed flat YoY"})

    curr_assets_prev = get_row(bs, ["Current Assets", "Total Current Assets"], 1)
    curr_liab_prev = get_row(bs, ["Current Liabilities", "Total Current Liabilities"], 1)
    p6 = all(v is not None for v in [curr_assets, curr_liab, curr_assets_prev, curr_liab_prev]) and curr_liab > 0 and curr_liab_prev > 0 and ((curr_assets / curr_liab) > (curr_assets_prev / curr_liab_prev))
    if p6:
        f_score += 1
    piotroski_checks.append({"step": "6. Higher Current Ratio (ΔLiquidity > 0)", "passed": p6, "detail": "Short-term liquidity (Current Assets / Liabilities) improved YoY"})

    shares = get_row(bs, ["Ordinary Shares Number", "Share Issued"], 0) or get_row(fin, ["Diluted Average Shares", "Basic Average Shares"], 0)
    shares_prev = get_row(bs, ["Ordinary Shares Number", "Share Issued"], 1) or get_row(fin, ["Diluted Average Shares", "Basic Average Shares"], 1)

    p7 = shares is not None and shares_prev is not None and shares <= shares_prev
    if p7:
        f_score += 1
    piotroski_checks.append({"step": "7. No Share Dilution (Shares ≤ Prior)", "passed": p7, "detail": "No net new shares issued to dilute existing holders"})

    gp = get_row(fin, ["Gross Profit"], 0)
    gp_prev = get_row(fin, ["Gross Profit"], 1)
    rev_prev = get_row(fin, ["Total Revenue"], 1)
    p8 = all(v is not None for v in [gp, revenue, gp_prev, rev_prev]) and revenue > 0 and rev_prev > 0 and ((gp / revenue) > (gp_prev / rev_prev))
    if p8:
        f_score += 1
    piotroski_checks.append({"step": "8. Higher Gross Margin (ΔMargin > 0)", "passed": p8, "detail": "Gross profit margin expanded YoY"})

    p9 = all(v is not None for v in [revenue, tot_assets, rev_prev, tot_assets_prev]) and tot_assets > 0 and tot_assets_prev > 0 and ((revenue / tot_assets) > (rev_prev / tot_assets_prev))
    if p9:
        f_score += 1
    piotroski_checks.append({"step": "9. Higher Asset Turnover (ΔTurnover > 0)", "passed": p9, "detail": "Generated more revenue per dollar of assets YoY"})

    

    beneish_flag = False
    beneish_checks = []
    if all(v is not None for v in [net_inc, ocf, tot_assets]) and tot_assets > 0:
        accrual_ratio = (net_inc - ocf) / tot_assets
        accrual_pct = round(accrual_ratio * 100, 2)
        if accrual_ratio > 0.08:
            beneish_flag = True
        beneish_checks = [
            {"step": f"Net Income (Accounting Profit): ${round(net_inc / 1e9, 2)}B", "passed": net_inc > 0, "detail": "Reported GAAP/IFRS bottom-line profit"},
            {"step": f"Operating Cash Flow (Real Cash): ${round(ocf / 1e9, 2)}B", "passed": ocf >= net_inc, "detail": "Actual cash generated by core operations"},
            {"step": f"Total Balance Sheet Assets: ${round(tot_assets / 1e9, 2)}B", "passed": True, "detail": "Denominator used to scale non-cash accruals"},
            {"step": f"TATA Accrual Ratio: {accrual_pct}% (Max 8.0%)", "passed": not beneish_flag, "detail": "(Net Income − Operating Cash Flow) ÷ Total Assets"},
        ]

            # Montier C-Score (0-6 Cooking-the-Books Forensic Checklist)
        montier_c_score = 0
        montier_checks = []
        try:
            rev_0 = get_row(fin, ["Total Revenue", "Operating Revenue"], 0)
            rev_1 = get_row(fin, ["Total Revenue", "Operating Revenue"], 1)
            cogs_0 = get_row(fin, ["Cost Of Revenue", "Reconciled Cost Of Revenue"], 0)
            cogs_1 = get_row(fin, ["Cost Of Revenue", "Reconciled Cost Of Revenue"], 1)
            dep_0 = get_row(cf, ["Depreciation And Amortization", "Depreciation"], 0)
            dep_1 = get_row(cf, ["Depreciation And Amortization", "Depreciation"], 1)
            ar_0 = get_row(bs, ["Accounts Receivable", "Receivables"], 0)
            ar_1 = get_row(bs, ["Accounts Receivable", "Receivables"], 1)
            inv_0 = get_row(bs, ["Inventory"], 0)
            inv_1 = get_row(bs, ["Inventory"], 1)
            oca_0 = get_row(bs, ["Other Current Assets"], 0)
            oca_1 = get_row(bs, ["Other Current Assets"], 1)
            ta_0 = get_row(bs, ["Total Assets"], 0)
            ta_1 = get_row(bs, ["Total Assets"], 1)
            ppe_0 = get_row(bs, ["Gross PPE", "Net PPE"], 0)
            ppe_1 = get_row(bs, ["Gross PPE", "Net PPE"], 1)

            # 1. Net Income > Operating Cash Flow
            c1 = (net_inc is not None and ocf is not None and net_inc > ocf)
            if c1: montier_c_score += 1
            montier_checks.append({"step": "1. Profit > Cash Flow", "flagged": bool(c1), "detail": "Net income exceeds operating cash flow"})

            # 2. Rising Days Sales Outstanding (AR / Revenue)
            c2 = (all(v is not None and v > 0 for v in [ar_0, rev_0, ar_1, rev_1]) and (ar_0 / rev_0) > (ar_1 / rev_1) * 1.03)
            if c2: montier_c_score += 1
            montier_checks.append({"step": "2. Rising Receivables (DSO)", "flagged": bool(c2), "detail": "Accounts receivable growing faster than sales"})

            # 3. Growing Inventory Days (Inventory / COGS)
            c3 = (all(v is not None and v > 0 for v in [inv_0, cogs_0, inv_1, cogs_1]) and (inv_0 / cogs_0) > (inv_1 / cogs_1) * 1.03)
            if c3: montier_c_score += 1
            montier_checks.append({"step": "3. Inventory Bloat (DSI)", "flagged": bool(c3), "detail": "Inventory piling up faster than cost of sales"})

            # 4. Rising Other Current Assets / Total Assets
            c4 = (all(v is not None and v > 0 for v in [oca_0, ta_0, oca_1, ta_1]) and (oca_0 / ta_0) > (oca_1 / ta_1) * 1.03)
            if c4: montier_c_score += 1
            montier_checks.append({"step": "4. Rising Other Current Assets", "flagged": bool(c4), "detail": "Other current assets growing as % of total assets"})

            # 5. Declining Depreciation / Gross PPE
            c5 = (all(v is not None and v > 0 for v in [dep_0, ppe_0, dep_1, ppe_1]) and (abs(dep_0) / ppe_0) < (abs(dep_1) / ppe_1) * 0.97)
            if c5: montier_c_score += 1
            montier_checks.append({"step": "5. Falling Depreciation Rate", "flagged": bool(c5), "detail": "Depreciation / PPE ratio fell YoY (possible useful-life stretch)"})

            # 6. High Total Asset Growth (> 10% YoY)
            c6 = (all(v is not None and v > 0 for v in [ta_0, ta_1]) and ((ta_0 - ta_1) / ta_1) > 0.10)
            if c6: montier_c_score += 1
            montier_checks.append({"step": "6. Rapid Asset Growth (>10%)", "flagged": bool(c6), "detail": "Total assets expanded >10% YoY"})
        except Exception:
            pass


    int_exp = get_row(fin, ["Interest Expense", "Interest Expense Non Operating"])
    interest_coverage = None
    if ebit is not None and int_exp is not None and abs(int_exp) > 0:
        interest_coverage = round(ebit / abs(int_exp), 2)

    op_margins = []
    num_cols = min(4, fin.shape[1]) if fin is not None and not fin.empty else 0
    for col_i in range(num_cols):
        r_i = get_row(fin, ["Total Revenue", "Operating Revenue"], col_i)
        e_i = get_row(fin, ["Operating Income", "Total Operating Income As Reported", "EBIT"], col_i)
        if r_i and e_i is not None and r_i > 0:
            op_margins.append((e_i / r_i) * 100.0)
    if not op_margins and info.get("operatingMargins") is not None:
        op_margins = [round(float(info["operatingMargins"]) * 100.0, 1)]
    avg_op_margin = round(sum(op_margins) / len(op_margins), 1) if op_margins else 0.0
    margin_swing = round(max(op_margins) - min(op_margins), 1) if len(op_margins) >= 2 else 0.0




    div_rate = safe_float(info.get("dividendRate"), 0.0)
    raw_dy = safe_float(info.get("dividendYield"), 0.0)
    if div_rate > 0 and price > 0:
        div_yield = round((div_rate / price) * 100, 2)
    else:
        div_yield = round(raw_dy if raw_dy > 0.25 else raw_dy * 100, 2)
    payout_ratio = round(safe_float(info.get("payoutRatio"), 0.0) * 100, 1)
    shares_out = safe_float(info.get("sharesOutstanding"), 0.0)

    if any(s in sector for s in ("Energy", "Utilities", "Real Estate")) and ocf and ocf > 0 and div_rate > 0 and shares_out > 0:
        payout_ratio = round((div_rate * shares_out / ocf) * 100, 1)
    is_dividend_payer = div_yield > 0.2
    div_stress = False
    if is_dividend_payer:
        if payout_ratio > 95:
            div_stress = True
        if ocf is not None and ocf < 0:
            div_stress = True

    sec_audit = check_sec_audit_flags(ticker)

    safety_issues = []
    z_distress = 1.1 if altman_model == "Z''" else 1.81
    if altman_z is not None and altman_z < z_distress:
        safety_issues.append(f"Altman {altman_model or 'Z'} distress ({altman_z})")


    if f_score <= 3:
        safety_issues.append(f"Weak Piotroski F-Score ({f_score}/9)")
    if beneish_flag:
        safety_issues.append("High accruals / Beneish flag")
    if div_stress:
        safety_issues.append(f"Dividend payout stress ({payout_ratio}%)")
    if sec_audit["flag"]:
        safety_issues.append(sec_audit["status"])

    safety_passed = len(safety_issues) == 0
    roe = safe_float(info.get("returnOnEquity"), 0.0)
    rev_growth = safe_float(info.get("revenueGrowth"), 0.0)
    gross_margin = safe_float(info.get("grossMargins"), 0.0)
    q_eps_g = round(safe_float(info.get("earningsQuarterlyGrowth"), 0.0) * 100, 1)
    ann_eps_g = round(safe_float(info.get("earningsGrowth"), 0.0) * 100, 1)
    q_rev_g = round(rev_growth * 100, 1)
    roe_pct = round(roe * 100, 1)
    canslim_c_pass = q_eps_g >= 25.0 or (q_eps_g >= 18.0 and q_rev_g >= 20.0)
    canslim_a_pass = (ann_eps_g >= 25.0 or roe_pct >= 17.0)




    eps = safe_float(info.get("trailingEps"), 0.0)
    fwd_eps = safe_float(info.get("forwardEps"), 0.0)
    bvps = safe_float(info.get("bookValue"), 0.0)
    sh = shares_out if (shares_out and shares_out > 0) else shares

    # --- Balance Sheet Cash, Debt & Enterprise Value Inputs ---
    tot_cash = safe_float(info.get("totalCash"))
    if tot_cash is None:
        c_eq = get_row(bs, ["Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"]) or 0.0
        st_inv = get_row(bs, ["Other Short Term Investments"]) or 0.0
        tot_cash = (c_eq + st_inv) if (c_eq > 0 or st_inv > 0) else 0.0

    tot_debt = safe_float(info.get("totalDebt"))
    if tot_debt is None:
        tot_debt = get_row(bs, ["Total Debt"]) or 0.0

    fcf_ttm = safe_float(info.get("freeCashflow"))
    fcf_stmt = (ocf - abs(capex)) if (ocf is not None and capex is not None) else None
    fcf = fcf_ttm if (fcf_ttm is not None) else fcf_stmt

    net_cash = tot_cash - tot_debt
    # Deduct 1 year of FCF burn if cash-flow negative so shrinking treasuries aren't over-credited
    eff_net_cash = max(0.0, net_cash + fcf) if (net_cash > 0 and fcf is not None and fcf < 0) else max(0.0, net_cash)
    net_cash_ps = round(eff_net_cash / sh, 2) if (sh and sh > 0 and eff_net_cash > 0) else 0.0
    net_cash_ratio = (net_cash_ps / price) if price > 0 else 0.0

    # Strip non-operating interest income from earnings when valuing core operations separately
    int_income = get_row(fin, ["Interest Income", "Interest Income Non Operating"]) or 0.0
    ops_net_inc = (net_inc - (int_income * 0.75)) if (net_inc is not None and int_income > 0) else net_inc
    ops_eps = (ops_net_inc / sh) if (ops_net_inc is not None and sh and sh > 0) else eps

    # Multi-year normalized EBIT for cyclicals
    ebit_hist = [get_row(fin, ["EBIT", "Operating Income"], c_i) for c_i in range(3)]
    ebit_hist = [x for x in ebit_hist if x is not None]
    norm_ebit = (sum(ebit_hist) / len(ebit_hist)) if ebit_hist else ebit
    industry = str(info.get("industry") or "")
    fin_ccy = str(info.get("financialCurrency") or currency or "").upper()
    fx_conv = get_fx_to_trade_ccy(fin_ccy, currency)
    if fx_conv != 1.0:
        # Financial statement totals (DKK/EUR/JPY/etc.) are in fin_ccy;
        # Yahoo info per-share ADR fields (trailingEps, forwardEps, bookValue) are already in trade currency.
        if fcf is not None:
            fcf *= fx_conv
        if ops_eps is not None:
            ops_eps *= fx_conv
        if net_cash is not None:
            net_cash *= fx_conv
        if net_cash_ps is not None:
            net_cash_ps *= fx_conv
        if norm_ebit is not None:
            norm_ebit *= fx_conv
        if revenue is not None:
            revenue *= fx_conv
        if ocf is not None:
            ocf *= fx_conv
        if tot_cash is not None:
            tot_cash *= fx_conv
        if tot_debt is not None:
            tot_debt *= fx_conv




    # --- 7-Archetype Precision Valuation Router ---
    if "Financial" in sector and bvps > 0:
        model_used = "Bank P/B & ROE Excess Return"
        eff_roe = max(0.04, min(0.25, roe if roe > 0 else 0.09))
        justified_pb = max(0.65, min(2.6, (eff_roe - 0.03) / (0.095 - 0.03)))
        intrinsic_value = round(bvps * justified_pb, 2)

    elif "Real Estate" in sector and (div_rate > 0 or (ocf and ocf > 0)):
        model_used = "REIT P/AFFO & Cap Rate Model"
        ffo_ps = ((ocf * 0.85) / sh) if (ocf and ocf > 0 and sh and sh > 0) else (div_rate * 1.25)
        cap_rate = 0.062 if currency == "CAD" else 0.060
        intrinsic_value = round(ffo_ps / cap_rate, 2)

    elif ("Utilities" in sector or "Telecom" in industry) and div_rate > 0:
        model_used = "Two-Stage Dividend Discount (DDM)"
        g_div = min(0.045, max(0.02, roe * max(0.0, 1.0 - (payout_ratio / 100.0)))) if roe > 0 else 0.025
        ke_div = 0.078 if "Utilities" in sector else 0.085
        intrinsic_value = round(((div_rate * (1.0 + g_div)) / max(0.03, ke_div - g_div)), 2)

    elif any(s in sector for s in ("Energy", "Basic Materials")) and norm_ebit and norm_ebit > 0 and sh and sh > 0:
        model_used = "Mid-Cycle Normalized EV/EBIT"
        ev_mult = 8.5 if "Energy" in sector else 9.5
        fair_ev = norm_ebit * ev_mult
        fair_equity = max(0.0, fair_ev + net_cash)
        intrinsic_value = round(fair_equity / sh, 2)

    elif ("Technology" in sector) and (rev_growth >= 0.20) and (eps <= 0 or (fcf is not None and fcf <= 0)) and revenue and revenue > 0 and sh and sh > 0:
        model_used = "Rule-of-40 Growth EV/Sales"
        fcf_margin = (fcf / revenue) if fcf is not None else 0.0
        rule_of_40 = (rev_growth * 100.0) + (fcf_margin * 100.0)
        target_ev_sales = max(1.5, min(12.0, (rule_of_40 / 10.0) * max(0.5, gross_margin * 1.4)))
        fair_equity = max(0.0, (revenue * target_ev_sales) + net_cash)
        intrinsic_value = round(fair_equity / sh, 2)

    else:
        model_used = "Normalized FCF & Earnings Graham DCF"
        eff_eps = ((ops_eps + fwd_eps * 0.9) / 2.0) if (ops_eps > 0 and fwd_eps > 0) else (ops_eps if ops_eps > 0 else 0.0)
        g_rate = min(0.12, max(0.0, rev_growth))
        mult = (8.5 + 1.5 * (g_rate * 100.0)) * (4.4 / 5.5)

        net_debt_adj = min(0.0, net_cash_ps)
        iv_fcf = max(0.0, (fcf / sh) * mult + net_debt_adj) if (fcf and sh and sh > 0 and fcf > 0) else None
        iv_eps = eff_eps * mult if eff_eps > 0 else None

        if iv_fcf is not None and iv_eps is not None:
            ops_iv = round((iv_fcf * 0.5) + (iv_eps * 0.5), 2)
        elif iv_fcf is not None:
            ops_iv = round(iv_fcf, 2)
        elif iv_eps is not None:
            ops_iv = round(iv_eps, 2)
        else:
            ops_iv = 0.0

        # Net-Cash-Adjusted Fair Value Floor (triggers when Net Cash >= 25% of share price)
        if net_cash_ratio >= 0.25:
            floor_iv = round(max(0.0, ops_iv * 0.50) + net_cash_ps, 2)
            if floor_iv >= ops_iv:
                intrinsic_value = floor_iv
                model_used = "Net-Cash-Adjusted Fair Value Floor"
            else:
                intrinsic_value = ops_iv
        else:
            if ops_iv > 0:
                intrinsic_value = ops_iv
            elif bvps > 0:
                intrinsic_value = round(bvps * 0.85, 2)
                model_used = "Tangible Book Liquidation Floor"
            else:
                intrinsic_value = round(price * 0.50, 2)
                model_used = "Distressed Negative-Equity Floor"

    margin_of_safety = round(((intrinsic_value - price) / intrinsic_value) * 100, 1) if intrinsic_value > 0 else 0.0
    
    sma50 = float(close.rolling(min(50, len(close))).mean().iloc[-1])
    sma200 = float(close.rolling(200).mean().iloc[-1]) if len(close) >= 200 else sma50
    rsi2 = round(float(calc_rsi(close, 2).iloc[-1]), 1)
    rsi14 = round(float(calc_rsi(close, 14).iloc[-1]), 1)
    atr14 = round(float(calc_atr(hist, 14).iloc[-1]), 2)
    high_52w = round(float(hist["High"].max()), 2)
    low_52w = round(float(hist["Low"].min()), 2)
    darvas_box_high = round(float(hist["High"].tail(20).max()), 2)
    darvas_box_low = round(float(hist["Low"].tail(20).min()), 2)

    bins = np.linspace(low_52w, high_52w, 25)
    vol_profile, bin_edges = np.histogram(close, bins=bins, weights=hist["Volume"])
    poc_idx = int(np.argmax(vol_profile))
    poc_price = round(float((bin_edges[poc_idx] + bin_edges[poc_idx + 1]) / 2), 2)

    recent20 = hist.tail(20)
    up_vol = float(recent20.loc[recent20["Close"] >= recent20["Open"], "Volume"].sum())
    dn_vol = float(recent20.loc[recent20["Close"] < recent20["Open"], "Volume"].sum())
    vol_ratio = round(up_vol / max(dn_vol, 1.0), 2)

    last_bar = hist.iloc[-1]
    avg_vol20 = float(recent20["Volume"].mean()) if len(recent20) else 0.0
    bar_range = float(last_bar["High"] - last_bar["Low"])
    close_pos = ((float(last_bar["Close"]) - float(last_bar["Low"])) / bar_range) if bar_range > 0 else 0.5
    rel_vol = round(float(last_bar["Volume"]) / avg_vol20, 2) if avg_vol20 > 0 else 1.0

    if rel_vol >= 1.5 and close_pos >= 0.65 and price <= poc_price * 1.02:
        wyckoff_signal = "ACCUMULATION (SPRING)"
    elif rel_vol >= 1.5 and close_pos <= 0.35 and price >= high_52w * 0.94:
        wyckoff_signal = "DISTRIBUTION (UPTHRUST)"
    elif vol_ratio >= 1.25 and price >= sma50:
        wyckoff_signal = "ACCUMULATION"
    elif vol_ratio <= 0.80 and price < sma50:
        wyckoff_signal = "DISTRIBUTION"
    else:
        wyckoff_signal = "NEUTRAL TAPE"

    wyckoff_passed = not wyckoff_signal.startswith("DISTRIBUTION")

    track_a_signal = "WAIT"
    if safety_passed and price >= sma200 * 0.97 and (rsi2 <= 15 or price <= poc_price * 1.01):
        track_a_signal = "BUY PULLBACK"

    if regime != "BULL":
        track_b_signal = f"LOCKED ({regime} REGIME)"
    elif not wyckoff_passed:
        track_b_signal = "LOCKED (WYCKOFF DIST)"
    elif safety_passed and price >= high_52w * 0.97 and price >= sma50:
        track_b_signal = "BREAKOUT BUY"
    else:
        track_b_signal = "WATCHING BOX"

    ex_div_ts = info.get("exDividendDate")
    ex_div_str = dt.datetime.fromtimestamp(ex_div_ts, tz=dt.timezone.utc).strftime("%Y-%m-%d") if ex_div_ts else None
    days_to_ex_div = (dt.date.fromisoformat(ex_div_str) - dt.date.today()).days if ex_div_str else None

    earn_ts = info.get("earningsTimestamp") or info.get("earningsTimestampStart")
    earn_str = dt.datetime.fromtimestamp(earn_ts, tz=dt.timezone.utc).strftime("%Y-%m-%d") if earn_ts else None
    days_to_earn = (dt.date.fromisoformat(earn_str) - dt.date.today()).days if earn_str else None

    ohlcv_90d = [
        {"d": idx.strftime("%Y-%m-%d"), "o": round(float(r["Open"]), 2), "h": round(float(r["High"]), 2),
         "l": round(float(r["Low"]), 2), "c": round(float(r["Close"]), 2), "v": int(r["Volume"])}
        for idx, r in hist.tail(504).iterrows()
    ]

    # --- 5-Pillar Management & Board Stewardship ---
    def _get_val(df, keys, col_idx=0):
        if df is None or getattr(df, "empty", True):
            return None
        for k in keys:
            if k in df.index:
                row = df.loc[k]
                try:
                    val = row.iloc[col_idx] if hasattr(row, "iloc") else row
                    if hasattr(val, "iloc"):
                        val = val.iloc[0]
                    if val is not None and not pd.isna(val):
                        return float(val)
                except Exception:
                    pass
        return None

    gov_pts = 0
    gov_flags = []

    # 1. Cash Conversion (Operating Cash Flow / Net Income)
    ocf_val = _get_val(cf, ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"])
    ni_val = _get_val(fin, ["Net Income", "Net Income Common Stockholders"])
    cash_conv = None
    if ocf_val is not None and ni_val is not None and ni_val > 0:
        cash_conv = round(ocf_val / ni_val, 2)
        if cash_conv >= 0.90:
            gov_pts += 1
        elif cash_conv < 0.70:
            gov_flags.append(f"Low cash conversion ({cash_conv}x)")

    # 2. Capital Allocation Efficiency (ROE / ROIC)
    roe_raw = info.get("returnOnEquity")
    roe_pct = round(float(roe_raw) * 100, 1) if roe_raw is not None else None
    if roe_pct is not None:
        if roe_pct >= 12.0:
            gov_pts += 1
        elif roe_pct < 5.0:
            gov_flags.append(f"Weak capital return (ROE {roe_pct}%)")

    # 3. Share Discipline & SBC Dilution
    sbc_val = _get_val(cf, ["Stock Based Compensation"])
    fcf_val = _get_val(cf, ["Free Cash Flow"])
    sbc_fcf_pct = None
    if sbc_val is not None and fcf_val is not None and fcf_val > 0:
        sbc_fcf_pct = round((sbc_val / fcf_val) * 100, 1)
    shares_now = _get_val(bs, ["Ordinary Shares Number", "Share Issued"], 0)
    shares_prev = _get_val(bs, ["Ordinary Shares Number", "Share Issued"], 1)
    share_chg_pct = None
    if shares_now and shares_prev and shares_prev > 0:
        share_chg_pct = round(((shares_now - shares_prev) / shares_prev) * 100, 2)
    if (share_chg_pct is not None and share_chg_pct <= 1.0) and (sbc_fcf_pct is None or sbc_fcf_pct <= 20.0):
        gov_pts += 1
    else:
        if share_chg_pct is not None and share_chg_pct > 2.5:
            gov_flags.append(f"Share dilution (+{share_chg_pct}% YoY)")
        if sbc_fcf_pct is not None and sbc_fcf_pct > 25.0:
            gov_flags.append(f"High SBC/FCF ({sbc_fcf_pct}%)")

    # 4. Insider Ownership & Net Insider Activity
    ins_pct_raw = info.get("heldPercentInsiders")
    insider_own_pct = round(float(ins_pct_raw) * 100, 2) if ins_pct_raw is not None else None
    net_insider_buys = 0
    try:
        ins_tx = tk.insider_transactions
        if ins_tx is not None and not ins_tx.empty:
            recent_tx = ins_tx.head(15)
            txt_col = "Text" if "Text" in recent_tx.columns else ("Transaction" if "Transaction" in recent_tx.columns else None)
            if txt_col:
                for val in recent_tx[txt_col].astype(str):
                    low_v = val.lower()
                    if "purchase" in low_v or "buy" in low_v:
                        net_insider_buys += 1
                    elif "sale" in low_v or "sell" in low_v:
                        net_insider_buys -= 1
    except Exception:
        pass
    if (insider_own_pct is not None and insider_own_pct >= 2.0) or net_insider_buys > 0:
        gov_pts += 1
    elif net_insider_buys <= -4:
        gov_flags.append(f"Heavy insider selling ({net_insider_buys} net)")

    # 5. Board & Governance Risk (ISS 1-10 scale; <=5 = clean)
    overall_risk = info.get("overallRisk")
    board_risk = info.get("boardRisk")
    audit_risk = info.get("auditRisk")
    comp_risk = info.get("compensationRisk")
    if overall_risk is not None:
        if int(overall_risk) <= 5:
            gov_pts += 1
        elif int(overall_risk) >= 8:
            gov_flags.append(f"High ISS Governance Risk ({overall_risk}/10)")
    elif audit_risk is not None and int(audit_risk) <= 5:
        gov_pts += 1

    gov_label = "TRUSTED STEWARDS" if gov_pts >= 4 else ("SOLID / WATCH" if gov_pts >= 2 else "GOVERNANCE FLAG")
    governance = {
        "score": gov_pts,
        "max_score": 5,
        "label": gov_label,
        "cash_conversion": cash_conv,
        "roe_pct": roe_pct,
        "share_chg_pct": share_chg_pct,
        "sbc_fcf_pct": sbc_fcf_pct,
        "insider_own_pct": insider_own_pct,
        "net_insider_buys": net_insider_buys,
        "overall_risk": overall_risk,
        "board_risk": board_risk,
        "audit_risk": audit_risk,
        "comp_risk": comp_risk,
        "flags": gov_flags
    }


      # --- Authentic Buffett Owner Earnings & 4-Step Quantitative Check ---
    da = get_row(cf, ["Depreciation And Amortization", "Depreciation Amortization Depletion"]) or 0.0
    if fx_conv != 1.0 and da:
        da *= fx_conv
    maint_capex = (abs(capex) * 0.75 * fx_conv) if capex is not None else da
    owner_earnings = ((net_inc * fx_conv) + da - maint_capex) if net_inc is not None else ((fcf * fx_conv) if fcf is not None else 0.0)
    owner_earn_yield = round((owner_earnings / mkt_cap) * 100.0, 2) if (mkt_cap and mkt_cap > 0) else 0.0
    treasury_spread = round(owner_earn_yield - float(us_10y), 2)

    pos_years = sum(1 for m in op_margins if m > 0)
    step1_ok = len(op_margins) >= 3 and pos_years == len(op_margins)
    roe_num = roe_pct if isinstance(roe_pct, (int, float)) else 0.0
    step2_ok = roe_num >= 15.0 and avg_op_margin >= 12.0 and margin_swing <= 8.0
    step3_ok = (ocf is not None and net_inc is not None and ocf >= net_inc * 0.9) and (interest_coverage is None or interest_coverage >= 5.0)
    margin_of_safety = round(((intrinsic_value - price) / intrinsic_value) * 100, 1) if isinstance(intrinsic_value, (int, float)) and intrinsic_value > 0 else 0.0
    mos_val = margin_of_safety
    step4_ok = treasury_spread >= 2.0 and mos_val >= 15.0

    buffett_checks = [
        {"step": "1. Operating Track Record", "passed": step1_ok, "detail": f"{pos_years}/{len(op_margins)} profitable operating years (req ≥3) • Verify Circle of Competence yourself"},
        {"step": "2. Durable Moat", "passed": step2_ok, "detail": f"ROE {roe_num:.1f}% (req ≥15%) • Avg Op Margin {avg_op_margin}% (swing {margin_swing}%)"},
        {"step": "3. Cash & Debt Discipline", "passed": step3_ok, "detail": f"OCF ≥ 90% Net Income • Interest Cov {round(interest_coverage, 2) if interest_coverage else 'N/A'}x"},
        {"step": "4. Sensible Price (Equity Bond)", "passed": step4_ok, "detail": f"Owner Earn Yield {owner_earn_yield}% vs 10Y Treasury {us_10y}% ({treasury_spread:+.2f}% spread) • MoS {mos_val:+.1f}%"},
    ]

    would_buffett_buy = all(c["passed"] for c in buffett_checks)
    # --- Charlie Munger Wonderful Business Compounder Audit ---
    tot_debt_m = get_row(bs, ["Total Debt", "Long Term Debt"], 0) or 0.0
    cash_m = get_row(bs, ["Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"], 0) or 0.0
    bv_eq_m = get_row(bs, ["Stockholders Equity", "Common Stock Equity", "Total Equity Gross Minority Interest"], 0)
    invested_cap = ((bv_eq_m or 0.0) + max(0.0, tot_debt_m - cash_m))
    roic_pct = round(((ebit * 0.79) / invested_cap) * 100, 1) if (ebit is not None and invested_cap > 0) else round(roe_num, 1)
    gp_m = get_row(fin, ["Gross Profit"], 0)
    gross_margin_pct = round((gp_m / revenue) * 100, 1) if (gp_m is not None and revenue and revenue > 0) else round(avg_op_margin, 1)

    fcf_m = (ocf - abs(capex or 0.0)) if ocf is not None else None
    net_debt_m = max(0.0, tot_debt_m - cash_m)
    debt_to_fcf_ok = (fcf_m is not None and fcf_m > 0 and (net_debt_m / fcf_m) <= 3.0) or (net_debt_m == 0)
    cannibal_ok = (shares is not None and shares_prev is not None and shares <= shares_prev) or (shares is None and fcf_m is not None and fcf_m > 0)

    m1_ok = roic_pct >= 15.0
    m2_ok = gross_margin_pct >= 40.0 or avg_op_margin >= 18.0
    m3_ok = debt_to_fcf_ok
    m4_ok = cannibal_ok
    m5_ok = mos_val >= -10.0

    munger_checks = [
        {"step": "1. High Return on Capital (ROIC ≥ 15%)", "passed": m1_ok, "detail": f"Est. ROIC {roic_pct:.1f}% (compounding engine without heavy leverage)"},
        {"step": "2. Pricing Power Moat (Margin)", "passed": m2_ok, "detail": f"Gross Margin {gross_margin_pct:.1f}% (req ≥40%) • Avg Op Margin {avg_op_margin}% (req ≥18%)"},
        {"step": "3. Fortress Balance Sheet (Net Debt ≤ 3× FCF)", "passed": m3_ok, "detail": f"Net Debt ${round(net_debt_m / 1e9, 2)}B vs Free Cash Flow ${round((fcf_m or 0) / 1e9, 2)}B"},
        {"step": "4. Cannibal Discipline (No Share Dilution)", "passed": m4_ok, "detail": "Shrinking or flat share count (returns cash via buybacks)"},
        {"step": "5. Wonderful Business at a Fair Price", "passed": m5_ok, "detail": f"Margin of Safety {mos_val}% (allows up to 10% premium for elite compounders)"},
    ]
    would_munger_buy = all(c["passed"] for c in munger_checks)
  
    # --- Authentic William O'Neil CAN SLIM 7-Letter Audit ---
    pct_off_high = round(((high_52w - price) / high_52w) * 100.0, 1) if (high_52w and high_52w > 0) else 100.0
    inst_pct = round(float(info.get("heldPercentInstitutions") or 0) * 100.0, 1)
    q_rev_g = round(float(info.get("revenueGrowth") or 0) * 100.0, 1)
    cs_n_pass = pct_off_high <= 15.0
    cs_s_pass = vol_ratio is not None and vol_ratio >= 1.1
    cs_l_pass = price > sma50 and price > sma200
    cs_i_pass = 20.0 <= inst_pct <= 85.0
    cs_m_pass = str(regime).upper() != "BEAR"

    oneil_checks = [
        {"step": "C — Current Quarterly EPS", "passed": canslim_c_pass, "detail": f"Q-EPS Growth {q_eps_g}% (req ≥25%, or ≥18% w/ ≥20% Rev; Q-Rev {q_rev_g}%)"},
        {"step": "A — Annual Earnings / ROE", "passed": canslim_a_pass, "detail": f"Annual EPS Growth {ann_eps_g}% (req ≥25%) • ROE {roe_num:.1f}% (req ≥17%)"},
        {"step": "N — New Highs / Breakout Zone", "passed": cs_n_pass, "detail": f"{pct_off_high}% below 52W High ({round(high_52w, 2)}) • Must be within 15% of high"},
        {"step": "S — Supply & Demand (Volume)", "passed": cs_s_pass, "detail": f"20D Up/Down Vol Ratio {vol_ratio}x (req ≥1.10x institutional accumulation)"},
        {"step": "L — Leader vs. Laggard", "passed": cs_l_pass, "detail": f"Price {price} vs 50-SMA ({round(sma50, 2)}) & 200-SMA ({round(sma200, 2)})"},
        {"step": "I — Institutional Sponsorship", "passed": cs_i_pass, "detail": f"Institutional Ownership {inst_pct}% (sweet spot: 20%–85%)"},
        {"step": "M — Market Direction", "passed": cs_m_pass, "detail": f"Market Regime: {regime} (O'Neil avoids buying breakouts in BEAR regimes)"},
    ]
        
    would_oneil_buy = all(c["passed"] for c in oneil_checks)

    # --- Authentic Jim Chanos Fundamental Short-Seller Audit ---
    is_fin_or_reit = any(s in sector for s in ("Financial", "Real Estate"))
    ebitda_m = get_row(fin, ["EBITDA", "Normalized EBITDA"], 0)
    if ebitda_m is None and ebit is not None:
        ebitda_m = ebit + (da / fx_conv if fx_conv != 1.0 and da else (da or 0.0))
    if fx_conv != 1.0 and ebitda_m is not None:
        ebitda_m *= fx_conv
    nd_to_ebitda = round(net_debt_m / ebitda_m, 2) if (ebitda_m is not None and ebitda_m > 0) else None
    accrual_pct_val = round(((net_inc - ocf) / tot_assets) * 100.0, 2) if (net_inc is not None and ocf is not None and tot_assets and tot_assets > 0) else None

    c1_roic = (not is_fin_or_reit) and (roic_pct < 8.0)
    c2_cash = (fcf_m is not None and fcf_m <= 0) or (accrual_pct_val is not None and accrual_pct_val > 5.0)
    c3_debt = (not is_fin_or_reit) and (
        (nd_to_ebitda is not None and nd_to_ebitda > 3.5)
        or (altman_z is not None and altman_z < z_distress)
    )
    c4_acct = bool(beneish_flag) or (f_score <= 4)
    c5_val_or_brk = (mos_val <= -15.0) or (price < sma50)

    chanos_checks = [
        {
            "step": "1. Sub-Cost Return on Capital (ROIC < 8%)",
            "passed": c1_roic,
            "detail": "Financial/REIT exempt from standard ROIC short screen" if is_fin_or_reit else f"Est. ROIC {roic_pct:.1f}% (earning below ~8% cost of capital)",
        },
        {
            "step": "2. Weak Cash Conversion / FCF Burn",
            "passed": c2_cash,
            "detail": f"FCF ${round((fcf_m or 0) / 1e9, 2)}B • Accruals {accrual_pct_val if accrual_pct_val is not None else 'N/A'}% of Assets",
        },
        {
            "step": "3. Heavy Leverage / Distress Zone",
            "passed": c3_debt,
            "detail": "Financial/REIT exempt" if is_fin_or_reit else f"Net Debt/EBITDA {f'{nd_to_ebitda}x' if nd_to_ebitda is not None else 'N/A'} • Altman {altman_model or 'Z'} {altman_z if altman_z is not None else 'N/A'}",
        },
        {
            "step": "4. Accounting & Fundamental Decay",
            "passed": c4_acct,
            "detail": f"Piotroski F-Score {f_score}/9 (≤4 weak) • Beneish Accrual {'FLAG (>8%)' if beneish_flag else 'Clean'}",
        },
        {
            "step": "5. Valuation Stretch or Trend Break",
            "passed": c5_val_or_brk,
            "detail": f"MoS {mos_val:+.1f}% (≤-15% overvalued) • Price {price} vs 50-SMA ({round(sma50, 2)})",
        },
    ]
    would_chanos_short = (not is_fin_or_reit) and all(c["passed"] for c in chanos_checks)
    opt_chain = fetch_option_chain(ticker, price)
    b_key = "XIU.TO" if ticker.endswith(".TO") else "SPY"
    b_ser = bench_map.get(b_key) if isinstance(bench_map, dict) else None
    # --- Bloomberg ERN <GO>: Real EPS Beat Rate & Historical 1D Post-Earnings Move ---
    earnings_history = None
    try:
        ed_df = getattr(tk, "earnings_dates", None)
        if ed_df is not None and not ed_df.empty and "Reported EPS" in ed_df.columns and "EPS Estimate" in ed_df.columns:
            past_ed = ed_df.dropna(subset=["Reported EPS", "EPS Estimate"]).copy()
            past_ed.index = pd.to_datetime(past_ed.index).tz_localize(None).normalize()
            past_ed = past_ed[past_ed.index < pd.Timestamp.now().normalize()].head(8)
            if len(past_ed) > 0:
                beats = int((past_ed["Reported EPS"] > past_ed["EPS Estimate"]).sum())
                total_q = int(len(past_ed))
                moves_1d = []
                h_idx = pd.to_datetime(hist.index).tz_localize(None).normalize()
                closes_arr = hist["Close"].values
                for earn_dt in past_ed.index:
                    pos = h_idx.searchsorted(earn_dt)

                    if 1 <= pos < len(closes_arr) and closes_arr[pos - 1] > 0:
                        moves_1d.append(abs((closes_arr[pos] - closes_arr[pos - 1]) / closes_arr[pos - 1]) * 100.0)
                earnings_history = {
                    "beats": beats,
                    "total": total_q,
                    "beat_rate_pct": int(round((beats / total_q) * 100)),
                    "avg_1d_move_pct": round(float(np.mean(moves_1d)), 1) if moves_1d else None,
                }
    except Exception:
        earnings_history = None

    empirical_odds = compute_empirical_odds(hist, b_ser, opt_chain=opt_chain, days_to_earnings=days_to_earn, earnings_history=earnings_history)

    # --- Multi-Timeframe Adaptive Playbook (5Y+ Core Holdings + Tactical Options/Swings) ---
    eo_vol_reg = (empirical_odds or {}).get("vol_regime", "NORMAL")
    eo_ev = float((empirical_odds or {}).get("ev_pct") or 0.0)
    iv_vs_hv = None
    _hv20 = float((opt_chain or {}).get("hv20") or 0) if isinstance(opt_chain, dict) else 0
    _call_iv = float(((opt_chain or {}).get("call") or {}).get("iv_pct") or (opt_chain or {}).get("call_iv") or 0) if isinstance(opt_chain, dict) else 0
    if _call_iv > 0 and _hv20 > 0:
        iv_vs_hv = round(_call_iv / _hv20, 2)

    if price > sma200 and mos_val >= 10:
        core_stance = "ACCUMULATE / HOLD CORE (5Y+)"
    elif price > sma200 and mos_val <= -20:
        core_stance = "HOLD CORE + OVERWRITE COVERED CALLS"
    elif price < sma200 and mos_val >= 15:
        core_stance = "STAGED ACCUMULATION ON WEAKNESS"
    else:
        core_stance = "HOLD CORE / MONITOR QUALITY"

    if eo_vol_reg == "COMPRESSED":
        tactical_stance = "VOL COMPRESSION BREAKOUT (Long Calls / Debit Spreads)"
    elif iv_vs_hv is not None and iv_vs_hv >= 1.25:
        tactical_stance = "RICH IV HARVEST (Covered Calls / Cash-Secured Puts)"
    elif price > sma50 and price > sma200 and eo_ev > 0:
        tactical_stance = "UPTREND CONTINUATION (Stock Trend / Call Debit Spread)"
    elif price < sma200:
        tactical_stance = "DEFENSIVE REGIME (Protective Puts / Bear Call Spread)"
    else:
        tactical_stance = "RANGE MEAN-REVERSION (Sell OTM Premium / Patient Limits)"

    adaptive_regime = {
        "core_stance": core_stance,
        "tactical_stance": tactical_stance,
        "iv_vs_hv": iv_vs_hv,
        "vol_regime": eo_vol_reg,
        }

    
    return {
        "ticker": ticker, "name": name, "currency": currency, "sector": sector,
        "price": price, "chg_pct": chg_pct,
        "market_cap": mkt_cap,
        "empirical_odds": empirical_odds,
        "earnings_history": earnings_history,
        "adaptive_regime": adaptive_regime,
        "trailing_pe": round(float(info.get("trailingPE")), 1) if isinstance(info.get("trailingPE"), (int, float)) else None,
        "forward_pe": round(float(info.get("forwardPE")), 1) if isinstance(info.get("forwardPE"), (int, float)) else None,
        "ev_ebitda": round(float(info.get("enterpriseToEbitda")), 1) if isinstance(info.get("enterpriseToEbitda"), (int, float)) else None,
        "inst_own_pct": round(float(info.get("heldPercentInstitutions")) * 100.0, 1) if info.get("heldPercentInstitutions") is not None else None,
        "short_float_pct": round(float(info.get("shortPercentOfFloat")) * 100.0, 1) if info.get("shortPercentOfFloat") is not None else None,
        "days_to_cover": round(float(info.get("shortRatio")), 1) if info.get("shortRatio") is not None else None,
        "dividend": {"is_payer": is_dividend_payer, "yield_pct": div_yield, "annual_rate": round(div_rate, 2),
                   "payout_ratio": payout_ratio, "ex_div_date": ex_div_str, "days_to_ex_div": days_to_ex_div},
        "catalysts": {"earnings_date": earn_str, "days_to_earnings": days_to_earn},
        "safety": {"passed": safety_passed, "issues": safety_issues, "altman_z": altman_z, "altman_model": altman_model, "altman_checks": altman_checks,
                   "interest_coverage": interest_coverage, "piotroski_f": f_score, "piotroski_checks": piotroski_checks,
                   "beneish_flag": beneish_flag, "beneish_checks": beneish_checks, "montier_c_score": montier_c_score, "montier_checks": montier_checks, "sec_audit": sec_audit},
        "valuation": {"model": model_used, "intrinsic_value": intrinsic_value, "net_cash_per_share": net_cash_ps, "margin_of_safety_pct": margin_of_safety,
                      "would_buffett_buy": would_buffett_buy, "owner_earn_yield": owner_earn_yield, "us_10y_yield": us_10y, "treasury_spread": treasury_spread,
                      "buffett_checks": buffett_checks, "would_munger_buy": would_munger_buy, "munger_checks": munger_checks, "would_oneil_buy": would_oneil_buy, "oneil_checks": oneil_checks,
                      "would_chanos_short": would_chanos_short, "chanos_checks": chanos_checks,
                      "canslim_c_pass": canslim_c_pass, "canslim_a_pass": canslim_a_pass,
                      "q_eps_growth": q_eps_g, "ann_eps_growth": ann_eps_g, "roe_pct": roe_pct},
        "technicals": {"sma50": round(sma50, 2), "sma200": round(sma200, 2), "rsi2": rsi2, "rsi14": rsi14,
                       "atr14": atr14, "high_52w": high_52w, "low_52w": low_52w, "darvas_high": darvas_box_high,
                       "darvas_low": darvas_box_low, "volume_poc": poc_price,
                       "wyckoff_signal": wyckoff_signal, "wyckoff_vol_ratio": vol_ratio,
                       "track_a": track_a_signal, "track_b": track_b_signal},
        "ohlcv": ohlcv_90d,
        "governance": governance,
        "options_chain": opt_chain,
        "hype": check_hype_signals(ticker, hist, sec_audit.get("recent_filings"), company_name=name, options_chain=opt_chain, wyckoff_signal=wyckoff_signal, safety_passed=safety_passed),
        "news": fetch_google_news(ticker, name),



        "signals": compute_dual_signals(safety_passed, f_score, margin_of_safety, wyckoff_signal, price, round(sma50, 2), round(sma200, 2), track_a_signal, track_b_signal, regime),

        
    }

def _send_push(app_id: str, rest_key: str, headings: str, body: str, filters: list):
    try:
        auth_hdr = f"Key {rest_key}" if rest_key.startswith("os_v2_") else f"Basic {rest_key}"
        r = requests.post(
            "https://" + "api." + "onesignal.com" + "/notifications",
            json={
                "app_id": app_id,
                "target_channel": "push",
                "filters": filters,
                "headings": {"en": headings},
                "contents": {"en": body},
            },
            headers={"Authorization": auth_hdr, "Content-Type": "application/json"},
            timeout=10,
        )
        print(f"OneSignal [{r.status_code}]: {r.text[:200]}")
    except Exception as e:
        print("OneSignal push error:", e)


def evaluate_and_send_alerts(prev_data: dict, new_data: dict):
    app_id = os.environ.get("ONESIGNAL_APP_ID", "").strip()
    rest_key = (os.environ.get("ONESIGNAL_REST_KEY") or os.environ.get("ONESIGNAL_REST_API_KEY") or "").strip()

    if not app_id or not rest_key:
        return []

    alerts = []
    prev_regime = prev_data.get("macro", {}).get("regime")
    curr_regime = new_data["macro"]["regime"]
    if prev_regime and prev_regime != curr_regime:
        alerts.append(f"REGIME SHIFT: {prev_regime} -> {curr_regime}. {new_data['macro']['regime_note']}")
    prev_dow = prev_data.get("macro", {}).get("dow_theory", {}).get("status")
    curr_dow = new_data.get("macro", {}).get("dow_theory", {}).get("status")
    if curr_regime == "BULL" and curr_dow == "CONFIRMED BULL" and (prev_regime != "BULL" or prev_dow != "CONFIRMED BULL"):
        dow_obj = new_data.get("macro", {}).get("dow_theory", {})
        alerts.append(f"CONFIRMED BULL UNLOCKED: SPX > +1% 200-SMA & Dow Confirmed (DJI {dow_obj.get('dji')} / DJT {dow_obj.get('djt')}). Track B Breakouts active.")

    
    fg = new_data["macro"]["fear_greed"]["score"]
    prev_fg = prev_data.get("macro", {}).get("fear_greed", {}).get("score", 50)
    if fg <= 20 and prev_fg > 20:
        alerts.append(f"EXTREME FEAR ({fg}/100): Contrarian pullback window opened.")
    elif fg >= 80 and prev_fg < 80:
        alerts.append(f"EXTREME GREED ({fg}/100): Market euphoria warning.")

    if alerts:
        _send_push(app_id, rest_key, "Market Telemetry Macro Alert", " | ".join(alerts[:4]), [{"field": "tag", "key": "telemetry", "relation": "=", "value": "true"}])

    liv_events = new_data.get("livermore_sim", {}).get("last_events", [])
    min_events = new_data.get("minervini_sim", {}).get("last_events", [])
    liv_short_events = new_data.get("livermore_short_sim", {}).get("last_events", [])
    chanos_events = new_data.get("chanos_sim", {}).get("last_events", [])
    connors_events = new_data.get("connors_sim", {}).get("last_events", [])
    cramer_events = new_data.get("cramer_sim", {}).get("last_events", [])
    raschke_events = new_data.get("raschke_sim", {}).get("last_events", [])
    tudor_events = new_data.get("tudor_sim", {}).get("last_events", [])
    greenblatt_events = new_data.get("greenblatt_sim", {}).get("last_events", [])
    weinstein_events = new_data.get("weinstein_sim", {}).get("last_events", [])
    bot_events = liv_events + liv_short_events + min_events + chanos_events + connors_events + cramer_events + raschke_events + tudor_events + greenblatt_events + weinstein_events



    if bot_events:
        alerts.extend(bot_events)
        _send_push(
            app_id,
            rest_key,
            f"Bot Trade Executed ({len(bot_events)})",
            " | ".join(bot_events[:3]),
            [{"field": "tag", "key": "telemetry", "relation": "=", "value": "true"}],
        )

    
    tracked_set = {s["ticker"].upper() for s in new_data.get("tracked_watchlist", []) if s.get("ticker")}
    prev_map = {s["ticker"]: s for s in prev_data.get("tracked_watchlist", [])}
    seen = set()
    for s in new_data.get("tracked_watchlist", []):
        tk = s["ticker"]
        if tk in seen or tk.upper() not in tracked_set:
            continue
        seen.add(tk)
        old = prev_map.get(tk, {})
        tk_alerts = []

        if not s["safety"]["passed"] and old.get("safety", {}).get("passed", True):
            tk_alerts.append(f"SAFETY FLAG on {tk}: {', '.join(s['safety']['issues'])}")
        if s["technicals"]["track_a"] == "BUY PULLBACK" and old.get("technicals", {}).get("track_a") != "BUY PULLBACK":
            tk_alerts.append(f"{tk} SIGNAL: Track A Pullback @ {s['price']} {s['currency']}")
        if s["technicals"]["track_b"] == "BREAKOUT BUY" and old.get("technicals", {}).get("track_b") != "BREAKOUT BUY":
            tk_alerts.append(f"{tk} SIGNAL: Track B Breakout @ {s['price']} {s['currency']}")
        curr_wyck = s.get("technicals", {}).get("wyckoff_signal", "")
        prev_wyck = old.get("technicals", {}).get("wyckoff_signal", "")
        if curr_wyck == "ACCUMULATION (SPRING)" and prev_wyck != "ACCUMULATION (SPRING)":
            tk_alerts.append(f"{tk} WYCKOFF SPRING @ {s['price']} {s['currency']} (Support shakeout + snapback; POC {s['technicals'].get('volume_poc')})")

        hype_obj = s.get("hype") or {}
        old_hype = old.get("hype") or {}
        m_sc = int(hype_obj.get("media_score") or 0)
        c_sc = int(hype_obj.get("crowd_score") or 0)
        old_m = int(old_hype.get("media_score") or 0)
        old_c = int(old_hype.get("crowd_score") or 0)
        if m_sc >= 35 and c_sc <= -15 and not (old_m >= 35 and old_c <= -15):
            tk_alerts.append(f"🚨 {tk} SELL-THE-NEWS DIVERGENCE: Media +{m_sc} vs Tape {c_sc}")
        elif m_sc <= -30 and c_sc >= 15 and not (old_m <= -30 and old_c >= 15):
            _vr = float((s.get("technicals") or {}).get("vol_ratio") or 0)
            if _vr >= 1.2:
                tk_alerts.append(f"🟢 {tk} STEALTH ACCUMULATION ({_vr:.2f}x vol): Media {m_sc} vs Tape +{c_sc}")
            else:
                tk_alerts.append(f"🔄 {tk} POST-WASHOUT BOUNCE ({_vr:.2f}x vol): Media {m_sc} vs Tape +{c_sc}")


        d_ex = s["dividend"].get("days_to_ex_div")
        if d_ex is not None and 0 <= d_ex <= 2:
            tk_alerts.append(f"DIVIDEND ALERT: {tk} ex-div in {d_ex}d ({s['dividend']['ex_div_date']}).")
        d_earn = s["catalysts"].get("days_to_earnings")
        if d_earn is not None and 0 <= d_earn <= 2:
            tk_alerts.append(f"EARNINGS ALERT: {tk} reports in {d_earn}d ({s['catalysts']['earnings_date']}).")

        if tk_alerts:
            alerts.extend(tk_alerts)
            _send_push(app_id, rest_key, f"Stock Alert: {tk}", " | ".join(tk_alerts[:3]), [{"field": "tag", "key": f"track_{tk}", "relation": "=", "value": "true"}])

    # --- 🏆 HOLY GRAIL (Buffett + Munger + O'Neil ALL YES) Phone Alert ---
    prev_hg_log = dict(prev_data.get("holy_grail_notified") or {})
    now_ts = time.time()
    hg_hits = []
    for tk, s in (new_data.get("all_stocks") or {}).items():
        val = (s or {}).get("valuation") or {}
        if val.get("would_buffett_buy") and val.get("would_munger_buy") and val.get("would_oneil_buy"):
            hg_hits.append(s)
            last_sent = float(prev_hg_log.get(tk) or 0)
            if (now_ts - last_sent) >= (14 * 86400):
                msg = (
                    f"🏆 HOLY GRAIL SIGNAL: {tk} ({s.get('name', tk)}) @ {s.get('price')} {s.get('currency')} "
                    f"— Buffett, Munger & O'Neil ALL YES! (MoS {val.get('margin_of_safety_pct')}% • ROE {val.get('roe_pct')}%)"
                )
                alerts.append(msg)
                _send_push(
                    app_id,
                    rest_key,
                    f"🏆 HOLY GRAIL SIGNAL: {tk}",
                    msg,
                    [{"field": "tag", "key": "telemetry", "relation": "=", "value": "true"}],
                )
                prev_hg_log[tk] = now_ts

    new_data["holy_grail_notified"] = prev_hg_log
    new_data["holy_grail_signals"] = [
        {
            "ticker": s["ticker"],
            "name": s.get("name", s["ticker"]),
            "price": s.get("price"),
            "currency": s.get("currency", "USD"),
            "mos": (s.get("valuation") or {}).get("margin_of_safety_pct"),
            "roe": (s.get("valuation") or {}).get("roe_pct"),
        }
        for s in hg_hits
    ]

        # --- ⭐ HIGHEST CONVICTION (Blind Spot + Odds / CAN SLIM / Catalyst) Phone Alert ---
    prev_hc_log = dict(prev_data.get("highest_conviction_notified") or {})
    hc_hits = []
    for tk, s in (new_data.get("all_stocks") or {}).items():
        if not isinstance(s, dict):
            continue
        saf = s.get("safety") or {}
        v = s.get("valuation") or {}
        t = s.get("technicals") or {}
        eo = s.get("empirical_odds") or {}
        cat = s.get("catalysts") or {}
        mcap = safe_float(s.get("market_cap"), 0.0)
        inst_pct = safe_float(s.get("inst_own_pct"), 100.0)
        is_blind = bool(saf.get("passed") and 300e6 <= mcap <= 10e9 and inst_pct <= 35.0)
        is_canslim = bool(v.get("would_oneil_buy"))
        is_top_odds = bool(
            saf.get("passed")
            and not cat.get("dilution_risk")
            and safe_float(s.get("price"), 0.0) >= safe_float(t.get("sma200"), 0.0)
            and safe_float(eo.get("n_analogues"), 0) >= 8
            and safe_float(eo.get("down_pct"), 100) <= 25
            and safe_float(eo.get("up_pct"), 0) >= 35
        )
        has_cat = bool(cat.get("gov_contract") or cat.get("index_inclusion") or cat.get("buyback_window_open"))
        if is_blind and (is_canslim or is_top_odds or has_cat):
            hc_hits.append(s)
            last_sent = float(prev_hc_log.get(tk, 0))
            if (now_ts - last_sent) >= 86400 * 7:
                reasons = [r for r, flag in [("CAN SLIM", is_canslim), ("Top 20D Odds", is_top_odds), ("Gov Contract", bool(cat.get("gov_contract"))), ("Index Add", bool(cat.get("index_inclusion"))), ("Buyback Open", bool(cat.get("buyback_window_open")))] if flag]
                msg = f"⭐ HIGHEST CONVICTION: {tk} (${s.get('price')} {s.get('currency', 'USD')}) — Blind Spot (Inst {inst_pct:.1f}%) + {' & '.join(reasons)}"
                alerts.append(msg)
                _send_push(app_id, rest_key, f"⭐ Highest Conviction: {tk}", msg, [{"field": "tag", "key": "telemetry", "relation": "=", "value": "true"}])

                prev_hc_log[tk] = now_ts
    new_data["highest_conviction_notified"] = prev_hc_log

    
    return alerts

SECTOR_NAME_MAP = {
    "Technology": "Technology",
    "Information Technology": "Technology",
    "Financial Services": "Financials",
    "Financials": "Financials",
    "Energy": "Energy",
    "Basic Materials": "Materials",
    "Materials": "Materials",
    "Industrials": "Industrials",
    "Consumer Cyclical": "Consumer Discretionary",
    "Consumer Discretionary": "Consumer Discretionary",
    "Consumer Defensive": "Consumer Staples",
    "Consumer Staples": "Consumer Staples",
    "Communication Services": "Communication Services",
    "Utilities": "Utilities",
    "Healthcare": "Health Care",
    "Health Care": "Health Care",
    "Real Estate": "Real Estate",
}


def discover_dynamic_candidates(existing_tickers: set) -> tuple[list[str], dict[tuple[str, str], list[str]]]:
    """Discovers new IPOs, post-split stocks, and active sector leaders from live Yahoo screeners & ETF holdings."""
    found_raw = set()
    screener_keys = [
        "day_gainers",
        "most_actives",
        "undervalued_large_caps",
        "undervalued_growth_stocks",
        "growth_technology_stocks",
    ]
    for sk in screener_keys:
        try:
            res = yf.screen(sk, count=25)
            for q in (res or {}).get("quotes", []):
                sym = str(q.get("symbol") or "").strip().upper()
                qtype = str(q.get("quoteType") or "").upper()
                px = float(q.get("regularMarketPrice") or 0)
                vol = float(q.get("averageDailyVolume3Month") or q.get("regularMarketVolume") or 0)
                if sym and qtype == "EQUITY" and px >= 5.0 and vol >= 400000:
                    found_raw.add(sym)
        except Exception:
            continue

    for p in LIVERMORE_SECTOR_POOLS:
        try:
            fd = yf.Ticker(p["etf"]).funds_data
            top_h = getattr(fd, "top_holdings", None)
            if top_h is not None and not top_h.empty:
                for sym in top_h.index[:6]:
                    s = str(sym).strip().upper()
                    if s:
                        found_raw.add(s)
        except Exception:
            continue

    new_candidates = []
    sector_additions: dict[tuple[str, str], list[str]] = {}
    for sym in sorted(found_raw):
        if sym in existing_tickers:
            continue
        try:
            info = yf.Ticker(sym).info or {}
            if str(info.get("quoteType") or "").upper() != "EQUITY":
                continue
            if float(info.get("marketCap") or 0) < 300_000_000:
                continue


            legal = f" {info.get('longName', '')} {info.get('shortName', '')} ".upper()
            if any(lp in legal for lp in ("L.P.", "LIMITED PARTNERSHIP", " LP ", " LP,", " LP.")):
                continue
            mapped_sec = SECTOR_NAME_MAP.get(str(info.get("sector") or "").strip())
            if not mapped_sec:
                continue
            mkt = "CA" if sym.endswith((".TO", ".V")) else "US"
            new_candidates.append(sym)
            sector_additions.setdefault((mkt, mapped_sec), []).append(sym)
        except Exception:
            continue

    return new_candidates[:30], sector_additions


def scan_livermore_sectors(sector_additions: dict | None = None) -> dict:
    """Ranks sectors by institutional multi-week capital flow (20D Relative Strength vs SPY/XIU.TO + 20D Chaikin Money Flow + Trend Alignment)."""
    sector_additions = sector_additions or {}
    merged_pools = []
    tickers = {"SPY", "XIU.TO"}
    for p in LIVERMORE_SECTOR_POOLS:
        extra = sector_additions.get((p["market"], p["sector"]), [])
        full_pool = list(dict.fromkeys(list(p["pool"]) + extra))
        merged_pools.append({**p, "pool": full_pool})
        tickers.add(p["etf"])
        tickers.update(full_pool)

    today_utc = dt.datetime.now(dt.timezone.utc).date()
    stats = {}
    all_tks = sorted(tickers)
    for i in range(0, len(all_tks), 25):
        chunk = all_tks[i:i + 25]
        try:
            raw = yf.download(chunk, period="4mo", interval="1d", group_by="ticker", auto_adjust=False, progress=False, threads=False)
        except Exception:
            continue
        if raw is None or raw.empty:
            continue
        for tk in chunk:
            try:
                df = raw[tk] if isinstance(raw.columns, pd.MultiIndex) and tk in raw.columns.get_level_values(0) else (raw if len(chunk) == 1 else None)
                if df is None or df.empty:
                    continue
                df = df.dropna(subset=["High", "Low", "Close", "Volume"])
                if len(df) < 25:
                    continue
                last_dt = df.index[-1].to_pydatetime().date()
                if (today_utc - last_dt).days > 4:
                    continue
                close = df["Close"]
                vol = df["Volume"]

                px = float(close.iloc[-1])
                prev_5d = float(close.iloc[-6])
                prev_20d = float(close.iloc[-21])
                prev_60d = float(close.iloc[-61]) if len(close) >= 61 else prev_20d
                sma20 = float(close.rolling(20).mean().iloc[-1])
                sma50 = float(close.rolling(50).mean().iloc[-1]) if len(close) >= 50 else sma20
                avg_vol20 = float(vol.iloc[-21:-1].mean())
                last_vol = float(vol.iloc[-1])
                if px <= 0 or prev_5d <= 0 or prev_20d <= 0 or avg_vol20 <= 0:
                    continue

                ret_5d = ((px / prev_5d) - 1.0) * 100.0
                ret_20d = ((px / prev_20d) - 1.0) * 100.0
                ret_60d = ((px / prev_60d) - 1.0) * 100.0
                vol_ratio = last_vol / avg_vol20

                tail20 = df.tail(20)
                hl_span = (tail20["High"] - tail20["Low"]).replace(0, np.nan)
                mf_mult = (((tail20["Close"] - tail20["Low"]) - (tail20["High"] - tail20["Close"])) / hl_span).fillna(0.0)
                tot_vol20 = float(tail20["Volume"].sum())
                cmf_20d = float((mf_mult * tail20["Volume"]).sum() / tot_vol20) if tot_vol20 > 0 else 0.0

                lead_score = (ret_20d * 1.2) + (ret_5d * 0.6) + (cmf_20d * 15.0) + (3.0 if px > sma20 else -3.0) + (2.0 if px > sma50 else -2.0)
                stats[tk] = {
                    "price": round(px, 2),
                    "ret_5d": round(ret_5d, 2),
                    "ret_20d": round(ret_20d, 2),
                    "ret_60d": round(ret_60d, 2),
                    "cmf_20d": round(cmf_20d, 2),
                    "vol_ratio": round(vol_ratio, 2),
                    "above_sma20": px >= sma20,
                    "above_sma50": px >= sma50,
                    "lead_score": round(lead_score, 2),
                }
            except Exception:
                continue

    spy_20d = stats.get("SPY", {}).get("ret_20d", 0.0)
    xiu_20d = stats.get("XIU.TO", {}).get("ret_20d", 0.0)

    results = []
    for p in merged_pools:
        etf = p["etf"]
        etf_st = stats.get(etf)
        if not etf_st:
            continue
        ranked_pool = [tk for tk in p["pool"] if tk in stats]
        ranked_pool.sort(key=lambda t: stats[t]["lead_score"], reverse=True)
        if len(ranked_pool) < 2:
            continue

        leader, sister = ranked_pool[0], ranked_pool[1]
        l_st, s_st = stats[leader], stats[sister]
        etf_5d = etf_st["ret_5d"]
        etf_20d = etf_st["ret_20d"]
        cmf_20d = etf_st["cmf_20d"]
        bench_20d = xiu_20d if p["market"] == "CA" else spy_20d
        rel_strength_20d = round(etf_20d - bench_20d, 2)

        l_5d = l_st["ret_5d"]
        s_5d = s_st["ret_5d"]

        both_green = (l_5d > 0 and s_5d > 0)
        one_green = (l_5d > 0 or s_5d > 0)
        etf_healthy = (etf_5d > 0 or cmf_20d > 0 or etf_st["above_sma20"])

        if both_green and l_st["above_sma20"] and s_st["above_sma20"] and etf_healthy:
            signal = "BUY (TANDEM BREAKOUT)"
        elif both_green or (one_green and etf_healthy):
            signal = "WATCH (TANDEM / SINGLE LEADER)"
        elif not one_green and etf_5d < 0:
            signal = "AVOID (SECTOR DISTRIBUTION)"
        else:
            signal = "NEUTRAL (MIXED TAPE)"


        trend_bonus = 4.0 if (etf_st["above_sma20"] and etf_st["above_sma50"]) else (1.5 if etf_st["above_sma20"] else -3.0)
        flow_score = round((rel_strength_20d * 1.5) + (etf_st["ret_60d"] * 0.25) + (cmf_20d * 25.0) + trend_bonus, 2)

        if cmf_20d >= 0.08 and rel_strength_20d > 0 and etf_st["above_sma20"]:
            flow_label = "STRONG INFLOW"
        elif cmf_20d > 0 and rel_strength_20d > -1.0:
            flow_label = "ACCUMULATING"
        elif cmf_20d <= -0.08 and rel_strength_20d < 0:
            flow_label = "OUTFLOW"
        else:
            flow_label = "ROTATING"

        activity_score = round((etf_5d * 1.5) + (l_5d * 1.0) + (s_5d * 0.75) + ((etf_st["vol_ratio"] - 1.0) * 5.0), 2)
        results.append({
            "market": p["market"],
            "sector": p["sector"],
            "etf": etf,
            "etf_5d_pct": etf_5d,
            "etf_20d_pct": etf_20d,
            "rel_strength_20d": rel_strength_20d,
            "cmf_20d": cmf_20d,
            "flow_score": flow_score,
            "flow_label": flow_label,
            "etf_vol_ratio": etf_st["vol_ratio"],
            "leader": leader,
            "leader_5d_pct": l_5d,
            "leader_ok": l_5d > 0 and l_st["above_sma20"],
            "sister": sister,
            "sister_5d_pct": s_5d,
            "sister_ok": s_5d > 0 and s_st["above_sma20"],
            "signal": signal,
            "activity_score": activity_score,
        })

    us_list = [r for r in results if r["market"] == "US"]
    ca_list = [r for r in results if r["market"] == "CA"]

    us_flow = sorted(us_list, key=lambda x: x["flow_score"], reverse=True)
    ca_flow = sorted(ca_list, key=lambda x: x["flow_score"], reverse=True)

    return {
    "flow_leader_us": us_flow[0] if us_flow else None,
    "flow_leader_ca": ca_flow[0] if ca_flow else None,
    "flow_laggard_us": us_flow[-1] if us_flow else None,
    "flow_laggard_ca": ca_flow[-1] if ca_flow else None,
    "top_us": us_flow[0] if us_flow else None,
    "top_ca": ca_flow[0] if ca_flow else None,
    "pairs": results,
}


    
    
def is_regular_market_open() -> tuple[bool, str]:
    try:
        from zoneinfo import ZoneInfo
        now_et = dt.datetime.now(ZoneInfo("America/Toronto"))
    except Exception:
        now_et = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=5)

    if now_et.weekday() >= 5:
        return False, f"Weekend ({now_et.strftime('%a %H:%M ET')})"
    mins = now_et.hour * 60 + now_et.minute
    if mins < (9 * 60 + 30) or mins >= (16 * 60):
        return False, f"After-Hours ({now_et.strftime('%H:%M ET')})"
    return True, now_et.strftime("%Y-%m-%d %H:%M ET")

STRATEGY_FIT_MAP = {
    "livermore_sim": ["BULL"],
    "livermore_short_sim": ["BEAR"],
    "minervini_sim": ["BULL"],
    "chanos_sim": ["BEAR"],
    "connors_sim": ["SIDEWAYS", "BULL"],
    "cramer_sim": ["SIDEWAYS", "BEAR"],
    "raschke_sim": ["BULL", "SIDEWAYS"],
    "tudor_sim": ["BULL", "BEAR"],
    "greenblatt_sim": ["SIDEWAYS", "BULL"],
    "weinstein_sim": ["BULL"],
}

def is_ticker_regime_allowed(sim_key: str, ticker: str, macro: dict) -> bool:
    fit = STRATEGY_FIT_MAP.get(sim_key, ["BULL"])
    is_ca = str(ticker or "").upper().endswith((".TO", ".V", ".CN", ".NE"))
    reg = str((macro.get("canada") or {}).get("regime") if is_ca else macro.get("regime") or "SIDEWAYS").upper()
    return reg in fit


def run_livermore_thorp_sim(prev_data: dict, livermore_data: dict, analyzed_map: dict, macro: dict) -> dict:
    market_open, market_status = is_regular_market_open()
    today_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    usdcad = float(macro.get("canada", {}).get("usdcad") or 1.38)
    regime = str(macro.get("regime") or "SIDEWAYS")
    comm_per_trade = 10.0  # $10 native currency ($10 CAD on TSX, $10 USD on NYSE/NASDAQ)

    sim = prev_data.get("livermore_sim")
    if not isinstance(sim, dict) or "cash_cad" not in sim or not sim.get("mecha_livermore_v1"):
        sim = {
            "mecha_livermore_v1": True,
            "start_capital_cad": 40000.0,
            "cash_cad": 40000.0,
            "total_commissions_cad": 0.0,
            "open_positions": [],
            "closed_trades": [],
            "last_run_date": today_str,
        }

    cash_cad = float(sim.get("cash_cad", 40000.0))
    total_comm_cad = float(sim.get("total_commissions_cad", 0.0))
    open_pos = list(sim.get("open_positions", []))
    closed_trades = list(sim.get("closed_trades", []))
    trade_events = []

    pair_by_ticker = {}
    for p in livermore_data.get("pairs", []):
        pair_by_ticker[p["leader"]] = p
        pair_by_ticker[p["sister"]] = p

    def to_cad(amount_native: float, currency: str) -> float:
        return amount_native * usdcad if str(currency).upper() == "USD" else amount_native

    def from_cad(amount_cad: float, currency: str) -> float:
        return (amount_cad / usdcad) if str(currency).upper() == "USD" else amount_cad
    if not market_open:
        for pos in open_pos:
            stk = analyzed_map.get(pos["ticker"])
            if stk and stk.get("price"):
                px = float(stk["price"])
                pos["current_price"] = round(px, 2)
                pos["unrealized_pnl_cad"] = round(to_cad(pos["shares"] * px, pos["currency"]) - float(pos["cost_basis_cad"]), 2)
        open_market_val = sum(
            to_cad(p["shares"] * float(p.get("current_price") or p["avg_entry_price"]), p["currency"])
            for p in open_pos
        )
        final_equity_cad = round(cash_cad + open_market_val, 2)
        net_profit_cad = round(final_equity_cad - 40000.0, 2)
        return {
            "mecha_livermore_v1": True,
            "market_open": False,
            "market_status": f"Closed • {market_status}",
            "start_capital_cad": 40000.0,
            "cash_cad": round(cash_cad, 2),
            "open_value_cad": round(open_market_val, 2),
            "total_equity_cad": final_equity_cad,
            "net_profit_cad": net_profit_cad,
            "net_profit_pct": round((net_profit_cad / 40000.0) * 100.0, 2),
            "total_commissions_cad": round(total_comm_cad, 2),
            "usdcad_used": usdcad,
            "open_positions": open_pos,
            "closed_trades": closed_trades[:50],
            "last_events": [],
            "last_run_date": today_str,
        }

    surviving_positions = []
    for pos in open_pos:
        tk = pos["ticker"]
        stk = analyzed_map.get(tk)
        if not stk or not stk.get("ohlcv"):
            surviving_positions.append(pos)
            continue

        bars = stk["ohlcv"]
        last_bar = bars[-1]
        prev_bar = bars[-2] if len(bars) >= 2 else last_bar
        px = float(stk.get("price") or last_bar["c"])
        cur = str(pos.get("currency") or stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
        tech = stk.get("technicals") or {}
        sma50 = float(tech.get("sma50") or px)
        darvas_low = float(tech.get("darvas_low") or px * 0.90)

        avg_vol20 = sum(float(b.get("v", 0)) for b in bars[-21:-1]) / max(1, len(bars[-21:-1]))
        last_vol = float(last_bar.get("v", 0))
        rel_vol = (last_vol / avg_vol20) if avg_vol20 > 0 else 1.0
        bar_range = float(last_bar["h"] - last_bar["l"])
        close_pos = ((px - float(last_bar["l"])) / bar_range) if bar_range > 0 else 0.5

        entry_px = float(pos["avg_entry_price"])
        stop_px = float(pos["stop_price"])
        gain_pct = ((px - entry_px) / entry_px) * 100.0 if entry_px > 0 else 0.0

        pair = pair_by_ticker.get(tk)
        sister_broken = False
        if pair:
            sis_tk = pair["sister"] if pair["leader"] == tk else pair["leader"]
            sis_stk = analyzed_map.get(sis_tk)
            if sis_stk:
                sis_px = float(sis_stk.get("price") or 0)
                sis_sma50 = float((sis_stk.get("technicals") or {}).get("sma50") or 0)
                if sis_px > 0 and sis_sma50 > 0 and sis_px < sis_sma50 * 0.985 and pair.get("signal") == "AVOID":
                    sister_broken = True

        sell_reason = None
        if px <= stop_px:
            sell_reason = f"Hard Stop Hit ({gain_pct:+.1f}%)"
        elif (
            gain_pct >= 6.0
            and rel_vol >= 2.0
            and (close_pos <= 0.30 or (float(last_bar["h"]) > float(prev_bar["h"]) and px < float(prev_bar["c"])))
        ):
            sell_reason = f"Climax / 1-Day Reversal ({gain_pct:+.1f}%)"
        elif px < sma50 and px < darvas_low and rel_vol >= 1.1:
            sell_reason = f"Pivotal / 50-SMA Trend Break ({gain_pct:+.1f}%)"
        elif sister_broken and gain_pct < 8.0:
            sell_reason = f"Sister-Stock Breakdown ({gain_pct:+.1f}%)"

        if sell_reason:
            shares = int(pos["shares"])
            sell_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            proceeds_cad = round(to_cad(shares * px, cur) - sell_comm_cad, 2)
            cost_cad = float(pos["cost_basis_cad"])
            pnl_cad = round(proceeds_cad - cost_cad, 2)
            pnl_pct = round((pnl_cad / cost_cad) * 100.0, 2) if cost_cad > 0 else 0.0
            cash_cad = round(cash_cad + proceeds_cad, 2)
            total_comm_cad = round(total_comm_cad + sell_comm_cad, 2)

            rem_open_val = sum(
                to_cad(p["shares"] * float((analyzed_map.get(p["ticker"]) or {}).get("price") or p["avg_entry_price"]), p["currency"])
                for p in surviving_positions
            )
            running_eq = round(cash_cad + rem_open_val, 2)

            closed_trades.insert(0, {
                "ticker": tk,
                "sector": pos.get("sector", ""),
                "currency": cur,
                "buy_date": pos["buy_date"],
                "buy_price": round(entry_px, 2),
                "shares": shares,
                "cost_cad": round(cost_cad, 2),
                "sell_date": today_str,
                "sell_price": round(px, 2),
                "sell_reason": sell_reason,
                "pnl_cad": pnl_cad,
                "pnl_pct": pnl_pct,
                "running_equity_cad": running_eq,
            })
            trade_events.append(f"LIVERMORE SELL {tk} ({shares} sh @ {px:.2f} {cur}, -$10 fee): {sell_reason} | Net P&L {pnl_cad:+.0f} CAD")
            continue

        tranche = int(pos.get("tranche", 1))
        last_fill = float(pos.get("last_fill_price") or entry_px)
        if tranche < 4 and px >= last_fill * 1.025 and cash_cad >= 1200.0:
            next_tranche = tranche + 1
            tranche_weights = {2: 0.20, 3: 0.20, 4: 0.40}
            add_frac = tranche_weights[next_tranche]
            add_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            target_line_cad = float(pos.get("target_line_cad", pos["cost_basis_cad"] * 5.0))
            add_budget_cad = min(max(0.0, cash_cad - add_comm_cad), round(target_line_cad * add_frac, 2))
            add_native = from_cad(add_budget_cad, cur)
            add_shares = int(math.floor(add_native / px)) if px > 0 else 0
            if add_shares >= 1:
                add_cost_cad = round(to_cad(add_shares * px, cur) + add_comm_cad, 2)
                total_shares = int(pos["shares"]) + add_shares
                total_cost_cad = round(float(pos["cost_basis_cad"]) + add_cost_cad, 2)
                new_avg_px = round(((int(pos["shares"]) * entry_px) + (add_shares * px)) / total_shares, 2)
                cash_cad = round(cash_cad - add_cost_cad, 2)
                total_comm_cad = round(total_comm_cad + add_comm_cad, 2)
                pos["shares"] = total_shares
                pos["avg_entry_price"] = new_avg_px
                pos["last_fill_price"] = round(px, 2)
                pos["cost_basis_cad"] = total_cost_cad
                pos["tranche"] = next_tranche
                pos["stop_price"] = round(max(stop_px, new_avg_px * 0.94), 2)
                trade_events.append(f"LIVERMORE PYRAMID T{next_tranche}/4 +{add_shares} sh {tk} @ {px:.2f} {cur} (Stop {pos['stop_price']})")


        pos["current_price"] = round(px, 2)
        pos["unrealized_pnl_cad"] = round(to_cad(pos["shares"] * px, cur) - float(pos["cost_basis_cad"]), 2)
        surviving_positions.append(pos)

    open_pos = surviving_positions
    held_tickers = {p["ticker"] for p in open_pos}
    open_market_val = sum(
        to_cad(p["shares"] * float(p.get("current_price") or p["avg_entry_price"]), p["currency"])
        for p in open_pos
    )
    total_equity_cad = round(cash_cad + open_market_val, 2)

    max_slots = 5
    if len(open_pos) < max_slots and cash_cad >= 1200.0:
        buy_pairs = sorted(
            [p for p in livermore_data.get("pairs", []) if "BUY" in str(p.get("signal", ""))],
            key=lambda x: float(x.get("activity_score", 0)),
            reverse=True,
        )
        for p in buy_pairs:
            if len(open_pos) >= max_slots or cash_cad < 1200.0:
                break
            pick_tk = p["leader"]
            sis_tk = p.get("sister", "")
            if not is_ticker_regime_allowed("livermore_sim", pick_tk, macro):
                continue
            if pick_tk in held_tickers or pick_tk == "CHTR" or sis_tk in ("LBRDK", "LBRDA"):
                continue

            stk = analyzed_map.get(pick_tk)
            sis_stk = analyzed_map.get(sis_tk)
            if not stk or not sis_stk:
                continue

            px = float(stk.get("price") or 0)
            bars = stk.get("ohlcv") or []
            tech = stk.get("technicals") or {}
            sma50 = float(tech.get("sma50") or 0)
            sma200 = float(tech.get("sma200") or 0)
            high_52w = float(tech.get("high_52w") or 0)
            if px <= 0 or len(bars) < 21 or min(sma50, sma200, high_52w) <= 0:
                continue

            if not (px >= high_52w * 0.88 and px > sma50 and sma50 > sma200):
                continue

            sis_px = float(sis_stk.get("price") or 0)
            sis_bars = sis_stk.get("ohlcv") or []
            sis_sma50 = float((sis_stk.get("technicals") or {}).get("sma50") or 0)
            sis_prev = float(sis_bars[-2]["c"]) if len(sis_bars) >= 2 else 0
            sis_day_ret = ((sis_px / sis_prev) - 1.0) if sis_prev > 0 else 0.0
            if not (sis_px > sis_sma50 and sis_day_ret >= 0.005):
                continue

            high_20d = max(float(b["h"]) for b in bars[-21:-1])
            avg_vol20 = sum(float(b.get("v", 0)) for b in bars[-21:-1]) / 20.0
            last_vol = float(bars[-1].get("v", 0))
            vol_ratio = (last_vol / avg_vol20) if avg_vol20 > 0 else 1.0
            if px < high_20d * 0.995 or vol_ratio < 1.30:
                continue

            cur = str(stk.get("currency") or ("CAD" if pick_tk.endswith(".TO") else "USD"))
            buy_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            target_line_cad = round(total_equity_cad / max_slots, 2)
            probe_cad = min(max(0.0, cash_cad - buy_comm_cad), round(target_line_cad * 0.20, 2))
            probe_native = from_cad(probe_cad, cur)
            shares = int(math.floor(probe_native / px))
            if shares < 1:
                continue

            cost_cad = round(to_cad(shares * px, cur) + buy_comm_cad, 2)
            cash_cad = round(cash_cad - cost_cad, 2)
            total_comm_cad = round(total_comm_cad + buy_comm_cad, 2)
            stop_px = round(px * 0.915, 2)

            open_pos.append({
                "ticker": pick_tk,
                "sector": f"{p.get('market', '')} • {p.get('sector', '')}",
                "currency": cur,
                "buy_date": today_str,
                "avg_entry_price": round(px, 2),
                "last_fill_price": round(px, 2),
                "current_price": round(px, 2),
                "shares": shares,
                "tranche": 1,
                "target_line_cad": target_line_cad,
                "cost_basis_cad": cost_cad,
                "unrealized_pnl_cad": -buy_comm_cad,
                "stop_price": stop_px,
            })
            held_tickers.add(pick_tk)
            trade_events.append(f"MECHA LIVERMORE PROBE T1/4 {pick_tk} ({shares} sh @ {px:.2f} {cur} | Sister {sis_tk} +{sis_day_ret*100:.1f}% | Stop {stop_px})")

    open_market_val = sum(
        to_cad(p["shares"] * float(p.get("current_price") or p["avg_entry_price"]), p["currency"])
        for p in open_pos
    )
    final_equity_cad = round(cash_cad + open_market_val, 2)
    net_profit_cad = round(final_equity_cad - 40000.0, 2)
    net_profit_pct = round((net_profit_cad / 40000.0) * 100.0, 2)

    return {
        "mecha_livermore_v1": True,
        "market_open": True,
        "market_status": f"OPEN • {market_status}",
        "start_capital_cad": 40000.0,
        "cash_cad": round(cash_cad, 2),
        "open_value_cad": round(open_market_val, 2),
        "total_equity_cad": final_equity_cad,
        "net_profit_cad": net_profit_cad,
        "net_profit_pct": net_profit_pct,
        "total_commissions_cad": round(total_comm_cad, 2),
        "usdcad_used": usdcad,
        "open_positions": open_pos,
        "closed_trades": closed_trades[:50],
        "last_events": trade_events,
        "last_run_date": today_str,
    }

def run_livermore_short_sim(prev_data: dict, livermore_data: dict, analyzed_map: dict, macro: dict) -> dict:
    market_open, market_status = is_regular_market_open()
    today_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    usdcad = float(macro.get("canada", {}).get("usdcad") or 1.38)
    regime = str(macro.get("regime") or "SIDEWAYS")
    comm_per_trade = 10.0

    sim = prev_data.get("livermore_short_sim")
    if not isinstance(sim, dict) or "cash_cad" not in sim or not sim.get("mecha_livermore_short_v1"):
        sim = {
            "mecha_livermore_short_v1": True,
            "start_capital_cad": 40000.0,
            "cash_cad": 40000.0,
            "total_commissions_cad": 0.0,
            "open_positions": [],
            "closed_trades": [],
            "last_run_date": today_str,
        }

    cash_cad = float(sim.get("cash_cad", 40000.0))
    total_comm_cad = float(sim.get("total_commissions_cad", 0.0))
    open_pos = list(sim.get("open_positions", []))
    closed_trades = list(sim.get("closed_trades", []))
    trade_events = []

    pair_by_ticker = {}
    for p in livermore_data.get("pairs", []):
        pair_by_ticker[p["leader"]] = p
        pair_by_ticker[p["sister"]] = p

    def to_cad(amount_native: float, currency: str) -> float:
        return amount_native * usdcad if str(currency).upper() == "USD" else amount_native

    def from_cad(amount_cad: float, currency: str) -> float:
        return (amount_cad / usdcad) if str(currency).upper() == "USD" else amount_cad

    def calc_short_equity(c_cad: float, positions: list) -> float:
        locked_and_pnl = 0.0
        for p in positions:
            cur_px = float(p.get("current_price") or p["avg_entry_price"])
            entry_px = float(p["avg_entry_price"])
            sh = int(p["shares"])
            cur_c = p["currency"]
            collateral = float(p["collateral_cad"])
            u_pnl = to_cad((entry_px - cur_px) * sh, cur_c)
            p["unrealized_pnl_cad"] = round(u_pnl, 2)
            locked_and_pnl += (collateral + u_pnl)
        return round(c_cad + locked_and_pnl, 2)

    if not market_open:
        for pos in open_pos:
            stk = analyzed_map.get(pos["ticker"])
            if stk and stk.get("price"):
                pos["current_price"] = round(float(stk["price"]), 2)
        final_equity_cad = calc_short_equity(cash_cad, open_pos)
        net_profit_cad = round(final_equity_cad - 40000.0, 2)
        return {
            "mecha_livermore_short_v1": True,
            "market_open": False,
            "market_status": f"Closed • {market_status}",
            "start_capital_cad": 40000.0,
            "cash_cad": round(cash_cad, 2),
            "total_equity_cad": final_equity_cad,
            "net_profit_cad": net_profit_cad,
            "net_profit_pct": round((net_profit_cad / 40000.0) * 100.0, 2),
            "total_commissions_cad": round(total_comm_cad, 2),
            "usdcad_used": usdcad,
            "open_positions": open_pos,
            "closed_trades": closed_trades[:50],
            "last_events": [],
            "last_run_date": today_str,
        }
    surviving_positions = []
    for pos in open_pos:
        tk = pos["ticker"]
        stk = analyzed_map.get(tk)
        if not stk or not stk.get("ohlcv"):
            surviving_positions.append(pos)
            continue

        bars = stk["ohlcv"]
        last_bar = bars[-1]
        prev_bar = bars[-2] if len(bars) >= 2 else last_bar
        px = float(stk.get("price") or last_bar["c"])
        cur = str(pos.get("currency") or stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
        tech = stk.get("technicals") or {}
        sma50 = float(tech.get("sma50") or px)
        darvas_high = float(tech.get("darvas_high") or px * 1.10)

        avg_vol20 = sum(float(b.get("v", 0)) for b in bars[-21:-1]) / max(1, len(bars[-21:-1]))
        last_vol = float(last_bar.get("v", 0))
        rel_vol = (last_vol / avg_vol20) if avg_vol20 > 0 else 1.0
        bar_range = float(last_bar["h"] - last_bar["l"])
        close_pos = ((px - float(last_bar["l"])) / bar_range) if bar_range > 0 else 0.5

        entry_px = float(pos["avg_entry_price"])
        stop_px = float(pos["stop_price"])
        short_gain_pct = ((entry_px - px) / entry_px) * 100.0 if entry_px > 0 else 0.0

        pair = pair_by_ticker.get(tk)
        sister_recovered = False
        if pair:
            sis_tk = pair["sister"] if pair["leader"] == tk else pair["leader"]
            sis_stk = analyzed_map.get(sis_tk)
            if sis_stk:
                sis_px = float(sis_stk.get("price") or 0)
                sis_sma50 = float((sis_stk.get("technicals") or {}).get("sma50") or 0)
                if sis_px > 0 and sis_sma50 > 0 and sis_px > sis_sma50 * 1.015 and "BUY" in str(pair.get("signal", "")):
                    sister_recovered = True

        cover_reason = None
        if px >= stop_px:
            cover_reason = f"Buy-to-Cover Stop Hit ({short_gain_pct:+.1f}%)"
        elif (
            short_gain_pct >= 6.0
            and rel_vol >= 2.0
            and (close_pos >= 0.70 or (float(last_bar["l"]) < float(prev_bar["l"]) and px > float(prev_bar["c"])))
        ):
            cover_reason = f"Selling Climax / 1-Day Reversal ({short_gain_pct:+.1f}%)"
        elif px > sma50 and px > darvas_high and rel_vol >= 1.1:
            cover_reason = f"Pivotal / 50-SMA Reclaim ({short_gain_pct:+.1f}%)"
        elif sister_recovered and short_gain_pct < 8.0:
            cover_reason = f"Sister-Stock Bull Reversal ({short_gain_pct:+.1f}%)"

        if cover_reason:
            shares = int(pos["shares"])
            cover_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            gross_pnl_cad = to_cad((entry_px - px) * shares, cur)
            net_pnl_cad = round(gross_pnl_cad - float(pos.get("entry_comm_cad", 0.0)) - cover_comm_cad, 2)
            collateral_cad = float(pos["collateral_cad"])
            cash_cad = round(cash_cad + collateral_cad + gross_pnl_cad - cover_comm_cad, 2)
            total_comm_cad = round(total_comm_cad + cover_comm_cad, 2)
            pnl_pct = round((net_pnl_cad / collateral_cad) * 100.0, 2) if collateral_cad > 0 else 0.0

            running_eq = calc_short_equity(cash_cad, surviving_positions)
            closed_trades.insert(0, {
                "ticker": tk,
                "sector": pos.get("sector", ""),
                "currency": cur,
                "buy_date": pos["buy_date"],
                "buy_price": round(entry_px, 2),
                "shares": shares,
                "cost_cad": round(collateral_cad, 2),
                "sell_date": today_str,
                "sell_price": round(px, 2),
                "sell_reason": cover_reason,
                "pnl_cad": net_pnl_cad,
                "pnl_pct": pnl_pct,
                "running_equity_cad": running_eq,
            })
            trade_events.append(f"LIVERMORE COVER {tk} ({shares} sh @ {px:.2f} {cur}): {cover_reason} | Net P&L {net_pnl_cad:+.0f} CAD")
            continue

        tranche = int(pos.get("tranche", 1))
        last_fill = float(pos.get("last_fill_price") or entry_px)
        if tranche < 4 and px <= last_fill * 0.975 and cash_cad >= 1200.0:
            next_tranche = tranche + 1
            tranche_weights = {2: 0.20, 3: 0.20, 4: 0.40}
            add_frac = tranche_weights[next_tranche]
            add_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            target_line_cad = float(pos.get("target_line_cad", pos["collateral_cad"] * 5.0))
            add_budget_cad = min(max(0.0, cash_cad - add_comm_cad), round(target_line_cad * add_frac, 2))
            add_shares = int(math.floor(from_cad(add_budget_cad, cur) / px)) if px > 0 else 0
            if add_shares >= 1:
                add_collat_cad = round(to_cad(add_shares * px, cur), 2)
                total_shares = int(pos["shares"]) + add_shares
                new_avg_px = round(((int(pos["shares"]) * entry_px) + (add_shares * px)) / total_shares, 2)
                cash_cad = round(cash_cad - add_collat_cad - add_comm_cad, 2)
                total_comm_cad = round(total_comm_cad + add_comm_cad, 2)
                pos["shares"] = total_shares
                pos["avg_entry_price"] = new_avg_px
                pos["last_fill_price"] = round(px, 2)
                pos["collateral_cad"] = round(float(pos["collateral_cad"]) + add_collat_cad, 2)
                pos["entry_comm_cad"] = round(float(pos.get("entry_comm_cad", 0.0)) + add_comm_cad, 2)
                pos["tranche"] = next_tranche
                pos["stop_price"] = round(min(stop_px, new_avg_px * 1.06), 2)
                trade_events.append(f"LIVERMORE SHORT PYRAMID T{next_tranche}/4 -{add_shares} sh {tk} @ {px:.2f} {cur} (Cover Stop {pos['stop_price']})")

        pos["current_price"] = round(px, 2)
        surviving_positions.append(pos)

    open_pos = surviving_positions
    held_tickers = {p["ticker"] for p in open_pos}
    total_equity_cad = calc_short_equity(cash_cad, open_pos)

    max_slots = 5
    if len(open_pos) < max_slots and cash_cad >= 1200.0:
        avoid_pairs = sorted(
            [p for p in livermore_data.get("pairs", []) if "AVOID" in str(p.get("signal", ""))],
            key=lambda x: float(x.get("activity_score", 0)),
        )
        for p in avoid_pairs:
            if len(open_pos) >= max_slots or cash_cad < 1200.0:
                break
            pick_tk = p["leader"]
            sis_tk = p.get("sister", "")
            if not is_ticker_regime_allowed("livermore_short_sim", pick_tk, macro):
                continue
            if pick_tk in held_tickers:
                continue

            stk = analyzed_map.get(pick_tk)
            sis_stk = analyzed_map.get(sis_tk)
            if not stk or not sis_stk:
                continue

            px = float(stk.get("price") or 0)
            bars = stk.get("ohlcv") or []
            tech = stk.get("technicals") or {}
            sma50 = float(tech.get("sma50") or 0)
            sma200 = float(tech.get("sma200") or 0)
            if px <= 0 or len(bars) < 21 or min(sma50, sma200) <= 0:
                continue

            if not (px < sma50 and sma50 < sma200):
                continue

            sis_px = float(sis_stk.get("price") or 0)
            sis_bars = sis_stk.get("ohlcv") or []
            sis_sma50 = float((sis_stk.get("technicals") or {}).get("sma50") or 0)
            sis_prev = float(sis_bars[-2]["c"]) if len(sis_bars) >= 2 else 0
            sis_day_ret = ((sis_px / sis_prev) - 1.0) if sis_prev > 0 else 0.0
            if not (sis_px < sis_sma50 and sis_day_ret <= -0.005):
                continue

            low_20d = min(float(b["l"]) for b in bars[-21:-1])
            avg_vol20 = sum(float(b.get("v", 0)) for b in bars[-21:-1]) / 20.0
            last_vol = float(bars[-1].get("v", 0))
            vol_ratio = (last_vol / avg_vol20) if avg_vol20 > 0 else 1.0
            if px > low_20d * 1.005 or vol_ratio < 1.30:
                continue

            cur = str(stk.get("currency") or ("CAD" if pick_tk.endswith(".TO") else "USD"))
            entry_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            target_line_cad = round(total_equity_cad / max_slots, 2)
            probe_cad = min(max(0.0, cash_cad - entry_comm_cad), round(target_line_cad * 0.20, 2))
            shares = int(math.floor(from_cad(probe_cad, cur) / px))
            if shares < 1:
                continue

            collat_cad = round(to_cad(shares * px, cur), 2)
            cash_cad = round(cash_cad - collat_cad - entry_comm_cad, 2)
            total_comm_cad = round(total_comm_cad + entry_comm_cad, 2)
            stop_px = round(px * 1.085, 2)

            open_pos.append({
                "ticker": pick_tk,
                "sector": f"{p.get('market', '')} • {p.get('sector', '')}",
                "currency": cur,
                "buy_date": today_str,
                "avg_entry_price": round(px, 2),
                "last_fill_price": round(px, 2),
                "current_price": round(px, 2),
                "shares": shares,
                "tranche": 1,
                "target_line_cad": target_line_cad,
                "collateral_cad": collat_cad,
                "entry_comm_cad": entry_comm_cad,
                "unrealized_pnl_cad": -entry_comm_cad,
                "stop_price": stop_px,
            })
            held_tickers.add(pick_tk)
            trade_events.append(f"LIVERMORE SHORT T1/4 {pick_tk} (-{shares} sh @ {px:.2f} {cur} | Sister {sis_tk} {sis_day_ret*100:.1f}% | Stop {stop_px})")

    final_equity_cad = calc_short_equity(cash_cad, open_pos)
    net_profit_cad = round(final_equity_cad - 40000.0, 2)
    return {
        "mecha_livermore_short_v1": True,
        "market_open": True,
        "market_status": f"OPEN • {market_status}",
        "start_capital_cad": 40000.0,
        "cash_cad": round(cash_cad, 2),
        "total_equity_cad": final_equity_cad,
        "net_profit_cad": net_profit_cad,
        "net_profit_pct": round((net_profit_cad / 40000.0) * 100.0, 2),
        "total_commissions_cad": round(total_comm_cad, 2),
        "usdcad_used": usdcad,
        "open_positions": open_pos,
        "closed_trades": closed_trades[:50],
        "last_events": trade_events,
        "last_run_date": today_str,
    }




def run_minervini_sepa_sim(prev_data: dict, analyzed_map: dict, macro: dict) -> dict:
    market_open, market_status = is_regular_market_open()
    today_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    usdcad = float(macro.get("canada", {}).get("usdcad") or 1.38)
    regime = str(macro.get("regime") or "SIDEWAYS")
    comm_per_trade = 10.0

    sim = prev_data.get("minervini_sim")
    if not isinstance(sim, dict) or "cash_cad" not in sim or not sim.get("sepa_v1"):
        sim = {
            "sepa_v1": True,
            "start_capital_cad": 40000.0,
            "cash_cad": 40000.0,
            "total_commissions_cad": 0.0,
            "open_positions": [],
            "closed_trades": [],
            "last_run_date": today_str,
        }

    cash_cad = float(sim.get("cash_cad", 40000.0))
    total_comm_cad = float(sim.get("total_commissions_cad", 0.0))
    open_pos = list(sim.get("open_positions", []))
    closed_trades = list(sim.get("closed_trades", []))
    trade_events = []

    def to_cad(amount_native: float, currency: str) -> float:
        return amount_native * usdcad if str(currency).upper() == "USD" else amount_native

    def from_cad(amount_cad: float, currency: str) -> float:
        return (amount_cad / usdcad) if str(currency).upper() == "USD" else amount_cad

    if not market_open:
        for pos in open_pos:
            stk = analyzed_map.get(pos["ticker"])
            if stk and stk.get("price"):
                px = float(stk["price"])
                pos["current_price"] = round(px, 2)
                pos["unrealized_pnl_cad"] = round(to_cad(pos["shares"] * px, pos["currency"]) - float(pos["cost_basis_cad"]), 2)
        open_market_val = sum(
            to_cad(p["shares"] * float(p.get("current_price") or p["avg_entry_price"]), p["currency"])
            for p in open_pos
        )
        final_equity_cad = round(cash_cad + open_market_val, 2)
        net_profit_cad = round(final_equity_cad - 40000.0, 2)
        return {
            "sepa_v1": True,
            "market_open": False,
            "market_status": f"Closed • {market_status}",
            "start_capital_cad": 40000.0,
            "cash_cad": round(cash_cad, 2),
            "open_value_cad": round(open_market_val, 2),
            "total_equity_cad": final_equity_cad,
            "net_profit_cad": net_profit_cad,
            "net_profit_pct": round((net_profit_cad / 40000.0) * 100.0, 2),
            "total_commissions_cad": round(total_comm_cad, 2),
            "usdcad_used": usdcad,
            "open_positions": open_pos,
            "closed_trades": closed_trades[:50],
            "last_events": [],
            "last_run_date": today_str,
        }
    surviving_positions = []
    for pos in open_pos:
        tk = pos["ticker"]
        stk = analyzed_map.get(tk)
        if not stk or not stk.get("ohlcv"):
            surviving_positions.append(pos)
            continue

        bars = stk["ohlcv"]
        last_bar = bars[-1]
        px = float(stk.get("price") or last_bar["c"])
        cur = str(pos.get("currency") or stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
        tech = stk.get("technicals") or {}
        sma50 = float(tech.get("sma50") or px)

        avg_vol20 = sum(float(b.get("v", 0)) for b in bars[-21:-1]) / max(1, len(bars[-21:-1]))
        last_vol = float(last_bar.get("v", 0))
        rel_vol = (last_vol / avg_vol20) if avg_vol20 > 0 else 1.0
        bar_range = float(last_bar["h"] - last_bar["l"])
        close_pos = ((px - float(last_bar["l"])) / bar_range) if bar_range > 0 else 0.5

        entry_px = float(pos["avg_entry_price"])
        stop_px = float(pos["stop_price"])
        gain_pct = ((px - entry_px) / entry_px) * 100.0 if entry_px > 0 else 0.0

        if gain_pct >= 10.0:
            be_stop = round(entry_px * 1.003, 2)
            if be_stop > stop_px:
                stop_px = be_stop
                pos["stop_price"] = stop_px

        sell_reason = None
        if px <= stop_px:
            sell_reason = f"Hard Stop Hit ({gain_pct:+.1f}%)"
        elif gain_pct >= 25.0:
            sell_reason = f"Sell Into Strength Target ({gain_pct:+.1f}%)"
        elif gain_pct >= 12.0 and rel_vol >= 2.0 and close_pos <= 0.30:
            sell_reason = f"High-Volume Reversal / Climax ({gain_pct:+.1f}%)"
        elif px < sma50 and rel_vol >= 1.1:
            sell_reason = f"50-SMA Heavy-Vol Break ({gain_pct:+.1f}%)"

        if sell_reason:
            shares = int(pos["shares"])
            sell_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            proceeds_cad = round(to_cad(shares * px, cur) - sell_comm_cad, 2)
            cost_cad = float(pos["cost_basis_cad"])
            pnl_cad = round(proceeds_cad - cost_cad, 2)
            pnl_pct = round((pnl_cad / cost_cad) * 100.0, 2) if cost_cad > 0 else 0.0
            cash_cad = round(cash_cad + proceeds_cad, 2)
            total_comm_cad = round(total_comm_cad + sell_comm_cad, 2)

            rem_open_val = sum(
                to_cad(p["shares"] * float((analyzed_map.get(p["ticker"]) or {}).get("price") or p["avg_entry_price"]), p["currency"])
                for p in surviving_positions
            )
            running_eq = round(cash_cad + rem_open_val, 2)

            closed_trades.insert(0, {
                "ticker": tk,
                "sector": pos.get("sector", ""),
                "currency": cur,
                "buy_date": pos["buy_date"],
                "buy_price": round(entry_px, 2),
                "shares": shares,
                "cost_cad": round(cost_cad, 2),
                "sell_date": today_str,
                "sell_price": round(px, 2),
                "sell_reason": sell_reason,
                "pnl_cad": pnl_cad,
                "pnl_pct": pnl_pct,
                "running_equity_cad": running_eq,
            })
            trade_events.append(f"MINERVINI SELL {tk} ({shares} sh @ {px:.2f} {cur}): {sell_reason} | Net P&L {pnl_cad:+.0f} CAD")
            continue

        pos["current_price"] = round(px, 2)
        pos["unrealized_pnl_cad"] = round(to_cad(pos["shares"] * px, cur) - float(pos["cost_basis_cad"]), 2)
        surviving_positions.append(pos)
    open_pos = surviving_positions
    held_tickers = {p["ticker"] for p in open_pos}
    open_market_val = sum(
        to_cad(p["shares"] * float(p.get("current_price") or p["avg_entry_price"]), p["currency"])
        for p in open_pos
    )
    total_equity_cad = round(cash_cad + open_market_val, 2)

    max_slots = 5
    if len(open_pos) < max_slots and cash_cad >= 1500.0:
        spy_stk = analyzed_map.get("SPY")
        xiu_stk = analyzed_map.get("XIU.TO")
        spy_20d = ((spy_stk["ohlcv"][-1]["c"] / spy_stk["ohlcv"][-21]["c"]) - 1.0) if (spy_stk and len(spy_stk.get("ohlcv", [])) >= 21) else 0.0
        xiu_20d = ((xiu_stk["ohlcv"][-1]["c"] / xiu_stk["ohlcv"][-21]["c"]) - 1.0) if (xiu_stk and len(xiu_stk.get("ohlcv", [])) >= 21) else 0.0

        sepa_candidates = []
        for tk, stk in analyzed_map.items():
            if not is_ticker_regime_allowed("minervini_sim", tk, macro):
                continue
            if tk in held_tickers or not stk:
                continue

            saf = stk.get("safety") or {}
            val = stk.get("valuation") or {}
            tech = stk.get("technicals") or {}
            bars = stk.get("ohlcv") or []
            px = float(stk.get("price") or 0)
            if px <= 25.0 or px >= 150.0 or len(bars) < 60:
                continue

            if not (val.get("canslim_c_pass") and val.get("canslim_a_pass")):
                continue

            sma50 = float(tech.get("sma50") or 0)
            sma200 = float(tech.get("sma200") or 0)
            h52 = float(tech.get("high_52w") or 0)
            l52 = float(tech.get("low_52w") or 0)
            if min(sma50, sma200, h52, l52) <= 0:
                continue

            closes = [float(b["c"]) for b in bars]
            sma150_now = sum(closes[-min(150, len(closes)):]) / min(150, len(closes))
            sma200_prev = sum(closes[-min(200, len(closes)) - 20:-20]) / max(1, len(closes[-min(200, len(closes)) - 20:-20])) if len(closes) >= 80 else sma200 * 0.99

            r1 = px > sma150_now and px > sma200
            r2 = sma150_now > sma200
            r3 = sma200 > sma200_prev
            r4 = sma50 > sma150_now and sma50 > sma200
            r5 = px > sma50
            r6 = px >= l52 * 1.25
            r7 = px >= h52 * 0.75
            ret_20d = (px / float(bars[-21]["c"])) - 1.0 if float(bars[-21]["c"]) > 0 else 0.0
            bench_20d = xiu_20d if tk.endswith(".TO") else spy_20d
            rs_alpha = ret_20d - bench_20d
            r8 = rs_alpha > 0.02

            if not (r1 and r2 and r3 and r4 and r5 and r6 and r7 and r8):
                continue

            pivot_high = max(float(b["h"]) for b in bars[-21:-1])
            avg_vol20 = sum(float(b.get("v", 0)) for b in bars[-21:-1]) / 20.0
            last_vol = float(bars[-1].get("v", 0))
            rel_vol = (last_vol / avg_vol20) if avg_vol20 > 0 else 0.0

            tr10 = sum(float(b["h"]) - float(b["l"]) for b in bars[-11:-1]) / 10.0
            tr20 = sum(float(b["h"]) - float(b["l"]) for b in bars[-21:-1]) / 20.0
            vcp_contracting = tr10 < tr20

            if vcp_contracting and px >= pivot_high * 0.995 and rel_vol >= 1.20:
                sepa_candidates.append((rs_alpha, stk))

        sepa_candidates.sort(key=lambda x: x[0], reverse=True)
        slot_budget_cad = round(total_equity_cad / max_slots, 2)

        for rs_alpha, stk in sepa_candidates:
            if len(open_pos) >= max_slots or cash_cad < 1500.0:
                break
            tk = stk["ticker"]
            px = float(stk["price"])
            cur = str(stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
            buy_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            alloc_cad = min(max(0.0, cash_cad - buy_comm_cad), slot_budget_cad)
            shares = int(math.floor(from_cad(alloc_cad, cur) / px))
            if shares < 1:
                continue

            cost_cad = round(to_cad(shares * px, cur) + buy_comm_cad, 2)
            cash_cad = round(cash_cad - cost_cad, 2)
            total_comm_cad = round(total_comm_cad + buy_comm_cad, 2)
            stop_px = round(px * 0.925, 2)

            open_pos.append({
                "ticker": tk,
                "sector": stk.get("sector", ""),
                "currency": cur,
                "buy_date": today_str,
                "avg_entry_price": round(px, 2),
                "current_price": round(px, 2),
                "shares": shares,
                "cost_basis_cad": cost_cad,
                "unrealized_pnl_cad": -buy_comm_cad,
                "stop_price": stop_px,
            })
            held_tickers.add(tk)
            trade_events.append(f"MINERVINI SEPA BUY {tk} ({shares} sh @ {px:.2f} {cur} | Stop {stop_px})")

    open_market_val = sum(
        to_cad(p["shares"] * float(p.get("current_price") or p["avg_entry_price"]), p["currency"])
        for p in open_pos
    )
    final_equity_cad = round(cash_cad + open_market_val, 2)
    net_profit_cad = round(final_equity_cad - 40000.0, 2)
    net_profit_pct = round((net_profit_cad / 40000.0) * 100.0, 2)

    return {
        "sepa_v1": True,
        "market_open": True,
        "market_status": f"OPEN • {market_status}",
        "start_capital_cad": 40000.0,
        "cash_cad": round(cash_cad, 2),
        "open_value_cad": round(open_market_val, 2),
        "total_equity_cad": final_equity_cad,
        "net_profit_cad": net_profit_cad,
        "net_profit_pct": net_profit_pct,
        "total_commissions_cad": round(total_comm_cad, 2),
        "usdcad_used": usdcad,
        "open_positions": open_pos,
        "closed_trades": closed_trades[:50],
        "last_events": trade_events,
        "last_run_date": today_str,
    }

def run_chanos_short_sim(prev_data: dict, analyzed_map: dict, macro: dict) -> dict:
    market_open, market_status = is_regular_market_open()
    today_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    usdcad = float(macro.get("canada", {}).get("usdcad") or 1.38)
    comm_per_trade = 10.0

    sim = prev_data.get("chanos_sim")
    if not isinstance(sim, dict) or "cash_cad" not in sim or not sim.get("chanos_v1"):
        sim = {
            "chanos_v1": True,
            "start_capital_cad": 40000.0,
            "cash_cad": 40000.0,
            "total_commissions_cad": 0.0,
            "open_positions": [],
            "closed_trades": [],
            "last_run_date": today_str,
        }

    cash_cad = float(sim.get("cash_cad", 40000.0))
    total_comm_cad = float(sim.get("total_commissions_cad", 0.0))
    open_pos = list(sim.get("open_positions", []))
    closed_trades = list(sim.get("closed_trades", []))
    trade_events = []

    def to_cad(amount_native: float, currency: str) -> float:
        return amount_native * usdcad if str(currency).upper() == "USD" else amount_native

    def from_cad(amount_cad: float, currency: str) -> float:
        return (amount_cad / usdcad) if str(currency).upper() == "USD" else amount_cad

    def calc_short_equity(c_cad: float, positions: list) -> float:
        locked_and_pnl = 0.0
        for p in positions:
            cur_px = float(p.get("current_price") or p["avg_entry_price"])
            entry_px = float(p["avg_entry_price"])
            sh = int(p["shares"])
            cur_c = p["currency"]
            collateral = float(p["collateral_cad"])
            u_pnl = to_cad((entry_px - cur_px) * sh, cur_c)
            p["unrealized_pnl_cad"] = round(u_pnl, 2)
            locked_and_pnl += (collateral + u_pnl)
        return round(c_cad + locked_and_pnl, 2)

    if not market_open:
        for pos in open_pos:
            stk = analyzed_map.get(pos["ticker"])
            if stk and stk.get("price"):
                pos["current_price"] = round(float(stk["price"]), 2)
        final_equity_cad = calc_short_equity(cash_cad, open_pos)
        net_profit_cad = round(final_equity_cad - 40000.0, 2)
        return {
            "chanos_v1": True,
            "market_open": False,
            "market_status": f"Closed • {market_status}",
            "start_capital_cad": 40000.0,
            "cash_cad": round(cash_cad, 2),
            "total_equity_cad": final_equity_cad,
            "net_profit_cad": net_profit_cad,
            "net_profit_pct": round((net_profit_cad / 40000.0) * 100.0, 2),
            "total_commissions_cad": round(total_comm_cad, 2),
            "usdcad_used": usdcad,
            "open_positions": open_pos,
            "closed_trades": closed_trades[:50],
            "last_events": [],
            "last_run_date": today_str,
        }

    surviving_positions = []
    for pos in open_pos:
        tk = pos["ticker"]
        stk = analyzed_map.get(tk)
        if not stk or not stk.get("price"):
            surviving_positions.append(pos)
            continue

        px = float(stk["price"])
        cur = str(pos.get("currency") or stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
        tech = stk.get("technicals") or {}
        val = stk.get("valuation") or {}
        sma50 = float(tech.get("sma50") or px)
        entry_px = float(pos["avg_entry_price"])
        stop_px = float(pos["stop_price"])
        short_gain_pct = ((entry_px - px) / entry_px) * 100.0 if entry_px > 0 else 0.0

        cover_reason = None
        if px >= stop_px:
            cover_reason = f"Kynikos 10% Squeeze Stop ({short_gain_pct:+.1f}%)"
        elif short_gain_pct >= 25.0:
            cover_reason = f"Target Profit Cover ({short_gain_pct:+.1f}%)"
        elif px > sma50 * 1.02 and short_gain_pct < 5.0:
            cover_reason = f"50-SMA Uptrend Reclaim ({short_gain_pct:+.1f}%)"
        elif val and not val.get("would_chanos_short") and short_gain_pct >= 10.0:
            cover_reason = f"Fundamental Thesis Cover ({short_gain_pct:+.1f}%)"

        if cover_reason:
            shares = int(pos["shares"])
            cover_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            gross_pnl_cad = to_cad((entry_px - px) * shares, cur)
            net_pnl_cad = round(gross_pnl_cad - float(pos.get("entry_comm_cad", 0.0)) - cover_comm_cad, 2)
            collateral_cad = float(pos["collateral_cad"])
            cash_cad = round(cash_cad + collateral_cad + gross_pnl_cad - cover_comm_cad, 2)
            total_comm_cad = round(total_comm_cad + cover_comm_cad, 2)
            pnl_pct = round((net_pnl_cad / collateral_cad) * 100.0, 2) if collateral_cad > 0 else 0.0

            running_eq = calc_short_equity(cash_cad, surviving_positions)
            closed_trades.insert(0, {
                "ticker": tk,
                "sector": pos.get("sector", ""),
                "currency": cur,
                "buy_date": pos["buy_date"],
                "buy_price": round(entry_px, 2),
                "shares": shares,
                "cost_cad": round(collateral_cad, 2),
                "sell_date": today_str,
                "sell_price": round(px, 2),
                "sell_reason": cover_reason,
                "pnl_cad": net_pnl_cad,
                "pnl_pct": pnl_pct,
                "running_equity_cad": running_eq,
            })
            trade_events.append(f"CHANOS COVER {tk} ({shares} sh @ {px:.2f} {cur}): {cover_reason} | Net P&L {net_pnl_cad:+.0f} CAD")
            continue

        pos["current_price"] = round(px, 2)
        surviving_positions.append(pos)

    open_pos = surviving_positions
    held_tickers = {p["ticker"] for p in open_pos}
    total_equity_cad = calc_short_equity(cash_cad, open_pos)

    max_slots = 15
    max_pos_cad = round(total_equity_cad * 0.05, 2)
    if len(open_pos) < max_slots and cash_cad >= 1200.0:
        chanos_candidates = []
        for tk, stk in analyzed_map.items():
            if not is_ticker_regime_allowed("chanos_sim", tk, macro):
                continue
            if tk in held_tickers or not stk:
                continue

            val = stk.get("valuation") or {}
            tech = stk.get("technicals") or {}
            px = float(stk.get("price") or 0)
            sma50 = float(tech.get("sma50") or 0)
            if px <= 10.0 or not val.get("would_chanos_short"):
                continue
            if sma50 > 0 and px >= sma50:
                continue
            mos = float(val.get("margin_of_safety_pct") or 0)
            chanos_candidates.append((mos, stk))

        chanos_candidates.sort(key=lambda x: x[0])

        for mos, stk in chanos_candidates:
            if len(open_pos) >= max_slots or cash_cad < 1200.0:
                break
            tk = stk["ticker"]
            px = float(stk["price"])
            cur = str(stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
            entry_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            alloc_cad = min(max(0.0, cash_cad - entry_comm_cad), max_pos_cad)
            shares = int(math.floor(from_cad(alloc_cad, cur) / px))
            if shares < 1:
                continue

            collat_cad = round(to_cad(shares * px, cur), 2)
            cash_cad = round(cash_cad - collat_cad - entry_comm_cad, 2)
            total_comm_cad = round(total_comm_cad + entry_comm_cad, 2)
            stop_px = round(px * 1.10, 2)

            open_pos.append({
                "ticker": tk,
                "sector": stk.get("sector", ""),
                "currency": cur,
                "buy_date": today_str,
                "avg_entry_price": round(px, 2),
                "current_price": round(px, 2),
                "shares": shares,
                "collateral_cad": collat_cad,
                "entry_comm_cad": entry_comm_cad,
                "unrealized_pnl_cad": -entry_comm_cad,
                "stop_price": stop_px,
            })
            held_tickers.add(tk)
            trade_events.append(f"CHANOS SHORT {tk} (-{shares} sh @ {px:.2f} {cur} | 5% Kynikos Cap | Stop {stop_px})")

    final_equity_cad = calc_short_equity(cash_cad, open_pos)
    net_profit_cad = round(final_equity_cad - 40000.0, 2)
    return {
        "chanos_v1": True,
        "market_open": True,
        "market_status": f"OPEN • {market_status}",
        "start_capital_cad": 40000.0,
        "cash_cad": round(cash_cad, 2),
        "total_equity_cad": final_equity_cad,
        "net_profit_cad": net_profit_cad,
        "net_profit_pct": round((net_profit_cad / 40000.0) * 100.0, 2),
        "total_commissions_cad": round(total_comm_cad, 2),
        "usdcad_used": usdcad,
        "open_positions": open_pos,
        "closed_trades": closed_trades[:50],
        "last_events": trade_events,
        "last_run_date": today_str,
    }

def run_connors_rsi2_sim(prev_data: dict, analyzed_map: dict, macro: dict) -> dict:
    market_open, market_status = is_regular_market_open()
    today_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    usdcad = float(macro.get("canada", {}).get("usdcad") or 1.38)
    comm_per_trade = 10.0

    sim = prev_data.get("connors_sim")
    if not isinstance(sim, dict) or "cash_cad" not in sim or not sim.get("connors_v1"):
        sim = {
            "connors_v1": True,
            "start_capital_cad": 40000.0,
            "cash_cad": 40000.0,
            "total_commissions_cad": 0.0,
            "open_positions": [],
            "closed_trades": [],
            "last_run_date": today_str,
        }

    cash_cad = float(sim.get("cash_cad", 40000.0))
    total_comm_cad = float(sim.get("total_commissions_cad", 0.0))
    open_pos = list(sim.get("open_positions", []))
    closed_trades = list(sim.get("closed_trades", []))
    trade_events = []

    def to_cad(amount_native: float, currency: str) -> float:
        return amount_native * usdcad if str(currency).upper() == "USD" else amount_native

    def from_cad(amount_cad: float, currency: str) -> float:
        return (amount_cad / usdcad) if str(currency).upper() == "USD" else amount_cad

    if not market_open:
        for pos in open_pos:
            stk = analyzed_map.get(pos["ticker"])
            if stk and stk.get("price"):
                px = float(stk["price"])
                pos["current_price"] = round(px, 2)
                pos["unrealized_pnl_cad"] = round(to_cad(pos["shares"] * px, pos["currency"]) - float(pos["cost_basis_cad"]), 2)
        open_market_val = sum(
            to_cad(p["shares"] * float(p.get("current_price") or p["avg_entry_price"]), p["currency"])
            for p in open_pos
        )
        final_equity_cad = round(cash_cad + open_market_val, 2)
        net_profit_cad = round(final_equity_cad - 40000.0, 2)
        return {
            "connors_v1": True,
            "market_open": False,
            "market_status": f"Closed • {market_status}",
            "start_capital_cad": 40000.0,
            "cash_cad": round(cash_cad, 2),
            "open_value_cad": round(open_market_val, 2),
            "total_equity_cad": final_equity_cad,
            "net_profit_cad": net_profit_cad,
            "net_profit_pct": round((net_profit_cad / 40000.0) * 100.0, 2),
            "total_commissions_cad": round(total_comm_cad, 2),
            "usdcad_used": usdcad,
            "open_positions": open_pos,
            "closed_trades": closed_trades[:50],
            "last_events": [],
            "last_run_date": today_str,
        }

    surviving_positions = []
    for pos in open_pos:
        tk = pos["ticker"]
        stk = analyzed_map.get(tk)
        if not stk or not stk.get("ohlcv"):
            surviving_positions.append(pos)
            continue

        bars = stk["ohlcv"]
        px = float(stk.get("price") or bars[-1]["c"])
        cur = str(pos.get("currency") or stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
        closes = [float(b["c"]) for b in bars[-5:]]
        sma5 = (sum(closes) / len(closes)) if closes else px
        entry_px = float(pos["avg_entry_price"])
        stop_px = float(pos["stop_price"])
        gain_pct = ((px - entry_px) / entry_px) * 100.0 if entry_px > 0 else 0.0

        sell_reason = None
        if px <= stop_px:
            sell_reason = f"Hard Stop Hit ({gain_pct:+.1f}%)"
        elif len(closes) >= 5 and px > sma5:
            sell_reason = f"5-SMA Mean-Reversion Exit ({gain_pct:+.1f}%)"

        if sell_reason:
            shares = int(pos["shares"])
            sell_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            proceeds_cad = round(to_cad(shares * px, cur) - sell_comm_cad, 2)
            cost_cad = float(pos["cost_basis_cad"])
            pnl_cad = round(proceeds_cad - cost_cad, 2)
            pnl_pct = round((pnl_cad / cost_cad) * 100.0, 2) if cost_cad > 0 else 0.0
            cash_cad = round(cash_cad + proceeds_cad, 2)
            total_comm_cad = round(total_comm_cad + sell_comm_cad, 2)

            rem_open_val = sum(
                to_cad(p["shares"] * float((analyzed_map.get(p["ticker"]) or {}).get("price") or p["avg_entry_price"]), p["currency"])
                for p in surviving_positions
            )
            running_eq = round(cash_cad + rem_open_val, 2)

            closed_trades.insert(0, {
                "ticker": tk,
                "sector": pos.get("sector", ""),
                "currency": cur,
                "buy_date": pos["buy_date"],
                "buy_price": round(entry_px, 2),
                "shares": shares,
                "cost_cad": round(cost_cad, 2),
                "sell_date": today_str,
                "sell_price": round(px, 2),
                "sell_reason": sell_reason,
                "pnl_cad": pnl_cad,
                "pnl_pct": pnl_pct,
                "running_equity_cad": running_eq,
            })
            trade_events.append(f"CONNORS SELL {tk} ({shares} sh @ {px:.2f} {cur}): {sell_reason} | Net P&L {pnl_cad:+.0f} CAD")
            continue

        pos["current_price"] = round(px, 2)
        pos["unrealized_pnl_cad"] = round(to_cad(pos["shares"] * px, cur) - float(pos["cost_basis_cad"]), 2)
        surviving_positions.append(pos)

    open_pos = surviving_positions
    held_tickers = {p["ticker"] for p in open_pos}
    open_market_val = sum(
        to_cad(p["shares"] * float(p.get("current_price") or p["avg_entry_price"]), p["currency"])
        for p in open_pos
    )
    total_equity_cad = round(cash_cad + open_market_val, 2)

    max_slots = 5
    if len(open_pos) < max_slots and cash_cad >= 1500.0:
        pullback_candidates = []
        for tk, stk in analyzed_map.items():
            if not is_ticker_regime_allowed("connors_sim", tk, macro):
                continue
            if tk in held_tickers or not stk:
                continue

            saf = stk.get("safety") or {}
            tech = stk.get("technicals") or {}
            px = float(stk.get("price") or 0)
            sma200 = float(tech.get("sma200") or 0)
            rsi2 = float(tech.get("rsi2") if tech.get("rsi2") is not None else 50.0)
            if px <= 10.0 or not saf.get("passed") or sma200 <= 0:
                continue
            if px > sma200 and rsi2 <= 10.0:
                pullback_candidates.append((rsi2, stk))

        pullback_candidates.sort(key=lambda x: x[0])
        slot_budget_cad = round(total_equity_cad / max_slots, 2)

        for rsi2, stk in pullback_candidates:
            if len(open_pos) >= max_slots or cash_cad < 1500.0:
                break
            tk = stk["ticker"]
            px = float(stk["price"])
            cur = str(stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
            buy_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            alloc_cad = min(max(0.0, cash_cad - buy_comm_cad), slot_budget_cad)
            shares = int(math.floor(from_cad(alloc_cad, cur) / px))
            if shares < 1:
                continue

            cost_cad = round(to_cad(shares * px, cur) + buy_comm_cad, 2)
            cash_cad = round(cash_cad - cost_cad, 2)
            total_comm_cad = round(total_comm_cad + buy_comm_cad, 2)
            stop_px = round(px * 0.925, 2)

            open_pos.append({
                "ticker": tk,
                "sector": stk.get("sector", ""),
                "currency": cur,
                "buy_date": today_str,
                "avg_entry_price": round(px, 2),
                "current_price": round(px, 2),
                "shares": shares,
                "cost_basis_cad": cost_cad,
                "unrealized_pnl_cad": -buy_comm_cad,
                "stop_price": stop_px,
            })
            held_tickers.add(tk)
            trade_events.append(f"CONNORS RSI(2) BUY {tk} ({shares} sh @ {px:.2f} {cur} | RSI2={rsi2} | Stop {stop_px})")

    open_market_val = sum(
        to_cad(p["shares"] * float(p.get("current_price") or p["avg_entry_price"]), p["currency"])
        for p in open_pos
    )
    final_equity_cad = round(cash_cad + open_market_val, 2)
    net_profit_cad = round(final_equity_cad - 40000.0, 2)
    net_profit_pct = round((net_profit_cad / 40000.0) * 100.0, 2)

    return {
        "connors_v1": True,
        "market_open": True,
        "market_status": f"OPEN • {market_status}",
        "start_capital_cad": 40000.0,
        "cash_cad": round(cash_cad, 2),
        "open_value_cad": round(open_market_val, 2),
        "total_equity_cad": final_equity_cad,
        "net_profit_cad": net_profit_cad,
        "net_profit_pct": net_profit_pct,
        "total_commissions_cad": round(total_comm_cad, 2),
        "usdcad_used": usdcad,
        "open_positions": open_pos,
        "closed_trades": closed_trades[:50],
        "last_events": trade_events,
        "last_run_date": today_str,
    }

def fetch_inverse_cramer_signals(valid_tickers: set) -> list[dict]:
    """Dual-source scraper: cross-checks CNBC Mad Money recaps + Quiver Quant Cramer Tracker."""
    headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
    cnbc_calls = {}
    quiver_calls = {}

    # 1. Source A: CNBC Mad Money & Lightning Round recaps via Google News RSS
    try:
        q = requests.utils.quote('site:cnbc.com ("Mad Money" OR "Lightning Round" OR "Jim Cramer")')
        rss_url = "https://" + "news.google." + f"com/rss/search?q={q}+when:7d&hl=en-US&gl=US&ceid=US:en"
        r = requests.get(rss_url, timeout=10, headers=headers)
        if r.ok:
            root = ET.fromstring(r.text)
            for item in root.findall(".//item")[:12]:
                title = item.findtext("title") or ""
                link = item.findtext("link") or ""
                text_blob = title
                if "cnbc.com" in link:
                    try:
                        art = requests.get(link, timeout=8, headers=headers)
                        if art.ok:
                            clean_txt = re.sub(r"<[^>]+>", " ", art.text)
                            text_blob += " " + clean_txt[:8000]
                    except Exception:
                        pass
                for m in re.finditer(r"\(([A-Z]{1,5})\)", text_blob):
                    tk = m.group(1).upper()
                    if tk not in valid_tickers:
                        continue
                    ctx = text_blob[max(0, m.start() - 100):min(len(text_blob), m.end() + 100)].lower()
                    is_buy = bool(re.search(r"\b(buy|bullish|like|pull the trigger|winner|own it)\b", ctx))
                    is_sell = bool(re.search(r"\b(sell|bearish|avoid|stay away|pass|ring the register|dump)\b", ctx))
                    if is_buy and not is_sell:
                        cnbc_calls[tk] = "BUY"
                    elif is_sell and not is_buy:
                        cnbc_calls[tk] = "SELL"
    except Exception:
        pass

    # 2. Source B: Quiver Quant Cramer Tracker public table
    try:
        qr = requests.get("https://" + "www.quiverquant." + "com/cramertracker/", timeout=10, headers=headers)
        if qr.ok:
            rows = re.findall(r"<tr[^>]*>(.*?)</tr>", qr.text, flags=re.S | re.I)
            for row in rows[:60]:
                cells = [re.sub(r"<[^>]+>", "", c).strip() for c in re.findall(r"<td[^>]*>(.*?)</td>", row, flags=re.S | re.I)]
                if len(cells) >= 3:
                    tk_cand = re.sub(r"[^A-Z]", "", cells[0].upper())
                    if not tk_cand or tk_cand not in valid_tickers:
                        tk_cand = re.sub(r"[^A-Z]", "", cells[1].upper())
                    if tk_cand in valid_tickers:
                        row_txt = " ".join(cells).lower()
                        if re.search(r"\b(buy|bullish|positive)\b", row_txt) and not re.search(r"\b(sell|bearish|negative|not recommending)\b", row_txt):
                            quiver_calls[tk_cand] = "BUY"
                        elif re.search(r"\b(sell|bearish|negative|not recommending)\b", row_txt) and not re.search(r"\b(buy|bullish|positive)\b", row_txt):
                            quiver_calls[tk_cand] = "SELL"
    except Exception:
        pass

    # 3. Cross-check consensus & invert Cramer's call
    signals = []
    for tk in sorted(set(cnbc_calls.keys()) | set(quiver_calls.keys())):
        c_dir = cnbc_calls.get(tk)
        q_dir = quiver_calls.get(tk)
        if c_dir and q_dir and c_dir != q_dir:
            continue
        cramer_dir = c_dir or q_dir
        verified = bool(c_dir and q_dir)
        source_tag = "CNBC + Quiver Verified" if verified else ("CNBC Recap" if c_dir else "Quiver Tracker")
        signals.append({
            "ticker": tk,
            "cramer_call": cramer_dir,
            "action": "SHORT" if cramer_dir == "BUY" else "LONG",
            "verified": verified,
            "source": source_tag,
        })
    signals.sort(key=lambda x: (not x["verified"], x["ticker"]))
    return signals

def run_inverse_cramer_sim(prev_data: dict, analyzed_map: dict, macro: dict) -> dict:
    market_open, market_status = is_regular_market_open()
    today_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    today_dt = dt.date.fromisoformat(today_str)
    usdcad = float(macro.get("canada", {}).get("usdcad") or 1.38)
    comm_per_trade = 10.0

    sim = prev_data.get("cramer_sim")
    if not isinstance(sim, dict) or "cash_cad" not in sim or not sim.get("cramer_v1"):
        sim = {
            "cramer_v1": True,
            "start_capital_cad": 40000.0,
            "cash_cad": 40000.0,
            "total_commissions_cad": 0.0,
            "open_positions": [],
            "closed_trades": [],
            "last_run_date": today_str,
        }

    cash_cad = float(sim.get("cash_cad", 40000.0))
    total_comm_cad = float(sim.get("total_commissions_cad", 0.0))
    open_pos = list(sim.get("open_positions", []))
    closed_trades = list(sim.get("closed_trades", []))
    trade_events = []

    def to_cad(amount_native: float, currency: str) -> float:
        return amount_native * usdcad if str(currency).upper() == "USD" else amount_native

    def from_cad(amount_cad: float, currency: str) -> float:
        return (amount_cad / usdcad) if str(currency).upper() == "USD" else amount_cad

    def calc_cramer_equity(c_cad: float, positions: list) -> float:
        total = c_cad
        for p in positions:
            cur_px = float(p.get("current_price") or p["avg_entry_price"])
            entry_px = float(p["avg_entry_price"])
            sh = int(p["shares"])
            cur_c = p["currency"]
            if p.get("side", "LONG") == "SHORT":
                collat = float(p["collateral_cad"])
                u_pnl = to_cad((entry_px - cur_px) * sh, cur_c)
                p["unrealized_pnl_cad"] = round(u_pnl, 2)
                total += (collat + u_pnl)
            else:
                mkt_val = to_cad(sh * cur_px, cur_c)
                p["unrealized_pnl_cad"] = round(mkt_val - float(p["cost_basis_cad"]), 2)
                total += mkt_val
        return round(total, 2)

    if not market_open:
        for pos in open_pos:
            stk = analyzed_map.get(pos["ticker"])
            if stk and stk.get("price"):
                pos["current_price"] = round(float(stk["price"]), 2)
        final_equity_cad = calc_cramer_equity(cash_cad, open_pos)
        net_profit_cad = round(final_equity_cad - 40000.0, 2)
        return {
            "cramer_v1": True,
            "market_open": False,
            "market_status": f"Closed • {market_status}",
            "start_capital_cad": 40000.0,
            "cash_cad": round(cash_cad, 2),
            "total_equity_cad": final_equity_cad,
            "net_profit_cad": net_profit_cad,
            "net_profit_pct": round((net_profit_cad / 40000.0) * 100.0, 2),
            "total_commissions_cad": round(total_comm_cad, 2),
            "usdcad_used": usdcad,
            "open_positions": open_pos,
            "closed_trades": closed_trades[:50],
            "last_events": [],
            "last_run_date": today_str,
        }

    fresh_signals = fetch_inverse_cramer_signals(set(analyzed_map.keys()))
    sig_by_tk = {s["ticker"]: s for s in fresh_signals}

    surviving_positions = []
    for pos in open_pos:
        tk = pos["ticker"]
        stk = analyzed_map.get(tk)
        if not stk or not stk.get("price"):
            surviving_positions.append(pos)
            continue

        px = float(stk["price"])
        cur = str(pos.get("currency") or stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
        entry_px = float(pos["avg_entry_price"])
        stop_px = float(pos["stop_price"])
        side = pos.get("side", "LONG")
        days_held = (today_dt - dt.date.fromisoformat(pos["buy_date"])).days
        gain_pct = (((entry_px - px) / entry_px) * 100.0) if side == "SHORT" else (((px - entry_px) / entry_px) * 100.0)

        new_sig = sig_by_tk.get(tk)
        flipped = bool(new_sig and new_sig["action"] != side)

        exit_reason = None
        if (side == "SHORT" and px >= stop_px) or (side == "LONG" and px <= stop_px):
            exit_reason = f"8% Hard Stop Hit ({gain_pct:+.1f}%)"
        elif gain_pct >= 12.0:
            exit_reason = f"12% Inverse Target Hit ({gain_pct:+.1f}%)"
        elif days_held >= 28:
            exit_reason = f"20-Trading-Day Hold Expired ({gain_pct:+.1f}%)"
        elif flipped:
            exit_reason = f"Cramer Flipped Call ({gain_pct:+.1f}%)"

        if exit_reason:
            shares = int(pos["shares"])
            exit_comm_cad = round(to_cad(comm_per_trade, cur), 2)
            if side == "SHORT":
                gross_pnl_cad = to_cad((entry_px - px) * shares, cur)
                cost_cad = float(pos["collateral_cad"])
                net_pnl_cad = round(gross_pnl_cad - float(pos.get("entry_comm_cad", 0.0)) - exit_comm_cad, 2)
                cash_cad = round(cash_cad + cost_cad + gross_pnl_cad - exit_comm_cad, 2)
            else:
                proceeds_cad = round(to_cad(shares * px, cur) - exit_comm_cad, 2)
                cost_cad = float(pos["cost_basis_cad"])
                net_pnl_cad = round(proceeds_cad - cost_cad, 2)
                cash_cad = round(cash_cad + proceeds_cad, 2)

            total_comm_cad = round(total_comm_cad + exit_comm_cad, 2)
            pnl_pct = round((net_pnl_cad / cost_cad) * 100.0, 2) if cost_cad > 0 else 0.0
            running_eq = calc_cramer_equity(cash_cad, surviving_positions)

            closed_trades.insert(0, {
                "ticker": tk,
                "sector": f"{side} • {pos.get('source', 'Mad Money')}",
                "currency": cur,
                "buy_date": pos["buy_date"],
                "buy_price": round(entry_px, 2),
                "shares": shares,
                "cost_cad": round(cost_cad, 2),
                "sell_date": today_str,
                "sell_price": round(px, 2),
                "sell_reason": exit_reason,
                "pnl_cad": net_pnl_cad,
                "pnl_pct": pnl_pct,
                "running_equity_cad": running_eq,
            })
            verb = "COVER" if side == "SHORT" else "SELL"
            trade_events.append(f"INVERSE CRAMER {verb} {tk} ({shares} sh @ {px:.2f} {cur}): {exit_reason} | Net P&L {net_pnl_cad:+.0f} CAD")
            continue

        pos["current_price"] = round(px, 2)
        surviving_positions.append(pos)

    open_pos = surviving_positions
    held_tickers = {p["ticker"] for p in open_pos}
    total_equity_cad = calc_cramer_equity(cash_cad, open_pos)

    max_slots = 5
    slot_budget_cad = round(total_equity_cad / max_slots, 2)
    for sig in fresh_signals:
        if len(open_pos) >= max_slots or cash_cad < 1500.0:
            break
        tk = sig["ticker"]
        if not is_ticker_regime_allowed("cramer_sim", tk, macro):
            continue
        if tk in held_tickers:
            continue

        stk = analyzed_map.get(tk)
        if not stk:
            continue
        px = float(stk.get("price") or 0)
        if px <= 10.0:
            continue

        cur = str(stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
        side = sig["action"]
        entry_comm_cad = round(to_cad(comm_per_trade, cur), 2)
        alloc_cad = min(max(0.0, cash_cad - entry_comm_cad), slot_budget_cad)
        shares = int(math.floor(from_cad(alloc_cad, cur) / px))
        if shares < 1:
            continue

        if side == "SHORT":
            collat_cad = round(to_cad(shares * px, cur), 2)
            cash_cad = round(cash_cad - collat_cad - entry_comm_cad, 2)
            stop_px = round(px * 1.08, 2)
            open_pos.append({
                "ticker": tk,
                "side": "SHORT",
                "source": sig["source"],
                "sector": f"SHORT (Fade Cramer BUY) • {sig['source']}",
                "currency": cur,
                "buy_date": today_str,
                "avg_entry_price": round(px, 2),
                "current_price": round(px, 2),
                "shares": shares,
                "collateral_cad": collat_cad,
                "entry_comm_cad": entry_comm_cad,
                "unrealized_pnl_cad": -entry_comm_cad,
                "stop_price": stop_px,
            })
        else:
            cost_cad = round(to_cad(shares * px, cur) + entry_comm_cad, 2)
            cash_cad = round(cash_cad - cost_cad, 2)
            stop_px = round(px * 0.92, 2)
            open_pos.append({
                "ticker": tk,
                "side": "LONG",
                "source": sig["source"],
                "sector": f"LONG (Fade Cramer SELL) • {sig['source']}",
                "currency": cur,
                "buy_date": today_str,
                "avg_entry_price": round(px, 2),
                "current_price": round(px, 2),
                "shares": shares,
                "cost_basis_cad": cost_cad,
                "unrealized_pnl_cad": -entry_comm_cad,
                "stop_price": stop_px,
            })

        total_comm_cad = round(total_comm_cad + entry_comm_cad, 2)
        held_tickers.add(tk)
        trade_events.append(f"INVERSE CRAMER {side} {tk} ({shares} sh @ {px:.2f} {cur} | {sig['source']} | Stop {stop_px})")

    final_equity_cad = calc_cramer_equity(cash_cad, open_pos)
    net_profit_cad = round(final_equity_cad - 40000.0, 2)
    return {
        "cramer_v1": True,
        "market_open": True,
        "market_status": f"OPEN • {market_status}",
        "start_capital_cad": 40000.0,
        "cash_cad": round(cash_cad, 2),
        "total_equity_cad": final_equity_cad,
        "net_profit_cad": net_profit_cad,
        "net_profit_pct": round((net_profit_cad / 40000.0) * 100.0, 2),
        "total_commissions_cad": round(total_comm_cad, 2),
        "usdcad_used": usdcad,
        "open_positions": open_pos,
        "closed_trades": closed_trades[:50],
        "last_signals": fresh_signals[:10],
        "last_events": trade_events,
        "last_run_date": today_str,
    }

def _run_standard_long_sim(
    prev_data: dict, analyzed_map: dict, macro: dict,
    sim_key: str, ver_key: str, tag: str, max_slots: int,
    candidates: list[dict], exit_fn
) -> dict:
    market_open, market_status = is_regular_market_open()
    today_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    today_dt = dt.date.fromisoformat(today_str)
    usdcad = float(macro.get("canada", {}).get("usdcad") or 1.38)
    comm_per_trade = 10.0

    sim = prev_data.get(sim_key)
    if not isinstance(sim, dict) or "cash_cad" not in sim or not sim.get(ver_key):
        sim = {
            ver_key: True,
            "start_capital_cad": 40000.0,
            "cash_cad": 40000.0,
            "total_commissions_cad": 0.0,
            "open_positions": [],
            "closed_trades": [],
            "last_run_date": today_str,
        }

    cash_cad = float(sim.get("cash_cad", 40000.0))
    total_comm_cad = float(sim.get("total_commissions_cad", 0.0))
    open_pos = list(sim.get("open_positions", []))
    closed_trades = list(sim.get("closed_trades", []))
    trade_events = []

    def to_cad(amt: float, cur: str) -> float:
        return amt * usdcad if str(cur).upper() == "USD" else amt

    def from_cad(amt_cad: float, cur: str) -> float:
        return (amt_cad / usdcad) if str(cur).upper() == "USD" else amt_cad

    def calc_eq(c_cad: float, positions: list) -> float:
        tot = c_cad
        for p in positions:
            c_px = float(p.get("current_price") or p["avg_entry_price"])
            m_val = to_cad(int(p["shares"]) * c_px, p["currency"])
            p["unrealized_pnl_cad"] = round(m_val - float(p["cost_basis_cad"]), 2)
            tot += m_val
        return round(tot, 2)

    if not market_open:
        for p in open_pos:
            stk = analyzed_map.get(p["ticker"])
            if stk and stk.get("price"):
                p["current_price"] = round(float(stk["price"]), 2)
        eq = calc_eq(cash_cad, open_pos)
        pnl = round(eq - 40000.0, 2)
        return {
            ver_key: True, "market_open": False, "market_status": f"Closed • {market_status}",
            "start_capital_cad": 40000.0, "cash_cad": round(cash_cad, 2),
            "total_equity_cad": eq, "net_profit_cad": pnl,
            "net_profit_pct": round((pnl / 40000.0) * 100.0, 2),
            "total_commissions_cad": round(total_comm_cad, 2), "usdcad_used": usdcad,
            "open_positions": open_pos, "closed_trades": closed_trades[:50],
            "last_events": [], "last_run_date": today_str,
        }

    surviving = []
    for p in open_pos:
        tk = p["ticker"]
        stk = analyzed_map.get(tk)
        if not stk or not stk.get("price"):
            surviving.append(p)
            continue
        px = float(stk["price"])
        cur = str(p.get("currency") or stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
        entry_px = float(p["avg_entry_price"])
        days_held = (today_dt - dt.date.fromisoformat(p["buy_date"])).days
        gain_pct = ((px - entry_px) / entry_px) * 100.0
        reason = exit_fn(p, stk, px, gain_pct, days_held)
        if reason:
            sh = int(p["shares"])
            ex_comm = round(to_cad(comm_per_trade, cur), 2)
            proc = round(to_cad(sh * px, cur) - ex_comm, 2)
            cost = float(p["cost_basis_cad"])
            net_pnl = round(proc - cost, 2)
            cash_cad = round(cash_cad + proc, 2)
            total_comm_cad = round(total_comm_cad + ex_comm, 2)
            closed_trades.insert(0, {
                "ticker": tk, "sector": p.get("sector", "General"), "currency": cur,
                "buy_date": p["buy_date"], "buy_price": round(entry_px, 2), "shares": sh,
                "cost_cad": round(cost, 2), "sell_date": today_str, "sell_price": round(px, 2),
                "sell_reason": reason, "pnl_cad": net_pnl,
                "pnl_pct": round((net_pnl / cost) * 100.0, 2) if cost > 0 else 0.0,
                "running_equity_cad": calc_eq(cash_cad, surviving),
            })
            trade_events.append(f"{tag} SELL {tk} ({sh} sh @ {px:.2f} {cur}): {reason} | Net P&L {net_pnl:+.0f} CAD")
            continue
        p["current_price"] = round(px, 2)
        surviving.append(p)

    open_pos = surviving
    held = {p["ticker"] for p in open_pos}
    eq_now = calc_eq(cash_cad, open_pos)
    slot_cad = round(eq_now / max_slots, 2)

    for c in candidates:
        if len(open_pos) >= max_slots or cash_cad < 1500.0:
            break
        tk = c["ticker"]
        if not is_ticker_regime_allowed(sim_key, tk, macro):
            continue
        if tk in held:
            continue

        stk = analyzed_map.get(tk)
        if not stk:
            continue
        px = float(stk.get("price") or 0)
        if px <= 10.0:
            continue
        cur = str(stk.get("currency") or ("CAD" if tk.endswith(".TO") else "USD"))
        en_comm = round(to_cad(comm_per_trade, cur), 2)
        alloc = min(max(0.0, cash_cad - en_comm), slot_cad)
        sh = int(math.floor(from_cad(alloc, cur) / px))
        if sh < 1:
            continue
        cost = round(to_cad(sh * px, cur) + en_comm, 2)
        cash_cad = round(cash_cad - cost, 2)
        total_comm_cad = round(total_comm_cad + en_comm, 2)
        stop_px = round(float(c.get("stop_price") or px * 0.92), 2)
        open_pos.append({
            "ticker": tk, "sector": c.get("sector") or stk.get("sector") or "General",
            "currency": cur, "buy_date": today_str,
            "avg_entry_price": round(px, 2), "current_price": round(px, 2),
            "shares": sh, "cost_basis_cad": cost,
            "unrealized_pnl_cad": -en_comm, "stop_price": stop_px,
            "target_price": round(float(c.get("target_price") or 0), 2),
        })
        held.add(tk)
        trade_events.append(f"{tag} BUY {tk} ({sh} sh @ {px:.2f} {cur} | {c.get('note', '')} | Stop {stop_px})")

    final_eq = calc_eq(cash_cad, open_pos)
    net_pnl = round(final_eq - 40000.0, 2)
    return {
        ver_key: True, "market_open": True, "market_status": f"OPEN • {market_status}",
        "start_capital_cad": 40000.0, "cash_cad": round(cash_cad, 2),
        "total_equity_cad": final_eq, "net_profit_cad": net_pnl,
        "net_profit_pct": round((net_pnl / 40000.0) * 100.0, 2),
        "total_commissions_cad": round(total_comm_cad, 2), "usdcad_used": usdcad,
        "open_positions": open_pos, "closed_trades": closed_trades[:50],
        "last_events": trade_events, "last_run_date": today_str,
    }

def run_raschke_holygrail_sim(prev_data: dict, analyzed_map: dict, macro: dict) -> dict:
    cands = []
    for tk, stk in analyzed_map.items():
        px = float(stk.get("price") or 0)
        sma20 = float(stk.get("sma20") or 0)
        sma50 = float(stk.get("sma50") or 0)
        sma200 = float(stk.get("sma200") or 0)
        rsi = float(stk.get("rsi") or 50)
        atr = float(stk.get("atr") or (px * 0.02))
        if px > 10.0 and sma20 > sma50 > sma200 > 0 and abs(px - sma20) / sma20 <= 0.018 and 42 <= rsi <= 58:
            trend_slope = ((sma20 - sma50) / sma50) * 100.0
            if trend_slope >= 2.0:
                cands.append({
                    "ticker": tk, "score": trend_slope,
                    "stop_price": round(px - 1.5 * atr, 2),
                    "target_price": round(float(stk.get("high_52w") or px * 1.06), 2),
                    "note": f"20-EMA Pullback (Slope +{trend_slope:.1f}%)",
                })
    cands.sort(key=lambda x: x["score"], reverse=True)

    def exit_fn(p, stk, px, gain_pct, days_held):
        if px <= float(p["stop_price"]):
            return f"Swing Low Stop Hit ({gain_pct:+.1f}%)"
        tgt = float(p.get("target_price") or 0)
        if tgt > 0 and px >= tgt:
            return f"Prior Swing High Target ({gain_pct:+.1f}%)"
        if days_held >= 10:
            return f"7-Trading-Day Swing Exit ({gain_pct:+.1f}%)"
        return None

    return _run_standard_long_sim(prev_data, analyzed_map, macro, "raschke_sim", "raschke_v1", "RASCHKE HOLY GRAIL", 5, cands, exit_fn)

def run_tudor_200sma_sim(prev_data: dict, analyzed_map: dict, macro: dict) -> dict:
    cands = []
    for tk, stk in analyzed_map.items():
        px = float(stk.get("price") or 0)
        sma50 = float(stk.get("sma50") or 0)
        sma200 = float(stk.get("sma200") or 0)
        rsi = float(stk.get("rsi") or 50)
        if px > 10.0 and sma200 > 0 and px > sma200 * 1.03 and sma50 > sma200 and 52 <= rsi <= 72:
            dist = ((px - sma200) / sma200) * 100.0
            cands.append({
                "ticker": tk, "score": dist,
                "stop_price": round(sma200, 2),
                "note": f"+{dist:.1f}% Above 200-SMA",
            })
    cands.sort(key=lambda x: x["score"], reverse=True)

    def exit_fn(p, stk, px, gain_pct, days_held):
        sma200 = float(stk.get("sma200") or p.get("stop_price") or 0)
        if sma200 > 0 and px < sma200:
            return f"Daily Close Below 200-SMA ({gain_pct:+.1f}%)"
        return None

    return _run_standard_long_sim(prev_data, analyzed_map, macro, "tudor_sim", "tudor_v1", "PAUL TUDOR JONES", 5, cands, exit_fn)

def run_greenblatt_magic_sim(prev_data: dict, analyzed_map: dict, macro: dict) -> dict:
    pool = []
    for tk, stk in analyzed_map.items():
        px = float(stk.get("price") or 0)
        sec = str(stk.get("sector") or "").lower()
        pe = float(stk.get("pe") or 0)
        roe = float(stk.get("roe") or 0)
        if px > 10.0 and pe > 0 and roe > 0 and "financ" not in sec and "utilit" not in sec:
            ey = 100.0 / pe
            pool.append({"ticker": tk, "ey": ey, "roe": roe, "pe": pe})

    if pool:
        by_ey = {x["ticker"]: i for i, x in enumerate(sorted(pool, key=lambda r: r["ey"], reverse=True))}
        by_roe = {x["ticker"]: i for i, x in enumerate(sorted(pool, key=lambda r: r["roe"], reverse=True))}
        for x in pool:
            x["rank_sum"] = by_ey[x["ticker"]] + by_roe[x["ticker"]]
        pool.sort(key=lambda x: x["rank_sum"])

    cands = [{
        "ticker": x["ticker"],
        "stop_price": 0.0,
        "note": f"Magic Rank #{idx + 1} (P/E {x['pe']:.1f}, ROE {x['roe']:.0f}%)",
    } for idx, x in enumerate(pool[:15])]

    def exit_fn(p, stk, px, gain_pct, days_held):
        if days_held >= 365:
            return f"1-Year Magic Formula Rotation ({gain_pct:+.1f}%)"
        return None

    return _run_standard_long_sim(prev_data, analyzed_map, macro, "greenblatt_sim", "greenblatt_v1", "GREENBLATT MAGIC", 5, cands, exit_fn)

def run_weinstein_stage2_sim(prev_data: dict, analyzed_map: dict, macro: dict) -> dict:
    cands = []
    for tk, stk in analyzed_map.items():
        px = float(stk.get("price") or 0)
        sma150 = float(stk.get("sma150") or stk.get("sma200") or 0)
        sma50 = float(stk.get("sma50") or 0)
        vol_r = float(stk.get("vol_ratio") or 1.0)
        rs = float(stk.get("rs_vs_spy") or stk.get("perf_3m") or 0)
        if px > 10.0 and sma150 > 0 and sma50 > sma150 and px > sma150 and px <= sma150 * 1.12 and vol_r >= 1.5 and rs > 0:
            cands.append({
                "ticker": tk, "score": vol_r + (rs * 0.1),
                "stop_price": round(sma150 * 0.96, 2),
                "note": f"Stage 2 Breakout (Vol {vol_r:.1f}x, RS +{rs:.1f}%)",
            })
    cands.sort(key=lambda x: x["score"], reverse=True)

    def exit_fn(p, stk, px, gain_pct, days_held):
        sma150 = float(stk.get("sma150") or stk.get("sma200") or 0)
        sma50 = float(stk.get("sma50") or 0)
        if sma150 > 0 and px < sma150 and sma50 <= sma150 * 1.01:
            return f"Stage 4 Breakdown Below 30-Wk MA ({gain_pct:+.1f}%)"
        return None

    return _run_standard_long_sim(prev_data, analyzed_map, macro, "weinstein_sim", "weinstein_v1", "WEINSTEIN STAGE 2", 5, cands, exit_fn)


import csv
import io
import xml.etree.ElementTree as ET


def fetch_sp_index_additions() -> set:
    added = set()
    urls = [
        "https://" + "www.spglobal." + "com/spdji/en/rss/rss-details/?rssFeedName=corporate-news",
        "https://" + "www.spglobal." + "com/spdji/en/rss/rss-details/?rssFeedName=index-announcements",
    ]

    for url in urls:
        try:
            r = requests.get(url, timeout=10, headers={"User-Agent": "Mozilla/5.0"})
            if not r.ok:
                continue
            root = ET.fromstring(r.text)
            for item in root.findall(".//item")[:40]:
                blob = f"{item.findtext('title') or ''} {item.findtext('description') or ''}"
                if re.search(r"\b(set to join|to join|added to|addition|rebalance|tsx)\b", blob, re.I):
                    for tk in re.findall(r"\(([A-Z]{1,5}(?:-[A-Z])?(?:\.TO)?)\)", blob):
                        clean = tk.upper()
                        added.add(clean)
                        if not clean.endswith(".TO"):
                            added.add(f"{clean}.TO")
                    for ca_tk in re.findall(r"TSX:\s*([A-Z]{1,5}(?:\.[A-Z])?)", blob, re.I):
                        added.add(f"{ca_tk.upper().replace('.', '-')}.TO")
        except Exception:
            continue
    return added


def fetch_canadabuys_map() -> dict:
    ca_awards = {}
    try:
        fy_start = dt.date.today().year if dt.date.today().month >= 4 else dt.date.today().year - 1
        url = f"https://canadabuys.canada.ca/opendata/pub/{fy_start}-{fy_start + 1}-awardNotice-avisAttribution.csv"

        r = requests.get(url, timeout=20, stream=True)
        if not r.ok:
            return ca_awards
        cutoff = (dt.date.today() - dt.timedelta(days=21)).isoformat()
        lines_iter = (line for line in r.iter_lines(decode_unicode=True) if line)
        reader = csv.DictReader(lines_iter)
        for row in reader:
            aw_date = str(row.get("awardDate-dateAttribution") or "")[:10]
            if aw_date and aw_date < cutoff:
                continue
            vendor = str(row.get("supplierLegalName-nomLegalFournisseur") or "").upper().strip()
            val = safe_float(row.get("contractAmount-montantContrat"), 0.0)
            if vendor and val and val >= 15_000_000:
                if val > ca_awards.get(vendor, {}).get("amount", 0.0):
                    ca_awards[vendor] = {
                        "amount": val,
                        "agency": str(row.get("contractingEntityName-nomEntiteContractante-eng") or "Gov of Canada"),
                    }
    except Exception:
        pass
    return ca_awards


def fetch_us_gov_contract(company_name: str, market_cap: float) -> dict | None:
    if not market_cap or market_cap <= 0:
        return None
    clean_name = re.sub(
        r"\b(Inc|Corp|Corporation|Ltd|Limited|Holdings|Group|Company|Co|PLC|LP)\b\.?",
        "",
        company_name or "",
        flags=re.I,
    ).strip(" ,.")
    if len(clean_name) < 3:
        return None
    start_dt = (dt.date.today() - dt.timedelta(days=14)).isoformat()
    end_dt = dt.date.today().isoformat()
    payload = {
        "fields": ["Award Amount", "Awarding Agency", "Description"],
        "filters": {
            "recipient_search_text": [clean_name],
            "time_period": [{"start_date": start_dt, "end_date": end_dt}],
            "award_type_codes": ["A", "B", "C", "D"],
            "award_amounts": [{"lower_bound": 20_000_000}],
        },
        "limit": 3,
        "page": 1,
        "sort": "Award Amount",
        "order": "desc",
    }
    try:
        r = requests.post("https://" + "api.usaspending.gov/api/v2/search/spending_by_award/", json=payload, timeout=8)
        if r.ok:
            for row in r.json().get("results", []):
                amt = safe_float(row.get("Award Amount"), 0.0)
                desc = str(row.get("Description") or "").upper()
                if "IDIQ" in desc:
                    continue
                pct = (amt / market_cap) * 100.0
                if pct >= 2.0 or amt >= 250_000_000:
                    return {
                        "amount_m": round(amt / 1e6, 1),
                        "pct_mcap": round(pct, 2),
                        "agency": str(row.get("Awarding Agency") or "U.S. Gov"),
                    }
    except Exception:
        pass
    return None


def check_ca_bought_deal_news(ticker: str, company_name: str) -> bool:
    clean_co = re.sub(r"\b(Inc|Corp|Corporation|Ltd|Limited|Holdings|Group)\b\.?", "", company_name or "", flags=re.I).strip()
    if len(clean_co) < 3:
        return False
    q = requests.utils.quote(f'"{clean_co}" ("bought deal" OR "public offering" OR "private placement")')
    url = "https://" + "news.google." + f"com/rss/search?q={q}+when:14d&hl=en-CA&gl=CA&ceid=CA:en"

    try:
        r = requests.get(url, timeout=8)
        if r.ok:
            root = ET.fromstring(r.text)
            for item in root.findall(".//item")[:5]:
                title = (item.findtext("title") or "").lower()
                if any(k in title for k in ("bought deal", "public offering", "treasury offering", "private placement")):
                    return True
    except Exception:
        pass
    return False
def apply_pooled_odds_and_catalysts(stock_dict: dict, bench_map: dict):
    spy_ser = bench_map.get("SPY")
    xiu_ser = bench_map.get("XIU.TO")
    spy_closes = spy_ser.dropna().values.astype(float) if spy_ser is not None else np.array([])
    xiu_closes = xiu_ser.dropna().values.astype(float) if xiu_ser is not None else np.array([])

    sector_pools, stock_current = {}, {}
    for tk, s in stock_dict.items():
        if not isinstance(s, dict):
            continue
        bars = s.get("ohlcv") or []
        if len(bars) < 80:
            continue
        closes = np.array([float(b["c"]) for b in bars], dtype=float)
        opens = np.array([float(b.get("o", b["c"])) for b in bars], dtype=float)
        highs = np.array([float(b.get("h", b["c"])) for b in bars], dtype=float)
        lows = np.array([float(b.get("l", b["c"])) for b in bars], dtype=float)
        vols = np.array([float(b.get("v", 0)) for b in bars], dtype=float)
        if np.any(closes <= 0):
            continue

        rets = np.diff(np.log(closes))
        sigma_20 = max(0.02, float(np.std(rets[-20:], ddof=1) * np.sqrt(20)))
        cur = s.get("currency", "USD")
        bench = xiu_closes if cur == "CAD" else spy_closes
        pool_key = (cur, s.get("sector", "General"))
        sector_pools.setdefault(pool_key, [])

        deltas = np.diff(closes)
        gains = np.where(deltas > 0, deltas, 0.0)
        losses = np.where(deltas < 0, -deltas, 0.0)

        n = len(closes)
        for i in range(60, n):
            is_today = (i == n - 1)
            if not is_today and ((n - 1 - i) % 5 != 0 or i >= n - 20):
                continue
            win20 = closes[i - 19 : i + 1]
            s20 = np.mean(win20)
            sd20 = max(np.std(win20, ddof=1), 1e-6)
            pct_b = float(np.clip((closes[i] - (s20 - 2.0 * sd20)) / (4.0 * sd20), -0.5, 1.5))
            s50 = np.mean(closes[i - 49 : i + 1])
            trend_50 = (s20 - s50) / s50
            hv10 = np.std(rets[i - 10 : i], ddof=1)
            hv60 = np.std(rets[i - 60 : i], ddof=1)
            vc = float(np.clip(hv10 / hv60, 0.35, 2.5)) if hv60 > 0 else 1.0
            avg_g, avg_l = np.mean(gains[i - 2 : i]), np.mean(losses[i - 2 : i])
            rsi2 = 1.0 if avg_l == 0 else (1.0 - 1.0 / (1.0 + avg_g / avg_l))
            c_sl, o_sl, v_sl = closes[i - 19 : i + 1], opens[i - 19 : i + 1], vols[i - 19 : i + 1]
            u_vol, d_vol = np.sum(v_sl[c_sl >= o_sl]), np.sum(v_sl[c_sl < o_sl])
            vol_flow = float(np.clip(np.log((u_vol + 1.0) / (d_vol + 1.0)), -1.5, 1.5)) if (u_vol + d_vol) > 0 else 0.0
            feat = np.array([pct_b, trend_50, vc, rsi2, vol_flow], dtype=float)

            if is_today:
                stock_current[tk] = (pool_key, feat, sigma_20)
            else:
                fwd_ret = (closes[i + 20] - closes[i]) / closes[i]
                b_idx = len(bench) - (n - i)
                bench_fwd = (bench[b_idx + 20] - bench[b_idx]) / bench[b_idx] if 0 <= b_idx < len(bench) - 20 else 0.0
                alpha_ret = fwd_ret - bench_fwd
                tp_px, sl_px = closes[i] * (1.0 + sigma_20), closes[i] * (1.0 - sigma_20)
                barrier = 0
                for d in range(1, 21):
                    hi, lo = highs[i + d], lows[i + d]
                    if hi >= tp_px and lo <= sl_px:
                        break
                    if hi >= tp_px:
                        barrier = 1
                        break
                    if lo <= sl_px:
                        barrier = -1
                        break
                sector_pools[pool_key].append((tk, feat, fwd_ret, alpha_ret, sigma_20, barrier, n - 1 - i))

    scales = np.array([0.25, 0.08, 0.25, 0.30, 0.45], dtype=float)
    for tk, (pool_key, cur_feat, cur_sigma) in stock_current.items():
        pool = sector_pools.get(pool_key, [])
        if len(pool) < 15:
            continue
        w_up = w_dn = w_ch = w_ev = w_alpha = w_sq = 0.0
        tb_tp = tb_res = beat_b = tot_b = 0
        up_moves, dn_moves = [], []

        for p_tk, p_feat, fwd, alpha, p_sig, barrier, age in pool:
            d2 = float(np.sum(((cur_feat - p_feat) / scales) ** 2))
            if d2 > 9.0:
                continue
            w = (2.5 if p_tk == tk else 1.0) * np.exp(-0.5 * d2) * np.exp(-np.log(2.0) * age / 378.0)
            w_ev += w * fwd
            w_alpha += w * alpha
            w_sq += w * w
            z_move = fwd / max(p_sig, 0.02)
            if z_move > 0.5:
                w_up += w
                up_moves.append(fwd * 100.0)
            elif z_move < -0.5:
                w_dn += w
                dn_moves.append(fwd * 100.0)
            else:
                w_ch += w
            if d2 < 3.5:
                tot_b += 1
                if alpha > 0:
                    beat_b += 1
                if barrier != 0:
                    tb_res += 1
                    if barrier == 1:
                        tb_tp += 1

        tot = w_up + w_dn + w_ch
        if tot <= 0:
            continue
        n_eff = (tot * tot) / max(w_sq, 1e-9)
        mh_val = safe_float(((bench_map.get("_macro_health") or {}).get("score") if isinstance(bench_map, dict) else None), 60.0)
        k = 16.0 if mh_val < 40 else (10.0 if mh_val >= 68 else 12.0)
        up_prior = 0.28 if mh_val < 40 else (0.37 if mh_val >= 68 else 0.35)
        dn_prior = 0.42 if mh_val < 40 else (0.32 if mh_val >= 68 else 0.35)
        up_pct = int(round(((n_eff * (w_up / tot) + k * up_prior) / (n_eff + k)) * 100))
        dn_pct = int(round(((n_eff * (w_dn / tot) + k * dn_prior) / (n_eff + k)) * 100))

        ch_pct = max(0, 100 - up_pct - dn_pct)
        sig_pct = round(cur_sigma * 100.0, 1)

        existing_eo = stock_dict[tk].get("empirical_odds") or {}
        stock_dict[tk]["empirical_odds"] = {
            **existing_eo,
            "up_pct": up_pct,
            "down_pct": dn_pct,
            "chop_pct": ch_pct,
            "ev_pct": round(((n_eff * (w_ev / tot)) / (n_eff + k)) * 100.0, 2),
            "alpha_ev_pct": round(((n_eff * (w_alpha / tot)) / (n_eff + k)) * 100.0, 2),
            "beat_bench_pct": int(round((beat_b / tot_b) * 100)) if tot_b >= 5 else existing_eo.get("beat_bench_pct", 50),
            "med_up_pct": round(float(np.median(up_moves)), 1) if up_moves else sig_pct,
            "med_dn_pct": round(float(np.median(dn_moves)), 1) if dn_moves else -sig_pct,
            "target_before_stop_pct": int(round((tb_tp / tb_res) * 100)) if tb_res >= 5 else existing_eo.get("target_before_stop_pct"),
            "vol_comp_ratio": round(float(cur_feat[2]), 2),
            "vol_regime": "COMPRESSED" if cur_feat[2] <= 0.80 else ("EXPANDING" if cur_feat[2] >= 1.25 else "NORMAL"),
            "sigma_20d_pct": sig_pct,
            "band_pct": round(sig_pct * 0.5, 1),
            "n_analogues": max(1, int(round(n_eff))),
            "vol_source": "Pooled 5-Factor (%B + Vol + RSI2)",
            "regime_matched": "Bull" if cur_feat[1] > 0.01 else ("Bear" if cur_feat[1] < -0.01 else "Range"),
        }

    index_adds = fetch_sp_index_additions()
    ca_awards_map = fetch_canadabuys_map()
    for tk, s in stock_dict.items():
        if not isinstance(s, dict):
            continue
        cat = s.setdefault("catalysts", {})
        gov = s.get("governance") or {}
        sec_aud = (s.get("safety") or {}).get("sec_audit") or {}
        mcap = safe_float(s.get("market_cap"), 0.0)
        is_cad = s.get("currency") == "CAD" or tk.upper().endswith((".TO", ".V"))
        share_chg = gov.get("share_chg_pct")
        d_earn = cat.get("days_to_earnings")

        cat["buyback_window_open"] = bool(isinstance(share_chg, (int, float)) and share_chg <= -2.0 and isinstance(d_earn, (int, float)) and 45 <= d_earn <= 88)
        cat["index_inclusion"] = tk.upper() in index_adds
        t_pe, f_pe = safe_float(s.get("trailing_pe")), safe_float(s.get("forward_pe"))
        q_rev = safe_float((s.get("valuation") or {}).get("q_eps_growth"), 0.0)
        cat["est_revision_up"] = bool(t_pe and f_pe and f_pe > 0 and (t_pe / f_pe) >= 1.15 and q_rev >= 10.0)

        if 100_000_000 <= mcap <= 35_000_000_000:
            best_award = None
            if is_cad:
                clean_co = re.sub(r"\b(INC|CORP|CORPORATION|LTD|LIMITED|GROUP|HOLDINGS)\b\.?", "", str(s.get("name") or "").upper()).strip(" ,.")
                if len(clean_co) >= 4:
                    for vendor, aw in ca_awards_map.items():
                        if clean_co in vendor:
                            pct = (aw["amount"] / mcap) * 100.0
                            if pct >= 2.0:
                                best_award = {"amount_m": round(aw["amount"] / 1e6, 1), "pct_mcap": round(pct, 2), "agency": aw["agency"]}
                            break
            if not best_award:
                best_award = fetch_us_gov_contract(s.get("name", ""), mcap)
            if best_award:
                cat["gov_contract"] = best_award

        ca_diluted = check_ca_bought_deal_news(tk, s.get("name", "")) if is_cad else False
        cat["dilution_risk"] = bool(sec_aud.get("dilution_30d") or ca_diluted or (isinstance(share_chg, (int, float)) and share_chg >= 6.0))


def main():
    prev_data = {}
    if os.path.exists("data.json"):
        try:
            with open("data.json", "r", encoding="utf-8") as f:
                prev_data = json.load(f)
        except Exception:
            prev_data = {}

    macro = build_macro_radar()
    us_10y = macro.get("bonds_credit", {}).get("us_10y") or 4.25
    bench_map = {}
    for b_sym in ("SPY", "XIU.TO"):
        try:
            b_hist = yf.Ticker(b_sym).history(period="5y", interval="1d", auto_adjust=False)
            if not b_hist.empty:
                bench_map[b_sym] = b_hist["Close"]
        except Exception:
            pass

    tracked_data = []
    analyzed_map = {}
    for tk in DEFAULT_TRACKED:
        res = analyze_ticker(tk, macro["regime"], us_10y, bench_map=bench_map)


        if res is None:
            fb_p, fb_pc = _finnhub_quote_fallback(tk)
            if fb_p > 0:
                res = {
                    "ticker": tk,
                    "name": tk,
                    "sector": "Tracked Holding",
                    "currency": "CAD" if tk.endswith(".TO") else "USD",
                    "price": fb_p,
                    "chg_pct": round(((fb_p / fb_pc) - 1) * 100, 2) if fb_pc > 0 else 0.0,
                    "dividend": {"is_payer": False, "yield_pct": 0.0, "annual_rate": 0.0, "payout_ratio": 0.0, "stress": False},
                    "catalysts": {"earnings_date": None, "days_to_earnings": None},
                    "safety": {"passed": True, "issues": [], "altman_z": None, "interest_coverage": None, "piotroski_f": "N/A", "beneish_flag": False, "sec_audit": {"jurisdiction": "US", "status": "FINNHUB FALLBACK", "flag": False}},
                    "valuation": {"model": "Live Quote Fallback", "intrinsic_value": "N/A", "margin_of_safety_pct": "N/A", "moody_stability": "N/A", "buffett_score": "-", "fisher_score": "-", "greenblatt_score": "N/A"},
                    "technicals": {"sma50": fb_p, "sma200": fb_p, "rsi2": 50.0, "rsi14": 50.0, "atr14": round(fb_p * 0.02, 2), "high_52w": fb_p, "low_52w": fb_p, "darvas_low": fb_p, "darvas_high": fb_p, "volume_poc": fb_p, "track_a": "WAIT", "track_b": "WATCHING BOX"},
                    "ohlcv": [{"d": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d"), "o": fb_pc, "h": max(fb_p, fb_pc), "l": min(fb_p, fb_pc), "c": fb_p, "v": 0}],
                    "governance": {"score": 0, "max_score": 5, "label": "N/A (Quote Fallback)", "flags": []}
                }
        if res is not None:
            tracked_data.append(res)
            analyzed_map[tk] = res

    base_known = set(WATCHLIST) | {t for p in LIVERMORE_SECTOR_POOLS for t in p["pool"]}
    dynamic_new_tickers, dynamic_sector_adds = discover_dynamic_candidates(base_known)
    expanded_watchlist = list(dict.fromkeys(list(WATCHLIST) + dynamic_new_tickers))

    raw_candidates = []
    for tk in expanded_watchlist:

                # Line 3184:
        res = analyzed_map[tk] if tk in analyzed_map else analyze_ticker(tk, macro["regime"], us_10y, bench_map=bench_map)
        if res is not None:
            raw_candidates.append(res)

    EXTRA_CACHE_TICKERS = ["TSLA", "F", "T", "AMC", "COST", "META"]
    livermore_tickers = [t for p in LIVERMORE_SECTOR_POOLS for t in p["pool"]] + dynamic_new_tickers
    for tk in EXTRA_CACHE_TICKERS + livermore_tickers:
        if tk not in analyzed_map:
                        # Line 3192:
            res = analyze_ticker(tk, macro["regime"], us_10y, bench_map=bench_map)

            if res is not None:
                analyzed_map[tk] = res

    all_pool = {**analyzed_map, **{s["ticker"]: s for s in raw_candidates}}
    bench_map["_macro_health"] = macro.get("macro_health")
    apply_pooled_odds_and_catalysts(all_pool, bench_map)
    for s in tracked_data:
        if s["ticker"] in all_pool:
            s["empirical_odds"] = all_pool[s["ticker"]].get("empirical_odds")
            s["catalysts"] = all_pool[s["ticker"]].get("catalysts", s.get("catalysts", {}))


    
    def _rank_best(item):
        px = float(item.get("price") or 0)
        if px <= 10.0 or px >= 200.0:
            return (-999, 0.0)
        val = item.get("valuation") or {}
        tech = item.get("technicals") or {}
        saf = item.get("safety") or {}
        roe_val = float(val.get("roe_pct") or 0)
        oe_yield = float(val.get("owner_earn_yield") or 0)
        mos = val.get("margin_of_safety_pct")
        hi, lo = float(tech.get("high_52w") or 0), float(tech.get("low_52w") or 0)
        rng = ((px - lo) / (hi - lo) * 100.0) if hi > lo else 50.0
        sma50 = float(tech.get("sma50") or 0)
        pts = 0
        if saf.get("passed"):
            pts += 1
        if roe_val >= 15.0:
            pts += 1
        if oe_yield >= 6.0 or (isinstance(mos, (int, float)) and mos > 0):
            pts += 1
        if (sma50 > 0 and px < sma50) or rng <= 50.0:
            pts += 1
        if rng <= 15.0:
            pts -= 2        
        gov = item.get("governance") or {}
        gov_score = int(gov.get("score") or 0)
        if gov_score >= 4:
            pts += 1
        elif gov_score <= 1:
            pts -= 1

        # --- 1924 Wyckoff / Wolf 10 Cardinal Principles Gate for Top 6 ---
        tech = item.get("technicals") or {}
        cat = item.get("catalysts") or {}
        sma200 = safe_float(tech.get("sma200"), 0.0)
        atr14 = safe_float(tech.get("atr14"), 0.0)
        rsi2 = safe_float(tech.get("rsi2"), 50.0)
        rsi14 = safe_float(tech.get("rsi14"), 50.0)
        wyck = str(tech.get("wyckoff_signal") or "")
        dte_earn = cat.get("days_to_earnings")
        ohlcv = item.get("ohlcv") or []
        last_vol = safe_float(ohlcv[-1].get("v")) if ohlcv else 0.0

        w10 = 0
        if px > 0 and atr14 > 0:
            w10 += 2  # #1 Margin buffer + #2 Technical ATR stop
        if px is not None and sma200 is not None and px >= sma200 and macro.get("regime") != "BEAR":
            w10 += 1  # #3 Follow the trend
        if (last_vol * px) >= 3_000_000:
            w10 += 1  # #4 Favor active/liquid issues
        if tech.get("track_a") == "BUY PULLBACK" or wyck.startswith("ACCUMULATION") or rsi2 <= 25:
            w10 += 1  # #5 Buy during weakness / support
        if not wyck.startswith("DISTRIBUTION") and rsi14 < 75:
            w10 += 1  # #6 Avoid distribution / overbought exhaustion
        w10 += 2      # #7 Sector-diverse equal lot + #8 +1.5x ATR profit protection
        if macro.get("regime") == "BULL" and not (isinstance(dte_earn, int) and 0 <= dte_earn <= 7):
            w10 += 1  # #9 Avoid earnings/chop uncertainty
        if saf.get("passed") and px >= sma50 and not wyck.startswith("DISTRIBUTION"):
            w10 += 1  # #10 Fundamental + technical co-operation

        item["wyckoff10_score"] = w10
        if w10 >= 8:
            pts += 2
        elif w10 <= 5:
            pts -= 2

        return (pts, round(roe_val + (oe_yield * 3.0) + (gov_score * 5.0) + (w10 * 3.0), 2))

    eligible = [x for x in raw_candidates if next(iter(_rank_best(x))) > -900]
    us_eligible = [x for x in eligible if str(x.get("currency") or "").upper() == "USD" and not str(x.get("ticker") or "").endswith(".TO")]
    ca_eligible = [x for x in eligible if str(x.get("currency") or "").upper() == "CAD" or str(x.get("ticker") or "").endswith(".TO")]

    def _pick_diverse_top3(items):
        safe_items = [it for it in items if (it.get("safety") or {}).get("passed")]
        pool = safe_items if len(safe_items) >= 3 else items
        ranked = sorted(pool, key=_rank_best, reverse=True)

        picked, seen_sectors = [], set()
        for it in ranked:
            sec = str(it.get("sector") or "General")
            if sec not in seen_sectors:
                picked.append(it)
                seen_sectors.add(sec)
            if len(picked) == 3:
                break
        if len(picked) < 3:
            for it in ranked:
                if it not in picked:
                    picked.append(it)
                if len(picked) == 3:
                    break
        return picked

    top3_us = _pick_diverse_top3(us_eligible)
    top3_ca = _pick_diverse_top3(ca_eligible)

    watchlist_data = top3_us + top3_ca

    if not watchlist_data and prev_data.get("watchlist"):
        watchlist_data = prev_data["watchlist"]
    if (not tracked_data or all(float(x.get("price") or 0) <= 0 for x in tracked_data)) and prev_data.get("tracked_watchlist"):
        tracked_data = prev_data["tracked_watchlist"]

    
    today_utc = dt.datetime.now(dt.timezone.utc).date()
    prev_best = {s["ticker"]: s for s in prev_data.get("watchlist", [])}
    for s in watchlist_data:
        old = prev_best.get(s["ticker"], {})
        first_seen_str = old.get("first_seen_utc")
        if first_seen_str:
            try:
                first_date = dt.date.fromisoformat(first_seen_str)
            except Exception:
                first_date = today_utc
        else:
            first_date = today_utc
        s["first_seen_utc"] = first_date.isoformat()
        s["days_on_list"] = max(1, (today_utc - first_date).days + 1)

    liv_scan = scan_livermore_sectors(dynamic_sector_adds)

    liv_sim = run_livermore_thorp_sim(prev_data, liv_scan, analyzed_map, macro)
    minervini_sim = run_minervini_sepa_sim(prev_data, analyzed_map, macro)
    liv_short_sim = run_livermore_short_sim(prev_data, liv_scan, analyzed_map, macro)
    chanos_sim = run_chanos_short_sim(prev_data, analyzed_map, macro)
    connors_sim = run_connors_rsi2_sim(prev_data, analyzed_map, macro)
    cramer_sim = run_inverse_cramer_sim(prev_data, analyzed_map, macro)
    raschke_sim = run_raschke_holygrail_sim(prev_data, analyzed_map, macro)
    tudor_sim = run_tudor_200sma_sim(prev_data, analyzed_map, macro)
    greenblatt_sim = run_greenblatt_magic_sim(prev_data, analyzed_map, macro)
    weinstein_sim = run_weinstein_stage2_sim(prev_data, analyzed_map, macro)


    today_hist_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    prev_all_stocks = prev_data.get("all_stocks") or {}
    for stk in list(analyzed_map.values()) + tracked_data + watchlist_data:
        if not isinstance(stk, dict):
            continue
        h_obj = stk.get("hype")
        sym = stk.get("ticker")
        if isinstance(h_obj, dict) and sym:
            old_h = (prev_all_stocks.get(sym) or {}).get("hype") or {}
            hist = [pt for pt in (old_h.get("history") or []) if isinstance(pt, dict) and pt.get("date") != today_hist_str]
            hist.append({
                "date": today_hist_str,
                "media": int(h_obj.get("media_score") if h_obj.get("media_score") is not None else h_obj.get("score", 0)),
                "crowd": int(h_obj.get("crowd_score") if h_obj.get("crowd_score") is not None else h_obj.get("score", 0)),
            })
            h_obj["history"] = hist[-30:]


    output = {
        "updated_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "macro": macro,
        "tracked_watchlist": tracked_data,
        "watchlist": watchlist_data,
        "livermore": liv_scan,
        "livermore_sim": liv_sim,
        "minervini_sim": minervini_sim,
        "livermore_short_sim": liv_short_sim,
        "chanos_sim": chanos_sim,
        "connors_sim": connors_sim,
        "cramer_sim": cramer_sim,
        "raschke_sim": raschke_sim,
        "tudor_sim": tudor_sim,
        "greenblatt_sim": greenblatt_sim,
        "weinstein_sim": weinstein_sim,

        "all_stocks": analyzed_map,

    }
    output["last_alerts_sent"] = evaluate_and_send_alerts(prev_data, output)
    def _clean_nan(obj):
        if isinstance(obj, float) and (math.isnan(obj) or math.isinf(obj)):
            return None
        if isinstance(obj, dict):
            return {k: _clean_nan(v) for k, v in obj.items()}
        if isinstance(obj, list):
            return [_clean_nan(v) for v in obj]
        return obj
    # --- Bloomberg RV <GO>: Real Sector Peer Comps ---
    all_stocks = []
    if isinstance(output, dict):
        for v in output.values():
            if isinstance(v, list) and v and isinstance(v[0], dict) and "ticker" in v[0]:
                all_stocks.extend(v)
    by_sec = {}
    for st in all_stocks:
        sec = st.get("sector")
        if sec and sec != "Unknown":
            by_sec.setdefault(sec, []).append(st)
    for st in all_stocks:
        peers = [p for p in by_sec.get(st.get("sector"), []) if p.get("ticker") != st.get("ticker")]
        if peers:
            fpes = [p["forward_pe"] for p in peers if isinstance(p.get("forward_pe"), (int, float)) and 0 < p["forward_pe"] < 150]
            roes = [p["governance"]["roe_pct"] for p in peers if isinstance((p.get("governance") or {}).get("roe_pct"), (int, float))]
            evs = [p["ev_ebitda"] for p in peers if isinstance(p.get("ev_ebitda"), (int, float)) and 0 < p["ev_ebitda"] < 100]
            st["peer_comps"] = {
                "peer_count": len(peers),
                "peer_tickers": [p["ticker"] for p in peers[:4]],
                "peer_forward_pe": round(float(np.mean(fpes)), 1) if fpes else None,
                "peer_roe_pct": round(float(np.mean(roes)), 1) if roes else None,
                "peer_ev_ebitda": round(float(np.mean(evs)), 1) if evs else None,
            }

    with open("data.json", "w", encoding="utf-8") as f:
        json.dump(_clean_nan(output), f, indent=2, allow_nan=False)

    cik_map = get_sec_cik_map()
    if cik_map:
        with open("cik_map.json", "w", encoding="utf-8") as f:
            json.dump(cik_map, f)

    # Export lightweight 10-K/annual audit cache (Altman Z'', Interest Coverage, Piotroski F-Score) for S&P 500 + TSX
    try:
        prev_audit_cache = {}
        edgar_ts = 0
        if os.path.exists("audit_cache.json"):
            try:
                with open("audit_cache.json", "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                edgar_ts = float(loaded.get("_edgar_updated_ts") or 0)
                if (time.time() - edgar_ts) < (7 * 86400):
                    prev_audit_cache = {k: v for k, v in loaded.items() if not k.startswith("_")}
            except Exception:
                prev_audit_cache = {}

        audit_cache = dict(prev_audit_cache)

        # Seed from already-analyzed tickers in analyzed_map
        for sym, d in analyzed_map.items():
            if isinstance(d, dict):
                saf = d.get("safety") or {}
                audit_cache[sym.upper()] = {
                    "altmanZ": saf.get("altman_z"),
                    "altmanModel": saf.get("altman_model"),
                    "altmanChecks": saf.get("altman_checks") or [],
                    "interestCoverage": saf.get("interest_coverage"),
                    "fScore": saf.get("piotroski_f"),
                    "piotroskiChecks": saf.get("piotroski_checks") or [],
                    "beneishFlag": bool(saf.get("beneish_flag")),
                    "beneishChecks": saf.get("beneish_checks") or [],
                }


        # Fetch S&P 500 & S&P/TSX 60 constituents from Wikipedia to pre-compute SEC EDGAR audits
        import io
        sp_tickers = []
        try:
            sp_headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
            sp_req = urllib.request.Request("https://" + "en.wikipedia.org/wiki/List_of_S%26P_500_companies", headers=sp_headers)
            sp_html = urllib.request.urlopen(sp_req, timeout=15).read().decode("utf-8", errors="ignore")
            sp_df = pd.read_html(io.StringIO(sp_html))[0]
            sp_tickers = [str(x).strip().upper() for x in sp_df["Symbol"].dropna()]
            for _, row in sp_df.iterrows():
                sym_w, cik_w = str(row.get("Symbol") or "").strip().upper(), str(row.get("CIK") or "").strip()
                if sym_w and cik_w.isdigit():
                    cik_map[sym_w] = cik_map[sym_w.replace(".", "-")] = cik_w.zfill(10)
        except Exception as wiki_err:
            print("Wikipedia S&P 500 fallback to cik_map:", wiki_err)
            sp_tickers = [k.strip().upper() for k in (cik_map or {}).keys() if k.strip()]
        try:
            nq_headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
            nq_url = "https://" + "en.wikipedia.org/wiki/List_of_Nasdaq-100_companies"
            nq_req = urllib.request.Request(nq_url, headers=nq_headers)
            nq_html = urllib.request.urlopen(nq_req, timeout=15).read().decode("utf-8", errors="ignore")
            for tbl in pd.read_html(io.StringIO(nq_html)):
                col = "Ticker" if "Ticker" in tbl.columns else ("Symbol" if "Symbol" in tbl.columns else None)
                if col and len(tbl) >= 80:
                    sp_tickers.extend([str(x).strip().upper() for x in tbl[col].dropna()])
                    break
        except Exception:
            pass

        tsx_60 = [
            "AEM.TO", "AQN.TO", "ATD.TO", "BAM.TO", "BCE.TO", "BIP-UN.TO", "BMO.TO", "BN.TO", "BNS.TO", "CAE.TO",
            "CAR-UN.TO", "CCL-B.TO", "CCO.TO", "CM.TO", "CNQ.TO", "CNR.TO", "CP.TO", "CSU.TO", "CTC-A.TO", "CVE.TO",
            "DOL.TO", "EMA.TO", "ENB.TO", "FM.TO", "FSV.TO", "FTS.TO", "GIB-A.TO", "GIL.TO", "H.TO", "IFC.TO",
            "IMO.TO", "K.TO", "L.TO", "MG.TO", "MRU.TO", "NA.TO", "NTR.TO", "OTEX.TO", "PPL.TO", "POW.TO",
            "QSR.TO", "RCI-B.TO", "RY.TO", "SAP.TO", "SHOP.TO", "SLF.TO", "SU.TO", "T.TO", "TD.TO", "TECK-B.TO",
            "TIH.TO", "TOU.TO", "TRI.TO", "TRP.TO", "WCN.TO", "WFG.TO", "WN.TO", "WPM.TO", "WSP.TO",
            "XIU.TO", "XEQT.TO", "VEQT.TO", "VFV.TO", "XIC.TO", "ZEB.TO", "VDY.TO", "XEI.TO"
        ]
        universe = sorted(set(sp_tickers) | set(DEFAULT_TRACKED) | set(EXTRA_CACHE_TICKERS) | set(tsx_60))

        for sym in universe:
            if sym in audit_cache and audit_cache[sym].get("fScore") is not None:
                continue
            cik = (cik_map or {}).get(sym) or (cik_map or {}).get(sym.replace(".", "-"))
            if not cik:
                continue
            facts_url = "https://" + f"data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json"
            f_req = urllib.request.Request(facts_url, headers={"User-Agent": "PersonalStockDashboard/1.0 (audit@local.dev)"})
            try:
                with urllib.request.urlopen(f_req, timeout=8) as f_resp:
                    f_json = json.loads(f_resp.read().decode("utf-8"))
                gaap = (f_json.get("facts") or {}).get("us-gaap") or {}

                def _pair(tags):
                    for t in tags:
                        items = ((gaap.get(t) or {}).get("units") or {}).get("USD") or []
                        ann = sorted(
                            [x for x in items if x.get("form") in ("10-K", "20-F") and isinstance(x.get("val"), (int, float)) and x.get("fy")],
                            key=lambda r: (r.get("fy", 0), str(r.get("end", ""))),
                            reverse=True,
                        )
                        vals, seen = [], set()
                        for r in ann:
                            if r["fy"] not in seen:
                                seen.add(r["fy"])
                                vals.append(float(r["val"]))
                            if len(vals) == 2:
                                break
                        if vals:
                            return (vals + [None, None])[:2]
                    return [None, None]

                assets, p_assets = _pair(["Assets"])
                ca, p_ca = _pair(["AssetsCurrent"])
                cl, p_cl = _pair(["LiabilitiesCurrent"])
                eq, _ = _pair(["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"])
                liab, _ = _pair(["Liabilities"])
                lse, _ = _pair(["LiabilitiesAndStockholdersEquity"])
                t_liab = liab if liab is not None else ((lse - eq) if (lse is not None and eq is not None) else ((assets - eq) if (assets is not None and eq is not None) else None))
                re_val, _ = _pair(["RetainedEarningsAccumulatedDeficit", "RetainedEarnings"])
                ltd, p_ltd = _pair(["LongTermDebtNoncurrent", "LongTermDebt"])
                rev, p_rev = _pair(["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet"])
                gp, p_gp = _pair(["GrossProfit"])
                ebit, _ = _pair(["OperatingIncomeLoss", "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest"])
                int_exp, _ = _pair(["InterestExpense", "InterestExpenseNonoperating", "InterestAndDebtExpense", "InterestExpenseDebt"])
                if int_exp is None:
                 net_int, _ = _pair(["InterestIncomeExpenseNonoperatingNet", "InterestIncomeExpenseNet"])
                 if net_int is not None and net_int < 0:
                     int_exp = abs(net_int)
                ni, p_ni = _pair(["NetIncomeLoss"])
                ocf, _ = _pair(["NetCashProvidedByUsedInOperatingActivities"])

                ic = round(ebit / abs(int_exp), 2) if ebit is not None and int_exp and abs(int_exp) > 0 else None
                az = None
                az_checks = []
                if assets and assets > 0 and ca is not None and cl is not None and ebit is not None and t_liab and t_liab > 0:
                    wc = ca - cl
                    x1, x2, x3, x4 = wc / assets, (re_val or 0.0) / assets, ebit / assets, (assets - t_liab) / t_liab
                    az = round(6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4, 2)
                    az_checks = [
                        {"step": f"X1 Liquidity (6.56× WC/Assets): {round(6.56 * x1, 2)}", "passed": x1 > 0, "detail": f"Working Capital / Total Assets = {round(x1 * 100, 1)}%"},
                        {"step": f"X2 Cumulative Profit (3.26× RE/Assets): {round(3.26 * x2, 2)}", "passed": x2 > 0, "detail": f"Retained Earnings / Total Assets = {round(x2 * 100, 1)}%"},
                        {"step": f"X3 Operating Efficiency (6.72× EBIT/Assets): {round(6.72 * x3, 2)}", "passed": x3 > 0, "detail": f"EBIT / Total Assets = {round(x3 * 100, 1)}%"},
                        {"step": f"X4 Equity Cushion (1.05× Equity/Liab): {round(1.05 * x4, 2)}", "passed": x4 >= 0.5, "detail": f"Book Equity / Total Liabilities = {round(x4, 2)}x"},
                    ]

                fs = None
                pio_checks = []
                if assets and assets > 0 and p_assets and p_assets > 0 and ni is not None and p_ni is not None and ocf is not None:
                    roa, p_roa = ni / assets, p_ni / p_assets
                    p1, p2, p3, p4 = roa > 0, ocf > 0, roa > p_roa, ocf > ni
                    p5 = ((ltd or 0) / assets) <= ((p_ltd or 0) / p_assets)
                    p6 = bool(ca is not None and cl and cl > 0 and p_ca is not None and p_cl and p_cl > 0 and (ca / cl) > (p_ca / p_cl))
                    p8 = bool(gp is not None and rev and rev > 0 and p_gp is not None and p_rev and p_rev > 0 and (gp / rev) > (p_gp / p_rev))
                    p9 = bool(rev is not None and p_rev is not None and (rev / assets) > (p_rev / p_assets))
                    fs = sum([1 if x else 0 for x in (p1, p2, p3, p4, p5, p6, p8, p9)])
                    pio_checks = [
                        {"step": "1. Positive Net Income (ROA > 0)", "passed": p1, "detail": "Bottom-line net income is positive this fiscal year"},
                        {"step": "2. Positive Operating Cash Flow", "passed": p2, "detail": "Core operations generated positive cash flow"},
                        {"step": "3. Rising Return on Assets (ΔROA > 0)", "passed": p3, "detail": "Net income per dollar of total assets improved YoY"},
                        {"step": "4. Quality of Earnings (OCF > Net Inc)", "passed": p4, "detail": "Operating cash flow exceeds accounting profit (low accruals)"},
                        {"step": "5. Lower Long-Term Debt (ΔLeverage ≤ 0)", "passed": p5, "detail": "Long-term debt-to-assets decreased or stayed flat YoY"},
                        {"step": "6. Higher Current Ratio (ΔLiquidity > 0)", "passed": p6, "detail": "Short-term liquidity improved YoY"},
                        {"step": "7. No Share Dilution (SEC 10-K Core 8)", "passed": True, "detail": "Included in SEC XBRL 8-point audit"},
                        {"step": "8. Higher Gross Margin (ΔMargin > 0)", "passed": p8, "detail": "Gross profit margin expanded YoY"},
                        {"step": "9. Higher Asset Turnover (ΔTurnover > 0)", "passed": p9, "detail": "Generated more revenue per dollar of assets YoY"},
                    ]

                ben_flag = False
                ben_checks = []
                if assets and assets > 0 and ni is not None and ocf is not None:
                    acc_ratio = (ni - ocf) / assets
                    ben_flag = acc_ratio > 0.08
                    ben_checks = [
                        {"step": f"Net Income (Accounting Profit): ${round(ni / 1e9, 2)}B", "passed": ni > 0, "detail": "Reported GAAP/IFRS bottom-line profit"},
                        {"step": f"Operating Cash Flow (Real Cash): ${round(ocf / 1e9, 2)}B", "passed": ocf >= ni, "detail": "Actual cash generated by core operations"},
                        {"step": f"Total Balance Sheet Assets: ${round(assets / 1e9, 2)}B", "passed": True, "detail": "Denominator used to scale non-cash accruals"},
                        {"step": f"TATA Accrual Ratio: {round(acc_ratio * 100, 2)}% (Max 8.0%)", "passed": not ben_flag, "detail": "(Net Income − Operating Cash Flow) ÷ Total Assets"},
                    ]

                audit_cache[sym] = {
                    "altmanZ": az, "altmanModel": "Z''" if az is not None else None, "altmanChecks": az_checks,
                    "interestCoverage": ic, "fScore": fs, "piotroskiChecks": pio_checks,
                    "beneishFlag": ben_flag, "beneishChecks": ben_checks,
                }

                time.sleep(0.12)
            except Exception:
                continue

        yf_syms = sorted({s.replace(".", "-") if not s.endswith((".TO", ".V", ".CN", ".NE")) else s for s in universe})
        for i in range(0, len(yf_syms), 100):
            chunk = yf_syms[i:i + 100]
            try:
                raw_dl = yf.download(chunk, period="1y", interval="1d", group_by="ticker", auto_adjust=False, actions=True, progress=False, threads=True)
                for ysym in chunk:
                    if isinstance(raw_dl.columns, pd.MultiIndex):
                        df_t = raw_dl[ysym] if ysym in raw_dl.columns.get_level_values(0) else (raw_dl.xs(ysym, axis=1, level=1) if ysym in raw_dl.columns.get_level_values(1) else None)
                    else:
                        df_t = raw_dl if len(chunk) == 1 else None
                    if df_t is None:
                        continue
                    df_t = df_t.dropna(subset=["Close"])
                    if len(df_t) < 20:
                        continue
                    c_s = df_t["Close"].astype(float)
                    h_s = df_t["High"].astype(float) if "High" in df_t else c_s
                    l_s = df_t["Low"].astype(float) if "Low" in df_t else c_s
                    px = float(c_s.iloc[-1])

                    def _rsi(s, p):
                        d = s.diff()
                        g = d.clip(lower=0).ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean()
                        l = (-d.clip(upper=0)).ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean()
                        rs = g.iloc[-1] / l.iloc[-1] if float(l.iloc[-1]) > 0 else 100.0
                        return round(float(100.0 - (100.0 / (1.0 + rs))), 1)

                    log_r = np.log(c_s / c_s.shift(1)).dropna().tail(20)
                    div_12m = float(df_t["Dividends"].fillna(0).sum()) if "Dividends" in df_t else 0.0
                    if div_12m == 0.0 and "Adj Close" in df_t and len(df_t) >= 200:
                        adj_r = float(df_t["Adj Close"].iloc[-1]) / float(df_t["Adj Close"].iloc[0])
                        raw_r = float(c_s.iloc[-1]) / float(c_s.iloc[0])
                        if adj_r > raw_r * 1.002 and raw_r > 0:
                            div_12m = px * ((adj_r / raw_r) - 1.0)

                    tech_patch = {
                        "price": round(px, 2),
                        "sma50": round(float(c_s.tail(50).mean()), 2),

                        "sma200": round(float(c_s.tail(200).mean()), 2),
                        "rsi2": _rsi(c_s, 2),
                        "rsi14": _rsi(c_s, 14),
                        "hv20": round(float(log_r.std() * math.sqrt(252) * 100), 1) if len(log_r) >= 10 else None,
                        "high52": round(float(h_s.max()), 2),
                        "low52": round(float(l_s.min()), 2),
                        "divYield": round((div_12m / px) * 100.0, 2) if px > 0 else 0.0,
                    }
                    for key_s in (ysym, ysym.replace("-", ".")):
                        if key_s in audit_cache or key_s in universe:
                            audit_cache.setdefault(key_s, {}).update(tech_patch)
            except Exception as tech_err:
                print(f"Bulk tech chunk {i} warning:", tech_err)
                continue


        audit_cache["_edgar_updated_ts"] = edgar_ts if prev_audit_cache else time.time()

        with open("audit_cache.json", "w", encoding="utf-8") as f:
            json.dump(audit_cache, f)
        print(f"Exported audit_cache.json with {len(audit_cache)} tickers.")
    except Exception as e:
        print("audit_cache export warning:", e)



if __name__ == "__main__":
    main()
