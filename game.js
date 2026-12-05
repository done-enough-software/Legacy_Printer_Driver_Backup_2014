let telemetry = null;
let selectedStock = null;
let priceChart = null;
const liveCache = {};

const DEFAULT_SIM = {
  mode: "TFSA",
  drip: true,
  cashCAD: 100000,
  cashUSD: 100000,
  positions: []
};

let simState = JSON.parse(localStorage.getItem("telemetry_sim_v1")) || structuredClone(DEFAULT_SIM);
const DEFAULT_TRACKED_TICKERS = ["NVO", "GME", "SPCX", "DIS", "NFLX", "NVDA"];
let trackedTickers = JSON.parse(localStorage.getItem("telemetry_tracked_v1")) || [...DEFAULT_TRACKED_TICKERS];

function pushRollingWatchedTicker(ticker) {
  const tk = String(ticker || "").trim().toUpperCase();
  if (!tk) return;
  trackedTickers = [tk, ...trackedTickers.filter(x => x !== tk)].slice(0, 6);
  localStorage.setItem("telemetry_tracked_v1", JSON.stringify(trackedTickers));
  syncOneSignalTrackedTags();
  if (typeof renderTrackedWatchlist === "function") renderTrackedWatchlist();
}


function syncOneSignalTrackedTags() {
  if (!window.OneSignalDeferred) return;
  window.OneSignalDeferred.push(function(OneSignal) {
    const tags = { telemetry: "true" };
    DEFAULT_TRACKED_TICKERS.forEach(tk => { tags[`track_${tk}`] = ""; });
    trackedTickers.forEach(tk => { tags[`track_${tk}`] = "true"; });
    if (OneSignal.User && OneSignal.User.addTags) {
      OneSignal.User.addTags(tags);
    } else if (OneSignal.User && OneSignal.User.addTag) {
      Object.entries(tags).forEach(([k, v]) => OneSignal.User.addTag(k, v));
    }
  });
}

function saveTracked() {
  localStorage.setItem("telemetry_tracked_v1", JSON.stringify(trackedTickers));
  syncOneSignalTrackedTags();
  updateTrackBtnLabel();
  renderWatchlist();
}

function removeTrackedTicker(tk, evt) {
  if (evt) evt.stopPropagation();
  trackedTickers = trackedTickers.filter(t => t !== tk);
  saveTracked();
}

async function addTrackedTicker(tk) {
  const clean = (tk || "").trim().toUpperCase();
  const status = document.getElementById("lookupStatus");
  if (!clean) return;
  if (trackedTickers.includes(clean)) {
    if (status) status.textContent = `${clean} is already in your 5 Tracked Holdings.`;
    return;
  }
  if (trackedTickers.length >= 5) {
    if (status) status.textContent = "All 5 alert slots are full. Click × on a tracked card first to swap it.";
    return;
  }
  if (!liveCache[clean]) {
    document.getElementById("tickerInput").value = clean;
    await document.getElementById("btnLookup").click();
  }
  if (liveCache[clean]) {
    trackedTickers.push(clean);
    saveTracked();
    if (status) status.textContent = `Added ${clean} to Tracked Holdings (${trackedTickers.length}/5) & synced phone alerts.`;
  }
}

function updateTrackBtnLabel() {
  const btn = document.getElementById("btnTrackTicker");
  if (btn) btn.textContent = `+ Track Alert (${trackedTickers.length}/6)`;
}

function saveSim() {
  localStorage.setItem("telemetry_sim_v1", JSON.stringify(simState));
  renderSimulator();
  if (selectedStock) selectStock(selectedStock);
}


async function init() {
  try {
    const res = await fetch(`data.json?t=${Date.now()}`);
    if (!res.ok) throw new Error("data.json not generated yet");
    const rawText = await res.text();
    telemetry = JSON.parse(rawText.replace(/:\s*NaN\b/g, ": null"));

    document.getElementById("lastUpdated").textContent = `Last synced: ${telemetry.updated_utc}`;
    (telemetry.tracked_watchlist || []).forEach(s => { liveCache[s.ticker] = s; });
    (telemetry.watchlist || []).forEach(s => { liveCache[s.ticker] = s; });
    const savedAdhoc = JSON.parse(localStorage.getItem("telemetry_adhoc_cache_v1") || "{}");
    Object.entries(savedAdhoc).forEach(([k, v]) => { if (!liveCache[k]) liveCache[k] = v; });

    renderMacro();
    renderWatchlist();
    syncOneSignalTrackedTags();
    const firstStock = (telemetry.tracked_watchlist && telemetry.tracked_watchlist.at(0)) || (telemetry.watchlist && telemetry.watchlist.at(0));
    if (firstStock) selectStock(firstStock);

    for (const tk of trackedTickers) {
      if (!liveCache[tk]) {
        document.getElementById("tickerInput").value = tk;
        await document.getElementById("btnLookup").click();
        document.getElementById("tickerInput").value = "";
      }
    }
  } catch (err) {
    console.error("Init error:", err);
    document.getElementById("lastUpdated").textContent = "Sync/Render error: " + (err && err.message ? err.message : err);
  }

  renderSimulator();
}

function renderMacro() {
  const m = telemetry.macro;
  const fg = m.fear_greed;
  const b = m.bonds_credit;
  const ca = m.canada;

  const regimeColor = m.regime === "BULL" ? "text-emerald-400 border-emerald-700/60"
    : m.regime === "BEAR" ? "text-rose-400 border-rose-700/60"
    : "text-amber-400 border-amber-700/60";

  const dow = m.dow_theory || {};
  const dowBadgeColor = dow.status === "CONFIRMED BULL" ? "text-emerald-400"
    : dow.status === "CONFIRMED BEAR" ? "text-rose-400"
    : "text-amber-400";

  document.getElementById("macroBar").innerHTML = `
    <div class="bg-slate-900 border ${regimeColor} rounded-xl p-3.5">
      <div class="text-[11px] uppercase text-slate-400">Market Regime & Moody Cycle</div>
      <div class="text-lg font-extrabold mt-0.5">${m.regime} <span class="text-xs font-semibold text-indigo-300">• ${m.moody_cycle || "EXPANSION"}</span></div>
      <div class="text-[11px] font-semibold ${dowBadgeColor} mt-0.5">Dow Theory: ${dow.status || "N/A"} ${dow.dji ? `(DJI ${dow.dji} / DJT ${dow.djt})` : ""}</div>
      <p class="text-[11px] text-slate-300 mt-1 leading-snug">${m.regime_note}</p>
    </div>
    <div class="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
      <div class="text-[11px] uppercase text-slate-400">5-Factor Fear & Greed</div>
      <div class="text-lg font-extrabold text-white mt-0.5">${fg.score} / 100 <span class="text-xs font-normal text-slate-300">(${fg.label})</span></div>
      <p class="text-[11px] text-slate-400 mt-1">VIX: ${m.vix} • SPX: ${m.spx} (200SMA: ${m.spx_200sma})</p>
    </div>
    <div class="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
      <div class="text-[11px] uppercase text-slate-400">Bonds & Credit Spreads</div>
      <div class="text-sm font-bold text-white mt-1">HYG/IEF: ${b.hyg_ief_ratio ?? "N/A"} (${b.hyg_ief_20d_pct}%)</div>
      <p class="text-[11px] text-slate-400 mt-1">US 10Y: ${b.us_10y ?? "N/A"}% • 10Y-3M: ${b.curve_10y_3m ?? "N/A"} • Corr60d: ${b.stock_bond_corr_60d ?? "N/A"}</p>
    </div>
    <div class="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
      <div class="text-[11px] uppercase text-slate-400">Canada / BoC & FX</div>
      <div id="bocRateDisplay" class="text-sm font-bold text-white mt-1">BoC Overnight: ${ca.boc_overnight_rate != null ? `${Number(ca.boc_overnight_rate).toFixed(2)}%` : "Loading..."}</div>
      <p class="text-[11px] text-slate-400 mt-1">USD/CAD: ${ca.usdcad} • TSX: ${m.tsx}</p>
    </div>
  `;

  if (ca.boc_overnight_rate == null) {
    const bocUrl = "https://" + "www.bankofcanada.ca/valet/observations/V39079/json?recent=1";
    fetch(bocUrl)
      .then(r => r.json())
      .then(d => {
        const obs = d && d.observations ? d.observations.at(0) : null;
        const rate = obs && obs.V39079 ? obs.V39079.v : null;
        const el = document.getElementById("bocRateDisplay");
        if (el) el.textContent = `BoC Overnight: ${rate ? `${Number(rate).toFixed(2)}%` : "N/A"}`;
      })
      .catch(() => {
        const el = document.getElementById("bocRateDisplay");
        if (el) el.textContent = "BoC Overnight: N/A";
      });
  }



}

function getDualSignals(s) {
  if (s && s.signals && s.signals.value && s.signals.technical) {
    return s.signals;
  }
  const v = s.valuation || {};
  const t = s.technicals || {};
  const saf = s.safety || {};
  const regime = (telemetry && telemetry.macro && telemetry.macro.regime) || "SIDEWAYS";
  const px = Number(s.price || 0);
  const mos = typeof v.margin_of_safety_pct === "number" ? v.margin_of_safety_pct : null;
  const fScore = typeof saf.piotroski_f === "number" ? saf.piotroski_f : null;

  let valSig = "HOLD";
  if (!saf.passed || (fScore !== null && fScore <= 3) || (mos !== null && mos <= -20)) {
    valSig = "SELL";
  } else if (mos !== null && mos >= 15 && (fScore === null || fScore >= 6)) {
    valSig = "BUY";
  }
  const valReason = `${mos !== null ? `MoS ${mos >= 0 ? "+" : ""}${mos}%` : "Live Quote"} • F: ${fScore ?? "N/A"}/9`;

  const wyck = String(t.wyckoff_signal || "NEUTRAL TAPE");
  const isAccum = wyck.startsWith("ACCUMULATION");
  const isDist = wyck.startsWith("DISTRIBUTION");
  let techSig = "HOLD";
  if (isDist || (t.sma200 && px < t.sma200 && regime === "BEAR")) {
    techSig = "SELL";
  } else if ((t.track_a === "BUY PULLBACK" || t.track_b === "BREAKOUT BUY" || (isAccum && px >= (t.sma50 || 0))) && regime !== "BEAR") {
    techSig = "BUY";
  }
  const techReason = `${wyck} • ${t.sma200 && px >= t.sma200 ? "Above" : "Below"} 200-SMA`;

  return {
    value: { signal: valSig, reason: valReason },
    technical: { signal: techSig, reason: techReason }
  };
}

function renderDualTrafficLights(s) {
  const sigs = getDualSignals(s);
  const palette = {
    BUY:  { bg: "bg-emerald-950/50", border: "border-emerald-500/60", text: "text-emerald-300" },
    HOLD: { bg: "bg-amber-950/40",   border: "border-amber-500/50",   text: "text-amber-300" },
    SELL: { bg: "bg-rose-950/50",    border: "border-rose-500/60",    text: "text-rose-300" }
  };

  const buildLightBox = (label, item) => {
    const state = (item?.signal || "HOLD").toUpperCase();
    const p = palette[state] || palette.HOLD;
    const bulb = (target, emoji) => {
      const on = state === target;
      return `<span class="text-sm transition ${on ? "opacity-100 scale-110" : "opacity-20 grayscale"}">${emoji}</span>`;
    };
    return `
      <div class="rounded-lg border ${p.border} ${p.bg} p-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-300">${label}</span>
          <div class="flex items-center gap-1">${bulb("BUY", "🟢")}${bulb("HOLD", "🟡")}${bulb("SELL", "🔴")}</div>
        </div>
        <div class="text-sm font-extrabold ${p.text} mt-0.5">${state}</div>
        <div class="text-[11px] text-slate-300/90 mt-0.5">${item?.reason || ""}</div>
      </div>
    `;
  };

  return `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
      ${buildLightBox("Value Investing", sigs.value)}
      ${buildLightBox("Technical Analysis", sigs.technical)}
    </div>
  `;
}



function buildStockCard(s, isTracked = false) {
  const safeBadge = s.safety.passed
    ? `<span class="bg-emerald-950 text-emerald-400 border border-emerald-700/50 px-2 py-0.5 rounded text-[10px] font-bold">SAFE</span>`
    : `<span class="bg-rose-950 text-rose-400 border border-rose-700/50 px-2 py-0.5 rounded text-[10px] font-bold">FLAG</span>`;
  const chgColor = s.chg_pct >= 0 ? "text-emerald-400" : "text-rose-400";
  const mosVal = typeof s.valuation.margin_of_safety_pct === "number"
    ? `${s.valuation.margin_of_safety_pct}%`
    : "N/A";
  const removeBtn = isTracked
    ? `<button onclick="removeTrackedTicker('${s.ticker}', event)" title="Remove from Tracked Alerts" class="ml-1.5 text-slate-400 hover:text-rose-400 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded text-[10px] font-bold">×</button>`
    : "";
  const daysBadge = (!isTracked && typeof s.days_on_list === "number")
    ? `<span title="Consecutive days in Top 6 Best Stocks (since ${s.first_seen_utc || "today"})" class="ml-1 bg-amber-950/90 text-amber-300 border border-amber-700/50 px-2 py-0.5 rounded text-[10px] font-bold">Day ${s.days_on_list}</span>`
    : "";


  return `
    <div onclick="selectStockByTicker('${s.ticker}')" class="cursor-pointer bg-slate-900 hover:bg-slate-800/80 border ${isTracked ? "border-indigo-900/70" : "border-slate-800"} rounded-xl p-4 transition space-y-2">
      <div class="flex justify-between items-start">
        <div>
          <div class="font-bold text-white text-base flex items-center gap-1">${s.ticker} ${safeBadge}${daysBadge}${removeBtn}</div>
          <div class="text-xs text-slate-400 truncate max-w-[200px]">${s.name}</div>
        </div>
        <div class="text-right">
          <div class="font-bold text-white">${Number(s.price).toFixed(2)} ${s.currency}</div>
          <div class="text-xs ${chgColor}">${s.chg_pct >= 0 ? "+" : ""}${Number(s.chg_pct).toFixed(2)}%</div>
        </div>
      </div>
      <div class="flex justify-between text-[11px] text-slate-300 pt-1 border-t border-slate-800/80">
        <span>MoS: <strong class="${typeof s.valuation.margin_of_safety_pct === "number" && s.valuation.margin_of_safety_pct >= 0 ? "text-emerald-400" : "text-slate-300"}">${mosVal}</strong></span>
        <span>Div: <strong>${s.dividend.yield_pct}%</strong></span>
        <span>F-Score: <strong>${s.safety.piotroski_f}/9</strong></span>
      </div>
        <div class="flex justify-between text-[10px] pt-1 gap-1.5">
        <span class="px-2 py-0.5 rounded bg-slate-950 text-slate-200 border border-slate-800 font-semibold">${getDualSignals(s).value.signal === "BUY" ? "🟢" : getDualSignals(s).value.signal === "SELL" ? "🔴" : "🟡"} Value: ${getDualSignals(s).value.signal}</span>
        <span class="px-2 py-0.5 rounded bg-slate-950 text-slate-200 border border-slate-800 font-semibold">${getDualSignals(s).technical.signal === "BUY" ? "🟢" : getDualSignals(s).technical.signal === "SELL" ? "🔴" : "🟡"} Tech: ${getDualSignals(s).technical.signal}</span>
      </div>

    </div>
  `;
}

function renderWatchlist() {
  const divOnly = document.getElementById("divOnlyToggle").checked;
  const mainGrid = document.getElementById("watchlistGrid");

  let trackedWrap = document.getElementById("trackedSectionWrap");
  if (!trackedWrap && mainGrid) {
    trackedWrap = document.createElement("div");
    trackedWrap.id = "trackedSectionWrap";
    trackedWrap.className = "mb-8";
    trackedWrap.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div class="flex items-center gap-2">
          <h2 class="text-xs font-bold tracking-wider text-slate-400 uppercase">MY TRACKED HOLDINGS</h2>
          <span id="trackedCountBadge" class="px-2 py-0.5 text-[10px] font-bold rounded bg-indigo-950 text-indigo-300 border border-indigo-700/60">PHONE ALERTS ACTIVE • ${trackedTickers.length}/5</span>
        </div>
        <button onclick="trackedTickers=[...DEFAULT_TRACKED_TICKERS];saveTracked();" class="text-[11px] text-slate-400 hover:text-white underline">Reset Default 5</button>
      </div>
      <div id="trackedGrid" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"></div>
    `;
    const headerRow = mainGrid.previousElementSibling;
    mainGrid.parentNode.insertBefore(trackedWrap, headerRow || mainGrid);
  }

  const lookupBtn = document.getElementById("btnLookup");
  if (lookupBtn && !document.getElementById("btnTrackTicker")) {
    const trackBtn = document.createElement("button");
    trackBtn.id = "btnTrackTicker";
    trackBtn.type = "button";
    trackBtn.className = "bg-indigo-600 hover:bg-indigo-500 text-white font-semibold px-4 py-2.5 rounded-xl text-sm transition whitespace-nowrap";
    trackBtn.textContent = `+ Track Alert (${trackedTickers.length}/5)`;
    trackBtn.addEventListener("click", () => addTrackedTicker(document.getElementById("tickerInput").value));
    lookupBtn.parentNode.insertBefore(trackBtn, lookupBtn.nextSibling);
  }

  const badge = document.getElementById("trackedCountBadge");
  if (badge) badge.textContent = `PHONE ALERTS ACTIVE • ${trackedTickers.length}/5`;
  updateTrackBtnLabel();

  const trackedItems = trackedTickers
    .map(tk => liveCache[tk])
    .filter(s => s && (!divOnly || s.dividend.is_payer));

  const trackedGrid = document.getElementById("trackedGrid");
  if (trackedGrid) {
    trackedGrid.innerHTML = trackedItems.length > 0
      ? trackedItems.map(s => buildStockCard(s, true)).join("")
      : `<div class="col-span-full text-xs text-slate-500 bg-slate-900/60 border border-slate-800 rounded-xl p-4">No tracked stocks match current filter (or 0/5 slots used). Search a ticker above and click <strong>+ Track Alert</strong>.</div>`;
  }

  const dailyTickers = new Set((telemetry?.watchlist || []).map(s => s.ticker));
  const dailyItems = Object.values(liveCache).filter(s =>
    (dailyTickers.has(s.ticker) || !trackedTickers.includes(s.ticker)) &&
    (!divOnly || s.dividend.is_payer)
  );

  mainGrid.innerHTML = dailyItems.map(s => buildStockCard(s, false)).join("");
}

function buildOptionsStrategyCard(s) {
  const px = Number(s.price) || 0;
  const t = s.technicals || {};
  const atr = Number(t.atr14) > 0 ? Number(t.atr14) : px * 0.025;
  const hi = Number(t.high_52w) || 0;
  const lo = Number(t.low_52w) || 0;
  const rng = hi > lo ? ((px - lo) / (hi - lo)) * 100 : 50;
  const regime = (telemetry && telemetry.macro && telemetry.macro.regime) || "SIDEWAYS";
  const dEarn = s.catalysts && s.catalysts.days_to_earnings;
  const isTFSA = typeof simState !== "undefined" ? simState.mode === "TFSA" : true;
  const safe = s.safety && s.safety.passed;

  const snapStrike = (val) => {
    const step = px >= 100 ? 5 : (px >= 25 ? 2.5 : 1);
    return (Math.round(val / step) * step).toFixed(step % 1 === 0 ? 0 : 1);
  };

  let strategy = "";
  let badgeClass = "bg-indigo-950 text-indigo-300 border-indigo-700/60";
  let dte = "60–120 DTE";
  let leg1 = "";
  let leg2 = "";
  let plan = "";

  if (typeof dEarn === "number" && dEarn >= 0 && dEarn <= 7) {
    strategy = `WAIT — EARNINGS IN ${dEarn}D`;
    badgeClass = "bg-amber-950 text-amber-300 border-amber-700/60";
    dte = "Post-Earnings";
    leg1 = "Avoid opening options across earnings (IV crush / gap risk).";
    leg2 = `Re-evaluate after ${s.catalysts.earnings_date || "report"} if support holds.`;
    plan = `Watch Dip-Buy #1 at ${(px - 1.5 * atr).toFixed(2)} ${s.currency} post-report.`;
  } else if (!safe || regime === "BEAR") {
    strategy = isTFSA ? "BUY PUT / STAND ASIDE" : "BEAR PUT SPREAD / BUY PUT";
    badgeClass = "bg-rose-950 text-rose-300 border-rose-700/60";
    dte = "45–60 DTE";
    leg1 = `Buy ${snapStrike(px)} Put (~0.50 Delta ATM protection)`;
    leg2 = isTFSA ? "TFSA: Long Put only (no naked/credit spreads)" : `Optional: Sell ${snapStrike(px - 2 * atr)} Put to cut cost`;
    plan = `Downside target: ${(px - 2 * atr).toFixed(2)} | Stop above ${(px + 1.5 * atr).toFixed(2)}`;
  } else if (t.track_a === "BUY PULLBACK" || rng <= 35 || (t.sma50 > 0 && px < t.sma50 && rng <= 50)) {
    if (isTFSA) {
      strategy = "BUY CALL + ATR SHARE SCALE-IN";
      badgeClass = "bg-emerald-950 text-emerald-300 border-emerald-700/60";
      dte = "60–120 DTE";
      leg1 = `Buy 1× ${snapStrike(px - 1.0 * atr)} ITM Call (~0.70 Delta stock replacement)`;
      leg2 = `Dip #1: Buy shares @ ${(px - 1.5 * atr).toFixed(2)} | Dip #2: @ ${(px - 3.0 * atr).toFixed(2)}`;
      plan = `Sell shares @ ${(px + 1.5 * atr).toFixed(2)} for profit & hold Call; stop < ${(px - 4.0 * atr).toFixed(2)}`;
    } else {
      strategy = "BULLISH RISK REVERSAL (CALL + PUT)";
      badgeClass = "bg-emerald-950 text-emerald-300 border-emerald-700/60";
      dte = "60–90 DTE Call / 30–45 DTE Put";
      leg1 = `Buy 1× ${snapStrike(px)} Call + Sell 1× ${snapStrike(px - 1.5 * atr)} Cash-Secured Put`;
      leg2 = `Put credit offsets Call cost; assignment @ ${snapStrike(px - 1.5 * atr)} builds share position`;
      plan = `Dip #2 shares @ ${(px - 3.0 * atr).toFixed(2)} | Sell shares @ ${(px + 1.5 * atr).toFixed(2)} & hold Call`;
    }
  } else if (t.track_b === "BREAKOUT BUY" || (regime === "BULL" && rng > 35 && rng < 75)) {
    strategy = "BULL CALL DEBIT SPREAD";
    badgeClass = "bg-sky-950 text-sky-300 border-sky-700/60";
    dte = "45–60 DTE";
    leg1 = `Buy ${snapStrike(px)} ATM Call (~0.50 Delta)`;
    leg2 = `Sell ${snapStrike(px + 2.0 * atr)} OTM Call (~0.25 Delta resistance cap)`;
    plan = `TFSA-eligible debit spread; cuts time decay while riding breakout to ${(px + 2.0 * atr).toFixed(2)}`;
  } else {
    strategy = isTFSA ? "SELL COVERED CALL" : "COVERED CALL / CASH-SECURED PUT";
    badgeClass = "bg-amber-950 text-amber-300 border-amber-700/60";
    dte = "30–45 DTE";
    leg1 = `Sell ${snapStrike(px + 1.5 * atr)} OTM Call (~0.25 Delta) against 100 shares`;
    leg2 = isTFSA
      ? "TFSA: Covered Call only (short puts disabled in TFSA Mode)"
      : `Or Sell ${snapStrike(px - 1.5 * atr)} Cash-Secured Put to enter on dip`;
    plan = `Harvests Theta in ${regime} range (${Math.round(rng)}% of 52W range)`;
  }

    const oc = s.options_chain;
  let chainHtml = "";
  if (oc && oc.call && oc.put) {
    const cMidCost = (oc.call.mid * 100).toFixed(0);
    const pMidCost = (oc.put.mid * 100).toFixed(0);
    const ivWarn = oc.call.iv_pct >= 55 ? `<span class="text-amber-400 font-semibold">(High IV — favors spreads/covered calls)</span>` : `<span class="text-emerald-400">(Moderate/Low IV)</span>`;
    chainHtml = `
      <div class="mt-2.5 pt-2.5 border-t border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
        <div class="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5">
          <div class="text-[10px] uppercase text-slate-400">Live ${oc.dte}DTE Call (${oc.expiry}) • $${oc.call.strike} Strike</div>
          <div class="mt-0.5 text-slate-200 font-semibold">Bid $${oc.call.bid.toFixed(2)} / Ask $${oc.call.ask.toFixed(2)} • Mid $${oc.call.mid.toFixed(2)} <span class="text-indigo-300">($${cMidCost}/contract)</span></div>
          <div class="text-[11px] text-slate-400 mt-0.5">IV: ${oc.call.iv_pct}% ${ivWarn} • OI: ${oc.call.oi.toLocaleString()}</div>
                </div>
        <div class="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5">
          <div class="text-[10px] uppercase text-slate-400">Live ${oc.dte}DTE Put (${oc.expiry}) • $${oc.put.strike} Strike</div>
          <div class="mt-0.5 text-slate-200 font-semibold">Bid $${oc.put.bid.toFixed(2)} / Ask $${oc.put.ask.toFixed(2)} • Mid $${oc.put.mid.toFixed(2)} <span class="text-indigo-300">($${pMidCost}/contract)</span></div>
          <div class="text-[11px] text-slate-400 mt-0.5">IV: ${oc.put.iv_pct}% • OI: ${oc.put.oi.toLocaleString()}</div>
        </div>
      </div>`;
  }
  // --- Ed Thorp Beat-the-Market Volatility Edge (IV vs. 20D Realized Vol) & Quarter-Kelly Sizer ---
  let hv20 = null;
  const bars = s.ohlcv || [];
  if (bars.length >= 15) {
    const slice = bars.slice(-21);
    const rets = [];
    for (let i = 1; i < slice.length; i++) {
      if (slice[i - 1].c > 0 && slice[i].c > 0) rets.push(Math.log(slice[i].c / slice[i - 1].c));
    }
    if (rets.length >= 10) {
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const variance = rets.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / (rets.length - 1);
      hv20 = +(Math.sqrt(variance * 252) * 100).toFixed(1);
    }
  }
  const liveIv = oc && oc.call ? Number(oc.call.iv_pct || 0) : null;
  let volEdgeText = hv20 !== null ? `20D Realized Vol (HV20): ${hv20}%` : "HV20: N/A";
  if (liveIv !== null && hv20 !== null) {
    const diff = +(liveIv - hv20).toFixed(1);
    volEdgeText = diff <= -3
      ? `IV ${liveIv}% vs HV20 ${hv20}% (${diff}% discount — options mathematically cheap)`
      : diff >= 5
      ? `IV ${liveIv}% vs HV20 ${hv20}% (+${diff}% premium — favors covered calls/spreads)`
      : `IV ${liveIv}% vs HV20 ${hv20}% (fairly priced volatility)`;
  }

  // Quarter-Kelly Position Size using Win Prob (from safety + trend + Wyckoff) & 2.5:1 Reward/Risk
  const winProb = Math.min(0.68, Math.max(0.38,
    0.45
    + (s.safety && s.safety.passed ? 0.08 : -0.08)
    + (px >= (t.sma200 || 0) ? 0.05 : -0.04)
    + (String(t.wyckoff_signal || "").startsWith("ACCUMULATION") ? 0.05 : String(t.wyckoff_signal || "").startsWith("DISTRIBUTION") ? -0.05 : 0)
  ));
  const rewardRisk = 2.25; // +4.5x ATR target vs -2.0x ATR hard stop
  const fullKelly = Math.max(0, winProb - ((1 - winProb) / rewardRisk));
  const quarterKellyPct = +(Math.min(10, fullKelly * 0.25 * 100)).toFixed(1);
  const stopDist = +(2 * atr).toFixed(2);

  const thorpHtml = `
    <div class="mt-2 pt-2 border-t border-indigo-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
      <div><span class="text-indigo-300 font-semibold">Ed Thorp Vol Edge:</span> <span class="text-slate-300">${volEdgeText}</span></div>
      <div><span class="text-emerald-300 font-semibold">¼-Kelly Allocation:</span> <span class="text-slate-200 font-bold">${quarterKellyPct}% of portfolio</span> <span class="text-slate-400">(p=${Math.round(winProb * 100)}%, 2×ATR stop -$${stopDist}/sh)</span></div>
    </div>
  `;

  
  
  return `
    <div class="md:col-span-3 bg-slate-950 border border-indigo-900/60 rounded-xl p-3.5 space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <div class="font-bold text-white text-sm">4. Optimal Options & ATR Playbook</div>
        <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${badgeClass}">${isTFSA ? "TFSA" : "MARGIN"}</span>
      </div>
      <div class="font-bold text-indigo-300 text-xs">${strategy} <span class="text-slate-400 font-normal">(${dte})</span></div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 text-xs">
        <div>Leg / Entry: <strong>${leg1}</strong></div>
        <div>Scale / Hedge: <strong>${leg2}</strong></div>
        <div class="text-slate-300">${plan}</div>
      </div>
          
      ${chainHtml}
      ${thorpHtml}
    </div>


    
  `;
}

function buildGovernanceCard(s) {
  const g = s.governance || {};
  const score = typeof g.score === "number" ? g.score : null;
  const maxScore = g.max_score || 5;
  const label = g.label || "N/A (Sync Pending)";
  const badgeClass = score === null
    ? "bg-slate-900 text-slate-300 border-slate-700"
    : (score >= 4
      ? "bg-emerald-950 text-emerald-300 border-emerald-700/60"
      : (score >= 2
        ? "bg-amber-950 text-amber-300 border-amber-700/60"
        : "bg-rose-950 text-rose-300 border-rose-700/60"));

  const cashConv = g.cash_conversion != null ? `${g.cash_conversion}x OCF/NI` : "N/A";
  const roeStr = g.roe_pct != null ? `${g.roe_pct}%` : "N/A";
  const shareStr = g.share_chg_pct != null ? `${g.share_chg_pct > 0 ? "+" : ""}${g.share_chg_pct}% YoY` : "N/A";
  const sbcStr = g.sbc_fcf_pct != null ? `${g.sbc_fcf_pct}% SBC/FCF` : "N/A";
  const insOwn = g.insider_own_pct != null ? `${g.insider_own_pct}% held` : "N/A";
  const insAct = typeof g.net_insider_buys === "number"
    ? (g.net_insider_buys > 0 ? `+${g.net_insider_buys} net buys` : (g.net_insider_buys < 0 ? `${g.net_insider_buys} net sales` : "Neutral"))
    : (g.insider_mspr != null ? `MSPR ${g.insider_mspr}` : "N/A");
  const issStr = g.overall_risk != null
    ? `Overall ${g.overall_risk}/10 (Board ${g.board_risk ?? "-"} • Audit ${g.audit_risk ?? "-"} • Comp ${g.comp_risk ?? "-"})`
    : "N/A (Non-ISS / Live)";
  const flags = Array.isArray(g.flags) && g.flags.length > 0 ? g.flags.join(" | ") : "No governance red flags";

  return `
    <div class="md:col-span-3 bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <div class="font-bold text-white text-sm">5. Management & Board Stewardship</div>
        <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${badgeClass}">${score !== null ? `${score} / ${maxScore} • ` : ""}${label}</span>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 text-xs">
        <div>Cash Conversion & ROE: <strong>${cashConv} • ROE ${roeStr}</strong></div>
        <div>Share Discipline: <strong>${shareStr} • ${sbcStr}</strong></div>
        <div>Insider Alignment: <strong>${insOwn} (${insAct})</strong></div>
      </div>
      <div class="flex flex-wrap justify-between gap-2 text-[11px] text-slate-400 pt-1 border-t border-slate-900">
        <span>ISS Governance Risk: <strong class="text-slate-300">${issStr}</strong></span>
        <span class="${Array.isArray(g.flags) && g.flags.length ? "text-rose-400 font-semibold" : "text-emerald-400"}">${flags}</span>
      </div>
    </div>
  `;
}

function buildWyckoff10Card(s) {
  const t = s.technicals || {};
  const saf = s.safety || {};
  const val = s.valuation || {};
  const m = (telemetry && telemetry.macro) || {};
  const dow = m.dow_theory || {};
  const p = Number(s.price || 0);
  const atr = Number(t.atr14 || p * 0.02);
   const isTfsa = typeof isTFSA !== "undefined" && Boolean(isTFSA);



  // 1. Do Not Overtrade (1924 Margin Buffer: $10 <$50, $20 $50-$100, 20% >$100; 100% cash in TFSA)
  const reqBuffer = isTfsa ? p : (p < 50 ? 10 : (p <= 100 ? 20 : +(p * 0.20).toFixed(2)));
  const r1Pass = true;
  const r1Note = isTfsa
    ? `TFSA 100% cash-covered ($${reqBuffer.toFixed(2)}/sh; no margin)`
    : `Hold >= $${reqBuffer.toFixed(2)}/sh buffer (${p > 100 ? "20% rule" : p >= 50 ? "$20 rule" : "$10 rule"})`;

  // 2. Limit Losses (Technical Danger Point / 2x ATR Stop)
  const atrStop = +(p - 2 * atr).toFixed(2);
  const techStop = t.darvas_low && t.darvas_low < p ? Math.max(t.darvas_low, atrStop) : atrStop;
  const r2Pass = techStop > 0 && techStop < p;
  const r2Note = `Hard stop at $${techStop.toFixed(2)} (risk $${(p - techStop).toFixed(2)}/sh)`;

  // 3. Follow the Trend (Regime + Dow Theory + 200-SMA)
  const r3Pass = p >= (t.sma200 || 0) && m.regime !== "BEAR" && dow.status !== "CONFIRMED BEAR";
  const r3Note = r3Pass
    ? `Aligned above 200-SMA ($${t.sma200 || "N/A"}) • ${m.regime || "SIDEWAYS"}`
    : `Counter-trend (${m.regime || "BEAR"} / Dow ${dow.status || "N/A"})`;

  // 4. Favor Active Issues (Liquidity via recent volume / options OI)
  const bars = s.ohlcv || [];
  const lastVol = bars.length ? Number(bars[bars.length - 1].v || 0) : 0;
  const dollarVol = lastVol * p;
  const optOi = s.options_chain && s.options_chain.call ? Number(s.options_chain.call.oi || 0) : 0;
  const r4Pass = dollarVol >= 3000000 || optOi >= 100 || bars.length === 0;
  const r4Note = dollarVol > 0
    ? `$${(dollarVol / 1e6).toFixed(1)}M daily vol${optOi ? ` • Call OI ${optOi.toLocaleString()}` : ""}`
    : "Active listed issue";

   // 5. Buy During Weakness (Pullback / Spring / Support)
  const r5Pass = t.track_a === "BUY PULLBACK" || String(t.wyckoff_signal || "").startsWith("ACCUMULATION") || (t.rsi2 && t.rsi2 <= 25);
  const supportTarget = (t.volume_poc && t.volume_poc < p) ? t.volume_poc : (t.darvas_low && t.darvas_low < p ? t.darvas_low : +(p - atr).toFixed(2));
  const r5Note = r5Pass
    ? `${t.track_a === "BUY PULLBACK" ? "Track A Pullback" : t.wyckoff_signal} near support $${supportTarget}`
    : `Wait for pullback to $${supportTarget} or RSI2 <= 15 (now ${t.rsi2 ?? "N/A"})`;


  // 6. Sell During Strength (Not overbought exhaustion / no distribution)
  const isDist = String(t.wyckoff_signal || "").startsWith("DISTRIBUTION");
  const isOverbought = Number(t.rsi14 || 50) >= 75;
  const r6Pass = !isDist && !isOverbought;
  const r6Note = isDist
    ? `Warning: ${t.wyckoff_signal} — trim strength`
    : (isOverbought ? `RSI14 ${t.rsi14} extended — trail profit` : `Clean tape (RSI14: ${t.rsi14 ?? "N/A"}, ${t.wyckoff_signal || "NEUTRAL"})`);

  // 7. Distribute Risk (Equal-lot diversification)
  const r7Pass = true;
  const r7Note = "Size in equal lots across 3–5 non-correlated sectors";

  // 8. Protect Profits (Breakeven trail trigger at +1.5x ATR)
  const beTrigger = +(p + 1.5 * atr).toFixed(2);
  const r8Pass = true;
  const r8Note = `Move stop to breakeven ($${p.toFixed(2)}) once price hits $${beTrigger.toFixed(2)}`;

  // 9. Avoid Uncertainty (Sideways chop / ±1% buffer / imminent earnings)
  const earnSoon = typeof s.days_to_earnings === "number" && s.days_to_earnings >= 0 && s.days_to_earnings <= 7;
  const r9Pass = m.regime === "BULL" && !earnSoon;
  const r9Note = earnSoon
    ? `Earnings in ${s.days_to_earnings}d — high gap uncertainty`
    : (m.regime === "BULL" ? "Clear bull trend; low regime ambiguity" : `${m.regime || "SIDEWAYS"} chop — require tight stop`);

   // 10. Discount Fundamental Outlook (Fundamental + Technical Co-operation)
  const fScore = saf.piotroski_f ?? val.f_score ?? "N/A";
  const fundOk = Boolean(saf.passed) && Number(fScore || 0) >= 5;
  const techBull = p >= (t.sma50 || 0) && !isDist;
  const r10Pass = fundOk && techBull;
  const r10Note = r10Pass
    ? `Fundamentals (F-Score ${fScore}/9, Safe) + Technicals agree`
    : `Divergence: Safe=${saf.passed ? "Yes" : "No"}, F-Score=${fScore}/9, Tech=${techBull ? "Bull" : "Weak"}`;


  const rules = [
    { num: 1, title: "Do Not Overtrade", pass: r1Pass, note: r1Note },
    { num: 2, title: "Limit Losses", pass: r2Pass, note: r2Note },
    { num: 3, title: "Follow the Trend", pass: r3Pass, note: r3Note },
    { num: 4, title: "Favor Active Issues", pass: r4Pass, note: r4Note },
    { num: 5, title: "Buy During Weakness", pass: r5Pass, note: r5Note },
    { num: 6, title: "Sell During Strength", pass: r6Pass, note: r6Note },
    { num: 7, title: "Distribute Risk", pass: r7Pass, note: r7Note },
    { num: 8, title: "Protect Profits", pass: r8Pass, note: r8Note },
    { num: 9, title: "Avoid Uncertainty", pass: r9Pass, note: r9Note },
    { num: 10, title: "Discount Fundamentals", pass: r10Pass, note: r10Note },
  ];

  const passedCount = rules.filter(r => r.pass).length;
  const badgeColor = passedCount >= 8 ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
    : passedCount >= 6 ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
    : "bg-rose-500/20 text-rose-300 border-rose-500/40";

  return `
    <div class="md:col-span-3 bg-slate-900 border border-amber-500/30 rounded-xl p-4">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div>
          <span class="text-xs uppercase tracking-wider text-amber-300 font-bold">6. 1924 Wyckoff 10 Cardinal Principles Audit</span>
          <span class="text-[11px] text-slate-400 ml-2">(Magazine of Wall Street, July 19, 1924, p. 467)</span>
        </div>
        <span class="px-2.5 py-0.5 rounded-full text-xs font-bold border ${badgeColor}">${passedCount} / 10 PASSED</span>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
        ${rules.map(r => `
          <div class="flex items-start gap-2 py-1 border-b border-slate-800/70">
            <span class="${r.pass ? "text-emerald-400" : "text-amber-400"} font-bold shrink-0">${r.pass ? "✓" : "•"}</span>
            <div>
              <span class="font-semibold text-slate-200">${r.num}. ${r.title}:</span>
              <span class="text-slate-400">${r.note}</span>
            </div>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}
   

function selectStockByTicker(tk) {
  if (liveCache[tk]) selectStock(liveCache[tk]);
}
function selectStock(s) {
  selectedStock = s;
  const panel = document.getElementById("detailPanel");
  panel.classList.remove("hidden");

  document.getElementById("detTitle").textContent = `${s.ticker} — ${s.name}`;
  document.getElementById("detSub").textContent = `${s.sector} • ${s.safety.sec_audit.jurisdiction} • Ex-Div: ${s.dividend.ex_div_date ?? "N/A"} • Earnings: ${s.catalysts.earnings_date ?? "N/A"}`;
    document.getElementById("detPrice").textContent = `${Number(s.price).toFixed(2)} ${s.currency}`;
  document.getElementById("detIntrinsic").textContent = `Intrinsic (${s.valuation.model}): ${s.valuation.intrinsic_value} ${s.currency} (MoS: ${s.valuation.margin_of_safety_pct}%)`;

  const badge = document.getElementById("detSafetyBadge");
  if (s.safety.passed) {
    badge.className = "text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-700";
    badge.textContent = "ALL SAFETY CHECKS PASSED";
  } else {
    badge.className = "text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-950 text-rose-400 border border-rose-700";
    badge.textContent = `WARNING: ${s.safety.issues.join(" | ")}`;
  }

  document.getElementById("detMetricsGrid").innerHTML = `
    <div class="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
      <div class="font-bold text-white text-sm">1. Defense & Audit Gate</div>
      <div>Altman Z-Score: <strong>${s.safety.altman_z ?? "N/A (Financial/Bank)"}</strong></div>
      <div>Interest Coverage (Moody): <strong>${s.safety.interest_coverage != null ? `${s.safety.interest_coverage}x EBIT` : "N/A"}</strong></div>
      <div>Piotroski F-Score: <strong>${s.safety.piotroski_f} / 9</strong></div>
      <div>Beneish Accrual Flag: <strong>${s.safety.beneish_flag ? "WARNING" : "Clean"}</strong></div>
      <div>Dividend Yield / Payout: <strong>${s.dividend.yield_pct}% / ${s.dividend.payout_ratio}%</strong></div>
      <div class="text-slate-400 pt-1">${s.safety.sec_audit.status}</div>
    </div>
      <div class="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
      <div class="font-bold text-white text-sm">2. Quality & Intrinsic Value</div>
        ${renderDualTrafficLights(s)}

      <div>Buffett Quality Score: <strong>${s.valuation.buffett_score} / 100</strong></div>
      <div>Fisher Growth Score: <strong>${s.valuation.fisher_score} / 100</strong></div>
      <div>Greenblatt Magic Score: <strong>${s.valuation.greenblatt_score} / 100</strong></div>
      <div>O'Neil CAN SLIM (C/A): <strong>${s.valuation.canslim_score ?? "N/A"} / 100</strong> <span class="text-xs text-slate-400">(C: ${s.valuation.canslim_c_pass ? "✓" : "✗"} Q-EPS ${s.valuation.q_eps_growth ?? 0}% • A: ${s.valuation.canslim_a_pass ? "✓" : "✗"} ROE ${s.valuation.roe_pct ?? 0}%)</span></div>
      <div>Fair Value Estimate: <strong>${s.valuation.intrinsic_value} ${s.currency}</strong></div>
      <div>Moody Earning Power: <strong>${s.valuation.moody_stability || "N/A"}</strong></div>
    <div class="pt-1.5 font-bold text-emerald-400">System Verdict: ${(() => { const v = s.valuation || {}; const t = s.technicals || {}; const bStr = String(v.buffett_score || ""); const gStr = String(v.greenblatt_score || ""); const roe = bStr.includes("ROE") ? parseFloat(bStr.replace(/[^0-9.-]/g, "")) : parseFloat(bStr); const ey = gStr.includes("EY") ? parseFloat(gStr.replace(/[^0-9.-]/g, "")) : 0; const rng = t.high_52w > t.low_52w ? ((s.price - t.low_52w) / (t.high_52w - t.low_52w)) * 100 : 50; let pts = 0; if (s.safety && s.safety.passed) pts++; if ((!isNaN(roe) && (bStr.includes("ROE") ? roe >= 15 : roe >= 60))) pts++; if (ey > 4.94 || (typeof v.margin_of_safety_pct === "number" && v.margin_of_safety_pct > 0)) pts++; if ((t.sma50 && s.price < t.sma50) || rng <= 50) pts++; if (rng <= 15) return "WAIT FOR BASE / REVERSAL (" + pts + "/4 • Knife Guard)"; return (pts === 4 ? "ACCUMULATE" : (pts >= 2 ? "HOLD / WATCH" : "AVOID / TRIM")) + " (" + pts + "/4 Pillars)"; })()}</div>  
      <div class="text-slate-300 pt-1">School Group Role: <strong>${(() => { const v = s.valuation || {}; const bStr = String(v.buffett_score || ""); const roe = bStr.includes("ROE") ? parseFloat(bStr.replace(/[^0-9.-]/g, "")) : parseFloat(bStr); if (!isNaN(roe) && (bStr.includes("ROE") ? roe >= 20 : roe >= 70)) return "SECTOR LEADER (High Capital Efficiency)"; if (!isNaN(roe) && (bStr.includes("ROE") ? roe >= 12 : roe >= 50)) return "CONTENDER (Solid Peer)"; return "SECTOR LAGGARD (School Rule: Avoid Laggards)"; })()}</strong></div>
    </div>
    <div class="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
      <div class="font-bold text-white text-sm">3. Technicals & Volume POC</div>
      <div>50-SMA / 200-SMA: <strong>${s.technicals.sma50} / ${s.technicals.sma200}</strong></div>
      <div>RSI(2) / RSI(14) / ATR(14): <strong>${s.technicals.rsi2} / ${s.technicals.rsi14} / ${s.technicals.atr14}</strong></div>
      <div>Volume Profile POC: <strong class="text-amber-400">${s.technicals.volume_poc}</strong></div>
      <div>Wyckoff Tape (20D): <strong class="${String(s.technicals.wyckoff_signal || "").startsWith("ACCUMULATION") ? "text-emerald-400" : (String(s.technicals.wyckoff_signal || "").startsWith("DISTRIBUTION") ? "text-rose-400" : "text-slate-200")}">${s.technicals.wyckoff_signal || "NEUTRAL TAPE"} ${s.technicals.wyckoff_vol_ratio ? `(${s.technicals.wyckoff_vol_ratio}x Up/Dn)` : ""}</strong></div>
      <div>Darvas 20D Box: <strong>${s.technicals.darvas_low} – ${s.technicals.darvas_high}</strong></div>
      <div>Gann 50% Swing Midpoint: <strong>${s.technicals.high_52w && s.technicals.low_52w ? ((s.technicals.high_52w + s.technicals.low_52w) / 2).toFixed(2) : "N/A"}</strong></div>
      <div>14-Methods Signal: <strong>${(() => { const t = s.technicals || {}; const v = s.valuation || {}; const bStr = String(v.buffett_score || ""); const roe = bStr.includes("ROE") ? parseFloat(bStr.replace(/[^0-9.-]/g, "")) : parseFloat(bStr); const quality = !isNaN(roe) && (bStr.includes("ROE") ? roe >= 15 : roe >= 60); const rng = t.high_52w > t.low_52w ? ((s.price - t.low_52w) / (t.high_52w - t.low_52w)) * 100 : 50; if (rng <= 25 && quality && s.safety && s.safety.passed) return "PANIC / CAPITULATION ZONE (Quality Pullback)"; if (rng <= 25 && !quality) return "WEAK EARNINGS DROP (Avoid Catching Knife)"; if (t.darvas_low && s.price <= t.darvas_low * 1.02) return "SUPPORT TEST (Tight Stop Below Low)"; if (rng >= 80) return "EXTENDED RALLY (Trail Stop)"; return rng <= 45 ? "NORMAL REACTION (Watch Exhaustion)" : "MID-RANGE SWING"; })()}</strong></div>
      <div>School Risk Guardrail: <strong>Stop ${(s.price - 2 * (s.technicals.atr14 || s.price * 0.02)).toFixed(2)} | Move to Breakeven at ${(s.price + (s.technicals.atr14 || s.price * 0.02)).toFixed(2)}</strong></div>
      <div class="pt-1 font-semibold text-sky-300">A: ${s.technicals.track_a} | B: ${s.technicals.track_b}</div>
    </div>
    ${buildOptionsStrategyCard(s)}
    ${buildGovernanceCard(s)}
    ${buildWyckoff10Card(s)}

  `;


  // Pre-fill simulator ticket for convenience
  document.getElementById("ordTicker").value = s.ticker;
  document.getElementById("ordPrice").value = s.price;
  document.getElementById("ordCurrency").value = s.currency === "CAD" ? "CAD" : "USD";

  renderChart(s);
}

function renderChart(s) {
  const ctx = document.getElementById("priceChart").getContext("2d");
  if (priceChart) priceChart.destroy();
  const labels = s.ohlcv.map(b => b.d);
  const closes = s.ohlcv.map(b => b.c);
  const pocLine = s.ohlcv.map(() => s.technicals.volume_poc);

  priceChart = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: `${s.ticker} Close`, data: closes, borderColor: "#38bdf8", borderWidth: 2, pointRadius: 0, tension: 0.15 },
        { label: `Volume POC (${s.technicals.volume_poc})`, data: pocLine, borderColor: "#fbbf24", borderWidth: 1.5, borderDash: [6, 4], pointRadius: 0 }
      ]
    },
    options: {
      responsive: true,
      plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 11 } } } },
      scales: {
        x: { ticks: { color: "#64748b", maxTicksLimit: 8 }, grid: { color: "#1e293b" } },
        y: { ticks: { color: "#94a3b8" }, grid: { color: "#1e293b" } }
      }
    }
  });
}

document.getElementById("btnRunBacktest").addEventListener("click", () => {
  if (!selectedStock) return;
  const strat = document.getElementById("btStrategy").value;
  const bars = selectedStock.ohlcv;
  let cash = 10000, shares = 0, trades = 0, wins = 0, entryPrice = 0, peak = 10000, maxDD = 0;

  for (let i = 5; i < bars.length; i++) {
    const c = bars[i].c;
    const prevHigh = Math.max(...bars.slice(i - 5, i).map(b => b.h));
    const prevLow = Math.min(...bars.slice(i - 5, i).map(b => b.l));

    if (shares === 0) {
      const enter = strat === "trackA" ? (c <= prevLow * 1.005) : (c >= prevHigh);
      if (enter) {
        shares = Math.floor(cash / c);
        entryPrice = c;
        cash -= shares * c;
        trades++;
      }
    } else {
      const exit = strat === "trackA" ? (c >= entryPrice * 1.03 || c <= entryPrice * 0.96) : (c <= prevLow);
      if (exit) {
        cash += shares * c;
        if (c > entryPrice) wins++;
        shares = 0;
      }
    }
    const equity = cash + shares * c;
    if (equity > peak) peak = equity;
    const dd = ((peak - equity) / peak) * 100;
    if (dd > maxDD) maxDD = dd;
  }
  const finalEq = cash + shares * bars[bars.length - 1].c;
  const retPct = (((finalEq - 10000) / 10000) * 100).toFixed(2);
  const winRate = trades > 0 ? Math.round((wins / trades) * 100) : 0;

  document.getElementById("btResults").innerHTML = `
    <div>Return (90D): <strong class="${retPct >= 0 ? "text-emerald-400" : "text-rose-400"}">${retPct}%</strong></div>
    <div>Closed Trades: <strong>${trades}</strong> (Win Rate: <strong>${winRate}%</strong>)</div>
    <div>Max Drawdown: <strong class="text-amber-400">${maxDD.toFixed(2)}%</strong></div>
  `;
});

function computeLiveRSI(closes, period) {
  if (!closes || closes.length <= period) return 50;
  let avgGain = 0, avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = ((avgGain * (period - 1)) + gain) / period;
    avgLoss = ((avgLoss * (period - 1)) + loss) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return +(100 - (100 / (1 + rs))).toFixed(1);
}

document.getElementById("btnLookup").addEventListener("click", async () => {
  const raw = document.getElementById("tickerInput").value.trim().toUpperCase();
  const status = document.getElementById("lookupStatus");
  if (!raw) return;
  if (liveCache[raw]) {
    selectStock(liveCache[raw]);
    status.textContent = `Loaded ${raw} from cache.`;
    return;
  }
  status.textContent = `Fetching live OHLCV & audit metrics for ${raw}...`;
  try {
    const fk = "dc63n4pr01qodsd348kgdc63n4pr01qodsd348l0";
    const base = "https://" + "finnhub" + ".io/api/v1";
    const isCaTicker = /\.(TO|V|CN)$/i.test(raw);
    const finnhubRaw = isCaTicker ? raw.replace(/\.(TO|V|CN)$/i, "").replace(/-/g, ".") : raw;
    const sym = encodeURIComponent(finnhubRaw);
    const nowSec = Math.floor(Date.now() / 1000);
    const fromSec = nowSec - (300 * 86400);

    const yhPromise = isCaTicker
      ? fetch(["https:", "", "api.allorigins.win", "raw?url="].join("/") + encodeURIComponent(["https:", "", "query1" + ".finance" + ".yahoo.com", "v8", "finance", "chart", raw].join("/") + "?range=1y&interval=1d"))
          .then(r => r.ok ? r.json() : null)
          .catch(() => null)
      : Promise.resolve(null);

    const [qRes, mRes, pRes, cRes, yhJson] = await Promise.all([
      fetch(`${base}/quote?symbol=${sym}&token=${fk}`).catch(() => null),
      fetch(`${base}/stock/metric?symbol=${sym}&metric=all&token=${fk}`).catch(() => null),
      fetch(`${base}/stock/profile2?symbol=${sym}&token=${fk}`).catch(() => null),
      fetch(`${base}/stock/candle?symbol=${sym}&resolution=D&from=${fromSec}&to=${nowSec}&token=${fk}`).catch(() => null),
      yhPromise
    ]);
    let [q, mJson, prof, cJson] = await Promise.all([
      qRes ? qRes.json().catch(() => ({})) : {},
      mRes ? mRes.json().catch(() => ({})) : {},
      pRes ? pRes.json().catch(() => ({})) : {},
      cRes ? cRes.json().catch(() => null) : null
    ]);

    const yhRes = yhJson?.chart?.result?.[0];
    if (isCaTicker && yhRes?.meta?.regularMarketPrice) {
      const m = yhRes.meta;
      const qQuote = yhRes.indicators?.quote?.[0] || {};
      const ts = yhRes.timestamp || [];
      const validBars = [];
      for (let i = 0; i < ts.length; i++) {
        const c = qQuote.close?.[i];
        if (c != null && !Number.isNaN(c)) {
          validBars.push({
            t: ts[i],
            o: qQuote.open?.[i] ?? c,
            h: qQuote.high?.[i] ?? c,
            l: qQuote.low?.[i] ?? c,
            c,
            v: qQuote.volume?.[i] ?? 0
          });
        }
      }
      const prevClose = m.chartPreviousClose || m.previousClose || (validBars.length > 1 ? validBars[validBars.length - 2].c : m.regularMarketPrice);
      q = { c: m.regularMarketPrice, pc: prevClose };
      if (!prof?.name) prof = { name: m.longName || m.shortName || raw, finnhubIndustry: "Canadian Equities", currency: "CAD" };
      if (validBars.length > 5) {
        cJson = {
          s: "ok",
          t: validBars.map(b => b.t),
          o: validBars.map(b => b.o),
          h: validBars.map(b => b.h),
          l: validBars.map(b => b.l),
          c: validBars.map(b => b.c),
          v: validBars.map(b => b.v)
        };
      }
    }


    if (!q || !q.c || q.c <= 0) throw new Error("Ticker not found");

    const m = (mJson && mJson.metric) ? mJson.metric : {};
    const last = +q.c.toFixed(2);
    const prev = +(q.pc || q.c).toFixed(2);
    const eps = m.epsTTM || m.epsAnnual || 0;
    const ey = (eps > 0 && last > 0) ? +((eps / last) * 100).toFixed(2) : null;
    const divY = +(m.dividendYieldIndicatedAnnual || 0).toFixed(2);
    const payout = +(m.payoutRatioTTM || m.payoutRatioAnnual || 0).toFixed(1);
    const cur = (prof && prof.currency) ? prof.currency : (raw.endsWith(".TO") ? "CAD" : "USD");
    const sector = (prof && prof.finnhubIndustry) ? prof.finnhubIndustry : "US Equity";

    const safetyIssues = [];
    const intCovRaw = m.interestCoverageTTM ?? m.interestCoverageAnnual ?? null;
    const intCov = typeof intCovRaw === "number" && isFinite(intCovRaw) ? +intCovRaw.toFixed(2) : null;
    const roe = typeof m.roeTTM === "number" ? m.roeTTM : (typeof m.roeRfy === "number" ? m.roeRfy : null);
    const netMargin = typeof m.netProfitMarginTTM === "number" ? m.netProfitMarginTTM : (typeof m.netProfitMarginAnnual === "number" ? m.netProfitMarginAnnual : null);
    const opMargin = typeof m.operatingMarginTTM === "number" ? m.operatingMarginTTM : (typeof m.operatingMarginAnnual === "number" ? m.operatingMarginAnnual : null);
    const debtEq = m["totalDebt/totalEquityAnnual"] ?? m["totalDebt/totalEquityQuarterly"] ?? null;
    const currRatio = m.currentRatioAnnual ?? m.currentRatioQuarterly ?? null;

    if (intCov !== null && intCov < 1.5) {
      safetyIssues.push(`Low Interest Coverage (${intCov}x EBIT)`);
    }
    if (roe !== null && roe < 0) {
      safetyIssues.push(`Negative ROE (${roe.toFixed(1)}%)`);
    }
    if (netMargin !== null && netMargin < 0) {
      safetyIssues.push(`Unprofitable Net Margin (${netMargin.toFixed(1)}%)`);
    }
      const isFinOrUtil = /bank|financ|insur|utilit|reit/i.test(sector);
      if (typeof debtEq === "number" && debtEq > 2.5 && !isFinOrUtil) {
        safetyIssues.push(`High Debt/Equity (${debtEq.toFixed(2)}x)`);
      }
      if (typeof currRatio === "number" && currRatio < 0.85 && !isFinOrUtil) {
        safetyIssues.push(`Weak Current Ratio (${currRatio.toFixed(2)})`);
      }

    if (divY > 0.1 && payout > 95) {
      safetyIssues.push(`Dividend payout stress (${payout}%)`);
    }
    const hasCoreMetrics = [intCov, roe, netMargin, debtEq, currRatio].some(v => v !== null);
    if (!hasCoreMetrics) {
      safetyIssues.push("Incomplete live audit fundamentals");
    }

    const safetyPassed = safetyIssues.length === 0;

    let bars = [];
    if (cJson && cJson.s === "ok" && Array.isArray(cJson.c) && cJson.c.length >= 15) {
      bars = cJson.c.map((closeVal, idx) => ({
        d: new Date(cJson.t[idx] * 1000).toISOString().slice(0, 10),
        o: +(cJson.o[idx] || closeVal).toFixed(2),
        h: +(cJson.h[idx] || closeVal).toFixed(2),
        l: +(cJson.l[idx] || closeVal).toFixed(2),
        c: +closeVal.toFixed(2),
        v: Number(cJson.v[idx] || 0)
      }));
    } else {
      bars = Array.from({ length: 30 }, (_, i) => {
        const val = +(prev + ((last - prev) * i) / 29).toFixed(2);
        return { d: new Date(Date.now() - (29 - i) * 86400000).toISOString().slice(0, 10), o: val, h: +(q.h || val).toFixed(2), l: +(q.l || val).toFixed(2), c: val, v: 0 };
      });
    }

    const closes = bars.map(b => b.c);
    const sma50Slice = closes.slice(-50);
    const sma200Slice = closes.slice(-200);
    const sma50 = +(sma50Slice.reduce((a, b) => a + b, 0) / sma50Slice.length).toFixed(2);
    const sma200 = +(sma200Slice.reduce((a, b) => a + b, 0) / sma200Slice.length).toFixed(2);
    const rsi2 = computeLiveRSI(closes, 2);
    const rsi14 = computeLiveRSI(closes, 14);

    const trs = [];
    for (let i = 1; i < bars.length; i++) {
      const hl = bars[i].h - bars[i].l;
      const hc = Math.abs(bars[i].h - bars[i - 1].c);
      const lc = Math.abs(bars[i].l - bars[i - 1].c);
      trs.push(Math.max(hl, hc, lc));
    }
    const atrSlice = trs.slice(-14);
    const atr14 = atrSlice.length ? +(atrSlice.reduce((a, b) => a + b, 0) / atrSlice.length).toFixed(2) : +(last * 0.02).toFixed(2);

    const h52 = +(m["52WeekHigh"] || Math.max(...bars.map(b => b.h), last)).toFixed(2);
    const l52 = +(m["52WeekLow"] || Math.min(...bars.map(b => b.l), last)).toFixed(2);
    const rangePct = (h52 > l52) ? +(((last - l52) / (h52 - l52)) * 100).toFixed(1) : 50;

    const last20 = bars.slice(-20);
    const darvasHigh = +Math.max(...last20.map(b => b.h)).toFixed(2);
    const darvasLow = +Math.min(...last20.map(b => b.l)).toFixed(2);

    let pocPrice = sma50;
    if (bars.some(b => b.v > 0) && h52 > l52) {
      const bins = 20;
      const step = (h52 - l52) / bins;
      const vols = new Array(bins).fill(0);
      bars.forEach(b => {
        const idx = Math.min(bins - 1, Math.max(0, Math.floor((b.c - l52) / step)));
        vols[idx] += b.v;
      });
      const maxIdx = vols.indexOf(Math.max(...vols));
      pocPrice = +(l52 + (maxIdx + 0.5) * step).toFixed(2);
    }

        let upVol = 0, dnVol = 0;
    last20.forEach(b => {
      if (b.c >= b.o) upVol += b.v;
      else dnVol += b.v;
    });
    const volRatio = +(upVol / Math.max(dnVol, 1)).toFixed(2);
    const lastB = bars[bars.length - 1];
    const avgVol20 = last20.reduce((acc, b) => acc + b.v, 0) / Math.max(last20.length, 1);
    const barRng = lastB.h - lastB.l;
    const closePos = barRng > 0 ? (lastB.c - lastB.l) / barRng : 0.5;
    const relVol = avgVol20 > 0 ? lastB.v / avgVol20 : 1;

    let wyckoffSignal = "NEUTRAL TAPE";
    if (relVol >= 1.5 && closePos >= 0.65 && last <= pocPrice * 1.02) wyckoffSignal = "ACCUMULATION (SPRING)";
    else if (relVol >= 1.5 && closePos <= 0.35 && last >= h52 * 0.94) wyckoffSignal = "DISTRIBUTION (UPTHRUST)";
    else if (volRatio >= 1.25 && last >= sma50) wyckoffSignal = "ACCUMULATION";
    else if (volRatio <= 0.80 && last < sma50) wyckoffSignal = "DISTRIBUTION";

    const wyckoffPassed = !wyckoffSignal.startsWith("DISTRIBUTION");
    const regime = (telemetry && telemetry.macro && telemetry.macro.regime) || "SIDEWAYS";
    const trackA = (safetyPassed && last >= sma200 * 0.97 && (rsi2 <= 15 || last <= pocPrice * 1.01)) ? "BUY PULLBACK" : "WAIT";
    const trackB = regime !== "BULL"
      ? `LOCKED (${regime} REGIME)`
      : (!wyckoffPassed ? "LOCKED (WYCKOFF DIST)" : (safetyPassed && last >= h52 * 0.97 && last >= sma50 ? "BREAKOUT BUY" : "WATCHING BOX"));


    const moodyStability = opMargin !== null
      ? `${opMargin >= 12 ? "STEADY" : "THIN / CYCLICAL"} (${opMargin.toFixed(1)}% OpM • OpRatio ${(100 - opMargin).toFixed(1)}%)`
      : (netMargin !== null ? `Net Margin ${netMargin.toFixed(1)}%` : "N/A (Live Metric)");

    const adhoc = {
      ticker: raw,
      name: (prof && prof.name) ? prof.name : raw,
      sector,
      currency: cur,
      price: last,
      chg_pct: +(((last / prev) - 1) * 100).toFixed(2),
      dividend: {
        is_payer: divY > 0.1,
        yield_pct: divY,
        annual_rate: +((last * divY) / 100).toFixed(2),
        payout_ratio: payout,
        stress: payout > 95
      },
      catalysts: { earnings_date: null, days_to_earnings: null },
      safety: {
        passed: safetyPassed,
        issues: safetyIssues,
        altman_z: null,
        interest_coverage: intCov,
        piotroski_f: "N/A",
        beneish_flag: false,
        sec_audit: { jurisdiction: cur === "CAD" ? "CA" : "US", status: "LIVE FINNHUB AUDIT", last_filing: null, flags: [] }
      },
      valuation: {
        model: `No Single Formula (52W Range: ${rangePct}%)`,
        intrinsic_value: "N/A",
        margin_of_safety_pct: "N/A",
        moody_stability: moodyStability,
        buffett_score: roe !== null ? `ROE ${roe.toFixed(1)}%` : "-",
        fisher_score: "-",
        greenblatt_score: ey !== null ? `EY ${ey}%` : "N/A"
      },
      technicals: {
        sma50,
        sma200,
        rsi2,
        rsi14,
        atr14,
        high_52w: h52,
        low_52w: l52,
        darvas_low: darvasLow,
        darvas_high: darvasHigh,
        volume_poc: pocPrice,
        wyckoff_signal: wyckoffSignal,
        wyckoff_vol_ratio: volRatio,
        track_a: trackA,
        track_b: trackB
      },
      ohlcv: bars.slice(-90),
      governance: (() => {
        const gFlags = [];
        let gPts = 0;
        const roePct = roe !== null ? +roe.toFixed(1) : null;
        if (roePct !== null) {
          if (roePct >= 12) gPts += 1;
          else if (roePct < 5) gFlags.push(`Weak capital return (ROE ${roePct}%)`);
        }
        if (typeof debtEq === "number" && debtEq <= 1.2) gPts += 1;
        else if (typeof debtEq === "number" && debtEq > 2.5) gFlags.push(`High leverage (${debtEq.toFixed(2)}x D/E)`);
        if (netMargin !== null && netMargin >= 8) gPts += 1;
        else if (netMargin !== null && netMargin < 0) gFlags.push(`Unprofitable (${netMargin.toFixed(1)}% margin)`);
        const gLabel = gPts >= 2 && gFlags.length === 0 ? "SOLID STEWARDS (LIVE)" : (gFlags.length ? "GOVERNANCE WATCH" : "PARTIAL LIVE DATA");
        return {
          score: gPts,
          max_score: 3,
          label: gLabel,
          cash_conversion: null,
          roe_pct: roePct,
          share_chg_pct: null,
          sbc_fcf_pct: null,
          insider_own_pct: null,
          net_insider_buys: null,
          overall_risk: null,
          flags: gFlags
        };
      })()

    };

    liveCache[raw] = adhoc;
    const savedAdhoc = JSON.parse(localStorage.getItem("telemetry_adhoc_cache_v1") || "{}");
    savedAdhoc[raw] = adhoc;
    localStorage.setItem("telemetry_adhoc_cache_v1", JSON.stringify(savedAdhoc));
    pushRollingWatchedTicker(raw);

    renderWatchlist();
    selectStock(adhoc);
    status.textContent = `Loaded live chart & audit checks for ${raw}.`;
  } catch (e) {
    status.textContent = `Could not fetch ${raw}. Check ticker symbol (use .TO for TSX).`;
  }
});




function renderSimulator() {
  document.getElementById("acctMode").value = simState.mode;
  document.getElementById("dripToggle").checked = simState.drip;

  let mktValCAD = 0, mktValUSD = 0;
  simState.positions.forEach(p => {
    const live = liveCache[p.ticker]?.price ?? p.avgCost;
    const mult = (p.side === "BUY_CALL" || p.side === "BUY_PUT") ? 100 : 1;
    const val = p.side === "SHORT_STOCK" ? (p.avgCost - live) * p.qty : live * p.qty * mult;
    if (p.currency === "CAD") mktValCAD += val;
    else mktValUSD += val;
  });

  document.getElementById("simBalances").innerHTML = `
    <div class="bg-slate-950 border border-slate-800 rounded-lg p-3">
      <div class="text-slate-400">Cash (CAD)</div>
      <div class="text-base font-bold text-white">$${simState.cashCAD.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
    </div>
    <div class="bg-slate-950 border border-slate-800 rounded-lg p-3">
      <div class="text-slate-400">Cash (USD)</div>
      <div class="text-base font-bold text-white">$${simState.cashUSD.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
    </div>
    <div class="bg-slate-950 border border-slate-800 rounded-lg p-3">
      <div class="text-slate-400">Positions Value (CAD)</div>
      <div class="text-base font-bold text-emerald-400">$${mktValCAD.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
    </div>
    <div class="bg-slate-950 border border-slate-800 rounded-lg p-3">
      <div class="text-slate-400">Positions Value (USD)</div>
      <div class="text-base font-bold text-sky-400">$${mktValUSD.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
    </div>
  `;

  const tbody = document.getElementById("positionsBody");
  if (simState.positions.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-3 text-slate-500 text-center">No open positions yet. Select a stock above or enter a trade.</td></tr>`;
    return;
  }

  tbody.innerHTML = simState.positions.map((p, idx) => {
    const live = liveCache[p.ticker]?.price ?? p.avgCost;
    const mult = (p.side === "BUY_CALL" || p.side === "BUY_PUT") ? 100 : 1;
    const pnl = p.side === "SHORT_STOCK"
      ? (p.avgCost - live) * p.qty
      : (live - p.avgCost) * p.qty * mult;
    const pnlColor = pnl >= 0 ? "text-emerald-400" : "text-rose-400";
    return `
      <tr>
        <td class="py-2 font-bold text-white">${p.ticker} <span class="text-[10px] text-slate-400">(${p.currency})</span></td>
        <td class="py-2">${p.side.replace("_", " ")}</td>
        <td class="py-2">${p.qty}</td>
        <td class="py-2">${p.avgCost.toFixed(2)}</td>
        <td class="py-2">${live.toFixed(2)}</td>
        <td class="py-2 font-bold ${pnlColor}">${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)}</td>
        <td class="py-2 space-x-1">
          ${p.side === "BUY_STOCK" ? `<button onclick="payDiv(${idx})" class="bg-emerald-900/60 hover:bg-emerald-800 text-emerald-200 px-2 py-0.5 rounded text-[10px]">+Div</button>` : ""}
          ${p.side === "BUY_STOCK" ? `<button onclick="splitStock(${idx})" class="bg-sky-900/60 hover:bg-sky-800 text-sky-200 px-2 py-0.5 rounded text-[10px]">2:1 Split</button>` : ""}
          <button onclick="closePos(${idx})" class="bg-slate-800 hover:bg-slate-700 text-white px-2 py-0.5 rounded text-[10px]">Close</button>
        </td>
      </tr>
    `;
  }).join("");
}

document.getElementById("btnPlaceOrder").addEventListener("click", () => {
  const ticker = document.getElementById("ordTicker").value.trim().toUpperCase();
  const type = document.getElementById("ordType").value;
  const qty = parseFloat(document.getElementById("ordQty").value);
  const price = parseFloat(document.getElementById("ordPrice").value);
  const currency = document.getElementById("ordCurrency").value;
  const msg = document.getElementById("ordMsg");

  if (!ticker || isNaN(qty) || qty <= 0 || isNaN(price) || price <= 0) {
    msg.textContent = "Enter a valid ticker, quantity, and price.";
    return;
  }
  if (simState.mode === "TFSA" && (type === "SHORT_STOCK" || type === "BUY_CALL" || type === "BUY_PUT")) {
    msg.textContent = "TFSA Rule Block: Short selling & speculative options are restricted in TFSA mode. Switch to Margin Mode.";
    return;
  }

  const mult = (type === "BUY_CALL" || type === "BUY_PUT") ? 100 : 1;
  const total = qty * price * mult;
  const cashKey = currency === "CAD" ? "cashCAD" : "cashUSD";

  if (type === "SELL_STOCK") {
    const pos = simState.positions.find(p => p.ticker === ticker && p.side === "BUY_STOCK" && p.currency === currency);
    if (!pos || pos.qty < qty) {
      msg.textContent = `Not enough ${ticker} shares in ${currency} account to sell.`;
      return;
    }
    pos.qty -= qty;
    simState[cashKey] += total;
    if (pos.qty === 0) simState.positions = simState.positions.filter(p => p !== pos);
    msg.textContent = `Sold ${qty} ${ticker} @ ${price} ${currency}.`;
  } else {
    if (simState[cashKey] < total) {
      msg.textContent = `Insufficient ${currency} cash ($${simState[cashKey].toFixed(2)} available).`;
      return;
    }
    simState[cashKey] -= total;
    const existing = simState.positions.find(p => p.ticker === ticker && p.side === type && p.currency === currency);
    if (existing) {
      existing.avgCost = ((existing.avgCost * existing.qty) + (price * qty)) / (existing.qty + qty);
      existing.qty += qty;
    } else {
      simState.positions.push({ ticker, side: type, qty, avgCost: price, currency });
    }
    msg.textContent = `Executed ${type.replace("_", " ")} ${qty} ${ticker} @ ${price} ${currency}.`;
  }
  saveSim();
});

function closePos(idx) {
  const p = simState.positions[idx];
  const live = liveCache[p.ticker]?.price ?? p.avgCost;
  const mult = (p.side === "BUY_CALL" || p.side === "BUY_PUT") ? 100 : 1;
  const cashKey = p.currency === "CAD" ? "cashCAD" : "cashUSD";

  if (p.side === "SHORT_STOCK") {
    simState[cashKey] += (p.avgCost * p.qty) + ((p.avgCost - live) * p.qty);
  } else {
    simState[cashKey] += live * p.qty * mult;
  }
  simState.positions.splice(idx, 1);
  saveSim();
}

function payDiv(idx) {
  const p = simState.positions[idx];
  const live = liveCache[p.ticker]?.price ?? p.avgCost;
  const annual = liveCache[p.ticker]?.dividend?.annual_rate || (live * 0.04);
  const qtrDiv = (annual / 4) * p.qty;
  if (simState.drip) {
    const newShares = qtrDiv / live;
    p.qty = +(p.qty + newShares).toFixed(4);
    document.getElementById("ordMsg").textContent = `DRIP: Reinvested $${qtrDiv.toFixed(2)} into +${newShares.toFixed(4)} shares of ${p.ticker}.`;
  } else {
    const cashKey = p.currency === "CAD" ? "cashCAD" : "cashUSD";
    simState[cashKey] += qtrDiv;
    document.getElementById("ordMsg").textContent = `Dividend Cash: Credited +$${qtrDiv.toFixed(2)} ${p.currency} from ${p.ticker}.`;
  }
  saveSim();
}

function splitStock(idx) {
  const p = simState.positions[idx];
  p.qty = +(p.qty * 2).toFixed(4);
  p.avgCost = +(p.avgCost / 2).toFixed(4);
  document.getElementById("ordMsg").textContent = `2:1 Stock Split applied to ${p.ticker}.`;
  saveSim();
}

document.getElementById("acctMode").addEventListener("change", e => { simState.mode = e.target.value; saveSim(); });
document.getElementById("dripToggle").addEventListener("change", e => { simState.drip = e.target.checked; saveSim(); });
document.getElementById("divOnlyToggle").addEventListener("change", renderWatchlist);

document.getElementById("btnResetSim").addEventListener("click", () => {
  simState = structuredClone(DEFAULT_SIM);
  saveSim();
});

document.getElementById("btnExportSim").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(simState, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `sandbox_backup_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
});

document.getElementById("importSimFile").addEventListener("change", e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      simState = JSON.parse(ev.target.result);
      saveSim();
      document.getElementById("ordMsg").textContent = "Portfolio backup restored!";
    } catch {
      document.getElementById("ordMsg").textContent = "Invalid JSON backup file.";
    }
  };
  reader.readAsText(file);
});

document.getElementById("btnEnablePush").addEventListener("click", () => {
  if (window.OneSignalDeferred) {
    window.OneSignalDeferred.push(async function(OneSignal) {
      await OneSignal.Notifications.requestPermission();
      await OneSignal.User.PushSubscription.optIn();
      syncOneSignalTrackedTags();
      alert("Push Status: " + OneSignal.User.PushSubscription.optedIn + "\nAlerting on: " + trackedTickers.join(", "));
    });
  }
});


init();









