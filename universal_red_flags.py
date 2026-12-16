
from datetime import date, timedelta
import re
import time
from typing import Any
from bs4 import BeautifulSoup
import requests

USER_AGENT = "LegacyPrinterDriverBackup/1.0 (contact@example.com)"
HEADERS = {"User-Agent": USER_AGENT, "Accept-Encoding": "gzip, deflate"}
REQUEST_GAP_SEC = 0.15


def _get(url: str, as_json: bool = False) -> Any:
    time.sleep(REQUEST_GAP_SEC)
    resp = requests.get(url, headers=HEADERS, timeout=20)
    resp.raise_for_status()
    return resp.json() if as_json else resp.text


def _strip_html(raw_html: str) -> str:
    soup = BeautifulSoup(raw_html, "html.parser")
    for tag in soup(["script", "style", "ix:header", "ix:hidden"]):
        tag.decompose()
    return re.sub(r"\s+", " ", soup.get_text(" ")).strip()


def _filing_url(cik_int: int, accession: str, primary_doc: str) -> str:
    acc_nodash = accession.replace("-", "")
    return "https://" + f"www.sec.gov/Archives/edgar/data/{cik_int}/{acc_nodash}/{primary_doc}"



def _latest_annual_and_quarterly(recent: dict) -> dict[str, dict | None]:
    out: dict[str, dict | None] = {"annual": None, "quarterly": None}
    for i, form in enumerate(recent["form"]):
        entry = {
            "form": form,
            "filed": recent["filingDate"][i],
            "accession": recent["accessionNumber"][i],
            "doc": recent["primaryDocument"][i],
        }
        if out["annual"] is None and form in {"10-K", "10-K/A", "40-F", "20-F"}:
            out["annual"] = entry
        elif out["quarterly"] is None and form in {"10-Q", "10-Q/A"}:
            out["quarterly"] = entry
        if out["annual"] and out["quarterly"]:
            break
    return out


def check_event_filings(cik_int: int, recent: dict, days: int = 548) -> dict:
    cutoff = (date.today() - timedelta(days=days)).isoformat()
    watched = {"4.01", "4.02", "5.02"}
    exit_terms = re.compile(
        r"\b(resign\w*|terminat\w*|depart\w*|step\w*\s+down|cease\w*\s+to\s+serve)\b",
        re.I,
    )
    finance_roles = re.compile(
        r"\b(chief financial officer|cfo|chief accounting officer|controller|principal accounting officer)\b",
        re.I,
    )
    hits = []

    for form, filed, items, acc, doc in zip(
        recent["form"],
        recent["filingDate"],
        recent["items"],
        recent["accessionNumber"],
        recent["primaryDocument"],
    ):
        if filed < cutoff:
            break
        item_set = set(items) if isinstance(items, list) else {
            x.strip() for x in str(items or "").split(",") if x.strip()
        }
        matched = sorted(watched.intersection(item_set))
        if not (form.startswith("NT ") or matched):
            continue

        severity = "red" if (form.startswith("NT ") or "4.01" in matched or "4.02" in matched) else "yellow"
        note = "Filing trigger matched"

        if matched == ["5.02"] and doc:
            text = _strip_html(_get(_filing_url(cik_int, acc, doc)))
            is_exit = bool(exit_terms.search(text))
            is_fin = bool(finance_roles.search(text))
            if not is_exit:
                continue
            severity = "red" if is_fin else "yellow"
            note = "Finance officer departure" if is_fin else "Officer/director departure"

        hits.append({"form": form, "filed": filed, "items": matched, "severity": severity, "note": note})

    status = "red" if any(h["severity"] == "red" for h in hits) else ("yellow" if hits else "green")
    return {"status": status, "hits": hits}


def _series_yoy_by_period(facts: dict, tag_specs: list[tuple[str, str]], duration: bool) -> dict[str, float]:
    all_facts = facts.get("facts", {})
    allowed_forms = {"10-K", "10-Q", "20-F", "40-F", "6-K"}
    chosen: dict[str, float] = {}

    for taxonomy, tag in tag_specs:
        units_map = all_facts.get(taxonomy, {}).get(tag, {}).get("units", {})
        if not units_map:
            continue
        currency = "USD" if "USD" in units_map else next(iter(units_map.keys()), None)
        if not currency:
            continue
        rows = [
            r for r in units_map[currency]
            if r.get("form") in allowed_forms
            and ("start" in r if duration else "start" not in r)
            and r.get("end")
        ]
        if not rows:
            continue
        for r in rows:
            if duration:
                span = (date.fromisoformat(r["end"]) - date.fromisoformat(r["start"])).days
                if not ((75 <= span <= 105) or (350 <= span <= 380)):
                    continue
            chosen[r["end"]] = float(r["val"])
        if len(chosen) >= 3:
            break

    yoy: dict[str, float] = {}
    for end_str, val in sorted(chosen.items()):
        end_dt = date.fromisoformat(end_str)
        prior_match = [
            (abs((end_dt - date.fromisoformat(p)).days - 365), chosen[p])
            for p in chosen
            if 350 <= (end_dt - date.fromisoformat(p)).days <= 380 and chosen[p] > 0
        ]
        if prior_match:
            prior_val = min(prior_match, key=lambda x: x[0])[1]
            yoy[end_str] = (val - prior_val) / prior_val
    return yoy

def check_working_capital_drain(facts: dict) -> dict:
    rev_yoy = _series_yoy_by_period(
        facts,
        [
            ("us-gaap", "RevenueFromContractWithCustomerExcludingAssessedTax"),
            ("us-gaap", "Revenues"),
            ("us-gaap", "SalesRevenueNet"),
            ("ifrs-full", "Revenue"),
        ],
        duration=True,
    )
    ar_yoy = _series_yoy_by_period(
        facts,
        [
            ("us-gaap", "AccountsReceivableNetCurrent"),
            ("us-gaap", "ReceivablesNetCurrent"),
            ("ifrs-full", "TradeAndOtherCurrentReceivables"),
            ("ifrs-full", "CurrentTradeReceivables"),
        ],
        duration=False,
    )
    inv_yoy = _series_yoy_by_period(
        facts,
        [
            ("us-gaap", "InventoryNet"),
            ("ifrs-full", "Inventories"),
        ],
        duration=False,
    )

    alerts = []
    for label, metric_yoy in [("receivables", ar_yoy), ("inventory", inv_yoy)]:
        shared = sorted(set(metric_yoy).intersection(rev_yoy))[-2:]
        gaps = [round((metric_yoy[p] - rev_yoy[p]) * 100, 1) for p in shared]
        if len(gaps) == 2 and all(g > 10.0 for g in gaps):
            alerts.append({"line_item": label, "periods": shared, "excess_growth_pp": gaps})

    if not rev_yoy:
        return {"status": "unknown", "alerts": []}
    return {"status": "yellow" if alerts else "green", "alerts": alerts}


def scan_filing_text_flags(annual_text: str, quarterly_text: str) -> dict:
    combined = f"{annual_text} {quarterly_text}"

    icfr_hits = []
    for m in re.finditer(r"material weakness(?:es)?", combined, re.I):
        ctx = combined[max(0, m.start() - 100) : m.end() + 180]
        if re.search(r"\b(no|none|not aware of any|did not identify|neither|definition|means a deficiency)\b", ctx, re.I):
            continue
        if re.search(r"\b(identified|existed|concluded that.+not effective|ineffective)\b", ctx, re.I):
            icfr_hits.append(ctx[:220])
            break

    going_concern = bool(
        re.search(r"substantial doubt\b.{0,160}\bgoing concern", combined, re.I)
    )

    debt_hits = []
    for m in re.finditer(r"(maturit\w*|due\s+in\s+202[78]|revolving credit|covenant\w*).{0,240}", annual_text, re.I):
        snippet = m.group(0)
        if re.search(r"\b(in compliance|complied|significant margin|no event of default|no default|exclude.+default)\b", snippet, re.I):
            continue
        if re.search(r"\b(default|waiver|breach|non-compliance|substantial|2027|2028)\b", snippet, re.I):
            debt_hits.append(snippet[:220])
        if len(debt_hits) >= 3:
            break


    legal_hits = []
    for m in re.finditer(
        r"\b(subpoena\w*|wells notice|doj|department of justice|sec investigation|grand jury|enforcement action)\b",
        combined,
        re.I,
    ):
        start = max(0, m.start() - 60)
        legal_hits.append(combined[start : m.end() + 140])
        if len(legal_hits) >= 3:
            break

    return {
        "icfr_material_weakness": {"status": "red" if icfr_hits else "green", "flagged": bool(icfr_hits), "snippets": icfr_hits},
        "going_concern": {"status": "red" if going_concern else "green", "flagged": going_concern},
        "debt_maturity_and_covenants": {"status": "yellow" if debt_hits else "green", "snippets": debt_hits},
        "subpoenas_and_investigations": {"status": "yellow" if legal_hits else "green", "snippets": legal_hits},
    }


def run_universal_checks(cik: str | None) -> dict:
    if not cik:
        return {"status": "na", "note": "No US SEC CIK (for TSX-only names, verify manually on SEDAR+)."}

    cik_int = int(str(cik).lstrip("0"))
    cik_pad = str(cik_int).zfill(10)

    subs = _get("https://" + f"data.sec.gov/submissions/CIK{cik_pad}.json", as_json=True)
    recent = subs["filings"]["recent"]
    facts = _get("https://" + f"data.sec.gov/api/xbrl/companyfacts/CIK{cik_pad}.json", as_json=True)


    targets = _latest_annual_and_quarterly(recent)
    annual_text = (
        _strip_html(_get(_filing_url(cik_int, targets["annual"]["accession"], targets["annual"]["doc"])))
        if targets["annual"]
        else ""
    )
    quarterly_text = (
        _strip_html(_get(_filing_url(cik_int, targets["quarterly"]["accession"], targets["quarterly"]["doc"])))
        if targets["quarterly"]
        else ""
    )

    events = check_event_filings(cik_int, recent, days=548)
    wc = check_working_capital_drain(facts)
    prose = scan_filing_text_flags(annual_text, quarterly_text)

    statuses = [events["status"], wc["status"], *(v["status"] for v in prose.values())]
    overall = "red" if "red" in statuses else ("yellow" if "yellow" in statuses else "green")

    return {
        "cik": cik_pad,
        "overall": overall,
        "event_filings_18m": events,
        "working_capital_drain": wc,
        **prose,
    }
