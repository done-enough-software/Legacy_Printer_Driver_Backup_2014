function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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
const DEFAULT_COLLAPSE = {
  tracked: true,
  watchlist: true,
  livermore_radar: true,
  sim_livermore: true,
  sim_livermore_short: true,
  sim_minervini: true,
  sim_chanos: true,
  sim_connors: true,
  sim_cramer: true,
  sim_raschke: true,
  sim_tudor: true,
  sim_greenblatt: true,
  sim_weinstein: true
};

// Market Regime Synergy Engine: auto-enables/disables strategies for Live Universe Scan & Trading Journal
const STRATEGY_REGIME_MAP = {
  sim_livermore: { label: "Livermore Long", fit: ["BULL"] },
  sim_livermore_short: { label: "Livermore Short", fit: ["BEAR"] },
  sim_minervini: { label: "Minervini SEPA", fit: ["BULL"] },
  sim_chanos: { label: "Chanos Short", fit: ["BEAR"] },
  sim_connors: { label: "Connors RSI-2", fit: ["SIDEWAYS", "BULL"] },
  sim_cramer: { label: "Inverse Cramer", fit: ["SIDEWAYS", "BEAR"] },
  sim_raschke: { label: "Raschke Holy Grail", fit: ["BULL", "SIDEWAYS"] },
  sim_tudor: { label: "Paul Tudor Jones 200-SMA", fit: ["BULL", "BEAR"] },
  sim_greenblatt: { label: "Greenblatt Magic Formula", fit: ["SIDEWAYS", "BULL"] },
  sim_weinstein: { label: "Weinstein Stage 2", fit: ["BULL"] }
};

let strategyRegimeOverrides = JSON.parse(localStorage.getItem("telemetry_regime_overrides_v1") || "{}");

function getMacroRegimes() {
  const m = telemetry?.macro || {};
    const parseReg = (obj, fallback = "SIDEWAYS") => {
    const lbl = String(obj?.market_regime?.regime || obj?.regime || obj?.tsx_regime || obj?.label || "").toUpperCase();
    if (lbl.includes("BEAR") || lbl.includes("STRESS")) return "BEAR";
    if (lbl.includes("BULL") || lbl.includes("EXPANSION")) return "BULL";
    if (lbl.includes("SIDEWAYS") || lbl.includes("CHOP") || lbl.includes("NEUTRAL")) return "SIDEWAYS";
    const sc = Number(obj?.market_regime?.score ?? obj?.regime_score ?? obj?.score ?? 50);
    if (sc <= 35) return "BEAR";
    if (sc >= 65) return "BULL";
    return fallback;
  };

  const us = window._latestUsRegime || parseReg(m, "SIDEWAYS");
  const caObj = m?.ca_macro || telemetry?.ca_macro || m?.canada || {};
  const ca = window._latestCaRegime || parseReg(caObj, "SIDEWAYS");
  return { us, ca };
}

function getCurrentMacroRegime() {
  return getMacroRegimes().us;
}

function isStrategyRegimeEnabled(simKey, marketOrTicker = null) {
  if (typeof strategyRegimeOverrides[simKey] === "boolean") return strategyRegimeOverrides[simKey];
  const cfg = STRATEGY_REGIME_MAP[simKey];
  if (!cfg) return true;
  const { us, ca } = getMacroRegimes();

  if (marketOrTicker) {
    const target = String(marketOrTicker).toUpperCase();
    const isCa = target === "CA" || target.endsWith(".TO") || target.endsWith(".V");
    return cfg.fit.includes(isCa ? ca : us);
  }
  return cfg.fit.includes(us) || cfg.fit.includes(ca);
}

function getStrategySplitStatus(simKey) {
  const cfg = STRATEGY_REGIME_MAP[simKey] || { fit: ["BULL"] };
  if (typeof strategyRegimeOverrides[simKey] === "boolean") {
    const on = strategyRegimeOverrides[simKey];
    return { active: on, usOn: on, caOn: on, badge: on ? "ENABLED (MANUAL)" : "DISABLED (MANUAL)", split: false };
  }
  const { us, ca } = getMacroRegimes();
  const usOn = cfg.fit.includes(us);
  const caOn = cfg.fit.includes(ca);

  if (usOn && caOn) return { active: true, usOn: true, caOn: true, badge: "ENABLED", split: false };
  if (caOn && !usOn) return { active: true, usOn: false, caOn: true, badge: "ENABLED (🇨🇦 TSX ONLY)", split: true };
  if (usOn && !caOn) return { active: true, usOn: true, caOn: false, badge: "ENABLED (🇺🇸 U.S. ONLY)", split: true };
  return { active: false, usOn: false, caOn: false, badge: "DISABLED", split: false };
}

window._toggleStrategyRegime = function(simKey, rerenderFnName) {
  strategyRegimeOverrides[simKey] = !isStrategyRegimeEnabled(simKey);
  localStorage.setItem("telemetry_regime_overrides_v1", JSON.stringify(strategyRegimeOverrides));
  if (rerenderFnName && typeof window[rerenderFnName] === "function") window[rerenderFnName]();
  if (typeof renderUniverseGrid === "function") renderUniverseGrid();
  if (typeof renderJournal === "function") renderJournal();
};

function getRegimeMatchedBadgesForTicker(ticker) {
  const tk = String(ticker || "").toUpperCase();
  const bots = [
    ["sim_livermore", "livermore_sim", "Livermore"],
    ["sim_livermore_short", "livermore_short_sim", "Livermore Short"],
    ["sim_minervini", "minervini_sim", "Minervini"],
    ["sim_chanos", "chanos_sim", "Chanos"],
    ["sim_connors", "connors_sim", "Connors"],
    ["sim_cramer", "cramer_sim", "Inv. Cramer"],
    ["sim_raschke", "raschke_sim", "Raschke"],
    ["sim_tudor", "tudor_sim", "Tudor 200-SMA"],
    ["sim_greenblatt", "greenblatt_sim", "Greenblatt"],
    ["sim_weinstein", "weinstein_sim", "Weinstein"]
  ];
  const hits = [];
  const data = (typeof telemetry !== "undefined" ? telemetry : {});
  for (const [sKey, dKey, label] of bots) {
    if (!isStrategyRegimeEnabled(sKey, tk)) continue;
    const open = data[dKey]?.open_positions || [];
    if (open.some(p => String(p.ticker || "").toUpperCase() === tk)) {
      hits.push(label);
    }
  }
  return hits;
}

let panelCollapsed = { ...DEFAULT_COLLAPSE, ...JSON.parse(localStorage.getItem("telemetry_collapse_v1") || "{}") };

function togglePanelSection(key, rerenderFn) {
  panelCollapsed[key] = !panelCollapsed[key];
  localStorage.setItem("telemetry_collapse_v1", JSON.stringify(panelCollapsed));
  if (typeof rerenderFn === "function") rerenderFn();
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
    if (status) status.textContent = `${clean} is already in your 6 Tracked Holdings.`;
    return;
  }
  if (trackedTickers.length >= 6) {
    if (status) status.textContent = "All 6 alert slots are full. Click × on a tracked card first to swap it.";
    return;
  }
  if (!liveCache[clean]) {
    document.getElementById("tickerInput").value = clean;
    await document.getElementById("btnLookup").click();
  }
  if (liveCache[clean]) {
    trackedTickers.push(clean);
    saveTracked();
    if (status) status.textContent = `Added ${clean} to Tracked Holdings (${trackedTickers.length}/6) & synced phone alerts.`;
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
    
    Object.values(telemetry.all_stocks || {}).forEach(s => { if (s && s.ticker) liveCache[s.ticker] = s; });

        const savedAdhoc = JSON.parse(localStorage.getItem("telemetry_adhoc_cache_v20") || "{}");
    Object.entries(savedAdhoc).forEach(([k, v]) => {
      const isCa = /\.(TO|V|CN)$/i.test(k);
      const hasNewAudit = Array.isArray(v?.valuation?.oneil_checks) && v.valuation.oneil_checks.length > 0 && Array.isArray(v?.valuation?.munger_checks) && v.valuation.munger_checks.length > 0;
      if (!liveCache[k] && v && hasNewAudit && v.currency === (isCa ? "CAD" : "USD")) {
        liveCache[k] = v;
      }
    });


    renderMacro();
    renderWatchlist();
    syncOneSignalTrackedTags();
    const hashTk = window.location.hash.replace("#", "").trim().toUpperCase();
    const firstStock = (hashTk && liveCache[hashTk]) || (telemetry.tracked_watchlist && telemetry.tracked_watchlist.at(0)) || (telemetry.watchlist && telemetry.watchlist.at(0));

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
    const lu = document.getElementById("lastUpdated");
    if (lu) lu.textContent = "Sync/Render error: " + (err?.message || err);
    const banner = document.getElementById("topSectorBanner");
    if (banner) banner.textContent = "💰 Institutional Money Flow Trend: Run update.py to generate data.json";
  }


  renderSimulator();
}

window.toggleMacroFlip = function(cardIdx) {
  const inner = document.getElementById(`macroCardInner-${cardIdx}`);
  if (inner) {
    const isFlipped = inner.dataset.flipped === "1";
    inner.dataset.flipped = isFlipped ? "0" : "1";
    inner.style.transform = isFlipped ? "rotateY(0deg)" : "rotateY(180deg)";
  }
};

let macroMarketMode = localStorage.getItem("telemetry_macro_market_v1") || "US";

window.setMacroMarket = function(mode) {
  macroMarketMode = mode === "CA" ? "CA" : "US";
  localStorage.setItem("telemetry_macro_market_v1", macroMarketMode);
  renderMacro();
};

function renderMacro() {
  const m = telemetry.macro;
  const isCA = macroMarketMode === "CA";
  const ca = m.canada || {};
  const fg = isCA ? (ca.fear_greed || m.fear_greed || {}) : (m.fear_greed || {});
  const b = m.bonds_credit || {};

  const activeRegime = isCA ? (ca.regime || (Number(m.tsx) >= Number(m.tsx_200sma) ? "BULL" : "SIDEWAYS")) : m.regime;
  const activeRegimeNote = isCA ? (ca.regime_note || "TSX Composite trend & sector leadership vs. 200-day moving average.") : m.regime_note;

  const regimeColor = activeRegime === "BULL" ? "text-emerald-400 border-emerald-700/60"
    : activeRegime === "BEAR" ? "text-rose-400 border-rose-700/60"
    : "text-amber-400 border-amber-700/60";

  const dow = m.dow_theory || {};
  const activeCoreStatus = isCA ? (ca.core_status || "TRANSITION") : (dow.status || "N/A");
  const dowBadgeColor = activeCoreStatus === "CONFIRMED BULL" ? "text-emerald-400"
    : activeCoreStatus === "CONFIRMED BEAR" ? "text-rose-400"
    : "text-amber-400";


  const macroEl = document.getElementById("macroBar");
  if (macroEl) {
    let hgWrap = document.getElementById("holyGrailTopBanner");
    if (!hgWrap) {
      hgWrap = document.createElement("div");
      hgWrap.id = "holyGrailTopBanner";
      macroEl.parentNode.insertBefore(hgWrap, macroEl);
    }
    const mergedMap = { ...(telemetry?.all_stocks || {}), ...(liveCache || {}) };
    const hgList = Object.values(mergedMap).filter(s => {
      const v = s?.valuation || {};
      return v.would_buffett_buy && v.would_munger_buy && v.would_oneil_buy;
    });
    if (hgList.length > 0) {
      const pills = hgList.map(s => `
        <button type="button" onclick="selectStockByTicker('${s.ticker}')" class="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 font-extrabold text-xs transition cursor-pointer shadow">
          🏆 ${s.ticker} (${Number(s.price).toFixed(2)} ${s.currency} • MoS ${s.valuation.margin_of_safety_pct}%)
        </button>
      `).join("");
      hgWrap.className = "mb-3 rounded-xl border-2 border-amber-400/80 bg-gradient-to-r from-amber-950/80 via-yellow-950/60 to-amber-950/80 p-3.5 shadow-lg";
      hgWrap.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2"><div><div class="text-xs font-extrabold uppercase tracking-wider text-amber-300">🏆 HOLY GRAIL SIGNAL ACTIVE • BUFFETT + MUNGER + O'NEIL ALL YES</div><div class="text-[11px] text-amber-100/90 mt-0.5">Rare early-cycle overlap: wide-moat compounder at a value discount breaking out with institutional momentum. Click to inspect:</div></div><div class="flex flex-wrap items-center gap-2">${pills}</div></div>`;
    } else {
      hgWrap.className = "mb-3 rounded-xl border border-amber-500/30 bg-slate-900/90 px-3.5 py-2.5";
      hgWrap.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2 text-xs"><div class="flex items-center gap-2"><span class="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-amber-300 font-bold text-[10px]">🏆 HOLY GRAIL RADAR</span><span class="text-slate-300 font-medium">0 Active Signals Right Now</span><span class="text-slate-400 hidden sm:inline">• Armed for rare overlap where <strong>Buffett + Munger + O'Neil</strong> all trigger <strong>YES</strong></span></div><span class="text-[11px] text-amber-300/90 font-semibold">Phone Push Alert Armed 🔔</span></div>`;
    }

      let hcWrap = document.getElementById("highestConvictionBanner");
  if (!hcWrap) {
    hcWrap = document.createElement("div");
    hcWrap.id = "highestConvictionBanner";
    hgWrap.insertAdjacentElement("afterend", hcWrap);
  }
    const hcSeen = new Set();
    const hcSource = Object.values(mergedMap);
    const hcList = hcSource.filter(s => {
    if (!s || !s.ticker || hcSeen.has(s.ticker)) return false;
    hcSeen.add(s.ticker);

    const saf = s.safety || {};
    const v = s.valuation || {};
    const t = s.technicals || {};
    const eo = s.empirical_odds || {};
    const cat = s.catalysts || {};
    const mCap = Number(s.market_cap || 0);
    const instPct = Number(s.inst_own_pct ?? 100);
    const isBlindSpot = saf.passed && mCap >= 300e6 && mCap <= 10e9 && instPct <= 35;
    const isCanSlim = Boolean(v.would_oneil_buy);
    const isTopOdds = saf.passed && !cat.dilution_risk && Number(s.price) >= Number(t.sma200 || 0) && Number(eo.n_analogues || 0) >= 8 && Number(eo.down_pct ?? 100) <= 25 && Number(eo.up_pct || 0) >= 35;
    const hasCat = Boolean(cat.gov_contract || cat.index_inclusion || cat.buyback_window_open);
    return isBlindSpot && (isCanSlim || isTopOdds || hasCat);
  });
  if (hcList.length > 0) {
    const hcPills = hcList.map(s => `
      <button type="button" onclick="selectStockByTicker('${s.ticker}')" style="background-color:#06b6d4;color:#0f172a" class="px-2.5 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs transition cursor-pointer shadow">
        ⭐ ${s.ticker} ($${Number(s.price).toFixed(2)} ${s.currency} • Inst ${Number(s.inst_own_pct ?? 0).toFixed(1)}%)
      </button>
    `).join("");
    hcWrap.className = "mb-3 rounded-xl border-2 border-cyan-400/80 bg-gradient-to-r from-cyan-950/80 via-sky-950/60 to-cyan-950/80 p-3.5 shadow-lg";
    hcWrap.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2"><div><div class="text-xs font-extrabold uppercase tracking-wider text-cyan-300">⭐ HIGHEST CONVICTION RADAR • BLIND SPOT + CATALYST / ODDS OVERLAP</div><div class="text-[11px] text-slate-300 mt-0.5">Under-owned mid-caps (&le;35% inst) breaking out with CAN SLIM, Top 20D Odds, or structural catalysts.</div></div><div class="flex flex-wrap gap-1.5">${hcPills}</div></div>`;
  } else {
    hcWrap.className = "mb-3 rounded-xl border border-cyan-500/30 bg-slate-900/90 px-3.5 py-2.5";
    hcWrap.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2 text-xs"><div class="flex items-center gap-2"><span style="background-color:rgba(6,182,212,0.15);color:#67e8f9" class="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 font-extrabold tracking-wide">⭐ HIGHEST CONVICTION RADAR</span><span class="text-slate-400">0 Active Overlap Signals Right Now</span></div><span class="text-[11px] text-slate-500 font-semibold">Blind Spot + Odds / CAN SLIM / Catalyst</span></div>`;
  }

    
    const brPct = isCA ? Number(ca.breadth_20d_pct ?? 0) : (m.breadth?.rsp_spy_20d_pct != null ? Number(m.breadth.rsp_spy_20d_pct) : 0);
    const fgScore = Math.max(0, Math.min(100, Number(fg.score ?? 50)));
    const spxDiff = isCA
      ? ((Number(m.tsx) > 0 && Number(m.tsx_200sma) > 0) ? (((Number(m.tsx) / Number(m.tsx_200sma)) - 1) * 100) : 0)
      : ((Number(m.spx) > 0 && Number(m.spx_200sma) > 0) ? (((Number(m.spx) / Number(m.spx_200sma)) - 1) * 100) : 0);
    const crPct = isCA ? Number(ca.xbb_20d_pct ?? 0) : (Number.isFinite(Number(b.hyg_ief_20d_pct)) ? Number(b.hyg_ief_20d_pct) : 0);
    const cgPct = b.copper_gold_20d_pct != null ? Number(b.copper_gold_20d_pct) : 0;

    let bullPts = 15, chopPts = 30, bearPts = 15;
    if (activeRegime === "BULL") bullPts += 28; else if (activeRegime === "BEAR") bearPts += 26; else chopPts += 24;
    if (activeCoreStatus === "CONFIRMED BULL") bullPts += 16; else if (activeCoreStatus === "CONFIRMED BEAR") bearPts += 16; else chopPts += 12;

    if (brPct >= 0.75) bullPts += 12; else if (brPct <= -0.75) { bearPts += 10; chopPts += 6; } else chopPts += 10;
    if (crPct >= 0.25 && m.vix_term?.state !== "BACKWARDATION") { chopPts += 14; bullPts += 6; } else if (crPct < -0.5 || m.vix_term?.state === "BACKWARDATION") bearPts += 18; else chopPts += 10;
    if (cgPct <= -1.0) { bearPts += 8; chopPts += 6; } else if (cgPct >= 1.0) bullPts += 8;
    if (spxDiff < 0 && fgScore >= 58) { bearPts += 10; chopPts += 6; } else if (fgScore <= 25) { bullPts += 10; chopPts += 8; }

    const tot = bullPts + chopPts + bearPts;
    const bullOdds = Math.round((bullPts / tot) * 100);
    const bearOdds = Math.round((bearPts / tot) * 100);
    const chopOdds = Math.max(0, 100 - bullOdds - bearOdds);

    let topOutcome = "Choppy / Sideways Grind", topBadge = "bg-amber-500/15 border-amber-400/40 text-amber-300", topSummary = "Stocks & industrial breadth are weak, but healthy corporate bonds & calm VIX make a slow grind more likely than a crash.";
    if (bullOdds > chopOdds && bullOdds > bearOdds) { topOutcome = "Bullish Uptrend & Breakouts"; topBadge = "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"; topSummary = "Trend, breadth, and credit all align upward—breakouts carry strong follow-through odds."; }
    else if (bearOdds > chopOdds && bearOdds > bullOdds) { topOutcome = "Continued Downside / Correction"; topBadge = "bg-rose-500/15 border-rose-400/40 text-rose-300"; topSummary = "Trend, breadth, and macro demand point lower—protect capital, avoid breakouts, and wait for trend reclaim or fear washout."; }

    let oddsWrap = document.getElementById("macroOddsBanner");
    if (!oddsWrap) { oddsWrap = document.createElement("div"); oddsWrap.id = "macroOddsBanner"; macroEl.parentNode.insertBefore(oddsWrap, macroEl); }
    oddsWrap.className = "mb-3 rounded-xl border border-slate-800 bg-slate-900/95 px-3.5 py-2.5";
    const cashTarget = activeRegime === "BEAR" ? "80–100% Cash / T-Bills" : activeRegime === "BULL" ? "0–20% Cash (80–100% Invested)" : "40–60% Cash Reserve";
    oddsWrap.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2 text-xs"><div class="flex flex-wrap items-center gap-2"><span class="px-2 py-0.5 rounded border font-bold text-[10px] uppercase tracking-wider ${topBadge}">🎯 MOST LIKELY OUTLOOK: ${topOutcome}</span><span class="px-2 py-0.5 rounded border border-slate-700 bg-slate-950 font-bold text-[10px] text-cyan-300">🛡️ Retail Cash Edge: ${cashTarget}</span><span class="text-slate-300">${topSummary}</span></div><div class="flex items-center gap-3 text-[11px] font-bold shrink-0"><span class="text-emerald-400">Rally: ${bullOdds}%</span><span class="text-amber-300">Chop/Grind: ${chopOdds}%</span><span class="text-rose-400">Downside: ${bearOdds}%</span></div></div><div class="mt-2 h-1.5 w-full rounded-full overflow-hidden flex bg-slate-800"><div style="width:${bullOdds}%" class="bg-emerald-500"></div><div style="width:${chopOdds}%" class="bg-amber-400"></div><div style="width:${bearOdds}%" class="bg-rose-500"></div></div>`;

  
      let toggleWrap = document.getElementById("macroMarketToggleWrap");
    if (!toggleWrap) {
      toggleWrap = document.createElement("div");
      toggleWrap.id = "macroMarketToggleWrap";
      macroEl.parentNode.insertBefore(toggleWrap, macroEl);
    }
    toggleWrap.className = "mb-2.5 flex flex-wrap items-center justify-between gap-2";
    const usFlagSvg = `<svg viewBox="0 0 60 34" style="width:100%;height:100%;display:block;" preserveAspectRatio="none"><rect width="60" height="34" fill="#b22234"/><path d="M0,4 H60 M0,9.2 H60 M0,14.4 H60 M0,19.6 H60 M0,24.8 H60 M0,30 H60" stroke="#fff" stroke-width="2.6"/><rect width="26" height="18.3" fill="#3c3b6e"/></svg>`;
    const caFlagSvg = `<svg viewBox="0 0 60 34" style="width:100%;height:100%;display:block;" preserveAspectRatio="none"><rect width="60" height="34" fill="#fff"/><rect width="15" height="34" fill="#d80621"/><rect x="45" width="15" height="34" fill="#d80621"/><polygon points="30,6 32,12 37,11 34,16 38,18 31,19 31,26 29,26 29,19 22,18 26,16 23,11 28,12" fill="#d80621"/></svg>`;
    toggleWrap.innerHTML = `
      <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">
        Macro Telemetry View: <span class="text-white">${isCA ? "Canadian Market (S&amp;P/TSX &amp; BoC)" : "U.S. Market (S&amp;P 500 &amp; Fed)"}</span>
      </div>
      <label style="position:relative; display:inline-block; width:60px; height:34px; cursor:pointer; user-select:none;" title="Switch between U.S. and Canadian Market Data">
        <input type="checkbox" ${isCA ? "checked" : ""} onchange="setMacroMarket(this.checked ? 'CA' : 'US')" style="opacity:0; width:0; height:0; position:absolute;">
        <span style="position:absolute; inset:0; overflow:hidden; border:1px solid #334155;">${isCA ? caFlagSvg : usFlagSvg}</span>
        <span style="position:absolute; left:4px; bottom:4px; width:26px; height:26px; background:#fff; transition:transform 0.3s ease; transform:${isCA ? "translateX(26px)" : "translateX(0)"}; box-shadow:0 1px 3px rgba(0,0,0,0.45);"></span>
      </label>
    `;

  }
  const br = m.breadth || {};
  const brPct = br.rsp_spy_20d_pct != null ? Number(br.rsp_spy_20d_pct) : 0;
  const brColor = br.status === "BROADENING" ? "text-emerald-400" : br.status === "NARROWING" ? "text-rose-400" : "text-slate-300";
  const brTech = br.rsp_spy_20d_pct != null ? `<div class="text-[11px] mt-0.5"><span class="${brColor} font-semibold">RSP/SPY 20d: ${brPct >= 0 ? "+" : ""}${brPct.toFixed(2)}% (${br.status})</span></div>` : "";
  const fgScore = Math.max(0, Math.min(100, Number(fg.score ?? 50)));
  const fgColor = fgScore >= 75 ? "text-rose-400" : fgScore >= 56 ? "text-amber-300" : fgScore <= 25 ? "text-emerald-400" : fgScore <= 45 ? "text-sky-300" : "text-slate-300";
  const gaugeDeg = -90 + (fgScore * 1.8);
  const spxDiff = (Number(m.spx) > 0 && Number(m.spx_200sma) > 0) ? (((Number(m.spx) / Number(m.spx_200sma)) - 1) * 100) : 0;
  const spxDiffHtml = (Number(m.spx) > 0 && Number(m.spx_200sma) > 0) ? `<span class="${spxDiff >= 0 ? "text-emerald-400" : "text-rose-400"} font-semibold">(${spxDiff >= 0 ? "+" : ""}${spxDiff.toFixed(2)}% vs 200SMA)</span>` : `(200SMA: ${m.spx_200sma})`;
  const vt = m.vix_term || {};
  const vtHtml = vt.ratio != null ? `• Term: <strong class="${vt.state === "BACKWARDATION" ? "text-rose-400" : "text-emerald-400"}">${vt.ratio} (${vt.state === "BACKWARDATION" ? "Backwardation" : "Contango"})</strong>` : "";
  const crPct = Number.isFinite(Number(b.hyg_ief_20d_pct)) ? Number(b.hyg_ief_20d_pct) : 0;
  const crBadge = Number.isFinite(Number(b.hyg_ief_20d_pct)) ? `<span class="${crPct >= 0 ? "text-emerald-400" : "text-rose-400"} font-semibold">${crPct >= 0 ? "▲ +" : "▼ "}${crPct.toFixed(2)}% • ${crPct >= 0 ? "Risk-On" : "Defensive"}</span>` : `<span class="text-slate-400">N/A</span>`;
  const curveVal = Number(b.curve_10y_3m);
  const curveTag = Number.isFinite(curveVal) ? `${curveVal >= 0 ? "+" : ""}${curveVal.toFixed(2)} (${curveVal >= 0 ? "Normal" : "Inverted"})` : "N/A";
  const cgPct = b.copper_gold_20d_pct != null ? Number(b.copper_gold_20d_pct) : 0;
  const cgHtml = b.copper_gold_20d_pct != null ? `Copper/Gold 20d: <strong class="${cgPct >= 0 ? "text-emerald-400" : "text-rose-400"}">${cgPct >= 0 ? "+" : ""}${cgPct.toFixed(2)}%</strong> • ` : "";
  const fxChgHtml = ca.usdcad_chg_pct != null ? ` <span class="${Number(ca.usdcad_chg_pct) >= 0 ? "text-amber-300" : "text-emerald-400"}">(${Number(ca.usdcad_chg_pct) >= 0 ? "+" : ""}${Number(ca.usdcad_chg_pct).toFixed(2)}%)</span>` : "";
  const tsxChgHtml = m.tsx_chg_pct != null ? ` <span class="${Number(m.tsx_chg_pct) >= 0 ? "text-emerald-400" : "text-rose-400"}">(${Number(m.tsx_chg_pct) >= 0 ? "+" : ""}${Number(m.tsx_chg_pct).toFixed(2)}%)</span>` : "";
  const tsxDiff = (Number(m.tsx) > 0 && Number(m.tsx_200sma) > 0) ? (((Number(m.tsx) / Number(m.tsx_200sma)) - 1) * 100).toFixed(2) : null;
  const tsxFooter = tsxDiff !== null ? `TSX vs 200-SMA (${m.tsx_200sma}): <strong class="${Number(tsxDiff) >= 0 ? "text-emerald-400" : "text-rose-400"}">${Number(tsxDiff) >= 0 ? "+" : ""}${tsxDiff}%</strong>` : `BoC Policy &amp; TSX Benchmark`;
  const plainDow = dow.status === "CONFIRMED BEAR" ? "Industrials & shipping stocks are falling" : dow.status === "CONFIRMED BULL" ? "Industrials & shipping stocks are rising" : "Industrials & shipping are mixed";
  const plainBreadth = br.status === "NARROWING" ? "Most stocks lagging behind big tech" : br.status === "BROADENING" ? "Broad rally across average stocks" : "Average stocks moving in line";
  const plainFg = fgScore >= 56 ? "Investors still greedy (no panic washout)" : fgScore <= 45 ? "Investors fearful (contrarian zone)" : "Crowd mood is balanced";
  const plainVix = vt.state === "BACKWARDATION" ? "Wall St buying crash protection" : "Wall St calm — no crash panic";
  const plainCredit = crPct >= 0 ? "Bond market healthy — no credit crunch" : "Corporate bonds showing stress";
  const plainGrowth = cgPct < 0 ? "Industrial demand cooling vs. gold" : "Industrial demand growing vs. gold";
  const plainFx = Number(ca.usdcad) >= 1.40 ? "Weak Loonie boosts Canadian exporters" : "Steady Loonie vs. US Dollar";
  const plainTsx = tsxDiff !== null && Number(tsxDiff) >= 0 ? "Canadian stocks above long-term trend" : "Canadian stocks just shy of trend";

  const caBrPct = Number(ca.breadth_20d_pct ?? 0);
  const brStatus = m.breadth_status || (brPct > 0.25 ? "BROADENING" : brPct < -0.25 ? "NARROWING" : "NEUTRAL");
  const fxRate = Number(m.usdcad || ca.usdcad || 1.40);
  const caBrStatus = ca.breadth_status || "NEUTRAL";
  const caBrColor = caBrStatus === "BROADENING" ? "text-emerald-400" : caBrStatus === "NARROWING" ? "text-rose-400" : "text-slate-300";
  const xbbPct = Number(ca.xbb_20d_pct ?? 0);
  const plainCaCore = activeCoreStatus === "CONFIRMED BULL" ? "Big 6 Banks & Resources both rising" : activeCoreStatus === "CONFIRMED BEAR" ? "Banks & Resource stocks both falling" : "Banks & Resources showing mixed tape";
  const plainCaBreadth = caBrStatus === "NARROWING" ? "Mid-caps lagging TSX 60 mega-caps" : caBrStatus === "BROADENING" ? (activeCoreStatus === "CONFIRMED BEAR" ? "Mixed breadth across Canadian stocks" : "Broad strength across Canadian stocks") : "Broad TSX moving in line with TSX 60";
  const plainCaFg = fgScore >= 56 ? "TSX sentiment optimistic (low fear)" : fgScore <= 45 ? "TSX sentiment cautious (value zone)" : "Canadian investor mood balanced";
  const plainCaVol = Number(ca.tsx_hv20 ?? 14) >= 18 ? "Elevated TSX 20-day volatility" : "Calm TSX tape — low realized volatility";
  const plainCaBond = xbbPct >= -0.5 ? "Canadian bond market stable (XBB)" : "Canadian bond yields rising (XBB dipping)";
  const plainCaGold = cgPct < 0 ? "Gold outperforming copper (bullish TSX miners)" : "Industrial metals leading (bullish base miners)";
  const plainUsd = Number(ca.usdcad) >= 1.40 ? "Strong USD pressures U.S. multinationals" : "Balanced USD for global U.S. earnings";
  const tsxDiffHtml = (Number(m.tsx) > 0 && Number(m.tsx_200sma) > 0)
    ? `<span class="${Number(tsxDiff || 0) >= 0 ? "text-emerald-400" : "text-rose-400"} font-semibold">(${Number(tsxDiff || 0) >= 0 ? "+" : ""}${Number(tsxDiff || 0).toFixed(2)}% vs 200SMA)</span>`
    : `(200SMA: ${m.tsx_200sma})`;
  const mh = m.macro_health || {};
  const mhScore = mh.score != null
    ? Math.max(0, Math.min(100, Number(mh.score)))
    : Math.max(0, Math.min(100, Math.round((crPct >= 0 ? 45 : 15) + ((Number.isFinite(curveVal) && curveVal >= 0) ? 30 : 10) + (cgPct >= 0 ? 25 : 8))));
  const mhDeg = -90 + (mhScore * 1.8);
  const mhColor = mhScore >= 68 ? "text-emerald-400" : mhScore >= 40 ? "text-amber-300" : "text-rose-400";
  const mhRegime = mh.regime || (mhScore >= 68 ? "HEALTHY EXPANSION" : mhScore >= 40 ? "COOLING / DEFENSIVE" : "TIGHTENING / STRESS");
  const mhTilt = mh.tilt || (crPct >= 0 ? plainCredit : "Defensive posture: prioritize cash-rich quality & tight stops.");
  const mhRrpLabel = mh.fed_rrp?.label ? ` • Fed RRP: <strong class="text-slate-200">${esc(mh.fed_rrp.label)}</strong>` : "";
  const mhInflLabel = mh.inflation?.label ? ` • Infl: <strong class="${mh.inflation.z60 > 0.5 ? "text-amber-300" : "text-emerald-400"}">${esc(mh.inflation.label)}</strong>` : "";
  const mhCreditTxt = mh.credit ? `${mh.credit.label} (Z ${mh.credit.z60 >= 0 ? "+" : ""}${mh.credit.z60})` : (crPct >= 0 ? "Tight / Healthy" : "Widening");
  const mhInflTxt = mh.inflation ? `${mh.inflation.label} (TIP/IEF ${mh.inflation.tip_ief_20d_pct >= 0 ? "+" : ""}${mh.inflation.tip_ief_20d_pct}%)` : "N/A";
  const mhGrowthTxt = mh.growth ? `${mh.growth.label} (Z ${mh.growth.z60 >= 0 ? "+" : ""}${mh.growth.z60})` : (cgPct >= 0 ? "Expanding" : "Cooling");
  const regScore = m.regime_score != null
    ? Math.max(0, Math.min(100, Number(m.regime_score)))
    : (m.regime === "BULL" ? 78 : m.regime === "BEAR" ? 22 : 50);
  const regDeg = -90 + (regScore * 1.8);
  const regColor = regScore >= 65 ? "text-emerald-400" : regScore <= 35 ? "text-rose-400" : "text-amber-300";
  const regSub = m.regime_sub || (regScore >= 65 ? "CONFIRMED UPTREND" : regScore <= 35 ? "DEFENSIVE DOWNTREND" : "SIDEWAYS RANGE");
    const mkIcon = (sc) => sc >= 65
    ? `<g transform="translate(46,31) scale(0.85)" fill="#10b981" opacity="0.92"><path d="M5 17c-1.5 0-2.5-1-2.5-2.5 0-1.2.8-2.2 2-2.4l3.5-3.6L6 6.5c-.6-.5-.5-1.5.2-1.8.6-.3 1.3-.1 1.7.4l2.3 2.4h6.3l2.8-3c.4-.5 1.1-.6 1.7-.3.6.3.8 1.1.4 1.7l-1.9 2.6 2.8 2.8c.7.7 1.2 1.7 1.2 2.7v3c0 1.1-.9 2-2 2h-2c-.8 0-1.5-.5-1.8-1.2L17 16h-5l-.7 1.8c-.3.7-1 1.2-1.8 1.2H5zm15.5-5.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"/></g>`
        : sc <= 35
    ? `<g transform="translate(46,31) scale(0.85)" fill="#f43f5e" opacity="0.92"><path d="M1.2 18.8 L1.8 14.5 C2.1 12.2 3.4 9.5 5.6 8.3 C7.6 7.2 10.2 7.0 13.0 7.6 C14.6 8.0 16.0 8.5 17.2 8.2 C18.0 8.0 18.6 7.4 19.3 7.5 C19.8 7.6 20.0 8.2 19.7 8.7 C20.4 9.0 21.1 9.5 21.6 10.3 L23.2 11.4 C23.6 11.7 23.6 12.3 23.2 12.6 L21.7 13.4 L22.3 14.2 C22.5 14.5 22.3 14.9 21.9 14.9 L19.8 14.6 C18.8 15.3 17.8 15.8 16.8 16.0 L17.6 19.5 L15.2 19.5 L14.4 16.2 L12.6 16.0 L12.0 19.5 L9.7 19.5 L10.3 15.6 C8.8 15.4 7.4 15.0 6.2 14.4 L5.0 19.5 L2.7 19.5 L3.7 14.6 L2.4 18.8 Z"/></g>`
    : "";

    const regIcon = mkIcon(regScore);
    const mkArcArrow = (sc, delta) => {
    const d = Number(delta || 0);
    if (Math.abs(d) < 1) return "";
    const rad = ((Math.max(12, Math.min(88, Number(sc))) * 1.8) - 180) * Math.PI / 180;
    const startRad = rad - (d > 0 ? 0.52 : -0.52);
    const tipRad = rad - (d > 0 ? 0.08 : -0.08);
    const r = 34, cx = 60, cy = 58;
    const x1 = (cx + r * Math.cos(startRad)).toFixed(1), y1 = (cy + r * Math.sin(startRad)).toFixed(1);
    const x2 = (cx + r * Math.cos(tipRad)).toFixed(1), y2 = (cy + r * Math.sin(tipRad)).toFixed(1);
    const sweep = d > 0 ? 1 : 0;
    const col = d > 0 ? "#34d399" : "#fb7185";
    const hAngle = tipRad + (d > 0 ? Math.PI / 2 : -Math.PI / 2);
    const a1x = (Number(x2) - 5.5 * Math.cos(hAngle - 0.5)).toFixed(1), a1y = (Number(y2) - 5.5 * Math.sin(hAngle - 0.5)).toFixed(1);
    const a2x = (Number(x2) - 5.5 * Math.cos(hAngle + 0.5)).toFixed(1), a2y = (Number(y2) - 5.5 * Math.sin(hAngle + 0.5)).toFixed(1);
    return `<path d="M ${x1} ${y1} A ${r} ${r} 0 0 ${sweep} ${x2} ${y2}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linecap="round" opacity="0.9"/><polygon points="${x2},${y2} ${a1x},${a1y} ${a2x},${a2y}" fill="${col}" opacity="0.95"/>`;
  };

  const brd5Txt = m.breadth_5d_pct != null ? ` • 5d: ${m.breadth_5d_pct >= 0 ? "+" : ""}${m.breadth_5d_pct}%` : "";
  const fgTextColor = fgScore <= 25 ? "text-rose-400" : fgScore <= 45 ? "text-amber-300" : fgScore <= 55 ? "text-slate-200" : fgScore <= 75 ? "text-emerald-300" : "text-emerald-400";
  const fgLabel = fg.label || (fgScore <= 25 ? "EXTREME FEAR" : fgScore <= 45 ? "FEAR" : fgScore <= 55 ? "NEUTRAL" : fgScore <= 75 ? "GREED" : "EXTREME GREED");
  const fgPlainAdvice = fgScore <= 25 ? "Extreme fear — contrarian support setups shine." : fgScore >= 75 ? "Extreme greed — tighten stops & avoid chasing." : "Balanced sentiment — follow price & volume confirmation.";

  const usFx = m.fx || {};
  const usFxScore = usFx.score != null ? Math.max(0, Math.min(100, Number(usFx.score))) : (fxRate >= 1.40 ? 35 : 60);
  const usFxDeg = -90 + (usFxScore * 1.8);
  const usFxColor = usFxScore >= 65 ? "text-emerald-400" : usFxScore >= 40 ? "text-amber-300" : "text-rose-400";

  const caRegScore = ca.regime_score != null ? Math.max(0, Math.min(100, Number(ca.regime_score))) : (ca.regime === "BULL" ? 78 : ca.regime === "BEAR" ? 22 : 50);
  const caRegDeg = -90 + (caRegScore * 1.8);
  const caRegColor = caRegScore >= 65 ? "text-emerald-400" : caRegScore <= 35 ? "text-rose-400" : "text-amber-300";
  const caRegSub = ca.regime_sub || (caRegScore >= 65 ? "CONFIRMED UPTREND" : caRegScore <= 35 ? "DEFENSIVE DOWNTREND" : "SIDEWAYS RANGE");
  const caBrd5Txt = ca.breadth_5d_pct != null ? ` • 5d: ${ca.breadth_5d_pct >= 0 ? "+" : ""}${ca.breadth_5d_pct}%` : "";

  const caFg = ca.fear_greed || {};
  const caFgScore = Math.max(0, Math.min(100, Number(caFg.score ?? 50)));
  const caFgDeg = -90 + (caFgScore * 1.8);
  const caFgColor = caFgScore <= 25 ? "text-rose-400" : caFgScore <= 45 ? "text-amber-300" : caFgScore <= 55 ? "text-slate-200" : caFgScore <= 75 ? "text-emerald-300" : "text-emerald-400";

  const caMh = ca.macro_health || {};
  const caMhScore = caMh.score != null ? Math.max(0, Math.min(100, Number(caMh.score))) : 55;
  const caMhDeg = -90 + (caMhScore * 1.8);
  const caMhColor = caMhScore >= 65 ? "text-emerald-400" : caMhScore >= 40 ? "text-amber-300" : "text-rose-400";
  const caMhRegime = caMh.regime || (caMhScore >= 65 ? "HEALTHY EXPANSION" : caMhScore >= 40 ? "COOLING / DEFENSIVE" : "TIGHTENING / STRESS");

  const caFx = ca.fx || {};
  const caFxScore = caFx.score != null ? Math.max(0, Math.min(100, Number(caFx.score))) : (fxRate >= 1.40 ? 38 : 60);
  const caFxDeg = -90 + (caFxScore * 1.8);
  const caFxColor = caFxScore >= 65 ? "text-emerald-400" : caFxScore >= 40 ? "text-amber-300" : "text-rose-400";

  const cards = !isCA ? [

     {
      border: regimeColor,
      front: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">1. Market Regime</div><span class="text-[10px] text-slate-400 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">⇄ Tech</span></div><div class="flex items-center gap-2.5 mt-1"><svg viewBox="0 0 120 68" class="w-24 h-14 shrink-0 overflow-visible"><defs><linearGradient id="regArcGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#f43f5e"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#10b981"/></linearGradient></defs><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="#1e293b" stroke-width="10" stroke-linecap="round"/><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="url(#regArcGrad)" stroke-width="8" stroke-linecap="round"/>${regIcon}${mkArcArrow(regScore, m.regime_delta)}<g style="transform: rotate(${regDeg}deg); transform-origin: 60px 58px; transition: transform 0.6s ease;"><polygon points="58,58 62,58 60,16" fill="#f8fafc"/></g><circle cx="60" cy="58" r="5" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/><text x="4" y="67" fill="#fb7185" font-size="7" font-weight="bold">BEAR</text><text x="95" y="67" fill="#34d399" font-size="7" font-weight="bold">BULL</text></svg><div class="min-w-0"><div class="text-base font-extrabold text-white leading-tight whitespace-nowrap">${esc(m.regime || "SIDEWAYS")} <span class="text-[11px] text-slate-400">${Math.round(regScore)}/100</span></div><div class="text-[11px] font-extrabold ${regColor}">${esc(regSub)}</div></div></div><div class="text-[11px] text-slate-300 mt-1">• ${esc(m.regime_note || "")}</div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">SPX: <strong class="text-slate-200">${m.spx ?? "N/A"}</strong> ${spxDiffHtml} • VIX: <strong class="text-slate-200">${m.vix ?? "N/A"}</strong></p>`,
      back: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">Market Regime (Tech)</div><span class="text-[10px] text-amber-300 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">← Plain</span></div><div class="text-[11px] text-slate-300 mt-1">Dow Theory: <strong>${esc(m.dow_theory?.status || "N/A")}</strong> (${esc(m.dow_theory?.note || "")})</div><div class="text-[11px] text-slate-300 mt-0.5">Breadth (RSP/SPY 20d): <strong>${brPct >= 0 ? "+" : ""}${brPct}% (${esc(brStatus)})</strong>${esc(brd5Txt)}</div><div class="text-[11px] text-slate-300 mt-0.5">Vol Band: <strong>±${m.dyn_buf_pct ?? "1.0"}%</strong> • VIX Term: <strong>${esc(m.vix_term?.state || m.vix_term || "CONTANGO")}</strong></div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">200SMA: <strong class="text-slate-200">${m.spx_200sma ?? "N/A"}</strong> • DJI: <strong class="text-slate-200">${m.dow_theory?.dji ?? "N/A"}</strong> • DJT: <strong class="text-slate-200">${m.dow_theory?.djt ?? "N/A"}</strong></p>`
    },
    {
      border: "border-slate-800",
      front: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">2. Fear &amp; Greed Gauge</div><span class="text-[10px] text-slate-400 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">⇄ Tech</span></div><div class="flex items-center gap-2.5 mt-1"><svg viewBox="0 0 120 68" class="w-24 h-14 shrink-0 overflow-visible"><defs><linearGradient id="fgArcGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#f43f5e"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#10b981"/></linearGradient></defs><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="#1e293b" stroke-width="10" stroke-linecap="round"/><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="url(#fgArcGrad)" stroke-width="8" stroke-linecap="round"/>${mkArcArrow(fgScore, m.fg_delta)}<g style="transform: rotate(${gaugeDeg}deg); transform-origin: 60px 58px; transition: transform 0.6s ease;"><polygon points="58,58 62,58 60,16" fill="#f8fafc"/></g><circle cx="60" cy="58" r="5" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/><text x="4" y="67" fill="#fb7185" font-size="7" font-weight="bold">FEAR</text><text x="90" y="67" fill="#34d399" font-size="7" font-weight="bold">GREED</text></svg><div class="min-w-0"><div class="text-base font-extrabold text-white leading-tight whitespace-nowrap">${Math.round(fgScore)} <span class="text-[11px] text-slate-400">/ 100</span></div><div class="text-[11px] font-extrabold ${fgTextColor}">${esc(fgLabel)}</div></div></div><div class="text-[11px] text-slate-300 mt-1">• ${fgPlainAdvice}</div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">SPX vs 200SMA: <strong class="text-slate-200">${fg.sp500_vs_200d_pct ?? "N/A"}%</strong> • 52W High: <strong class="text-slate-200">${fg.sp500_from_52w_high_pct ?? "N/A"}%</strong></p>`,
      back: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">5-Factor Fear &amp; Greed</div><span class="text-[10px] text-amber-300 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">← Plain</span></div><div class="text-[11px] text-slate-300 mt-1">VIX: <strong>${fg.vix ?? "N/A"}</strong> (${esc(fg.vix_label || "Calm")}) • 52W High: <strong>${fg.sp500_from_52w_high_pct != null ? `${fg.sp500_from_52w_high_pct}%` : "N/A"}</strong></div><div class="text-[11px] text-slate-300 mt-0.5">Junk Demand (HYG/IEF 20d): <strong>${fg.junk_demand_20d_pct != null ? `${fg.junk_demand_20d_pct >= 0 ? "+" : ""}${fg.junk_demand_20d_pct}%` : "N/A"}</strong></div><div class="text-[11px] text-slate-300 mt-0.5">Safe Haven (SPY vs TLT 20d): <strong>${fg.safe_haven_20d_pct != null ? `${fg.safe_haven_20d_pct >= 0 ? "+" : ""}${fg.safe_haven_20d_pct}%` : "N/A"}</strong></div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">14-Day RSI: <strong class="text-slate-200">${fg.rsi14 ?? "N/A"}</strong> • Vol Ratio: <strong class="text-slate-200">${fg.vix_ratio ?? "N/A"}</strong></p>`
    },


    {
      border: mhScore < 40 ? "border-rose-700/60" : "border-slate-800",
      front: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">3. Macro &amp; Liquidity Health</div><span class="text-[10px] text-slate-400 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">⇄ Tech</span></div><div class="flex items-center gap-2.5 mt-1"><svg viewBox="0 0 120 68" class="w-24 h-14 shrink-0 overflow-visible"><defs><linearGradient id="mhArcGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#f43f5e"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#10b981"/></linearGradient></defs><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="#1e293b" stroke-width="10" stroke-linecap="round"/><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="url(#mhArcGrad)" stroke-width="8" stroke-linecap="round"/>${mkArcArrow(mhScore, m.mh_delta)}<g style="transform: rotate(${mhDeg}deg); transform-origin: 60px 58px; transition: transform 0.6s ease;"><polygon points="58,58 62,58 60,16" fill="#f8fafc"/></g><circle cx="60" cy="58" r="5" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/><text x="4" y="67" fill="#fb7185" font-size="7" font-weight="bold">TIGHT</text><text x="89" y="67" fill="#34d399" font-size="7" font-weight="bold">HEALTHY</text></svg><div class="min-w-0"><div class="text-base font-extrabold text-white leading-tight whitespace-nowrap">${Math.round(mhScore)} <span class="text-[11px] text-slate-400">/ 100</span></div><div class="text-[11px] font-extrabold ${mhColor}">${esc(mhRegime)}</div></div></div><div class="text-[11px] text-slate-300 mt-1">• ${esc(mhTilt)}</div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">10Y: <strong class="text-slate-200">${b.us_10y ?? "N/A"}%</strong>${mhRrpLabel}${mhInflLabel}</p>`,
      back: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">5-Pillar Macro Plumbing</div><span class="text-[10px] text-amber-300 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">← Plain</span></div><div class="text-[11px] text-slate-300 mt-1">Credit (HYG/LQD): <strong>${esc(mhCreditTxt)}</strong></div><div class="text-[11px] text-slate-300 mt-0.5">Curve (10Y-3M): <strong>${curveTag}</strong> • RRP: <strong>${esc(mh.fed_rrp?.label || "N/A")}</strong></div><div class="text-[11px] text-slate-300 mt-0.5">Inflation: <strong>${esc(mhInflTxt)}</strong></div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">Copper/Gold: <strong class="text-slate-200">${esc(mhGrowthTxt)}</strong></p>`
    },
    {
      border: "border-slate-800",
      front: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">4. U.S. Dollar (DXY) &amp; FX</div><span class="text-[10px] text-slate-400 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">⇄ Tech</span></div><div class="flex items-center gap-2.5 mt-1"><svg viewBox="0 0 120 68" class="w-24 h-14 shrink-0 overflow-visible"><defs><linearGradient id="usFxGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#f43f5e"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#10b981"/></linearGradient></defs><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="#1e293b" stroke-width="10" stroke-linecap="round"/><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="url(#usFxGrad)" stroke-width="8" stroke-linecap="round"/>${mkArcArrow(usFxScore, m.fx_delta)}<g style="transform: rotate(${usFxDeg}deg); transform-origin: 60px 58px; transition: transform 0.6s ease;"><polygon points="58,58 62,58 60,16" fill="#f8fafc"/></g><circle cx="60" cy="58" r="5" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/><text x="4" y="67" fill="#fb7185" font-size="7" font-weight="bold">DRAG</text><text x="86" y="67" fill="#34d399" font-size="7" font-weight="bold">TAILWIND</text></svg><div class="min-w-0"><div class="text-base font-extrabold text-white leading-tight whitespace-nowrap">${Math.round(usFxScore)} <span class="text-[11px] text-slate-400">/ 100</span></div><div class="text-[11px] font-extrabold ${usFxColor}">${esc(usFx.regime || (fxRate >= 1.40 ? "USD HEADWIND" : "BALANCED USD"))}</div></div></div><div class="text-[11px] text-slate-300 mt-1">• ${esc(usFx.note || (fxRate >= 1.40 ? "Strong USD pressures U.S. multinationals." : "Balanced USD — neutral FX impact."))}</div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">DXY: <strong class="text-slate-200">${usFx.dxy ?? "N/A"}</strong> • USD/CAD: <strong class="text-slate-200">$${fxRate.toFixed(4)}</strong></p>`,
      back: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">U.S. Dollar &amp; FX (Tech)</div><span class="text-[10px] text-amber-300 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">← Plain</span></div><div class="text-[11px] text-slate-300 mt-1">DXY Index: <strong>${usFx.dxy ?? "N/A"}</strong> (${usFx.dxy_20d_pct != null ? `${usFx.dxy_20d_pct >= 0 ? "+" : ""}${usFx.dxy_20d_pct}% 20d` : "N/A"})</div><div class="text-[11px] text-slate-300 mt-0.5">60D Z-Score: <strong>${usFx.z60 != null ? `${usFx.z60 >= 0 ? "+" : ""}${usFx.z60}` : "N/A"}</strong></div><div class="text-[11px] text-slate-300 mt-0.5">USD/CAD Spot: <strong>$${fxRate.toFixed(4)}</strong></div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">10Y Yield: <strong class="text-slate-200">${b.us_10y ?? "N/A"}%</strong> • VIX: <strong class="text-slate-200">${m.vix ?? "N/A"}</strong></p>`
    }


  ] : [
         {
      border: caRegScore >= 65 ? "border-emerald-700/60" : caRegScore <= 35 ? "border-rose-700/60" : "border-slate-800",
      front: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">1. TSX Market Regime</div><span class="text-[10px] text-slate-400 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">⇄ Tech</span></div><div class="flex items-center gap-2.5 mt-1"><svg viewBox="0 0 120 68" class="w-24 h-14 shrink-0 overflow-visible"><defs><linearGradient id="caRegGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#f43f5e"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#10b981"/></linearGradient></defs><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="#1e293b" stroke-width="10" stroke-linecap="round"/><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="url(#caRegGrad)" stroke-width="8" stroke-linecap="round"/>${mkIcon(caRegScore)}${mkArcArrow(caRegScore, ca.regime_delta)}<g style="transform: rotate(${caRegDeg}deg); transform-origin: 60px 58px; transition: transform 0.6s ease;"><polygon points="58,58 62,58 60,16" fill="#f8fafc"/></g><circle cx="60" cy="58" r="5" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/><text x="4" y="67" fill="#fb7185" font-size="7" font-weight="bold">BEAR</text><text x="95" y="67" fill="#34d399" font-size="7" font-weight="bold">BULL</text></svg><div class="min-w-0"><div class="text-base font-extrabold text-white leading-tight whitespace-nowrap">${esc(ca.regime || "SIDEWAYS")} <span class="text-[11px] text-slate-400">${Math.round(caRegScore)}/100</span></div><div class="text-[11px] font-extrabold ${caRegColor}">${esc(caRegSub)}</div></div></div><div class="text-[11px] text-slate-300 mt-1">• ${esc(ca.regime_note || "")}</div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">TSX: <strong class="text-slate-200">${m.tsx ?? "N/A"}</strong> • HV20: <strong class="text-slate-200">${ca.tsx_hv20 ?? "N/A"}%</strong></p>`,
      back: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">TSX Regime (Tech)</div><span class="text-[10px] text-amber-300 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">← Plain</span></div><div class="text-[11px] text-slate-300 mt-1">TSX Core (Banks/Res): <strong>${esc(ca.core_status || "N/A")}</strong></div><div class="text-[11px] text-slate-300 mt-0.5">Breadth (XIC/XIU 20d): <strong>${ca.breadth_20d_pct != null ? `${ca.breadth_20d_pct >= 0 ? "+" : ""}${ca.breadth_20d_pct}%` : "N/A"}</strong>${esc(caBrd5Txt)}</div><div class="text-[11px] text-slate-300 mt-0.5">Vol Band: <strong>±${ca.dyn_buf_pct ?? "1.0"}%</strong> • 200SMA: <strong>${m.tsx_200sma ?? "N/A"}</strong></div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">ZEB: <strong class="text-slate-200">$${ca.zeb_price ?? "N/A"}</strong> • XEG: <strong class="text-slate-200">$${ca.xeg_price ?? "N/A"}</strong></p>`
    },
    {
      border: "border-slate-800",
      front: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">2. TSX Fear &amp; Greed</div><span class="text-[10px] text-slate-400 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">⇄ Tech</span></div><div class="flex items-center gap-2.5 mt-1"><svg viewBox="0 0 120 68" class="w-24 h-14 shrink-0 overflow-visible"><defs><linearGradient id="caFgGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#f43f5e"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#10b981"/></linearGradient></defs><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="#1e293b" stroke-width="10" stroke-linecap="round"/><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="url(#caFgGrad)" stroke-width="8" stroke-linecap="round"/>${mkArcArrow(caFgScore, ca.fg_delta)}<g style="transform: rotate(${caFgDeg}deg); transform-origin: 60px 58px; transition: transform 0.6s ease;"><polygon points="58,58 62,58 60,16" fill="#f8fafc"/></g><circle cx="60" cy="58" r="5" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/><text x="4" y="67" fill="#fb7185" font-size="7" font-weight="bold">FEAR</text><text x="90" y="67" fill="#34d399" font-size="7" font-weight="bold">GREED</text></svg><div class="min-w-0"><div class="text-base font-extrabold text-white leading-tight whitespace-nowrap">${Math.round(caFgScore)} <span class="text-[11px] text-slate-400">/ 100</span></div><div class="text-[11px] font-extrabold ${caFgColor}">${esc(caFg.label || "NEUTRAL")}</div></div></div><div class="text-[11px] text-slate-300 mt-1">• ${caFgScore <= 30 ? "Fear elevated on TSX — contrarian support setups shine." : caFgScore >= 72 ? "Greed elevated — tighten stops & avoid chasing." : "Balanced TSX sentiment — follow price & volume confirmation."}</div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">TSX Vol (HV20): <strong class="text-slate-200">${ca.tsx_hv20 ?? "N/A"}%</strong> • Breadth: <strong class="text-slate-200">${esc(ca.breadth_status || "N/A")}</strong></p>`,
      back: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">TSX Sentiment (Tech)</div><span class="text-[10px] text-amber-300 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">← Plain</span></div><div class="text-[11px] text-slate-300 mt-1">Sentiment Score: <strong>${Math.round(caFgScore)}/100 (${esc(caFg.label || "NEUTRAL")})</strong></div><div class="text-[11px] text-slate-300 mt-0.5">TSX Realized Vol (20D): <strong>${ca.tsx_hv20 ?? "N/A"}%</strong></div><div class="text-[11px] text-slate-300 mt-0.5">XBB Bond 20d Flow: <strong>${ca.xbb_20d_pct != null ? `${ca.xbb_20d_pct >= 0 ? "+" : ""}${ca.xbb_20d_pct}%` : "N/A"}</strong></div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">TSX vs 200SMA: <strong class="text-slate-200">${m.tsx ?? "N/A"} / ${m.tsx_200sma ?? "N/A"}</strong></p>`
    },


    {
      border: caMhScore < 40 ? "border-rose-700/60" : "border-slate-800",
      front: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">3. Canada Macro &amp; Liquidity</div><span class="text-[10px] text-slate-400 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">⇄ Tech</span></div><div class="flex items-center gap-2.5 mt-1"><svg viewBox="0 0 120 68" class="w-24 h-14 shrink-0 overflow-visible"><defs><linearGradient id="caMhGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#f43f5e"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#10b981"/></linearGradient></defs><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="#1e293b" stroke-width="10" stroke-linecap="round"/><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="url(#caMhGrad)" stroke-width="8" stroke-linecap="round"/>${mkArcArrow(caMhScore, ca.mh_delta)}<g style="transform: rotate(${caMhDeg}deg); transform-origin: 60px 58px; transition: transform 0.6s ease;"><polygon points="58,58 62,58 60,16" fill="#f8fafc"/></g><circle cx="60" cy="58" r="5" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/><text x="4" y="67" fill="#fb7185" font-size="7" font-weight="bold">TIGHT</text><text x="89" y="67" fill="#34d399" font-size="7" font-weight="bold">HEALTHY</text></svg><div class="min-w-0"><div class="text-base font-extrabold text-white leading-tight whitespace-nowrap">${Math.round(caMhScore)} <span class="text-[11px] text-slate-400">/ 100</span></div><div class="text-[11px] font-extrabold ${caMhColor}">${esc(caMhRegime)}</div></div></div><div class="text-[11px] text-slate-300 mt-1">• ${esc(caMh.tilt || "Supportive backdrop for TSX Dividend Compounders & Quality.")}</div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">BoC Rate: <strong class="text-slate-200">${ca.boc_overnight_rate ?? "N/A"}%</strong> • WTI: <strong class="text-slate-200">$${caMh.growth?.wti ?? "N/A"}</strong></p>`,
      back: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">CA Macro Plumbing (Tech)</div><span class="text-[10px] text-amber-300 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">← Plain</span></div><div class="text-[11px] text-slate-300 mt-1">CA Corp Spread (XCB/XGB): <strong>${esc(caMh.credit?.label || "Healthy")}</strong></div><div class="text-[11px] text-slate-300 mt-0.5">CA Real Inflation (XRB/XGB): <strong>${esc(caMh.inflation?.label || "Benign")}</strong></div><div class="text-[11px] text-slate-300 mt-0.5">WTI Oil: <strong>$${caMh.growth?.wti ?? "N/A"}</strong> (${caMh.growth?.wti_20d_pct != null ? `${caMh.growth.wti_20d_pct >= 0 ? "+" : ""}${caMh.growth.wti_20d_pct}% 20d` : "N/A"})</div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">BoC Overnight: <strong class="text-slate-200">${ca.boc_overnight_rate ?? "N/A"}%</strong> (${esc(ca.boc_date || "")})</p>`
    },
    {
      border: "border-slate-800",
      front: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">4. Canadian Dollar (CAD) &amp; FX</div><span class="text-[10px] text-slate-400 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">⇄ Tech</span></div><div class="flex items-center gap-2.5 mt-1"><svg viewBox="0 0 120 68" class="w-24 h-14 shrink-0 overflow-visible"><defs><linearGradient id="caFxGrad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#f43f5e"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#10b981"/></linearGradient></defs><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="#1e293b" stroke-width="10" stroke-linecap="round"/><path d="M 12 58 A 48 48 0 0 1 108 58" fill="none" stroke="url(#caFxGrad)" stroke-width="8" stroke-linecap="round"/>${mkArcArrow(caFxScore, ca.fx_delta)}<g style="transform: rotate(${caFxDeg}deg); transform-origin: 60px 58px; transition: transform 0.6s ease;"><polygon points="58,58 62,58 60,16" fill="#f8fafc"/></g><circle cx="60" cy="58" r="5" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/><text x="4" y="67" fill="#fb7185" font-size="7" font-weight="bold">WEAK</text><text x="88" y="67" fill="#34d399" font-size="7" font-weight="bold">STRONG</text></svg><div class="min-w-0"><div class="text-base font-extrabold text-white leading-tight whitespace-nowrap">${Math.round(caFxScore)} <span class="text-[11px] text-slate-400">/ 100</span></div><div class="text-[11px] font-extrabold ${caFxColor}">${esc(caFx.regime || (fxRate >= 1.40 ? "EXPORTER BOOST" : "BALANCED LOONIE"))}</div></div></div><div class="text-[11px] text-slate-300 mt-1">• ${esc(caFx.note || "Balanced CAD/USD — normal cross-border conversion conditions.")}</div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">USD/CAD: <strong class="text-slate-200">$${fxRate.toFixed(4)}</strong> • CAD/USD: <strong class="text-slate-200">$${caFx.cad_usd ?? (1 / fxRate).toFixed(4)}</strong></p>`,
      back: `<div><div class="flex items-center justify-between gap-2"><div class="text-[11px] uppercase text-slate-400">Loonie &amp; Cross-Border (Tech)</div><span class="text-[10px] text-amber-300 bg-slate-950 border border-slate-800 px-1.5 py-0.5 rounded whitespace-nowrap">← Plain</span></div><div class="text-[11px] text-slate-300 mt-1">USD/CAD 52W Range: <strong>${caFx.pct52 ?? "50"}th pct</strong> (Z ${caFx.z60 != null ? `${caFx.z60 >= 0 ? "+" : ""}${caFx.z60}` : "0.0"})</div><div class="text-[11px] text-slate-300 mt-0.5">WTI Crude Driver: <strong>$${caFx.wti ?? "N/A"}</strong> (${caFx.wti_20d_pct != null ? `${caFx.wti_20d_pct >= 0 ? "+" : ""}${caFx.wti_20d_pct}% 20d` : "N/A"})</div><div class="text-[11px] text-slate-300 mt-0.5">CA 10Y vs US 10Y: <strong>${ca.ca_10y ?? "N/A"}% vs ${b.us_10y ?? "N/A"}%</strong>${ca.ca_10y != null && b.us_10y != null ? ` (${(ca.ca_10y - b.us_10y >= 0 ? "+" : "")}${(ca.ca_10y - b.us_10y).toFixed(2)}%)` : ""}</div></div><p class="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">USD/CAD 20d Chg: <strong class="text-slate-200">${ca.usdcad_chg_pct != null ? `${ca.usdcad_chg_pct >= 0 ? "+" : ""}${ca.usdcad_chg_pct}%` : "N/A"}</strong></p>`

    }

  ];

     macroEl.style.alignItems = "stretch";
  macroEl.innerHTML = cards.map((c, idx) => `<div onclick="toggleMacroFlip(${idx})" title="Click card to flip between Plain English and Technical View" style="perspective:1000px; display:flex;" class="cursor-pointer select-none"><div id="macroCardInner-${idx}" data-flipped="0" style="display:grid; grid-template-columns:1fr; width:100%; transform-style:preserve-3d; transition:transform 0.45s cubic-bezier(0.22,1,0.36,1);"><div style="grid-area:1/1; backface-visibility:hidden;" class="bg-slate-900 border ${c.border} hover:border-slate-600 rounded-xl p-3.5 flex flex-col justify-between">${c.front}</div><div style="grid-area:1/1; backface-visibility:hidden; transform:rotateY(180deg);" class="bg-slate-950 border ${c.border} rounded-xl p-3.5 flex flex-col justify-between">${c.back}</div></div></div>`).join("").replace(/viewBox="0 0 120 68"/g, 'viewBox="0 0 120 68" style="width:190px;height:108px;min-width:190px;max-width:190px;flex-shrink:0;"');
  macroEl.querySelectorAll("svg[viewBox='0 0 120 68']").forEach(svg => {
    const row = svg.parentElement;
    const textBox = svg.nextElementSibling;
    if (row && textBox) {
      row.style.cssText = "display:flex; flex-direction:column-reverse; align-items:center; text-align:center; gap:6px; margin-top:6px;";
    }
  });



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
  const bulb = (target, hex, glow) => {
  const on = state === target;
      return `<span style="display:inline-block;width:11px;height:11px;border-radius:9999px;background:${
        on ? hex : "#1e293b"
      };box-shadow:${on ? `0 0 8px ${glow}` : "none"};opacity:${on ? "1" : "0.35"};border:1px solid ${
        on ? hex : "#334155"
      };"></span>`;
    };


    return `
      <div class="rounded-lg border ${p.border} ${p.bg} p-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-300">${label}</span>
              <div class="flex items-center gap-1.5">${bulb("BUY", "#34d399", "#34d399")}${bulb("HOLD", "#fbbf24", "#fbbf24")}${bulb("SELL", "#f43f5e", "#f43f5e")}</div>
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
  const isHolyGrail = Boolean(s.valuation?.would_buffett_buy && s.valuation?.would_munger_buy && s.valuation?.would_oneil_buy);
  const hgBadge = isHolyGrail
    ? `<span class="bg-amber-400 text-slate-950 px-2 py-0.5 rounded text-[10px] font-extrabold">🏆 HOLY GRAIL</span>`
    : "";
  const mCap = Number(s.market_cap || 0);
  const instPct = typeof s.inst_own_pct === "number" ? s.inst_own_pct : null;
  const shortPct = typeof s.short_float_pct === "number" ? s.short_float_pct : null;
  const insBuys = Number(s.governance?.net_insider_buys ?? s.catalysts?.net_insider_buys ?? s.net_insider_buys ?? 0);
  const t = s.technicals || {};
  const nearLow = Number(s.price) > 0 && Number(t.low_52w) > 0 && Number(s.price) <= Number(t.low_52w) * 1.12;
  const nearHigh = Number(s.price) > 0 && Number(t.high_52w) > 0 && Number(s.price) >= Number(t.high_52w) * 0.95;

  const isBlindSpot = mCap >= 300_000_000 && mCap <= 5_000_000_000 && instPct !== null && instPct < 35;
  const isForcedSell = Boolean(s.safety?.passed) && Number(s.valuation?.roe_pct || 0) >= 15 && nearLow && (Number(t.rsi14 || 50) <= 35 || String(t.wyckoff_signal || "").includes("SPRING"));
  const isForcedBuy = Boolean(s.safety?.passed) && nearHigh && Number(s.price) > Number(t.sma50 || 0) && ((shortPct !== null && shortPct >= 12) || Number(t.wyckoff_vol_ratio || 0) >= 1.35);
  const dtc = typeof s.days_to_cover === "number" ? s.days_to_cover : null;
  const isShortSqueeze = shortPct !== null && shortPct >= 15 && (dtc === null || dtc >= 3.5) && Number(s.price) > Number(t.sma50 || 0) && Number(t.wyckoff_vol_ratio || 0) >= 1.25;

  const isInsiderCluster = insBuys >= 2;
  const cat = s.catalysts || {};
  const govAw = cat.gov_contract;
  const isBuybackOpen = Boolean(cat.buyback_window_open);
  const isIndexAdd = Boolean(cat.index_inclusion);
  const isDilutionRisk = Boolean(cat.dilution_risk);

  const edgeBadges = [
    govAw ? `<span title="Material gov contract: $${govAw.amount_m}M (${govAw.pct_mcap}% of market cap) from ${esc(govAw.agency)}" class="bg-blue-950/90 text-blue-300 border border-blue-700/60 px-1.5 py-0.5 rounded text-[9px] font-bold">🏛️ GOV AWARD (${govAw.pct_mcap}% CAP)</span>` : "",
    isIndexAdd ? `<span title="Upcoming S&P / TSX index inclusion (forced passive ETF buying)" class="bg-indigo-950/90 text-indigo-300 border border-indigo-700/60 px-1.5 py-0.5 rounded text-[9px] font-bold">📈 INDEX ADD</span>` : "",
    isBuybackOpen ? `<span title="Active share repurchaser in open post-earnings buyback window" class="bg-teal-950/90 text-teal-300 border border-teal-700/60 px-1.5 py-0.5 rounded text-[9px] font-bold">🔄 BUYBACK OPEN</span>` : "",
    isShortSqueeze ? `<span title="Crowded short float (${shortPct}%${dtc !== null ? ` • ${dtc}d to cover` : ""}) breaking above 50-SMA on rising volume" class="bg-rose-950/90 text-rose-300 border border-rose-700/60 px-1.5 py-0.5 rounded text-[9px] font-bold">🗜️ SQUEEZE SETUP</span>` : "",
    isBlindSpot ? `<span title="Small/Mid-Cap ($${(mCap / 1e9).toFixed(2)}B) with low ${instPct}% institutional ownership" class="bg-cyan-950/90 text-cyan-300 border border-cyan-700/60 px-1.5 py-0.5 rounded text-[9px] font-bold">💎 BLIND SPOT</span>` : "",
    isForcedSell ? `<span title="Profitable safe stock washed out near 52W low (RSI ${Number(t.rsi14 || 0).toFixed(0)})" class="bg-purple-950/90 text-purple-300 border border-purple-700/60 px-1.5 py-0.5 rounded text-[9px] font-bold">📉 FORCED SELL DIP</span>` : "",
    isForcedBuy ? `<span title="Breakout near 52W high with squeeze/volume pressure${shortPct !== null ? ` (${shortPct}% short float)` : ""}" class="bg-emerald-950/90 text-emerald-300 border border-emerald-700/60 px-1.5 py-0.5 rounded text-[9px] font-bold">🚀 FORCED BUY FLOW</span>` : "",
    isInsiderCluster ? `<span title="${insBuys} real insider purchases in filings" class="bg-amber-950/90 text-amber-300 border border-amber-700/60 px-1.5 py-0.5 rounded text-[9px] font-bold">🔥 INSIDER BUY (${insBuys})</span>` : "",
    isDilutionRisk ? `<span title="Recent secondary offering (424B5/S-3/Bought Deal) or heavy share dilution" class="bg-rose-950/90 text-rose-300 border border-rose-700/60 px-1.5 py-0.5 rounded text-[9px] font-bold">⚠️ DILUTION RISK</span>` : ""
  ].filter(Boolean).join("");



    const rawModel = String(s.valuation?.model || "");
  const shortModel = /Net-Cash/i.test(rawModel) ? "Net-Cash Floor"
    : /Bank P\/B/i.test(rawModel) ? "Bank P/B"
    : /Dividend Discount|DDM/i.test(rawModel) ? "DDM Yield"
    : /EV\/EBIT/i.test(rawModel) ? "EV/EBIT"
    : /Rule-of-40/i.test(rawModel) ? "Rule-of-40"
    : /REIT/i.test(rawModel) ? "REIT AFFO"
    : /Tangible Book/i.test(rawModel) ? "Tangible Book"
    : /Graham DCF/i.test(rawModel) ? "Graham DCF"
    : "";
  const modelBadge = shortModel
    ? `<div class="mt-1"><span class="inline-block px-1.5 py-0.5 rounded bg-indigo-500/15 border border-indigo-400/30 text-indigo-300 text-[10px] font-medium">${shortModel}</span></div>`
    : "";
  const eo = s.empirical_odds;
  const oddsBlock = (eo && typeof eo.up_pct === "number")
    ? `<div class="mt-2 pt-2 border-t border-slate-800/80 text-[10px]" title="5Y walk-forward Gaussian kernel analogue model (${eo.regime_matched} regime, n=${eo.n_analogues} independent samples, ±${eo.band_pct}% threshold from ${eo.vol_source} 1σ move ±${eo.sigma_20d_pct}%${eo.earnings_adj ? ', adjusted for upcoming earnings' : ''})">
        <div class="flex items-center justify-between text-slate-400 mb-1">
          <span class="uppercase font-semibold tracking-wider text-slate-300">20D Empirical Odds</span>
          <span>n=${eo.n_analogues} • ±${eo.sigma_20d_pct}% 1σ</span>
        </div>
        <div class="grid grid-cols-3 gap-1 text-center font-bold">
          <span class="px-1.5 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-800/50">Up ${eo.up_pct}%</span>
          <span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">Chop ${eo.chop_pct}%</span>
          <span class="px-1.5 py-0.5 rounded bg-rose-950/70 text-rose-300 border border-rose-800/50">Down ${eo.down_pct}%</span>
        </div>
      </div>`
    : "";


  return `
    <div onclick="selectStockByTicker('${s.ticker}')" class="cursor-pointer bg-slate-900 hover:bg-slate-800/80 border ${isTracked ? "border-indigo-900/70" : "border-slate-800"} rounded-xl p-4 transition space-y-2">
      <div class="flex justify-between items-start">
        <div>
          <div class="font-bold text-white text-base flex items-center gap-1">${s.ticker} ${safeBadge}${hgBadge}${daysBadge}${removeBtn}</div>
          <div class="text-xs text-slate-400 truncate max-w-[200px]">${s.name}</div>
          ${modelBadge}
          ${edgeBadges ? `<div class="flex flex-wrap items-center gap-1 mt-1">${edgeBadges}</div>` : ""}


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
      ${oddsBlock}

    </div>
  `;
}

function renderWatchlist() {
  const divOnly = Boolean(document.getElementById("divOnlyToggle")?.checked);
  const mainGrid = document.getElementById("watchlistGrid");

  let trackedWrap = document.getElementById("trackedSectionWrap");
  if (!trackedWrap && mainGrid) {
    trackedWrap = document.createElement("div");
    trackedWrap.id = "trackedSectionWrap";
    trackedWrap.className = "mb-8";
    const headerRow = mainGrid.previousElementSibling;
    mainGrid.parentNode.insertBefore(trackedWrap, headerRow || mainGrid);
  }

  const mergedUniverse = Object.values({ ...(telemetry?.all_stocks || {}), ...(liveCache || {}) })
    .filter(s => s && s.ticker && (!divOnly || s.dividend?.is_payer));

    const blindSpotSetups = mergedUniverse
    .filter(s => Number(s.market_cap || 0) >= 300_000_000 && Number(s.market_cap || 0) <= 10_000_000_000 && typeof s.inst_own_pct === "number" && s.inst_own_pct < 35)
    .sort((a, b) => Number(a.inst_own_pct) - Number(b.inst_own_pct))
    .slice(0, 6);

  const forcedSellSetups = mergedUniverse
    .filter(s => s.safety?.passed && Number(s.valuation?.roe_pct || 0) >= 15 && Number(s.price) > 0 && Number(s.technicals?.low_52w) > 0 && Number(s.price) <= Number(s.technicals.low_52w) * 1.12 && (Number(s.technicals?.rsi14 || 50) <= 35 || String(s.technicals?.wyckoff_signal || "").includes("SPRING")))
    .sort((a, b) => Number(a.technicals?.rsi14 || 50) - Number(b.technicals?.rsi14 || 50))
    .slice(0, 6);

  const forcedBuySetups = mergedUniverse
    .filter(s => s.safety?.passed && Number(s.price) > 0 && Number(s.technicals?.high_52w) > 0 && Number(s.price) >= Number(s.technicals.high_52w) * 0.95 && Number(s.price) > Number(s.technicals?.sma50 || 0) && ((typeof s.short_float_pct === "number" && s.short_float_pct >= 12) || Number(s.technicals?.wyckoff_vol_ratio || 0) >= 1.35))
    .sort((a, b) => Number(b.short_float_pct || 0) - Number(a.short_float_pct || 0))
    .slice(0, 6);

  const shortSqueezeSetups = mergedUniverse
    .filter(s =>
      typeof s.short_float_pct === "number" &&
      s.short_float_pct >= 15 &&
      (s.days_to_cover == null || Number(s.days_to_cover) >= 3.5) &&
      Number(s.price) > Number(s.technicals?.sma50 || 0) &&
      Number(s.technicals?.wyckoff_vol_ratio || 0) >= 1.25
    )
    .sort((a, b) => Number(b.short_float_pct || 0) - Number(a.short_float_pct || 0))
    .slice(0, 6);

  
    const insiderBuySetups = mergedUniverse
    .filter(s => Number(s.governance?.net_insider_buys ?? s.catalysts?.net_insider_buys ?? s.net_insider_buys ?? 0) >= 2)
    .sort((a, b) => Number(b.governance?.net_insider_buys ?? b.catalysts?.net_insider_buys ?? b.net_insider_buys ?? 0) - Number(a.governance?.net_insider_buys ?? a.catalysts?.net_insider_buys ?? a.net_insider_buys ?? 0))
    .slice(0, 6);
  
  const valueSetups = mergedUniverse
    .filter(s => (s.valuation?.would_buffett_buy || s.valuation?.would_munger_buy) && s.safety?.passed && Number(s.valuation?.margin_of_safety_pct ?? 0) > 0)
    .sort((a, b) => (Number(b.valuation?.margin_of_safety_pct) || -999) - (Number(a.valuation?.margin_of_safety_pct) || -999))
    .slice(0, 6);

  const pullbackSetups = mergedUniverse
    .filter(s => s.safety?.passed && Number(s.price) >= Number(s.technicals?.sma200 || 0) * 0.98 && Number(s.technicals?.rsi2 ?? 50) <= 15)
    .sort((a, b) => Number(a.technicals?.rsi2 ?? 50) - Number(b.technicals?.rsi2 ?? 50))
    .slice(0, 6);

    const breakoutSetups = mergedUniverse
    .filter(s => s.valuation?.would_oneil_buy)
    .slice(0, 6);

   const topUpsideOddsSetups = mergedUniverse
    .filter(s => {
      const eo = s.empirical_odds;
      if (!eo || typeof eo.up_pct !== "number") return false;
      const cat = s.catalysts || {};
      const dEarn = cat.days_to_earnings;
      const safeEarnings = dEarn == null || dEarn < 0 || dEarn > 20;
      const macroStress = Number(telemetry?.macro?.macro_health?.score ?? 60) < 40;
      const maxDownCap = macroStress ? 18 : 25;
      const minBarrier = macroStress ? 56 : 52;
      const barrierOk = eo.target_before_stop_pct == null || eo.target_before_stop_pct >= minBarrier;
      return (
        s.safety?.passed &&
        !cat.dilution_risk &&
        Number(s.price) >= Number(s.technicals?.sma200 || 0) &&
        Number(eo.n_analogues || 0) >= 8 &&
        Number(eo.down_pct ?? 100) <= maxDownCap &&
        safeEarnings &&
        barrierOk
      );

    })
    .sort((a, b) => {
      const catBonus = (st) => {
        const c = st.catalysts || {};
        return (c.gov_contract ? 6 : 0) + (c.index_inclusion ? 5 : 0) + (c.buyback_window_open ? 3 : 0);
      };
      const scoreA = (a.empirical_odds.alpha_ev_pct ?? a.empirical_odds.ev_pct ?? 0) * 10 + (a.empirical_odds.up_pct - a.empirical_odds.down_pct) + catBonus(a);
      const scoreB = (b.empirical_odds.alpha_ev_pct ?? b.empirical_odds.ev_pct ?? 0) * 10 + (b.empirical_odds.up_pct - b.empirical_odds.down_pct) + catBonus(b);
      return scoreB - scoreA;
    })
    .slice(0, 8);

    const renderPills = (list, fmtFn, emptyTxt) => list.length
    ? list.map(s => {
     const ev = evalForensicRisk(s);
     const isSkull = ev.level === "BLACKLIST";
     const bdr = isSkull ? "border-rose-500/70 bg-slate-900 text-rose-200" : (ev.level === "CAUTION" ? "border-amber-500/60 bg-slate-900 text-amber-200" : "border-slate-700 bg-slate-900 text-slate-200");


        return `<button type="button" onclick="selectStockByTicker('${s.ticker}')" class="px-2 py-0.5 rounded hover:bg-slate-800 border ${bdr} text-[11px] font-bold transition">${fmtTicker(s.ticker)} <span class="text-slate-400 font-normal">${fmtFn(s)}</span></button>`;
      }).join("")
    : `<span class="text-[11px] text-slate-500">${emptyTxt}</span>`;



  if (trackedWrap) {
  const _mObj = telemetry?.macro || {};
      const _parseReg = (obj, fallback = "SIDEWAYS") => {
      const lbl = String(obj?.market_regime?.regime || obj?.regime || obj?.tsx_regime || obj?.label || "").toUpperCase();
      if (lbl.includes("BEAR") || lbl.includes("STRESS")) return "BEAR";
      if (lbl.includes("BULL") || lbl.includes("EXPANSION")) return "BULL";
      if (lbl.includes("SIDEWAYS") || lbl.includes("CHOP") || lbl.includes("NEUTRAL")) return "SIDEWAYS";
      const sc = Number(obj?.market_regime?.score ?? obj?.regime_score ?? obj?.score ?? 50);
      if (sc <= 35) return "BEAR";
      if (sc >= 65) return "BULL";
      return fallback;
    };

  const _usRegime = _parseReg(_mObj, "SIDEWAYS");
  const _caObj = _mObj?.ca_macro || telemetry?.ca_macro || _mObj?.canada || {};
  const _caRegime = _parseReg(_caObj, "SIDEWAYS");

  const _regimeMode = _usRegime;
  const _isBear = _usRegime === "BEAR";
  const _isBull = _usRegime === "BULL";

  const _us3m = Number(_mObj?.us_3m_yield ?? _mObj?.tbill_3m ?? 4.25);
  const _ca3m = Number(_mObj?.ca_macro?.boc_rate ?? _mObj?.boc_rate ?? 2.75);
  const _topEqEv = topUpsideOddsSetups.length ? Number(topUpsideOddsSetups[0]?.empirical_odds?.ev_pct ?? 0) : 0;
  const _tbillFavored = _isBear || (!_isBull && (_topEqEv < 1.2 || pullbackSetups.length === 0));

  const maPullbackSetups = mergedUniverse.filter(s => {
    const t = s.technicals || {};
    const c = s.catalysts || {};
    const p = Number(s.price || 0);
    const s20 = Number(t.sma20 || 0);
    const s50 = Number(t.sma50 || 0);
    const s200 = Number(t.sma200 || 0);
    const rsi14 = Number(t.rsi14 ?? 50);
    const nearSupport = s50 > 0 && p >= s50 * 0.985 && p <= Math.max(s20, s50) * 1.025;
    return s.safety?.passed && !c.dilution_risk && s200 > 0 && s50 > s200 && p > s200 && nearSupport && rsi14 >= 38 && rsi14 <= 56;
  }).slice(0, 6);

      const _isCaTk = s => String(s?.ticker || "").toUpperCase().endsWith(".TO");
  const _pickForRegime = (reg, poolFn) => {
    if (reg === "BULL") return poolFn([...maPullbackSetups, ...breakoutSetups]).slice(0, 4);
    if (reg === "BEAR") return poolFn(valueSetups.filter(s => Number(s.valuation?.margin_of_safety_pct ?? 0) >= 25)).slice(0, 3);
    return poolFn([...pullbackSetups, ...valueSetups]).slice(0, 4);
  };
  const _activeSetups = [
    ..._pickForRegime(_usRegime, arr => arr.filter(s => !_isCaTk(s))),
    ..._pickForRegime(_caRegime, arr => arr.filter(s => _isCaTk(s)))
  ].slice(0, 6);

  const _regIcon = r => r === "BULL" ? "🟢" : (r === "BEAR" ? "🔴" : "🟡");
  const _regRule = (flag, reg) => reg === "BULL" ? `${flag} Uptrend Pullbacks & Breakouts` : (reg === "BEAR" ? `${flag} Defensive / Deep Value ≥25% MoS Only` : `${flag} Sharp Dips & Range Value`);
  const _sameReg = _usRegime === _caRegime;
  const _playbook = {
    title: _sameReg
      ? `${_regIcon(_usRegime)} ${_usRegime} MARKET PLAYBOOK (🇺🇸 U.S. & 🇨🇦 CAN)`
      : `${_regIcon(_usRegime)} 🇺🇸 U.S.: ${_usRegime}  |  ${_regIcon(_caRegime)} 🇨🇦 CAN: ${_caRegime} — SPLIT MARKET PLAYBOOK`,
    action: _sameReg
      ? _regRule("Active Rule:", _usRegime)
      : `${_regRule("🇺🇸 U.S. Stocks:", _usRegime)}  •  ${_regRule("🇨🇦 TSX (.TO):", _caRegime)}`,
    standby: (_usRegime === "BEAR" && _caRegime === "BEAR")
      ? "Ignore: CAN SLIM & MA Pullbacks (Keep 70–90% in cash / T-bills)"
      : (_usRegime === "BEAR" ? "🇺🇸 U.S. Breakouts & MA Pullbacks LOCKED • 🇨🇦 TSX Range/Value Active" : "Ignore: Bear cash hoarding"),
    border: _usRegime === "BEAR" ? "rgba(244,63,94,0.45)" : (_usRegime === "BULL" ? "rgba(16,185,129,0.45)" : "rgba(245,158,11,0.45)"),
    bg: _usRegime === "BEAR" ? "linear-gradient(135deg, rgba(244,63,94,0.12), rgba(15,23,42,0.85))" : (_usRegime === "BULL" ? "linear-gradient(135deg, rgba(16,185,129,0.12), rgba(15,23,42,0.85))" : "linear-gradient(135deg, rgba(245,158,11,0.12), rgba(15,23,42,0.85))"),
    accent: _usRegime === "BEAR" ? "#fda4af" : (_usRegime === "BULL" ? "#6ee7b7" : "#fcd34d")
  };


      window._latestMacroRegime = _usRegime;
      window._latestUsRegime = _usRegime;
      window._latestCaRegime = _caRegime;
      
      const _simRegimePillsHtml = Object.entries(STRATEGY_REGIME_MAP).map(([sKey, cfg]) => {
        const stObj = getStrategySplitStatus(sKey);
        const st = stObj.split
          ? "background:#451a03;color:#fcd34d;border:1px solid #f59e0b;"
          : stObj.active
            ? "background:#064e3b;color:#6ee7b7;border:1px solid #10b981;"
            : "background:#0f172a;color:#94a3b8;border:1px solid #334155;text-decoration:line-through;";
        return `<button type="button" style="${st}" onclick="window._toggleStrategyRegime('${sKey}', 'renderWatchlist')" title="Best in ${cfg.fit.join("/")} • Click to toggle" class="px-2 py-0.5 rounded-full text-[10px] font-bold transition">${cfg.label}: ${stObj.badge}</button>`;
      }).join("");

  const isTrackedHidden = Boolean(panelCollapsed.tracked);
  trackedWrap.innerHTML = `
   
    <div class="mb-5 bg-slate-950/90 border border-slate-800 rounded-xl p-3.5 space-y-3 shadow-lg">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
        <div class="text-[11px] font-extrabold uppercase tracking-wider text-slate-300">Live Universe Scans <span class="text-slate-500 font-semibold">(${mergedUniverse.length} Audited Stocks)</span></div>
        <div class="text-[11px] font-bold text-slate-400">3M Risk-Free Benchmark: <span class="text-emerald-300">CAD ${_ca3m.toFixed(2)}%</span> • <span class="text-sky-300">USD ${_us3m.toFixed(2)}%</span></div>
      </div>

      <div style="background:${_playbook.bg}; border:1px solid ${_playbook.border};" class="rounded-xl p-3 space-y-2.5 text-xs shadow-inner">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span style="color:${_playbook.accent};" class="font-extrabold text-[13px] tracking-tight">${_playbook.title}</span>
          <span class="px-2 py-0.5 rounded-full bg-slate-900/90 border border-slate-700/80 text-[10px] text-slate-300 font-bold">${_playbook.standby}</span>
        </div>
                  <div class="flex flex-wrap items-center gap-1.5 bg-slate-950/60 border border-slate-800/80 rounded-lg px-2.5 py-2">
                  <span class="text-[11px] font-extrabold text-white mr-1">Simulator Sync (${_sameReg ? _usRegime : `🇺🇸 ${_usRegime} / 🇨🇦 ${_caRegime}`}):</span>

            ${_simRegimePillsHtml}
          </div>

        <div class="text-slate-200 text-[11px] leading-relaxed">${_playbook.action}</div>

        <div class="flex flex-wrap items-center gap-2 bg-slate-950/60 border border-slate-800/80 rounded-lg px-2.5 py-2">
          <span class="text-[11px] font-extrabold text-white">👉 Stocks Fitting Today's Strategy:</span>
            ${_activeSetups.filter(s => evalForensicRisk(s).level !== "BLACKLIST").length
            ? renderPills(_activeSetups.filter(s => evalForensicRisk(s).level !== "BLACKLIST"), s => pullbackSetups.some(p => p.ticker === s.ticker) ? `(2-Day Dip • RSI2 ${s.technicals?.rsi2})` : `(On Sale • MoS ${s.valuation?.margin_of_safety_pct ?? "N/A"}%)`, "")
            : `<span class="text-[11px] text-amber-200 font-semibold">None today — keep 100% of trade cash parked below</span>`}

        </div>

        ${_tbillFavored ? `
        <div class="bg-slate-950/75 border border-amber-500/30 rounded-lg p-2.5 space-y-1.5 text-[11px]">
          <div class="font-extrabold text-amber-300">🏦 Idle Cash Parking (Zero Lock-Up • Accrues Daily • TFSA / RRSP Eligible)</div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2 text-slate-300">
            <div class="bg-slate-900/80 border border-slate-800 rounded px-2.5 py-1.5">
              <div class="font-bold text-white">$0 Commission (TD Mutual Funds Ticket • T+1 Cash):</div>
              <div>CAD: <span class="text-emerald-300 font-extrabold">TDB8150</span> (~2.30%) &nbsp;•&nbsp; USD: <span class="text-sky-300 font-extrabold">TDB8152</span> (~3.65%) <span class="text-slate-400">($100 min)</span></div>
            </div>
            <div class="bg-slate-900/80 border border-slate-800 rounded px-2.5 py-1.5">
              <div class="font-bold text-white">Instant Intraday Liquidity (Stocks/ETFs Ticket • $9.99):</div>
              <div>CAD: <span class="text-emerald-300 font-extrabold">CBIL.TO</span> (${_ca3m.toFixed(2)}%) &nbsp;•&nbsp; USD: <span class="text-sky-300 font-extrabold">SGOV</span> (${_us3m.toFixed(2)}%) <span class="text-slate-400">(1 share min)</span></div>
            </div>
          </div>
        </div>` : ""}
      </div>


      <div style="display: grid; grid-template-columns: max-content 1fr; column-gap: 2rem; row-gap: 0.5rem; align-items: start;" class="text-xs">
        ${maPullbackSetups.length ? `<span class="text-teal-300 font-bold" style="white-space: nowrap; padding-top: 0.15rem;">📈 MA Pullback Trend${_regimeMode === "BULL" ? " ★" : ""}:</span>
        <div class="flex flex-wrap items-center justify-start gap-1.5">
          ${renderPills(maPullbackSetups, s => `(50SMA $${Number(s.technicals?.sma50).toFixed(2)} • RSI ${Math.round(Number(s.technicals?.rsi14 ?? 50))})`, "")}
        </div>` : ""}

        ${valueSetups.length ? `<span class="text-emerald-400 font-bold" style="white-space: nowrap; padding-top: 0.15rem;">💎 Buffett/Munger Value:</span>
        <div class="flex flex-wrap items-center justify-start gap-1.5">
          ${renderPills(valueSetups, s => `(MoS ${s.valuation?.margin_of_safety_pct ?? "N/A"}%)`, "")}
        </div>` : ""}

        ${pullbackSetups.length ? `<span class="text-sky-400 font-bold" style="white-space: nowrap; padding-top: 0.15rem;">📉 RSI(2) ≤ 15 Pullback:</span>
        <div class="flex flex-wrap items-center justify-start gap-1.5">
          ${renderPills(pullbackSetups, s => `(RSI2: ${s.technicals?.rsi2})`, "")}
        </div>` : ""}

        ${breakoutSetups.length ? `<span class="text-amber-300 font-bold" style="white-space: nowrap; padding-top: 0.15rem;">🚀 O'Neil CAN SLIM:</span>
        <div class="flex flex-wrap items-center justify-start gap-1.5">
          ${renderPills(breakoutSetups, s => `($${Number(s.price).toFixed(2)})`, "")}
        </div>` : ""}

        ${blindSpotSetups.length ? `<span class="text-cyan-300 font-bold" style="white-space: nowrap; padding-top: 0.15rem;">💎 Institutional Blind Spot:</span>
        <div class="flex flex-wrap items-center justify-start gap-1.5">
        ${renderPills(blindSpotSetups, s => {
      const cat = s.catalysts || {};
      const isOverlap = Boolean(s.valuation?.would_oneil_buy) || topUpsideOddsSetups.some(x => x.ticker === s.ticker) || Boolean(cat.gov_contract || cat.index_inclusion || cat.buyback_window_open);
      return `($${(Number(s.market_cap)/1e9).toFixed(1)}B • Inst ${s.inst_own_pct}%)${isOverlap ? " ⭐" : ""}`;
    }, "")}


        </div>` : ""}

        ${forcedSellSetups.length ? `<span class="text-purple-300 font-bold" style="white-space: nowrap; padding-top: 0.15rem;">📉 Forced Selling Dip:</span>
        <div class="flex flex-wrap items-center justify-start gap-1.5">
          ${renderPills(forcedSellSetups, s => `(RSI ${Number(s.technicals?.rsi14 || 0).toFixed(0)})`, "")}
        </div>` : ""}

        ${forcedBuySetups.length ? `<span class="text-emerald-300 font-bold" style="white-space: nowrap; padding-top: 0.15rem;">🚀 Forced Buying Flow:</span>
        <div class="flex flex-wrap items-center justify-start gap-1.5">
          ${renderPills(forcedBuySetups, s => typeof s.short_float_pct === "number" ? `(Short ${s.short_float_pct}%)` : `(Vol ${Number(s.technicals?.rel_vol || 0).toFixed(1)}x)`, "")}
        </div>` : ""}

        ${shortSqueezeSetups.length ? `<span class="text-rose-300 font-bold" style="white-space: nowrap; padding-top: 0.15rem;">🗜️ Short Squeeze Watch:</span>
        <div class="flex flex-wrap items-center justify-start gap-1.5">
          ${renderPills(shortSqueezeSetups, s => `(Short ${s.short_float_pct}%${s.days_to_cover != null ? ` • ${s.days_to_cover}d DTC` : ""})`, "")}
        </div>` : ""}

        ${insiderBuySetups.length ? `<span class="text-amber-200 font-bold" style="white-space: nowrap; padding-top: 0.15rem;">🔥 Insider Cluster Buy:</span>
        <div class="flex flex-wrap items-center justify-start gap-1.5">
          ${renderPills(insiderBuySetups, s => `(${s.governance?.net_insider_buys ?? s.catalysts?.net_insider_buys ?? s.net_insider_buys} buys)`, "")}
        </div>` : ""}
        ${topUpsideOddsSetups.length ? `<span class="text-emerald-300 font-bold" style="white-space: nowrap; padding-top: 0.15rem;">📈 Top 20D Upside Odds:</span>
        <div class="flex flex-wrap items-center justify-start gap-1.5">
          ${renderPills(topUpsideOddsSetups, s => `(Up ${s.empirical_odds.up_pct}% • Down ${s.empirical_odds.down_pct}%)`, "")}
        </div>` : ""}


        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div class="flex items-center gap-2">
          <h2 class="text-xs font-bold tracking-wider text-slate-400 uppercase">MY TRACKED HOLDINGS</h2>
          <span id="trackedCountBadge" class="px-2 py-0.5 text-[10px] font-bold rounded bg-indigo-950 text-indigo-300 border border-indigo-700/60">PHONE ALERTS ACTIVE • ${trackedTickers.length}/6</span>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" onclick="trackedTickers=[...DEFAULT_TRACKED_TICKERS];saveTracked();" class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-300 hover:text-white transition cursor-pointer">Reset Default 6</button>
          <button type="button" onclick="togglePanelSection('tracked', renderWatchlist)" class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 transition cursor-pointer">${isTrackedHidden ? "Show" : "Hide"}</button>
        </div>
      </div>
      <div id="trackedGrid" class="${isTrackedHidden ? "hidden" : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"}"></div>
    `;
  }

  const lookupBtn = document.getElementById("btnLookup");
  if (lookupBtn && !document.getElementById("btnTrackTicker")) {
    const trackBtn = document.createElement("button");
    trackBtn.id = "btnTrackTicker";
    trackBtn.type = "button";
    trackBtn.className = "bg-indigo-600 hover:bg-indigo-500 text-white font-semibold px-4 py-2.5 rounded-xl text-sm transition whitespace-nowrap";
    trackBtn.textContent = `+ Track Alert (${trackedTickers.length}/6)`;
    trackBtn.addEventListener("click", () => addTrackedTicker(document.getElementById("tickerInput").value));
    lookupBtn.parentNode.insertBefore(trackBtn, lookupBtn.nextSibling);
  }

  const badge = document.getElementById("trackedCountBadge");
  if (badge) badge.textContent = `PHONE ALERTS ACTIVE • ${trackedTickers.length}/6`;
  updateTrackBtnLabel();

  const trackedItems = trackedTickers
    .map(tk => liveCache[tk])
    .filter(s => s && (!divOnly || s.dividend.is_payer));

  const trackedGrid = document.getElementById("trackedGrid");
  if (trackedGrid && !panelCollapsed.tracked) {
    trackedGrid.innerHTML = trackedItems.length > 0
      ? trackedItems.map(s => buildStockCard(s, true)).join("")
      : `<div class="col-span-full text-xs text-slate-500 bg-slate-900/60 border border-slate-800 rounded-xl p-4">No tracked stocks match current filter (or 0/6 slots used). Search a ticker above and click <strong>+ Track Alert</strong>.</div>`;
  }

  const headerRow = mainGrid?.previousElementSibling;
  if (headerRow) {
    headerRow.classList.add("flex", "items-center", "justify-between", "w-full");
    let wlToggleBtn = document.getElementById("btnToggleWatchlistGrid");
    if (!wlToggleBtn) {
      wlToggleBtn = document.createElement("button");
      wlToggleBtn.id = "btnToggleWatchlistGrid";
      wlToggleBtn.type = "button";
      wlToggleBtn.className = "ml-auto px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 transition cursor-pointer";
      wlToggleBtn.addEventListener("click", () => togglePanelSection("watchlist", renderWatchlist));
      headerRow.appendChild(wlToggleBtn);
    }
    wlToggleBtn.textContent = panelCollapsed.watchlist ? "Show" : "Hide";
  }

  if (mainGrid) {
    if (panelCollapsed.watchlist) {
      mainGrid.classList.add("hidden");
    } else {
      mainGrid.classList.remove("hidden");
      const dailyItems = (telemetry?.watchlist || [])
        .map(s => ({ ...(liveCache[s.ticker] || {}), ...s }))
        .filter(s => s && (!divOnly || s.dividend?.is_payer));
      mainGrid.innerHTML = dailyItems.map(s => buildStockCard(s, false)).join("");
    }
  }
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
    let hv20 = typeof t.hv20 === "number" ? t.hv20 : null;
  const bars = s.ohlcv || [];
  if (bars.length >= 15 && bars.some(b => b.v > 0)) {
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

  const optData = s.options || {};
  const isBearPlay = s.action_signal === "SHORT" || s.action_signal === "SELL" || getDualSignals(s).technical.signal === "SELL";
  const ocLeg = isBearPlay ? (oc?.put || {}) : (oc?.call || {});
  const optBid = Number(ocLeg.bid ?? (isBearPlay ? optData.put_bid : optData.call_bid) ?? 0);
  const optAsk = Number(ocLeg.ask ?? (isBearPlay ? optData.put_ask : optData.call_ask) ?? 0);
  const optMid = Number(ocLeg.mid ?? (isBearPlay ? optData.put_mid : optData.call_mid) ?? 0);

  const hasRealQuote = optBid > 0 && optAsk > 0 && optMid > 0;
  const spreadPct = hasRealQuote ? +(((optAsk - optBid) / optMid) * 100).toFixed(1) : null;
  const dirOdds = s.empirical_odds ? (isBearPlay ? Number(s.empirical_odds.down_pct || 0) : Number(s.empirical_odds.up_pct || 0)) : null;

  let slippageBadge = "";
  if (spreadPct !== null) {
    const isHigh = spreadPct > 15;
    const isMod = spreadPct >= 8 && spreadPct <= 15;
    const cls = isHigh
      ? "bg-rose-950/90 text-rose-300 border-rose-700/70"
      : isMod
      ? "bg-amber-950/90 text-amber-300 border-amber-700/70"
      : "bg-emerald-950/90 text-emerald-300 border-emerald-700/70";
    const label = isHigh ? `HIGH SLIPPAGE (${spreadPct}%)` : isMod ? `MOD SPREAD (${spreadPct}%)` : `TIGHT SPREAD (${spreadPct}%)`;
    const oddsNote = dirOdds !== null
      ? (isHigh && dirOdds < 60
          ? `<span class="text-rose-400 ml-1">• Spread exceeds ${dirOdds}% directional edge (use shares)</span>`
          : `<span class="text-slate-400 ml-1">• ${dirOdds}% ${isBearPlay ? "Down" : "Up"} odds clears friction</span>`)
      : "";
    slippageBadge = `<div class="mt-1.5 flex flex-wrap items-center gap-1 text-[10px]">
      <span class="px-1.5 py-0.5 rounded font-bold border ${cls}">${label}</span>
      ${oddsNote}
    </div>`;
  } else if (s.currency === "CAD" || !optData.source || optData.source === "theoretical") {
    const oddsNote = dirOdds !== null ? ` • ${dirOdds}% ${isBearPlay ? "Down" : "Up"} odds (check MX/US limit spread)` : "";
    slippageBadge = `<div class="mt-1.5 text-[10px] text-slate-400">
      <span class="px-1.5 py-0.5 rounded font-bold border bg-slate-900 text-slate-300 border-slate-700">MODEL QUOTE (NO LIVE SPREAD)</span>${oddsNote}
    </div>`;
  }

  const thorpHtml = `
    <div class="mt-2 pt-2 border-t border-indigo-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
      <div><span class="text-indigo-300 font-semibold">Ed Thorp Vol Edge:</span> <span class="text-slate-300">${volEdgeText}</span></div>
      <div><span class="text-emerald-300 font-semibold">¼-Kelly Allocation:</span> <span class="text-slate-200 font-bold">${quarterKellyPct}% of portfolio</span></div>
    </div>
    ${slippageBadge}
  `;

  
   return `
    <div class="md:col-span-3 flip-wrap" id="optFlipBox">
      <div class="flip-inner h-full">
        <div class="flip-front bg-slate-950 border border-indigo-900/60 rounded-xl p-3.5 space-y-1.5 h-full">
          <div class="flex items-center justify-between gap-2">
            <div class="font-bold text-white text-sm">4. Optimal Options & ATR Playbook</div>
            <div class="flex items-center gap-1.5">
              <button type="button" onclick="document.getElementById('optFlipBox').classList.add('is-flipped')" style="background:#1e1b4b;color:#a5b4fc;border:1px solid #4338ca;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:700;cursor:pointer;">Chart ↻</button>
              <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${badgeClass}">${isTFSA ? "TFSA" : "MARGIN"}</span>
            </div>
          </div>
            ${s.adaptive_regime ? `<div class="flex flex-wrap items-center gap-1.5 text-[10px] pt-0.5">
            <span class="px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-700/60 font-semibold">5Y+ Core: ${s.adaptive_regime.core_stance}</span>
            <span class="px-1.5 py-0.5 rounded bg-sky-950/80 text-sky-300 border border-sky-700/60 font-semibold">Tactical: ${s.adaptive_regime.tactical_stance}</span>
          </div>` : ""}
          <div class="font-bold text-indigo-300 text-xs">${strategy} <span class="text-slate-400 font-normal">(${dte})</span></div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 text-xs">
            <div>Leg / Entry: <strong>${leg1}</strong></div>
            <div>Scale / Hedge: <strong>${leg2}</strong></div>
            <div class="text-slate-300">${plan}</div>
          </div>

          ${chainHtml}
          ${thorpHtml}
        </div>
        <div class="flip-back bg-slate-950 border border-indigo-900/60 rounded-xl p-3.5">
          <div class="flex items-center justify-between gap-2 mb-2">
            <div class="font-bold text-white text-sm">4. Options Payoff & Chain</div>
            <button type="button" onclick="document.getElementById('optFlipBox').classList.remove('is-flipped')" style="background:#1e293b;color:#e2e8f0;border:1px solid #334155;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:700;cursor:pointer;">← Playbook</button>
          </div>
          ${buildOptionsChartHtml(s)}
        </div>
      </div>
    </div>
  `;

}

function buildWebBrokerTicketCard(s) {
  const px = Number(s.price || 0);
  if (!px) return "";
  const atr = Number(s.technicals?.atr14 || px * 0.03);
  const stopDist = +(2 * atr).toFixed(2);
  const isCAD = /\.(TO|V)$/i.test(s.ticker || "");
  const iv = Number(s.options?.iv_pct ?? 0), hv = Number(s.technicals?.hv20_pct ?? 0);

    window._toggleWbMode = () => {
    const mode = document.getElementById("wbModeSelect")?.value || "STOCK";
    document.getElementById("wbStockFields").style.display = mode === "STOCK" ? "block" : "none";
    document.getElementById("wbOptionFields").style.display = (mode === "CALL" || mode === "PUT") ? "block" : "none";
    document.getElementById("wbCashFields").style.display = mode === "CASH" ? "block" : "none";
    window._recalcWbTicket();
  };

  window._recalcWbTicket = () => {
    const mode = document.getElementById("wbModeSelect")?.value || "STOCK";
    const $ = id => document.getElementById(id);
    if (mode === "STOCK") {
      const sh = Math.max(1, +($("wbSharesInput")?.value || 100)), ep = Math.max(0.01, +($("wbEntryInput")?.value || px));
      const lots = Math.floor(sh / 100);
      $("wbCostTitle").textContent = "Total Cost (+ $9.99 Comm.)";
      $("wbValCost").textContent = `$${(sh * ep).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      $("wbStopTitle").textContent = "2× ATR Hard Stop-Loss";
      $("wbValStop").innerHTML = `$${(ep - stopDist).toFixed(2)} <span class="text-xs">(-$${(sh * stopDist).toFixed(0)} risk)</span>`;
      $("wbStopSub").textContent = "Set Stop-Loss in WebBroker";
      $("wbTgtTitle").textContent = "2R Profit Target";
      $("wbValTarget").innerHTML = `$${(ep + 2 * stopDist).toFixed(2)} <span class="text-xs">(+$${(sh * 2 * stopDist).toFixed(0)} gain)</span>`;
      $("wbTgtSub").textContent = "Sell call or trim zone";
      $("wbValCc").textContent = lots >= 1 ? `📞 ${sh} shs = ${lots} Covered Call${lots > 1 ? "s" : ""}${iv > 0 && hv > 0 ? ` • IV ${iv.toFixed(0)}% vs HV ${hv.toFixed(0)}%` : ""}` : `ℹ️ ${sh} shs (stock-only lot)`;
    } else if (mode === "CASH") {
      const code = ($("wbCashCode")?.value || "TDB2915").toUpperCase();
      const amt = Math.max(100, +($("wbCashAmt")?.value || 540));
      const apy = +($("wbCashApy")?.value || 4.02);
      const moInt = +(amt * (apy / 100) / 12).toFixed(2), yrInt = +(amt * (apy / 100)).toFixed(2);
      $("wbCostTitle").textContent = `${code} Principal ($10.00/Unit)`;
      $("wbValCost").textContent = `$${amt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      $("wbStopTitle").textContent = "Est. Monthly Interest";
      $("wbValStop").innerHTML = `+$${moInt.toFixed(2)} <span class="text-xs">/ mo (${apy.toFixed(2)}% APY)</span>`;
      $("wbStopSub").textContent = `${(amt / 10).toFixed(3)} units • $0 commission`;
      $("wbTgtTitle").textContent = "Est. Annual Yield";
      $("wbValTarget").innerHTML = `+$${yrInt.toFixed(2)} <span class="text-xs">/ yr</span>`;
      $("wbTgtSub").textContent = "T+1 settlement • Hold ≥30d for no fee";
      $("wbValCc").textContent = `💵 ${code} Dry Powder Reserve • Earning ~$${(yrInt / 365).toFixed(2)}/day while waiting for setups`;
    } else {
      const side = $("wbOptSide")?.value || "LONG", c = Math.max(1, +($("wbOptContracts")?.value || 1));
      const k = Math.max(0.5, +($("wbOptStrike")?.value || Math.round(px))), p = Math.max(0.0001, +($("wbOptPrem")?.value || 1.5));
      const tot = +(c * 100 * p).toFixed(2), fee = +(9.99 + c * 1.25).toFixed(2);
      const be = +(mode === "CALL" ? k + (side === "LONG" ? p : -p) : k - (side === "LONG" ? p : -p)).toFixed(2);
      $("wbCostTitle").textContent = `${side === "SHORT" ? "Credit" : "Debit"} (${side === "SHORT" ? "-" : "+"} $${fee} Fee)`;
      $("wbValCost").textContent = `$${tot.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      $("wbStopTitle").textContent = side === "SHORT" ? "Max Credit" : "Max Option Risk";
      $("wbValStop").innerHTML = `${side === "SHORT" ? "+" : "-"}$${tot.toFixed(0)} <span class="text-xs">${c}x @ $${p.toFixed(4)}</span>`;
      $("wbStopSub").textContent = `100 shs/contract`;
      $("wbTgtTitle").textContent = "Breakeven at Expiry";
      $("wbValTarget").innerHTML = `$${be.toFixed(2)} <span class="text-xs">(K $${k.toFixed(2)})</span>`;
      $("wbTgtSub").textContent = `${side === "SHORT" ? "Max profit" : "Profits"} ${mode === "CALL" === (side === "LONG") ? "above" : "below"} $${side === "SHORT" ? k.toFixed(2) : be.toFixed(2)}`;
      $("wbValCc").textContent = `⚡ ${side} ${c}x ${s.ticker} $${k.toFixed(2)} ${mode} • Fee: $9.99 + $1.25/ct`;
    }
  };


    window._logCurrentWbTrade = () => {
    const mode = document.getElementById("wbModeSelect")?.value || "STOCK";
    const list = JSON.parse(localStorage.getItem("edge_trade_journal") || "[]");
    const d = new Date().toISOString().slice(0, 10);
    if (mode === "STOCK") {
      const sh = Math.max(1, +(document.getElementById("wbSharesInput")?.value || 100));
      const ep = Math.max(0.01, +(document.getElementById("wbEntryInput")?.value || px));
      list.push({ type: "STOCK", ticker: s.ticker, shares: sh, entry: ep, stop: +(ep - stopDist).toFixed(2), target: +(ep + 2 * stopDist).toFixed(2), date: d });
      alert(`Logged ${s.ticker} (STOCK) to Trade Journal!`);
    } else if (mode === "CASH") {
      const code = (document.getElementById("wbCashCode")?.value || "TDB2915").toUpperCase();
      const amt = Math.max(100, +(document.getElementById("wbCashAmt")?.value || 540));
      const apy = +(document.getElementById("wbCashApy")?.value || 4.02);
      list.push({ type: "CASH", ticker: code, amount: amt, apy, entry: 10, date: d });
      alert(`Logged ${code} ($${amt.toFixed(2)} @ ${apy.toFixed(2)}% APY) to Trade Journal!`);
    } else {
      const side = document.getElementById("wbOptSide")?.value || "LONG", c = Math.max(1, +(document.getElementById("wbOptContracts")?.value || 1));
      const k = Math.max(0.5, +(document.getElementById("wbOptStrike")?.value || Math.round(px))), p = Math.max(0.0001, +(document.getElementById("wbOptPrem")?.value || 1.5));
      const exp = document.getElementById("wbOptExpiry")?.value || "N/A";
      list.push({ type: mode, side, ticker: s.ticker, contracts: c, strike: k, entry: p, expiry: exp, date: d });
      alert(`Logged ${s.ticker} (${mode}) to Trade Journal!`);
    }
    localStorage.setItem("edge_trade_journal", JSON.stringify(list));
    if (typeof renderLivermoreAndHeader === "function") renderLivermoreAndHeader();
  };

  return `<div style="width:100%" class="bg-slate-950 border border-indigo-500/40 rounded-xl p-4 space-y-3 shadow-lg text-xs">
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:.75rem">
      <div class="bg-slate-900/90 border border-slate-800 rounded-lg p-3 space-y-2">
        <div class="flex items-center justify-between gap-2"><span class="font-bold text-indigo-300 text-sm">📋 Order Ticket (${s.ticker})</span>
          <select id="wbModeSelect" onchange="window._toggleWbMode()" class="bg-slate-950 border border-indigo-500/50 rounded px-2 py-0.5 text-white font-bold text-[11px]"><option value="STOCK">Stock</option><option value="CALL">Call</option><option value="PUT">Put</option><option value="CASH">Cash Fund</option></select>
        </div>
        <div id="wbStockFields" class="space-y-1.5">
          <div class="flex justify-between items-center"><span>Shares:</span><input id="wbSharesInput" type="number" value="100" oninput="window._recalcWbTicket()" class="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-right text-white font-bold"/></div>
          <div class="flex justify-between items-center"><span>Entry ($):</span><input id="wbEntryInput" type="number" step="0.01" value="${px.toFixed(2)}" oninput="window._recalcWbTicket()" class="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-right text-white font-bold"/></div>
        </div>
                <div id="wbOptionFields" style="display:none" class="space-y-1.5">
          <div class="grid grid-cols-2 gap-2 items-center">
            <select id="wbOptSide" onchange="window._recalcWbTicket()" class="w-full min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-white font-bold">
              <option value="LONG">Buy</option>
              <option value="SHORT">Sell</option>
            </select>
            <label class="flex items-center justify-between gap-1 min-w-0">
              <span class="shrink-0">Cts:</span>
              <input id="wbOptContracts" type="number" value="1" oninput="window._recalcWbTicket()" class="w-full min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right text-white font-bold"/>
            </label>
          </div>
          <div class="grid grid-cols-2 gap-2 items-center">
            <label class="flex items-center justify-between gap-1 min-w-0">
              <span class="shrink-0">Strike:</span>
              <input id="wbOptStrike" type="number" step="0.5" value="${Math.round(px)}" oninput="window._recalcWbTicket()" class="w-full min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right text-white font-bold"/>
            </label>
            <label class="flex items-center justify-between gap-1 min-w-0">
              <span class="shrink-0">Prem:</span>
              <input id="wbOptPrem" type="number" step="0.0001" value="1.5000" oninput="window._recalcWbTicket()" class="w-full min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right text-white font-bold"/>
            </label>
          </div>
          <div class="flex justify-between items-center gap-2">
            <span class="shrink-0">Expiry:</span>
            <input id="wbOptExpiry" type="date" class="w-full min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-white font-bold"/>
          </div>
        </div>
        <div id="wbCashFields" style="display:none" class="space-y-1.5">
          <div class="flex justify-between items-center gap-2">
            <span class="shrink-0">Fund Code:</span>
            <input id="wbCashCode" type="text" value="TDB2915" oninput="window._recalcWbTicket()" class="w-24 min-w-0 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-right text-white font-bold uppercase"/>
          </div>
          <div class="grid grid-cols-2 gap-2 items-center">
            <label class="flex items-center justify-between gap-1 min-w-0">
              <span class="shrink-0">USD $:</span>
              <input id="wbCashAmt" type="number" step="10" value="540" oninput="window._recalcWbTicket()" class="w-full min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right text-white font-bold"/>
            </label>
            <label class="flex items-center justify-between gap-1 min-w-0">
              <span class="shrink-0">APY %:</span>
              <input id="wbCashApy" type="number" step="0.01" value="4.02" oninput="window._recalcWbTicket()" class="w-full min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-right text-white font-bold"/>
            </label>
          </div>
        </div>

      </div>

      <div class="bg-slate-900/90 border border-slate-800 rounded-lg p-3 flex flex-col justify-center">
        <div id="wbCostTitle" class="text-slate-400 text-[10px] uppercase font-bold">Total Cost (+ $9.99 Comm.)</div>
        <div id="wbValCost" class="text-white font-extrabold text-lg mt-1">$${(100 * px).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
        <div class="text-[11px] mt-1 ${isCAD ? "text-emerald-300" : "text-amber-300"}">${isCAD ? "🇨🇦 CAD Cash • Zero FX" : "🇺🇸 USD Cash Required"}</div>
      </div>
      <div class="bg-slate-900/90 border border-slate-800 rounded-lg p-3 flex flex-col justify-center">
        <div id="wbStopTitle" class="text-slate-400 text-[10px] uppercase font-bold">2× ATR Hard Stop-Loss</div>
        <div id="wbValStop" class="text-rose-300 font-extrabold text-lg mt-1">$${(px - stopDist).toFixed(2)} <span class="text-xs">(-$${(100 * stopDist).toFixed(0)} risk)</span></div>
        <div id="wbStopSub" class="text-slate-400 text-[11px] mt-1">Set Stop-Loss in WebBroker</div>
      </div>
      <div class="bg-slate-900/90 border border-slate-800 rounded-lg p-3 flex flex-col justify-center">
        <div id="wbTgtTitle" class="text-slate-400 text-[10px] uppercase font-bold">2R Profit Target</div>
        <div id="wbValTarget" class="text-emerald-300 font-extrabold text-lg mt-1">$${(px + 2 * stopDist).toFixed(2)} <span class="text-xs">(+$${(100 * 2 * stopDist).toFixed(0)} gain)</span></div>
        <div id="wbTgtSub" class="text-slate-400 text-[11px] mt-1">Sell call or trim zone</div>
      </div>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
      <div id="wbValCc" class="text-slate-200 font-semibold">📞 100 shs = 1 Covered Call${iv > 0 && hv > 0 ? ` • IV ${iv.toFixed(0)}% vs HV ${hv.toFixed(0)}%` : ""}</div>
      <button type="button" onclick="window._logCurrentWbTrade()" class="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold shadow">📌 Log Trade to Journal</button>
    </div>
  </div>`;
}

function evalForensicRisk(s) {
  if (!s || typeof s !== "object") return { level: "SAFE", fragScore: 0, montier: 0, reasons: [] };
  if (String(s.ticker || "").toUpperCase().endsWith("-UN.TO")) return { level: "SAFE", fragScore: 15, montier: 0, reasons: [] };
  const g = s.governance || {};
  const saf = s.safety || {};
  const val = s.valuation || {};

  const rawPe = s.trailing_pe ?? s.pe ?? val.trailing_pe ?? val.pe ?? s.forward_pe ?? null;
  const pe = (rawPe !== null && rawPe !== "" && !isNaN(Number(rawPe))) ? Number(rawPe) : null;
  const evEbitda = (s.ev_ebitda != null && !isNaN(Number(s.ev_ebitda))) ? Number(s.ev_ebitda) : null;
  const mos = (val.margin_of_safety_pct != null && !isNaN(Number(val.margin_of_safety_pct))) ? Number(val.margin_of_safety_pct) : null;
  const oey = (val.owner_earn_yield != null && !isNaN(Number(val.owner_earn_yield))) ? Number(val.owner_earn_yield) : null;
  const fScore = (saf.piotroski_f != null && !isNaN(Number(saf.piotroski_f))) ? Number(saf.piotroski_f) : null;
  const montier = (saf.montier_c_score != null && !isNaN(Number(saf.montier_c_score))) ? Number(saf.montier_c_score) : 0;
  const roe = (g.roe_pct != null && !isNaN(Number(g.roe_pct))) ? Number(g.roe_pct) : null;
  const shareChg = (g.share_chg_pct != null && !isNaN(Number(g.share_chg_pct))) ? Number(g.share_chg_pct) : null;
  const sbcFcf = (g.sbc_fcf_pct != null && !isNaN(Number(g.sbc_fcf_pct))) ? Number(g.sbc_fcf_pct) : null;
  const iss = (g.iss_overall != null && !isNaN(Number(g.iss_overall))) ? Number(g.iss_overall) : null;

    if (String(s.ticker || "").toUpperCase().endsWith("-UN.TO")) {
    let rPts = 10;
    const rReasons = [];
    if (shareChg !== null) {
      if (shareChg > 8) { rPts += 35; rReasons.push(`Heavy Unit Dilution +${shareChg.toFixed(1)}%`); }
      else if (shareChg > 3.5) { rPts += 18; rReasons.push(`Unit Dilution +${shareChg.toFixed(1)}%`); }
    }
    const de = (saf.debt_equity != null && !isNaN(Number(saf.debt_equity))) ? Number(saf.debt_equity) : null;
    if ((de !== null && de > 180) || (evEbitda !== null && evEbitda > 22)) {
      rPts += 30;
      rReasons.push(de !== null && de > 180 ? `High Leverage (D/E ${Math.round(de)}%)` : `Stretched EV/EBITDA ${evEbitda.toFixed(1)}x`);
    } else if ((de !== null && de > 130) || (evEbitda !== null && evEbitda > 17)) {
      rPts += 15;
    }
    if ((g.cash_conversion != null && Number(g.cash_conversion) < 0.75) || (oey !== null && oey < 3.5)) {
      rPts += 20;
      rReasons.push("Thin Cash-Flow / Payout Coverage");
    }
    if (fScore !== null && fScore <= 3) {
      rPts += 20;
      rReasons.push(`Weak Piotroski ${fScore}/9`);
    }
    const rFrag = Math.min(100, Math.round(rPts));
    const rLevel = rFrag >= 70 ? "BLACKLIST" : (rFrag >= 45 ? "CAUTION" : "SAFE");
    return { level: rLevel, fragScore: rFrag, montier: 0, reasons: rReasons };
  }


  let pts = 0;
  const reasons = [];

  // 1. Trailing Earnings & Cash-Yield Multiple Stretch (35 pts — skips if P/E is N/A)
  if (pe !== null) {
    if (pe <= 0 || pe > 100) { pts += 25; reasons.push(pe > 100 ? `P/E ${Math.round(pe)}x` : "Negative Earnings"); }
    else if (pe > 55) { pts += 15; reasons.push(`High P/E ${Math.round(pe)}x`); }
    else if (pe > 32) { pts += 6; }
  }
  if ((evEbitda !== null && (evEbitda <= 0 || evEbitda > 45)) || (oey !== null && oey < 1.2)) pts += 10;
  else if ((evEbitda !== null && evEbitda > 28) || (oey !== null && oey < 2.5)) pts += 4;

  // 2. Intrinsic Value Disconnect (25 pts)
  if (mos !== null) {
    if (mos < -65) { pts += 25; reasons.push(`Overvalued (${Math.round(mos)}% MoS)`); }
    else if (mos < -40) { pts += 12; }
    else if (mos < -15) { pts += 4; }
  }

  // 3. Share Dilution & SBC Burn (25 pts)
  if (shareChg !== null) {
    if (shareChg > 10) { pts += 13; reasons.push(`Heavy Dilution +${shareChg.toFixed(1)}%`); }
    else if (shareChg > 3) { pts += 6; reasons.push(`Dilution +${shareChg.toFixed(1)}%`); }
  }
  if (sbcFcf !== null) {
    if (sbcFcf > 30) { pts += 12; reasons.push(`High SBC/FCF ${sbcFcf.toFixed(0)}%`); }
    else if (sbcFcf > 15) { pts += 5; }
  }

  // 4. Governance & Return on Capital (15 pts)
  if (iss !== null && iss >= 8) { pts += 8; reasons.push(`ISS Governance ${iss}/10`); }
  if (roe !== null && roe < 8) { pts += 7; }

  const fragScore = Math.min(100, Math.max(0, Math.round(pts)));

  // Three-Pillar Convergence Logic
  if (montier >= 4) reasons.unshift(`Montier C-Score ${montier}/6`);
  else if (montier === 3) reasons.unshift(`Montier C-Score 3/6`);
  if (saf.beneish_flag) reasons.unshift("Beneish Accrual Flag");
  if (fScore !== null && fScore <= 3) reasons.push(`Weak Piotroski ${fScore}/9`);

  const redPillars = (montier >= 4 || saf.beneish_flag ? 1 : 0) + (fragScore >= 70 ? 1 : 0);
  const amberPillars = (montier === 3 ? 1 : 0) + (fragScore >= 55 && fragScore < 70 ? 1 : 0) + (fScore !== null && fScore <= 3 ? 1 : 0);

  let level = "SAFE";
  if (redPillars >= 1 || amberPillars >= 2) level = "BLACKLIST";
  else if (amberPillars === 1 || fragScore >= 45) level = "CAUTION";

  return { level, fragScore, montier, reasons };
}

function calcFragilityScore(s) {
  return evalForensicRisk(s).fragScore;
}

function fmtTicker(tk) {
  const clean = String(tk || "").toUpperCase();
  const s = (typeof liveCache !== "undefined" && liveCache[clean]) ? liveCache[clean] : null;
  if (!s) return clean;
  const ev = evalForensicRisk(s);
  const tip = ev.reasons.length ? ev.reasons.join(" • ") : `Fragility ${ev.fragScore}/100`;
  if (ev.level === "BLACKLIST") return `<span title="💀 BLACKLISTED: ${tip}">${clean} 💀</span>`;
  if (ev.level === "CAUTION") return `<span title="⚠️ CAUTION: ${tip}">${clean} ⚠️</span>`;
  return clean;
}

function buildFragilityGaugeHtml(s) {
  const ev = evalForensicRisk(s);
  const fScore = ev.fragScore;
  const saf = s.safety || {};
  const mScore = ev.montier;
  const mChecks = Array.isArray(saf.montier_checks) ? saf.montier_checks : [];

  const isBlacklisted = ev.level === "BLACKLIST";
  const isCaution = ev.level === "CAUTION";
  const zoneLabel = isBlacklisted ? "BLACKLISTED • HIGH RISK" : (isCaution ? "CAUTION • WATCHLIST" : "GROUNDED FUNDAMENTALS");
  const zoneColor = isBlacklisted ? "#fb7185" : (isCaution ? "#fbbf24" : "#34d399");
  const angle = -90 + (fScore / 100) * 180;

  const mBadgeCls = mScore >= 4 ? "bg-rose-500/20 text-rose-300 border-rose-500/50" : (mScore >= 2 ? "bg-amber-500/20 text-amber-300 border-amber-500/50" : "bg-emerald-500/15 text-emerald-300 border-emerald-500/40");
  const mPillsHtml = mChecks.length ? `
    <div class="grid grid-cols-2 gap-1 mt-1.5 text-[10px]">
      ${mChecks.map(c => `<div title="${c.detail}" class="px-1.5 py-0.5 rounded border ${c.flagged ? "bg-rose-950/60 border-rose-500/50 text-rose-200 font-bold" : "bg-slate-900/70 border-slate-800 text-slate-400"}">${c.flagged ? "🚩" : "✓"} ${c.step}</div>`).join("")}
    </div>` : `<div class="text-[10px] text-slate-500 mt-1">Run next GitHub Action sync to populate 6-point Montier breakdown</div>`;

  return `
    <div class="mt-2.5 pt-2.5 border-t border-slate-900 space-y-2.5">
      <div class="bg-slate-950/80 border border-slate-800/90 rounded-lg p-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-bold text-slate-300">Montier C-Score (Accounting Check)</span>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${mBadgeCls}">${mScore} / 6 ${mScore >= 4 ? "🚨 BOOK-COOKING RISK" : (mScore >= 2 ? "⚠️ WATCH" : "✅ CLEAN")}</span>
        </div>
        ${mPillsHtml}
      </div>

      <div class="flex flex-col items-center">
        <div class="w-full flex items-center justify-between text-[11px] mb-1">
          <span class="font-bold text-slate-300">Hype / Fragility Gauge (N/A-Adjusted)</span>
          <span style="color:${zoneColor};" class="font-extrabold">${fScore} / 100 • ${zoneLabel}</span>
        </div>
        <svg viewBox="0 0 220 120" class="w-52 h-28 overflow-visible">
          <defs>
            <linearGradient id="fragGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#10b981"/>
              <stop offset="50%" stop-color="#f59e0b"/>
              <stop offset="100%" stop-color="#ef4444"/>
            </linearGradient>
          </defs>
          <path d="M 20 105 A 90 90 0 0 1 200 105" fill="none" stroke="url(#fragGrad)" stroke-width="14" stroke-linecap="round"/>
          <g transform="translate(110, 105) rotate(${angle})">
            <polygon points="-3.5,0 3.5,0 0,-76" fill="#f8fafc"/>
            <circle cx="0" cy="0" r="6" fill="#f8fafc"/>
          </g>
          <text x="16" y="119" fill="#34d399" font-size="10" font-weight="800">0 SAFE</text>
          <text x="110" y="121" text-anchor="middle" fill="${zoneColor}" font-size="13" font-weight="900">${fScore}</text>
          <text x="164" y="119" fill="#fb7185" font-size="10" font-weight="800">100 HYPE</text>
        </svg>
        ${ev.reasons.length ? `<div class="text-[10px] text-center text-slate-400 mt-1">Triggers: <span class="text-slate-200 font-semibold">${ev.reasons.join(" • ")}</span></div>` : ""}
      </div>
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
            ${buildFragilityGaugeHtml(s)}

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
  const isTfsa = typeof simState !== "undefined" ? simState.mode === "TFSA" : true;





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
  const dEarn = s.catalysts?.days_to_earnings;
  const earnSoon = typeof dEarn === "number" && dEarn >= 0 && dEarn <= 7;
  const r9Pass = m.regime === "BULL" && !earnSoon;
  const r9Note = earnSoon
    ? `Earnings in ${dEarn}d — high gap uncertainty`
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

function buildSentimentChart(ticker, mScore, cScore, backendHistory) {
  const key = `sent_hist_${String(ticker || "UNK").toUpperCase()}`;
  const today = new Date().toISOString().slice(0, 10);
  let hist = Array.isArray(backendHistory) ? [...backendHistory] : [];

  try {
    const local = JSON.parse(localStorage.getItem(key) || "[]");
    local.forEach((pt) => {
      if (pt && pt.date && !hist.some((h) => h.date === pt.date)) hist.push(pt);
    });
    const idx = hist.findIndex((h) => h.date === today);
    const snap = { date: today, media: mScore, crowd: cScore };
    if (idx >= 0) hist[idx] = snap;
    else hist.push(snap);
    hist.sort((a, b) => a.date.localeCompare(b.date));
    hist = hist.slice(-30);
    localStorage.setItem(key, JSON.stringify(hist));
  } catch (_) {}

  const W = 560, H = 115, padL = 28, padR = 10, padT = 10, padB = 20;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const toY = (v) => padT + ((100 - Math.max(-100, Math.min(100, v))) / 200) * plotH;
  const zeroY = toY(0);

  const isDay1 = hist.length === 1;
  const pts = hist;
  const stepX = pts.length > 1 ? plotW / (pts.length - 1) : 0;
  const getX = (i) => isDay1 ? (padL + plotW * 0.5) : (padL + i * stepX);
  const mediaPts = pts.map((d, i) => `${getX(i).toFixed(1)},${toY(d.media).toFixed(1)}`).join(" ");
  const crowdPts = pts.map((d, i) => `${getX(i).toFixed(1)},${toY(d.crowd).toFixed(1)}`).join(" ");

  const firstLbl = hist[0]?.date?.slice(5) || "";
  const lastLbl = hist[hist.length - 1]?.date?.slice(5) || "";
  const note = isDay1 ? " • Day 1 recorded (tracking started)" : ` • ${hist.length}d history`;

  return `
    <div style="border-top:1px solid #0f172a; padding-top:10px; display:flex; flex-direction:column; gap:6px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <span style="font-size:10px; font-weight:700; letter-spacing:0.05em; text-transform:uppercase; color:#94a3b8;">
          Sentiment Over Time (-100 to +100)<span style="font-weight:400; text-transform:none; color:#64748b;">${note}</span>
        </span>
        <div style="display:flex; gap:12px; font-size:10px; font-weight:600;">
          <span style="color:#fbbf24;">● Media Tone</span>
          <span style="color:#38bdf8;">● Retail Crowd</span>
        </div>
      </div>
      <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:115px; background:rgba(2,6,23,0.65); border:1px solid #1e293b; border-radius:8px; display:block;">
        <line x1="${padL}" y1="${toY(50)}" x2="${W - padR}" y2="${toY(50)}" stroke="#1e293b" stroke-dasharray="2,3" />
        <line x1="${padL}" y1="${zeroY}" x2="${W - padR}" y2="${zeroY}" stroke="#475569" stroke-dasharray="3,3" />
        <line x1="${padL}" y1="${toY(-50)}" x2="${W - padR}" y2="${toY(-50)}" stroke="#1e293b" stroke-dasharray="2,3" />
        <text x="4" y="${padT + 6}" fill="#64748b" font-size="8">+100</text>
        <text x="14" y="${zeroY + 3}" fill="#94a3b8" font-size="8">0</text>
        <text x="4" y="${H - padB}" fill="#64748b" font-size="8">-100</text>
                ${isDay1
          ? `<line x1="${getX(0).toFixed(1)}" y1="${padT}" x2="${getX(0).toFixed(1)}" y2="${H - padB}" stroke="#334155" stroke-dasharray="2,2" />`
          : `<polyline fill="none" stroke="#fbbf24" stroke-width="2" stroke-linejoin="round" points="${mediaPts}" />
             <polyline fill="none" stroke="#38bdf8" stroke-width="2" stroke-linejoin="round" points="${crowdPts}" />`
        }
        ${pts.map((d, i) => `
          <circle cx="${getX(i).toFixed(1)}" cy="${toY(d.media).toFixed(1)}" r="${isDay1 ? 4 : 2.5}" fill="#fbbf24" />
          <circle cx="${getX(i).toFixed(1)}" cy="${toY(d.crowd).toFixed(1)}" r="${isDay1 ? 4 : 2.5}" fill="#38bdf8" />
        `).join("")}
        ${isDay1
          ? `<text x="${getX(0).toFixed(1)}" y="${H - 5}" fill="#94a3b8" font-size="8" text-anchor="middle">${firstLbl} (Day 1)</text>`
          : `<text x="${padL}" y="${H - 5}" fill="#64748b" font-size="8">${firstLbl}</text>
             <text x="${W - padR}" y="${H - 5}" fill="#64748b" font-size="8" text-anchor="end">${lastLbl}</text>`
        }

      </svg>
    </div>`;
}

function buildHypeCard(s) {
  const h = s.hype;
  if (!h) {
    return `
      <div id="hypeCardWrap" style="grid-column: 1 / -1;" class="md:col-span-3 bg-slate-950 border border-slate-800 rounded-xl p-4">
        <div class="text-[11px] font-bold tracking-wider uppercase text-slate-400 mb-1">7. Crowd &amp; Media Sentiment Radar</div>
        <div class="text-xs text-slate-500">Run sync to populate sentiment radar.</div>
      </div>`;
  }

  const mScore = Math.max(-100, Math.min(100, Number(h.media_score ?? h.score ?? 0)));
  const cScore = Math.max(-100, Math.min(100, Number(h.crowd_score ?? h.score ?? 0)));

  const badgeStyle = (sc) => {
    if (sc >= 65) return { bg: "rgba(239,68,68,0.16)", border: "rgba(239,68,68,0.45)", text: "#f87171", dot: "#ef4444" };
    if (sc >= 30) return { bg: "rgba(245,158,11,0.16)", border: "rgba(245,158,11,0.45)", text: "#fbbf24", dot: "#f59e0b" };
    if (sc <= -65) return { bg: "rgba(168,85,247,0.16)", border: "rgba(168,85,247,0.45)", text: "#c084fc", dot: "#a855f7" };
    if (sc <= -30) return { bg: "rgba(59,130,246,0.16)", border: "rgba(59,130,246,0.45)", text: "#60a5fa", dot: "#3b82f6" };
    if (sc >= 12) return { bg: "rgba(16,185,129,0.12)", border: "rgba(16,185,129,0.35)", text: "#34d399", dot: "#10b981" };
    if (sc <= -12) return { bg: "rgba(56,189,248,0.12)", border: "rgba(56,189,248,0.35)", text: "#38bdf8", dot: "#38bdf8" };
    return { bg: "rgba(148,163,184,0.10)", border: "rgba(148,163,184,0.25)", text: "#94a3b8", dot: "#94a3b8" };
  };

    const renderBar = (title, sc, lbl, leftTag, rightTag) => {
    const st = badgeStyle(sc);
    const pct = ((sc + 100) / 200) * 100;
    const sign = sc > 0 ? `+${sc}` : `${sc}`;
    return `
      <div style="display:flex; flex-direction:column; gap:6px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
          <span class="text-[11px] font-semibold text-slate-300">${title}</span>
          <span style="background:${st.bg}; border:1px solid ${st.border}; color:${st.text};"
                class="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase">
            ${esc(lbl)} (${sign})
          </span>
        </div>
        <div style="position:relative; height:14px; display:flex; align-items:center;">
          <div style="width:100%; height:8px; border-radius:9999px; background: linear-gradient(90deg, rgba(168,85,247,0.45) 0%, rgba(59,130,246,0.4) 28%, rgba(71,85,105,0.35) 50%, rgba(245,158,11,0.4) 72%, rgba(239,68,68,0.5) 100%);"></div>
          <div style="position:absolute; left:50%; top:3px; bottom:3px; width:1px; background:rgba(148,163,184,0.6);"></div>
          <div style="position:absolute; left:calc(${pct}% - 6px); top:1px; width:12px; height:12px; border-radius:9999px; background:${st.dot}; border:2px solid #ffffff; box-shadow: 0 0 8px ${st.dot};"></div>
        </div>
        <div style="display:flex; justify-content:space-between; font-size:9px; color:#64748b;">
          <span>${leftTag}</span>
          <span>0 NEUTRAL</span>
          <span>${rightTag}</span>
        </div>
      </div>`;
  };

  const volTxt = h.vol_ratio != null ? `${Number(h.vol_ratio).toFixed(2)}x` : "N/A";
  const raw5d = h.ret_5d ?? h.ret_5d_pct ?? h.pct_5d;
  const p5 = raw5d != null ? `${raw5d >= 0 ? "+" : ""}${Number(raw5d).toFixed(1)}%` : "N/A";
  const p5Color = raw5d > 0 ? "text-emerald-400" : raw5d < 0 ? "text-rose-400" : "text-slate-300";

  const rd = h.social ?? h.reddit;
  const redditTxt = rd
    ? `Top #${rd.rank} (${rd.mentions} mentions${rd.growth_24h ? `, ${rd.growth_24h >= 0 ? "+" : ""}${rd.growth_24h}% 24h` : ""})`
    : (h.reddit_rank != null ? `Top #${h.reddit_rank} (${h.reddit_mentions || 0} mentions)` : "Low / Quiet");

  const nw = h.news ?? h.news_sentiment;
  const newsCount = nw ? (nw.recent_48h ?? 0) : (h.news_48h ?? 0);
  const bullCount = nw ? (nw.bull_hits ?? 0) : (h.bull_hits ?? 0);
  const bearCount = nw ? (nw.bear_hits ?? 0) : (h.bear_hits ?? 0);
  const newsTxt = `${newsCount}/48h (${bullCount}B/${bearCount}b)`;

    const rawSkew = h.iv_skew ?? h.options_skew;
  const skewTxt = rawSkew ? esc(rawSkew) : "N/A";
  const spread = mScore - cScore;
  const spreadAbs = Math.abs(spread);
  const spreadSign = spread > 0 ? `+${spread}` : `${spread}`;

  let divState = null;
  if (mScore >= 35 && cScore <= -15) {
    divState = {
      label: "⚠️ DISTRIBUTION • BULLISH PRESS VS. SELLING TAPE (SELLING THE NEWS)",
      bg: "rgba(245,158,11,0.12)",
      border: "rgba(245,158,11,0.38)",
      color: "#fcd34d"
    };
    } else if (mScore <= -30 && cScore >= 15) {
    const volRatio = Number(s.technicals?.vol_ratio ?? s.vol_ratio ?? 0);
    const hasHeavyVol = volRatio >= 1.2;
    divState = hasHeavyVol ? {
      label: `💎 STEALTH ACCUMULATION (${volRatio.toFixed(2)}x VOL) • BEARISH PRESS VS. BUYING TAPE`,
      bg: "rgba(16,185,129,0.12)",
      border: "rgba(16,185,129,0.38)",
      color: "#6ee7b7"
    } : {
      label: `🔄 POST-WASHOUT BOUNCE (${volRatio > 0 ? volRatio.toFixed(2) + "x" : "LIGHT"} VOL) • BEARISH PRESS VS. THIN-VOL TAPE`,
      bg: "rgba(56,189,248,0.12)",
      border: "rgba(56,189,248,0.38)",
      color: "#7dd3fc"
    };

  } else if (mScore >= 55 && cScore >= 55) {
    divState = {
      label: "🔥 CROWD EUPHORIA • EXTREME CONSENSUS (BLOW-OFF RISK)",
      bg: "rgba(239,68,68,0.12)",
      border: "rgba(239,68,68,0.38)",
      color: "#fca5a5"
    };
  }

  const rawDivLabel = (typeof h.divergence === "object" && h.divergence !== null ? h.divergence.label : h.divergence);
  const finalDiv = divState || (rawDivLabel ? { label: rawDivLabel, bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.38)", color: "#fcd34d" } : null);
  const divBanner = finalDiv
    ? `<div style="background:${finalDiv.bg}; border:1px solid ${finalDiv.border}; color:${finalDiv.color}; padding:6px 10px; border-radius:6px; font-size:11px; font-weight:600; letter-spacing:0.03em;">${esc(finalDiv.label)}</div>`
    : "";

  const isTrackedPush = Array.isArray(trackedTickers) && trackedTickers.includes((s.ticker || "").toUpperCase());
  const pushBadge = isTrackedPush
    ? `<span class="px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/50 text-emerald-300 text-[10px] font-semibold">🔔 Push Armed (Tracked)</span>`
    : `<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400 text-[10px]">🔕 Watchlist-Only Push</span>`;


  const reasons = Array.isArray(h.reasons) ? h.reasons : [];
  const chipsHtml = reasons.length
    ? `<div class="flex flex-wrap gap-1.5 pt-1">
        ${reasons.map(r => `<span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] text-slate-300">${esc(r)}</span>`).join("")}
      </div>`
    : "";

  return `
    <div id="hypeCardWrap" style="grid-column: 1 / -1;" class="md:col-span-3 bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
              <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="text-[11px] font-bold tracking-wider uppercase text-slate-400">7. Crowd &amp; Media Sentiment Radar</div>
          <div class="flex items-center gap-2">
            <span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] font-semibold ${spreadAbs >= 40 ? 'text-amber-300' : 'text-slate-300'}">Spread: ${spreadSign} pts</span>
            ${pushBadge}
          </div>
        </div>


      ${divBanner}

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${renderBar("1. Media & Headline Tone", mScore, h.media_level || "NEUTRAL", "-100 BEARISH PRESS", "+100 BULLISH PRESS")}
        ${renderBar("2. Retail Crowd & Tape", cScore, h.crowd_level || "NEUTRAL", "-100 PANIC / SELLING", "+100 FRENZY / CHASING")}
      </div>

      <div class="grid grid-cols-2 md:grid-cols-4 gap-2 pt-1 border-t border-slate-900 text-[11px]">
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Volume vs 20d:</span>
          <span class="font-semibold text-slate-200">${volTxt}</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">5-Day Move:</span>
          <span class="font-semibold ${p5Color}">${p5}</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">Reddit Buzz:</span>
          <span class="font-semibold text-slate-200 truncate">${esc(redditTxt)}</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-slate-400">News Flow:</span>
          <span class="font-semibold text-slate-200">${esc(newsTxt)}</span>
        </div>
          <div class="flex justify-between gap-2 col-span-1">
          <span class="text-slate-400">Vol Spread (IV vs HV):</span>
          <span class="font-semibold text-slate-200">${skewTxt}</span>
        </div>


      </div>

      ${buildSentimentChart(s.ticker || s.symbol, mScore, cScore, h.history)}
      ${chipsHtml}
    </div>`;
}
   
function renderUniversalRedFlags(u) {
  if (!u) return "";
  if (u.status === "na") {
    return `<div class="text-[11px] text-slate-400 pt-1.5 mt-1 border-t border-slate-800/80">Filing Scan: N/A (check SEDAR+)</div>`;
  }

  const rows = [
    ["Exec Exits (18m)", u.event_filings_18m],
    ["Cash vs. Sales", u.working_capital_drain],
    ["Internal Controls", u.icfr_material_weakness],
    ["12m Survival", u.going_concern],
    ["Debt & Covenants", u.debt_maturity_and_covenants],
    ["Investigations", u.subpoenas_and_investigations]
  ];

  const meta = {
    green:   { word: "Clear",  cls: "text-emerald-300 border-emerald-700/50 bg-emerald-950/40" },
    yellow:  { word: "Review", cls: "text-amber-300 border-amber-700/50 bg-amber-950/40" },
    red:     { word: "Flag",   cls: "text-rose-300 border-rose-700/60 bg-rose-950/50" },
    unknown: { word: "N/A",    cls: "text-slate-400 border-slate-700/70 bg-slate-900/60" }
  };

  const notes = [];
  const cells = rows.map(([label, item]) => {
    const st = item?.status || "unknown";
    const m = meta[st] || meta.unknown;
    const details = [
      ...(item?.hits || []).map(h => `${h.filed} ${h.form}: ${h.note}`),
      ...(item?.alerts || []).map(a => `${a.line_item} grew +${a.excess_growth_pp.join("pp, +")}pp faster than sales`),
      ...(item?.snippets || [])
    ];
    if (details.length) notes.push(`<div><strong class="text-slate-200">${label}:</strong> ${details[0]}</div>`);
    return `
      <div class="flex items-center justify-between gap-1 px-2 py-1 rounded border text-[10px] ${m.cls}">
        <span class="text-slate-200 truncate">${label}</span>
        <strong class="shrink-0">${m.word}</strong>
      </div>
    `;
  }).join("");

  const evidence = notes.length
    ? `<details class="mt-1.5 text-[10px] text-slate-400">
         <summary class="cursor-pointer text-indigo-300 hover:text-indigo-200 font-semibold">Show flagged filing quotes (${notes.length})</summary>
         <div class="mt-1 space-y-1 p-2 rounded bg-slate-900/90 border border-slate-800 leading-snug">${notes.join("")}</div>
       </details>`
    : "";

  return `
    <div class="pt-2 mt-1.5 border-t border-slate-800/80">
      <div class="text-[10px] uppercase tracking-wider text-slate-400 mb-1">Filing Deep Scan (10-K / 10-Q / 8-K)</div>
      <div class="grid grid-cols-2 gap-1.5">${cells}</div>
      ${evidence}
    </div>
  `;
}

function selectStockByTicker(tk) {
  if (liveCache[tk]) selectStock(liveCache[tk]);
}
function buildOptionsChartHtml(s) {
  const S = Number(s.price || 0);
  if (!S) return '<div class="text-xs text-slate-400">Price unavailable for options chart.</div>';
  const cur = s.currency === "CAD" ? "CA$" : "$";
  const opt = s.options || {};
  const oc = s.options_chain || {};
  const hv = (Number(opt.hv20 || oc.hv20 || 30) / 100) || 0.30;
  const iv = (Number(oc.call?.iv_pct || oc.put?.iv_pct || opt.call_iv || opt.put_iv || opt.hv20 || 30) / 100) || hv;
  const t = (Number(oc.dte || 27)) / 365;
  const isBear = s.action_signal === "SHORT" || s.action_signal === "SELL" || getDualSignals(s).technical.signal === "SELL";
  const strike = Number(isBear ? (oc.put?.strike || opt.put_strike || S * 0.96) : (oc.call?.strike || opt.call_strike || S * 1.04));
  const prem = Number(isBear ? (oc.put?.mid || opt.put_mid || S * 0.025) : (oc.call?.mid || opt.call_mid || S * 0.025));

  const be = +(isBear ? strike - prem : strike + prem).toFixed(2);

  // Build SVG expiration P&L curve (-15% to +15% around spot)
  const minP = S * 0.85, maxP = S * 1.15;
  const pts = [];
  for (let i = 0; i <= 30; i++) {
    const p = minP + (maxP - minP) * (i / 30);
    const intrinsic = isBear ? Math.max(0, strike - p) : Math.max(0, p - strike);
    pts.push({ p, pnl: (intrinsic - prem) * 100 });
  }
  const maxLoss = -prem * 100;
  const maxGain = Math.max(...pts.map(x => x.pnl), Math.abs(maxLoss) * 1.5);
  const w = 280, h = 86, pad = 10;
  const toX = p => pad + ((p - minP) / (maxP - minP)) * (w - pad * 2);
  const toY = v => h - pad - ((v - maxLoss) / (maxGain - maxLoss)) * (h - pad * 2);
  const zeroY = toY(0);
  const poly = pts.map(pt => `${toX(pt.p).toFixed(1)},${toY(pt.pnl).toFixed(1)}`).join(" ");
  const spotX = toX(S).toFixed(1);
  const beX = toX(Math.min(maxP, Math.max(minP, be))).toFixed(1);

  // Build 5-strike Black-Scholes mini chain around current price
  const normCdf = x => {
    const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
    const sign = x < 0 ? -1 : 1;
    const z = Math.abs(x) / Math.SQRT2;
    const u = 1 / (1 + p * z);
    const y = 1 - (((((a5 * u + a4) * u) + a3) * u + a2) * u + a1) * u * Math.exp(-z * z);
    return 0.5 * (1 + sign * y);
  };
  const step = S >= 200 ? 5 : S >= 50 ? 2.5 : S >= 15 ? 1 : 0.5;
  const atm = Math.round(S / step) * step;
  const rows = [-2, -1, 0, 1, 2].map(k => {
    const K = +(atm + k * step).toFixed(2);
    const d1 = (Math.log(S / K) + 0.5 * iv * iv * t) / (iv * Math.sqrt(t));
    const d2 = d1 - iv * Math.sqrt(t);
    const callP = Math.max(0.01, S * normCdf(d1) - K * normCdf(d2));
    const putP = Math.max(0.01, K * normCdf(-d2) - S * normCdf(-d1));
    const cDel = normCdf(d1).toFixed(2);
    const pDel = (normCdf(d1) - 1).toFixed(2);
    const isAtm = k === 0;
    return `<tr class="${isAtm ? "bg-indigo-950/50 text-white font-semibold" : "text-slate-300"}">
      <td class="py-1 text-emerald-400">${cur}${callP.toFixed(2)} <span class="text-slate-500">(${cDel})</span></td>
      <td class="py-1 text-center font-mono ${isAtm ? "text-amber-300" : "text-slate-400"}">${cur}${K}</td>
      <td class="py-1 text-right text-rose-400">${cur}${putP.toFixed(2)} <span class="text-slate-500">(${pDel})</span></td>
    </tr>`;
  }).join("");

  return `
    <div class="mb-2 bg-slate-950/80 border border-slate-800 rounded p-2">
      <div class="flex justify-between text-[11px] mb-1">
        <span class="text-slate-300 font-semibold">${isBear ? "Long Put" : "Long Call"} ${cur}${strike.toFixed(2)} Payoff (27DTE)</span>
        <span class="text-amber-300">BE: ${cur}${be}</span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" class="w-full h-20 overflow-visible">
        <line x1="${pad}" y1="${zeroY.toFixed(1)}" x2="${w - pad}" y2="${zeroY.toFixed(1)}" stroke="#475569" stroke-dasharray="3 3" stroke-width="1"/>
        <line x1="${spotX}" y1="${pad}" x2="${spotX}" y2="${h - pad}" stroke="#38bdf8" stroke-dasharray="2 2" stroke-width="1"/>
        <polyline fill="none" stroke="${isBear ? "#fb7185" : "#34d399"}" stroke-width="2" points="${poly}"/>
        <circle cx="${beX}" cy="${zeroY.toFixed(1)}" r="3" fill="#fbbf24"/>
      </svg>
      <div class="flex justify-between text-[10px] text-slate-400 mt-1">
        <span>Max Risk: <b class="text-rose-400">-${cur}${(prem * 100).toFixed(0)}</b>/ct</span>
        <span class="text-sky-400">Spot: ${cur}${S.toFixed(2)}</span>
        <span>IV: <b class="text-slate-200">${(iv * 100).toFixed(1)}%</b></span>
      </div>
    </div>
    <table class="w-full text-[11px]">
      <thead>
        <tr class="text-slate-400 border-b border-slate-800">
          <th class="py-1 text-left">Call (Δ)</th>
          <th class="py-1 text-center">Strike</th>
          <th class="py-1 text-right">Put (Δ)</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function selectStock(s) {

  selectedStock = s;
  const panel = document.getElementById("detailPanel");
  panel.classList.remove("hidden");

  document.getElementById("detTitle").innerHTML = `${fmtTicker(s.ticker)} - ${s.name}`;
  document.getElementById("detSub").textContent = `${s.sector} • ${s.safety.sec_audit.jurisdiction} • Ex-Div: ${s.dividend.ex_div_date ?? "N/A"} • Earnings: ${s.catalysts.earnings_date ?? "N/A"}`;
    if (window.location.hash !== `#${s.ticker}`) {
    history.replaceState(null, "", `#${s.ticker}`);
  }

    let detTrackBtn = document.getElementById("detAddTrackedBtn");
  if (!detTrackBtn) {
    detTrackBtn = document.createElement("button");
    detTrackBtn.id = "detAddTrackedBtn";
    detTrackBtn.type = "button";
    document.getElementById("detSub").parentNode.appendChild(detTrackBtn);
  }
  const alreadyTracked = trackedTickers.includes(s.ticker);
  detTrackBtn.className = alreadyTracked
    ? "mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 text-xs font-bold"
    : "mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition cursor-pointer";
    detTrackBtn.style.backgroundColor = alreadyTracked ? "#022c22" : "#4f46e5";
  detTrackBtn.style.color = alreadyTracked ? "#6ee7b7" : "#ffffff";

  detTrackBtn.textContent = alreadyTracked
    ? `✓ In Tracked Holdings (${trackedTickers.length}/6)`
    : `+ Add ${s.ticker} to Tracked Holdings? (${trackedTickers.length}/6)`;
  detTrackBtn.onclick = alreadyTracked ? null : () => {
    addTrackedTicker(s.ticker);
    selectStock(s);
  };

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

    const isCa = String(s.ticker).endsWith(".TO") || String(s.currency).toUpperCase() === "CAD";
  const cleanTk = String(s.ticker).replace(".TO", "").toUpperCase();
  const cikNum = s.safety?.sec_audit?.universal_red_flags?.cik || (window.__cikMap && window.__cikMap[cleanTk]) || "";
  if (!isCa && !cikNum && !window.__cikMapLoaded) {
    window.__cikMapLoaded = true;
    fetch("./cik_map.json").then(r => r.ok ? r.json() : {}).then(m => {
      window.__cikMap = m || {};
      if (selectedStock && selectedStock.ticker === s.ticker && window.__cikMap[cleanTk]) selectStock(selectedStock);
    }).catch(() => {});
  }
  const filingUrl = isCa
    ? ("https://www.sedarplus" + ".ca/csa-party/records/searchRecords.html")
    : (cikNum
      ? ("https://www.sec" + `.gov/edgar/browse/?CIK=${encodeURIComponent(cikNum)}`)
      : ("https://www.sec" + `.gov/cgi-bin/browse-edgar?CIK=${encodeURIComponent(cleanTk)}&action=getcompany`));
  const filingLabel = isCa ? "SEDAR+ Filings ↗" : "SEC 10-K Footnotes ↗";

  
  document.getElementById("detMetricsGrid").innerHTML = `
            <div id="sec1CardWrap" class="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
      <div id="sec1Front" class="space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="font-bold text-white text-sm">1. Defense &amp; Audit Gate</span>
          <a href="${filingUrl}" target="_blank" rel="noopener noreferrer" class="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-indigo-400 text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 transition">${filingLabel}</a>
        </div>

        <div class="pt-0.5 flex items-center justify-between gap-2">
          <span><span onclick="window.flipSec1Card('altman')" class="underline decoration-dotted text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">${s.safety.altman_model === "Z''" ? "Altman Z''-Score" : "Altman Z-Score"}</span>:</span>
          <span onclick="window.flipSec1Card('altman')" class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-indigo-400 text-xs cursor-pointer"><strong>${s.safety.altman_z !== null && s.safety.altman_z !== undefined ? `${s.safety.altman_z} (${s.safety.altman_z >= (s.safety.altman_model === "Z''" ? 2.60 : 2.99) ? "Safe" : s.safety.altman_z >= (s.safety.altman_model === "Z''" ? 1.10 : 1.81) ? "Grey" : "Distress"})` : (/financ|bank|insur|reit|real estate|utilit|energy/i.test(s.sector || "") ? "N/A (Sector Exempt)" : "N/A (Incomplete Filing)")}</strong> <span class="text-[10px] text-slate-400 ml-1">↻</span></span>
        </div>
        <div>Interest Coverage (Moody): <strong>${s.safety.interest_coverage != null ? `${s.safety.interest_coverage}x EBIT` : "N/A"}</strong></div>
        <div class="pt-0.5 flex items-center justify-between gap-2">
          <span><span onclick="window.flipSec1Card('piotroski')" class="underline decoration-dotted text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">Piotroski F-Score</span>:</span>
          <span onclick="window.flipSec1Card('piotroski')" class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-indigo-400 text-xs cursor-pointer">${(() => {
            const f = Number(s.safety?.piotroski_f);
            if (!Number.isFinite(f)) return '<span class="text-slate-300 font-bold">N/A</span>';
            if (f >= 8) return '<span class="text-emerald-400 font-extrabold">Strong</span>';
            if (f >= 4) return '<span class="text-amber-300 font-extrabold">Average / Stable</span>';
            return '<span class="text-rose-400 font-extrabold">Weak / Safety Flag</span>';
          })()} <span class="text-[10px] text-slate-400 ml-1">↻</span></span>
        </div>
        <div class="pt-0.5 flex items-center justify-between gap-2">
          <span><span onclick="window.flipSec1Card('beneish')" class="underline decoration-dotted text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">Beneish Accrual Flag</span>:</span>
          <span onclick="window.flipSec1Card('beneish')" class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-indigo-400 text-xs cursor-pointer"><strong class="${s.safety.beneish_flag ? "text-rose-400" : "text-emerald-400"}">${s.safety.beneish_flag ? "WARNING" : "Clean"}</strong> <span class="text-[10px] text-slate-400 ml-1">↻</span></span>
        </div>
        <div>Dividend Yield / Payout: <strong>${s.dividend.yield_pct}% / ${s.dividend.payout_ratio}%</strong>${s.currency === "USD" && s.dividend.yield_pct > 0 ? ` <span class="text-[11px] text-amber-300">(TFSA: ${(s.dividend.yield_pct * 0.85).toFixed(2)}% net after 15% IRS tax)</span>` : ""}</div>
        <div class="text-slate-400 pt-1">${s.safety.sec_audit.status}</div>
        ${renderUniversalRedFlags(s.safety?.sec_audit?.universal_red_flags)}
      </div>

      <div id="sec1BackAltman" class="hidden space-y-1.5">
        <div class="flex items-center justify-between border-b border-slate-800 pb-1.5">
          <div class="text-xs font-extrabold text-white">${s.safety.altman_model === "Z''" ? "Altman Z''-Score" : "Altman Z-Score"} (${s.ticker}) — ${s.safety.altman_z != null ? s.safety.altman_z : "N/A"}</div>
          <span onclick="window.flipSec1Card('front')" class="text-[11px] text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">← Back</span>
        </div>
        <div class="text-[10px] text-slate-400">${s.safety.altman_model === "Z''" ? "Non-Mfg Thresholds: Safe ≥ 2.60 • Grey 1.10–2.59 • Distress < 1.10" : "Mfg Thresholds: Safe ≥ 2.99 • Grey 1.81–2.98 • Distress < 1.81"}</div>
        ${Array.isArray(s.safety?.altman_checks) && s.safety.altman_checks.length
          ? s.safety.altman_checks.map(c => `
              <div class="p-1.5 rounded bg-slate-900 border ${c.passed ? "border-emerald-700/50" : "border-slate-800"}">
                <div class="flex items-center justify-between text-[11px] font-bold">
                  <span class="text-white">${c.step}</span>
                  <span class="${c.passed ? "text-emerald-400" : "text-amber-300"}">${c.passed ? "✓ HEALTHY" : "⚠ WATCH"}</span>
                </div>
                <div class="text-[10px] text-slate-300 mt-0.5">${c.detail}</div>
              </div>
            `).join("")
          : `<div class="text-xs text-slate-400">${/financ|bank|insur|reit|real estate|utilit|energy/i.test(s.sector || "") ? "Altman Z-Score is exempt for Financial, REIT, Utility, and Energy balance sheets." : "Run GitHub Actions sync to load the Altman Z component breakdown."}</div>`}
      </div>

      <div id="sec1BackPiotroski" class="hidden space-y-1.5">
        <div class="flex items-center justify-between border-b border-slate-800 pb-1.5">
          <div class="text-xs font-extrabold text-white">Piotroski 9-Point Audit (${s.ticker}) — ${(() => {
            const f = Number(s.safety?.piotroski_f);
            if (!Number.isFinite(f)) return '<span class="text-slate-300">N/A</span>';
            if (f >= 8) return '<span class="text-emerald-400">Strong</span>';
            if (f >= 4) return '<span class="text-amber-300">Average / Stable</span>';
            return '<span class="text-rose-400">Weak / Safety Flag</span>';
          })()}</div>
          <span onclick="window.flipSec1Card('front')" class="text-[11px] text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">← Back</span>
        </div>
        ${Array.isArray(s.safety?.piotroski_checks) && s.safety.piotroski_checks.length
          ? s.safety.piotroski_checks.map(c => `
              <div class="p-1.5 rounded bg-slate-900 border ${c.passed ? "border-emerald-700/50" : "border-slate-800"}">
                <div class="flex items-center justify-between text-[11px] font-bold">
                  <span class="text-white">${c.step}</span>
                  <span class="${c.passed ? "text-emerald-400" : "text-rose-400"}">${c.passed ? "✓ PASS" : "✗ FAIL"}</span>
                </div>
                <div class="text-[10px] text-slate-300 mt-0.5">${c.detail}</div>
              </div>
            `).join("")
          : `<div class="text-xs text-slate-400">Run GitHub Actions sync to load the 9-point Piotroski breakdown.</div>`}
      </div>

      <div id="sec1BackBeneish" class="hidden space-y-1.5">
        <div class="flex items-center justify-between border-b border-slate-800 pb-1.5">
          <div class="text-xs font-extrabold text-white">Beneish Accruals Audit (${s.ticker}) — <span class="${s.safety.beneish_flag ? "text-rose-400" : "text-emerald-400"}">${s.safety.beneish_flag ? "WARNING" : "Clean"}</span></div>
          <span onclick="window.flipSec1Card('front')" class="text-[11px] text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">← Back</span>
        </div>
        ${Array.isArray(s.safety?.beneish_checks) && s.safety.beneish_checks.length
          ? s.safety.beneish_checks.map(c => `
              <div class="p-1.5 rounded bg-slate-900 border ${c.passed ? "border-emerald-700/50" : "border-rose-700/50"}">
                <div class="flex items-center justify-between text-[11px] font-bold">
                  <span class="text-white">${c.step}</span>
                  <span class="${c.passed ? "text-emerald-400" : "text-rose-400"}">${c.passed ? "✓ PASS" : "✗ FLAG"}</span>
                </div>
                <div class="text-[10px] text-slate-300 mt-0.5">${c.detail}</div>
              </div>
            `).join("")
          : `<div class="text-xs text-slate-400">Run GitHub Actions sync to load the Beneish accrual breakdown.</div>`}
      </div>
    </div>

              <div id="sec2CardWrap" class="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
      <div id="sec2Front" class="space-y-1.5">
        <div class="font-bold text-white text-sm">2. Quality & Intrinsic Value</div>
        ${renderDualTrafficLights(s)}
        <div class="pt-1 flex items-center justify-between">
          <span>Would <span onclick="window.flipSec2Card('buffett')" class="underline decoration-dotted text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">Buffett</span> Buy?</span>
          <span onclick="window.flipSec2Card('buffett')" class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-indigo-400 text-xs cursor-pointer">${s.valuation?.would_buffett_buy ? '<span class="text-emerald-400 font-extrabold">YES</span>' : '<span class="text-rose-400 font-extrabold">NO</span>'} <span class="text-[10px] text-slate-400 ml-1">↻</span></span>
        </div>
        <div class="pt-0.5 flex items-center justify-between">
          <span>Would <span onclick="window.flipSec2Card('munger')" class="underline decoration-dotted text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">Munger</span> Buy?</span>
          <span onclick="window.flipSec2Card('munger')" class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-indigo-400 text-xs cursor-pointer"><strong class="${s.valuation.would_munger_buy ? "text-emerald-400" : "text-rose-400"}">${s.valuation.would_munger_buy ? "YES" : "NO"}</strong> <span class="text-[10px] text-slate-400 ml-1">↻</span></span>
        </div>

        <div>Owner Earnings Yield: <strong>${s.valuation?.owner_earn_yield ?? "N/A"}%</strong> <span class="text-xs text-slate-400">(10Y Treasury: ${s.valuation?.us_10y_yield ?? "N/A"}%)</span></div>
        <div class="pt-0.5 flex items-center justify-between">
          <span>Would <span onclick="window.flipSec2Card('oneil')" class="underline decoration-dotted text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">O'Neil</span> Buy?</span>
          <span onclick="window.flipSec2Card('oneil')" class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-indigo-400 text-xs cursor-pointer">${s.valuation?.would_oneil_buy ? '<span class="text-emerald-400 font-extrabold">YES</span>' : '<span class="text-rose-400 font-extrabold">NO</span>'} <span class="text-[10px] text-slate-400 ml-1">↻</span></span>
        </div>

        <div class="pt-0.5 flex items-center justify-between">
          <span>Would <span onclick="window.flipSec2Card('chanos')" class="underline decoration-dotted text-rose-300 hover:text-rose-200 font-semibold cursor-pointer">Chanos</span> Short?</span>
          <span onclick="window.flipSec2Card('chanos')" class="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-rose-400 text-xs cursor-pointer">${s.valuation?.would_chanos_short ? '<span class="text-rose-400 font-extrabold">SHORT</span>' : '<span class="text-slate-300 font-extrabold">NO</span>'} <span class="text-[10px] text-slate-400 ml-1">↻</span></span>
        </div>

        
        <div class="mb-1"><span class="inline-block px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/40 text-indigo-300 text-[11px] font-semibold">Model: ${s.valuation.model}</span></div>
          <div>Fair Value Estimate: <strong>${s.valuation.intrinsic_value} ${s.currency}</strong>${s.valuation.net_cash_per_share > 0 ? ` <span class="text-xs text-emerald-400">(incl. +${s.valuation.net_cash_per_share} net cash/sh)</span>` : ""}</div>
          ${s.earnings_history ? `<div class="text-xs text-slate-300 pt-0.5">Earnings (ERN): <strong class="${s.earnings_history.beat_rate_pct >= 75 ? "text-emerald-400" : "text-slate-200"}">${s.earnings_history.beats}/${s.earnings_history.total} Beats (${s.earnings_history.beat_rate_pct}%)</strong>${typeof s.earnings_history.avg_1d_move_pct === "number" ? ` <span class="text-slate-400">• Avg 1D Move ±${s.earnings_history.avg_1d_move_pct}%</span>` : ""}</div>` : ""}
          ${s.peer_comps ? `<div class="text-xs text-slate-300 pt-0.5">Peer Comps (RV): <strong>Fwd P/E ${s.forward_pe ?? "N/A"}x</strong> <span class="text-slate-400">(Peers ${s.peer_comps.peer_forward_pe ?? "N/A"}x)</span> • <strong>ROE ${s.governance?.roe_pct ?? "N/A"}%</strong> <span class="text-slate-400">(Peers ${s.peer_comps.peer_roe_pct ?? "N/A"}%)</span></div>` : ""}

      </div>

      <div id="sec2BackBuffett" class="hidden space-y-2">
        <div class="flex items-center justify-between border-b border-slate-800 pb-1.5">
          <div class="text-xs font-extrabold text-white">Would Buffett Buy ${s.ticker}? — <span class="${s.valuation?.would_buffett_buy ? "text-emerald-400" : "text-rose-400"}">${s.valuation?.would_buffett_buy ? "YES" : "NO"}</span></div>
          <span onclick="window.flipSec2Card('front')" class="text-[11px] text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">← Back</span>
        </div>
        ${Array.isArray(s.valuation?.buffett_checks) && s.valuation.buffett_checks.length
          ? s.valuation.buffett_checks.map(c => `
              <div class="p-2 rounded bg-slate-900 border ${c.passed ? "border-emerald-700/50" : "border-slate-800"}">
                <div class="flex items-center justify-between text-[11px] font-bold">
                  <span class="text-white">${c.step}</span>
                  <span class="${c.passed ? "text-emerald-400" : "text-rose-400"}">${c.passed ? "✓ PASS" : "✗ FAIL"}</span>
                </div>
                <div class="text-[10px] text-slate-300 mt-0.5">${c.detail}</div>
              </div>
            `).join("")
          : `<div class="text-xs text-slate-400">Run GitHub Actions sync to load Owner Earnings & 4-Step checks.</div>`}
      </div>

            <div id="sec2BackMunger" class="hidden space-y-1.5">
        <div class="flex items-center justify-between border-b border-slate-800 pb-1.5">
          <div class="text-xs font-extrabold text-white">Munger Compounder Audit (${s.ticker}) — <span class="${s.valuation.would_munger_buy ? "text-emerald-400" : "text-rose-400"}">${s.valuation.would_munger_buy ? "YES" : "NO"}</span></div>
          <span onclick="window.flipSec2Card('front')" class="text-[11px] text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">← Back</span>
        </div>
        ${Array.isArray(s.valuation?.munger_checks) && s.valuation.munger_checks.length
          ? s.valuation.munger_checks.map(c => `
              <div class="p-1.5 rounded bg-slate-900 border ${c.passed ? "border-emerald-700/50" : "border-slate-800"}">
                <div class="flex items-center justify-between text-[11px] font-bold">
                  <span class="text-white">${c.step}</span>
                  <span class="${c.passed ? "text-emerald-400" : "text-rose-400"}">${c.passed ? "✓ PASS" : "✗ FAIL"}</span>
                </div>
                <div class="text-[10px] text-slate-300 mt-0.5">${c.detail}</div>
              </div>
            `).join("")
          : `<div class="text-xs text-slate-400">Run GitHub Actions sync to load Munger breakdown.</div>`}
      </div>


      <div id="sec2BackOneil" class="hidden space-y-1.5">
        <div class="flex items-center justify-between border-b border-slate-800 pb-1.5">
          <div class="text-xs font-extrabold text-white">Would O'Neil Buy ${s.ticker}? — <span class="${s.valuation?.would_oneil_buy ? "text-emerald-400" : "text-rose-400"}">${s.valuation?.would_oneil_buy ? "YES" : "NO"}</span></div>
          <span onclick="window.flipSec2Card('front')" class="text-[11px] text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">← Back</span>
        </div>
        ${Array.isArray(s.valuation?.oneil_checks) && s.valuation.oneil_checks.length
          ? s.valuation.oneil_checks.map(c => `
              <div class="p-1.5 rounded bg-slate-900 border ${c.passed ? "border-emerald-700/50" : "border-slate-800"}">
                <div class="flex items-center justify-between text-[11px] font-bold">
                  <span class="text-white">${c.step}</span>
                  <span class="${c.passed ? "text-emerald-400" : "text-rose-400"}">${c.passed ? "✓ PASS" : "✗ FAIL"}</span>
                </div>
                <div class="text-[10px] text-slate-300 mt-0.5">${c.detail}</div>
              </div>
            `).join("")
          : `<div class="text-xs text-slate-400">Run GitHub Actions sync to load CAN SLIM 7-letter checks.</div>`}
      </div>

            <div id="sec2BackChanos" class="hidden space-y-1.5">
        <div class="flex items-center justify-between border-b border-slate-800 pb-1.5">
          <div class="text-xs font-extrabold text-white">Would Chanos Short ${s.ticker}? — <span class="${s.valuation?.would_chanos_short ? "text-rose-400" : "text-slate-300"}">${s.valuation?.would_chanos_short ? "SHORT" : "NO"}</span></div>
          <span onclick="window.flipSec2Card('front')" class="text-[11px] text-indigo-300 hover:text-indigo-200 font-semibold cursor-pointer">← Back</span>
        </div>
        ${Array.isArray(s.valuation?.chanos_checks) && s.valuation.chanos_checks.length
          ? s.valuation.chanos_checks.map(c => `
              <div class="p-1.5 rounded bg-slate-900 border ${c.passed ? "border-rose-700/60" : "border-slate-800"}">
                <div class="flex items-center justify-between text-[11px] font-bold">
                  <span class="text-white">${c.step}</span>
                  <span class="${c.passed ? "text-rose-400" : "text-slate-400"}">${c.passed ? "⚠ SHORT FLAG" : "✓ SAFE"}</span>
                </div>
                <div class="text-[10px] text-slate-300 mt-0.5">${c.detail}</div>
              </div>
            `).join("")
          : `<div class="text-xs text-slate-400">Run GitHub Actions sync to load Jim Chanos forensic short checks.</div>`}
      </div>

    </div>

              


    <div class="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
      <div class="font-bold text-white text-sm">3. Technicals & Volume POC</div>
      <div>50-SMA / 200-SMA: <strong>${s.technicals.sma50} / ${s.technicals.sma200}</strong></div>
      <div>RSI(2) / RSI(14) / ATR(14): <strong>${s.technicals.rsi2} / ${s.technicals.rsi14} / ${s.technicals.atr14}</strong></div>
      <div>Volume Profile POC: <strong class="text-amber-400">${s.technicals.volume_poc}</strong></div>
      <div>Wyckoff Tape (20D): <strong class="${String(s.technicals.wyckoff_signal || "").startsWith("ACCUMULATION") ? "text-emerald-400" : (String(s.technicals.wyckoff_signal || "").startsWith("DISTRIBUTION") ? "text-rose-400" : "text-slate-200")}">${s.technicals.wyckoff_signal || "NEUTRAL TAPE"} ${s.technicals.wyckoff_vol_ratio ? `(${s.technicals.wyckoff_vol_ratio}x Up/Dn)` : ""}</strong></div>
      <div>Darvas 20D Box: <strong>${s.technicals.darvas_low} – ${s.technicals.darvas_high}</strong></div>
      <div>Gann 50% Swing Midpoint: <strong>${s.technicals.high_52w && s.technicals.low_52w ? ((s.technicals.high_52w + s.technicals.low_52w) / 2).toFixed(2) : "N/A"}</strong></div>
      <div>14-Methods Signal: <strong>${(() => { const t = s.technicals || {}; const v = s.valuation || {}; const quality = Number(v.roe_pct || 0) >= 15; const rng = t.high_52w > t.low_52w ? ((s.price - t.low_52w) / (t.high_52w - t.low_52w)) * 100 : 50; if (rng <= 25 && quality && s.safety && s.safety.passed) return "PANIC / CAPITULATION ZONE (Quality Pullback)"; if (rng <= 25 && !quality) return "WEAK EARNINGS DROP (Avoid Catching Knife)"; if (t.darvas_low && s.price <= t.darvas_low * 1.02) return "SUPPORT TEST (Tight Stop Below Low)"; if (rng >= 80) return "EXTENDED RALLY (Trail Stop)"; return rng <= 45 ? "NORMAL REACTION (Watch Exhaustion)" : "MID-RANGE SWING"; })()}</strong></div>
      <div>School Risk Guardrail: <strong>Stop ${(s.price - 2 * (s.technicals.atr14 || s.price * 0.02)).toFixed(2)} | Move to Breakeven at ${(s.price + (s.technicals.atr14 || s.price * 0.02)).toFixed(2)}</strong></div>
            <div class="pt-1 font-semibold text-sky-300">A: ${s.technicals.track_a} | B: ${s.technicals.track_b}</div>
      ${(s.empirical_odds && typeof s.empirical_odds.up_pct === "number") ? `<div class="mt-2 pt-2 border-t border-slate-800/80">
        <div class="flex items-center justify-between text-[11px] mb-1">
          <span class="text-slate-400 font-semibold">20D Empirical Odds <span class="text-slate-500">(${s.empirical_odds.regime_matched || s.empirical_odds.regime || "REGIME"} • ±${s.empirical_odds.band_pct ?? s.empirical_odds.threshold_pct}% • n=${s.empirical_odds.n_analogues ?? s.empirical_odds.n_samples})</span></span>
          <span class="font-bold"><span class="text-emerald-400">Up ${s.empirical_odds.up_pct}%</span> · <span class="text-slate-300">Chop ${s.empirical_odds.chop_pct}%</span> · <span class="text-rose-400">Down ${s.empirical_odds.down_pct}%</span></span>
        </div>
        <div class="w-full h-1.5 rounded-full overflow-hidden flex bg-slate-800">
          <div style="width:${s.empirical_odds.up_pct}%" class="bg-emerald-500"></div>
          <div style="width:${s.empirical_odds.chop_pct}%" class="bg-slate-500"></div>
          <div style="width:${s.empirical_odds.down_pct}%" class="bg-rose-500"></div>
        </div>
        ${typeof s.empirical_odds.ev_pct === "number" ? `<div class="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 mt-1.5">
          <span>20D EV: <strong class="${s.empirical_odds.ev_pct >= 0 ? "text-emerald-400" : "text-rose-400"}">${s.empirical_odds.ev_pct >= 0 ? "+" : ""}${s.empirical_odds.ev_pct}%</strong> <span class="text-slate-500">(Med +${s.empirical_odds.med_up_pct}% / ${s.empirical_odds.med_dn_pct}%)</span></span>
          ${typeof s.empirical_odds.target_before_stop_pct === "number" ? `<span>Hit +1σ Before -1σ: <strong class="${s.empirical_odds.target_before_stop_pct >= 50 ? "text-emerald-400" : "text-amber-300"}">${s.empirical_odds.target_before_stop_pct}%</strong></span>` : ""}
        </div>` : ""}
        ${(typeof s.empirical_odds.alpha_ev_pct === "number" || s.empirical_odds.vol_regime) ? `<div class="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 mt-1">
          ${typeof s.empirical_odds.alpha_ev_pct === "number" ? `<span>vs Index: <strong class="${s.empirical_odds.alpha_ev_pct >= 0 ? "text-emerald-400" : "text-rose-400"}">${s.empirical_odds.alpha_ev_pct >= 0 ? "+" : ""}${s.empirical_odds.alpha_ev_pct}% Alpha</strong> <span class="text-slate-500">(Beats ${s.empirical_odds.beat_bench_pct}%)</span></span>` : "<span></span>"}
          ${s.empirical_odds.vol_regime ? `<span>Vol: <strong class="${s.empirical_odds.vol_regime === "COMPRESSED" ? "text-sky-400" : s.empirical_odds.vol_regime === "EXPANDING" ? "text-amber-300" : "text-slate-300"}">${s.empirical_odds.vol_regime} (${s.empirical_odds.vol_comp_ratio}x)</strong></span>` : ""}
        </div>` : ""}
      </div>` : ""}

    </div>

      ${buildOptionsStrategyCard(s)}
      ${buildGovernanceCard(s)}
      ${buildWyckoff10Card(s)}
      ${buildHypeCard(s)}
      <div style="grid-column: 1 / -1; width: 100%; margin-top: 0.75rem;">${buildWebBrokerTicketCard(s)}</div>

  `;

  renderChart(s);
  renderMultiTimeframeMAChart(s);
  enrichHypeLive(s);

}

const liveHypeCache = {};
async function enrichHypeLive(s) {
  if (!s || !s.ticker) return;
  const tk = s.ticker.toUpperCase();
  const now = Date.now();
  if (liveHypeCache[tk] && now - liveHypeCache[tk].ts < 900000) {
    s.hype = liveHypeCache[tk].hype;
    const card = document.getElementById("hypeCardWrap");
    if (card && selectedStock?.ticker === s.ticker) card.outerHTML = buildHypeCard(s);
    return;
  }

    const base = structuredClone(s.hype || { score: 0, level: "DEAD QUIET", status: "slate", vol_ratio: 1, ret_5d_pct: 0, reasons: [] });
  const reasons = [...(base.reasons || [])];
  let delta = 0;

  const newsItems = Array.isArray(s.news) ? s.news : [];
  if (newsItems.length) {
    const bullRe = /\b(beats?|upgrades?|surges?|soars?|record high|raises guidance|outperform|buy rating|breakout|approval|positive|phase 3|contract win|dividend hike|buyback|bullish|rall(y|ies)|dismissed|cleared)\b/i;
    const bearRe = /\b(miss(es|ed)?|downgrades?|plunges?|slumps?|cuts guidance|lowers guidance|underperform|sell rating|lawsuit|investigation|subpoena|recall|default|dilution|offering|bearish|crash|warning|fraud)\b/i;
    let recent48h = 0, bullHits = 0, bearHits = 0;
    const cut48 = now - 172800000;
    newsItems.forEach(it => {
      const title = it.title || "";
      const pub = it.pubDate || "";
      if (pub && Date.parse(pub) >= cut48) recent48h++;
      if (bullRe.test(title)) bullHits++;
      if (bearRe.test(title)) bearHits++;
    });
    base.news_sentiment = { recent_48h: recent48h, bull_hits: bullHits, bear_hits: bearHits };
    const netTone = bullHits - bearHits;
    if (netTone >= 2) { delta += Math.min(16, netTone * 5); reasons.push(`Bullish News (+${bullHits} headlines)`); }
    else if (netTone <= -2) { delta -= Math.min(16, Math.abs(netTone) * 5); reasons.push(`Bearish News (-${bearHits} headlines)`); }
    if (recent48h >= 5) {
      delta += (netTone >= 0 ? 1 : -1) * 6;
      reasons.push(`Media Flow (${recent48h} articles/48h)`);
    }
  }

  const newScore = Math.max(-100, Math.min(100, Math.round((base.score || 0) + delta)));
  const [lvl, st] =
    newScore >= 70 ? ["CROWD FRENZY", "red"] :
    newScore >= 45 ? ["HEAVY BUZZ", "yellow"] :
    newScore >= 20 ? ["MILD OPTIMISM", "blue"] :
    newScore > 10 ? ["NORMAL (UP)", "green"] :
    newScore >= -10 ? ["DEAD QUIET", "slate"] :
    newScore > -20 ? ["NORMAL (DOWN)", "green"] :
    newScore > -45 ? ["MILD GLOOM", "indigo"] :
    newScore > -70 ? ["HEAVY FEAR", "orange"] : ["DOOM", "purple"];
  const subBand = (sc) => sc >= 65 ? "EXTREME FRENZY" : sc >= 30 ? "ELEVATED HYPE" : sc <= -65 ? "EXTREME DOOM" : sc <= -30 ? "HEAVY FEAR" : sc >= 12 ? "NORMAL (UP)" : sc <= -12 ? "NORMAL (DOWN)" : "DEAD QUIET";
  if (base.news_sentiment) {
    const nt = base.news_sentiment.bull_hits - base.news_sentiment.bear_hits;
    let mRaw = Math.max(-60, Math.min(60, nt * 14));
    if (base.news_sentiment.recent_48h >= 5) mRaw += (nt >= 0 ? 1 : -1) * Math.min(30, base.news_sentiment.recent_48h * 2);
    base.media_score = Math.max(-100, Math.min(100, Math.round(mRaw)));
    base.media_level = subBand(base.media_score);
  }
  base.crowd_score = Math.max(-100, Math.min(100, Math.round((base.crowd_score ?? base.score ?? 0) + (stData?.messages?.length ? delta : 0))));
  base.crowd_level = subBand(base.crowd_score);

  base.score = newScore;
  base.level = lvl;
  base.status = st;
  base.reasons = [...new Set(reasons)];
  s.hype = base;
  liveHypeCache[tk] = { ts: now, hype: base };

  const card = document.getElementById("hypeCardWrap");
  if (card && selectedStock?.ticker === s.ticker) card.outerHTML = buildHypeCard(s);
}


window.flipSec1Card = function(view) {
  const front = document.getElementById("sec1Front");
  const alt = document.getElementById("sec1BackAltman");
  const pio = document.getElementById("sec1BackPiotroski");
  const ben = document.getElementById("sec1BackBeneish");
  if (!front || !alt || !pio || !ben) return;
  front.classList.toggle("hidden", view !== "front");
  alt.classList.toggle("hidden", view !== "altman");
  pio.classList.toggle("hidden", view !== "piotroski");
  ben.classList.toggle("hidden", view !== "beneish");
};



window.flipSec2Card = function(view) {
  const front = document.getElementById("sec2Front");
  const buffett = document.getElementById("sec2BackBuffett");
  const munger = document.getElementById("sec2BackMunger");
  const oneil = document.getElementById("sec2BackOneil");
  const chanos = document.getElementById("sec2BackChanos");
  if (!front || !buffett || !munger || !oneil) return;
  front.classList.toggle("hidden", view !== "front");
  buffett.classList.toggle("hidden", view !== "buffett");
  munger.classList.toggle("hidden", view !== "munger");
  oneil.classList.toggle("hidden", view !== "oneil");
  if (chanos) chanos.classList.toggle("hidden", view !== "chanos");
};


  
function renderChart(s) {
  const ctx = document.getElementById("priceChart").getContext("2d");
  if (priceChart) priceChart.destroy();
  const bars90 = (s.ohlcv || []).slice(-90);
  const labels = bars90.map(b => b.d);
  const closes = bars90.map(b => b.c);
  const pocLine = bars90.map(() => s.technicals.volume_poc);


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
  const bars = (selectedStock.ohlcv || []).filter(b => b && typeof b.c === "number" && !Number.isNaN(b.c));
  const warmup = strat === "trackA" ? 6 : 20;
  if (bars.length <= warmup) {
    document.getElementById("btResults").innerHTML = `<div class="text-slate-400">Need at least ${warmup + 1} OHLCV bars to backtest.</div>`;
    return;
  }

  let cash = 10000, shares = 0, trades = 0, wins = 0, entryPrice = 0, peak = 10000, maxDD = 0;

  for (let i = warmup; i < bars.length; i++) {
    const c = bars[i].c;
    const closesSoFar = bars.slice(0, i + 1).map(b => b.c);
    const sma5 = closesSoFar.slice(-5).reduce((a, b) => a + b, 0) / 5;
    const rsi2Val = computeLiveRSI(closesSoFar.slice(-15), 2);
    const high20 = Math.max(...bars.slice(i - 20, i).map(b => Number(b.h ?? b.c)));
    const low10 = Math.min(...bars.slice(i - 10, i).map(b => Number(b.l ?? b.c)));

    if (shares === 0) {
      const enter = strat === "trackA" ? (rsi2Val <= 15) : (c > high20);
      if (enter) {
        shares = Math.floor(cash / c);
        if (shares > 0) {
          entryPrice = c;
          cash -= shares * c;
          trades++;
        }
      }
    } else {
      const exit = strat === "trackA" ? (c > sma5 || c <= entryPrice * 0.93) : (c < low10);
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
  const startPx = bars[warmup].c;
  const endPx = bars[bars.length - 1].c;
  const bhPct = (((endPx - startPx) / startPx) * 100).toFixed(2);
  const winRate = trades > 0 ? Math.round((wins / trades) * 100) : 0;

  document.getElementById("btResults").innerHTML = `
    <div>Strategy Return (${bars.length - warmup}D): <strong class="${Number(retPct) >= 0 ? "text-emerald-400" : "text-rose-400"}">${retPct}%</strong> <span class="text-slate-400">(Buy &amp; Hold: <strong class="${Number(bhPct) >= 0 ? "text-slate-200" : "text-rose-400"}">${bhPct}%</strong>)</span></div>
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

async function fetchReportedAudits(ticker) {
  try {
    const clean = String(ticker || "").trim().toUpperCase();
    if (!clean) return null;

    let auditMap = window.__auditCacheMap || null;
    if (!auditMap) {
      const res = await fetch("./audit_cache.json?v=" + Math.floor(Date.now() / 60000));
      if (!res.ok) return null;
      auditMap = await res.json();
      window.__auditCacheMap = auditMap;
    }

    const hit = auditMap[clean] || auditMap[clean.replace(".", "-")];
    return hit || null;
  } catch {
    return null;
  }
}

document.getElementById("btnLookup").addEventListener("click", async () => {
  const raw = document.getElementById("tickerInput").value.trim().toUpperCase();
  const status = document.getElementById("lookupStatus");
  if (!raw) return;
   if (liveCache[raw]) {
    selectStock(liveCache[raw]);
    status.textContent = trackedTickers.includes(raw)
      ? `Loaded ${raw} from cache.`
      : `Loaded ${raw}. Click "+ Add ${raw} to Tracked Holdings?" below or "+ Track Alert" to save it.`;
    return;
  }
  status.textContent = `Fetching live OHLCV & audit metrics for ${raw}...`;
  try {
    const fk = "";
    const base = "https://" + "finnhub" + ".io/api/v1";
    const isCaTicker = /\.(TO|V|CN)$/i.test(raw);
    const finnhubRaw = isCaTicker ? raw.replace(/\.(TO|V|CN)$/i, "").replace(/-/g, ".") : raw;
    const sym = encodeURIComponent(finnhubRaw);
    const nowSec = Math.floor(Date.now() / 1000);
    const fromSec = nowSec - (300 * 86400);

    
    const yhTarget = ["https:", "", "query1" + ".finance" + ".yahoo.com", "v8", "finance", "chart", `${encodeURIComponent(raw)}?range=5y&interval=1d`].join("/");
    const yhPromise = (async () => {
      const proxies = [
        ["https:", "", "corsproxy.io", "?"].join("/") + encodeURIComponent(yhTarget),
        ["https:", "", "api.allorigins.win", "raw?url="].join("/") + encodeURIComponent(yhTarget),
        ["https:", "", "api" + ".codetabs.com", "v1", "proxy?quest="].join("/") + encodeURIComponent(yhTarget)
      ];
      for (const u of proxies) {
        try {
          const r = await fetch(u);
          if (r.ok) {
            const j = await r.json();
            if (j?.chart?.result?.[0]?.meta?.regularMarketPrice) return j;
          }
        } catch {}
      }
      return null;
    })();

    const [qRes, mRes, pRes, cRes, yhJson] = await Promise.all([
      fk ? fetch(`${base}/quote?symbol=${sym}&token=${fk}`).catch(() => null) : null,
      fk ? fetch(`${base}/stock/metric?symbol=${sym}&metric=all&token=${fk}`).catch(() => null) : null,
      fk ? fetch(`${base}/stock/profile2?symbol=${sym}&token=${fk}`).catch(() => null) : null,
      fk ? fetch(`${base}/stock/candle?symbol=${sym}&resolution=D&from=${fromSec}&to=${nowSec}&token=${fk}`).catch(() => null) : null,

      yhPromise
    ]);
    let [q, mJson, prof, cJson] = await Promise.all([
      qRes ? qRes.json().catch(() => ({})) : {},
      mRes ? mRes.json().catch(() => ({})) : {},
      pRes ? pRes.json().catch(() => ({})) : {},
      cRes ? cRes.json().catch(() => null) : null
    ]);

    const reported = await fetchReportedAudits(raw);
    const yhRes = yhJson?.chart?.result?.[0];
    if (isCaTicker && !yhRes?.meta?.regularMarketPrice && !reported?.price) {
      throw new Error("TSX quote unavailable right now — try again in a moment");
    }
    if (isCaTicker && !yhRes?.meta?.regularMarketPrice && reported?.price) {
      q = { c: reported.price, pc: reported.price };
      if (!prof?.name) prof = { name: raw, finnhubIndustry: "Canadian Equities", currency: "CAD" };
    }

  
      if ((!cJson || cJson.s !== "ok") && yhRes?.meta?.regularMarketPrice) {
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
      const prevClose = m.regularMarketPreviousClose || m.previousClose || (validBars.length > 1 ? validBars[validBars.length - 2].c : m.regularMarketPrice);
      q = { c: m.regularMarketPrice, pc: prevClose };
      if (!prof?.name) prof = { name: m.longName || m.shortName || raw, finnhubIndustry: isCaTicker ? "Canadian Equities" : "Global Equities", currency: m.currency || (isCaTicker ? "CAD" : "USD") };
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
    
    const divY = (reported?.divYield > 0) ? +reported.divYield.toFixed(2) : +(m.dividendYieldIndicatedAnnual || 0).toFixed(2);
    const rawPayout = m.payoutRatioTTM || m.payoutRatioAnnual || 0;
    const calcPayout = (eps > 0 && divY > 0 && last > 0) ? (((last * divY) / 100) / eps) * 100 : null;
    const payout = +(calcPayout !== null && Math.abs(rawPayout - calcPayout) > 25 ? calcPayout : rawPayout).toFixed(1);

    const cur = isCaTicker ? "CAD" : "USD";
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

    const hasRealBars = cJson?.s === "ok" && Array.isArray(cJson.c) && cJson.c.length >= 50;
    const closes = bars.map(b => b.c);
    const h52Pre = Number(m["52WeekHigh"] || 0);
    const l52Pre = Number(m["52WeekLow"] || 0);
    const mid52 = (h52Pre > 0 && l52Pre > 0) ? +((h52Pre + l52Pre) / 2).toFixed(2) : last;
    const sma50 = hasRealBars ? +(closes.slice(-50).reduce((a, b) => a + b, 0) / 50).toFixed(2) : (reported?.sma50 ?? +(mid52 * 0.4 + last * 0.6).toFixed(2));
    const sma200 = (hasRealBars && closes.length >= 200) ? +(closes.slice(-200).reduce((a, b) => a + b, 0) / 200).toFixed(2) : (reported?.sma200 ?? mid52);

    const rsi2 = hasRealBars ? computeLiveRSI(closes, 2) : (reported?.rsi2 ?? 50);
    const rsi14 = hasRealBars ? computeLiveRSI(closes, 14) : (reported?.rsi14 ?? 50);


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

    
    const fcfPsLiveTop = m["freeCashFlowPerShareTTM"] ?? m["freeCashFlowPerShareAnnual"] ?? null;
    const altmanZLive = reported?.altmanZ ?? null;
    const intCovLive = reported?.interestCoverage ?? intCov;
    const fScoreLive = reported?.fScore ?? null;
    const beneishFlagLive = reported?.beneishFlag ?? false;

    const altmanChecksLive = (Array.isArray(reported?.altmanChecks) && reported.altmanChecks.length)
      ? reported.altmanChecks
      : [
          { step: `Leverage Ratio (Debt/Equity): ${typeof debtEq === "number" ? debtEq.toFixed(2) + "x" : "N/A"}`, passed: typeof debtEq !== "number" || debtEq <= 2.5 || isFinOrUtil, detail: "Finnhub live solvency proxy (add ticker to update.py for full 10-K Z-Score)" },
          { step: `Liquidity Ratio (Current Ratio): ${typeof currRatio === "number" ? currRatio.toFixed(2) + "x" : "N/A"}`, passed: typeof currRatio !== "number" || currRatio >= 1.0 || isFinOrUtil, detail: "Short-term assets vs. short-term liabilities" },
          { step: `Operating Margin Cushion: ${opMargin !== null ? opMargin.toFixed(1) + "%" : "N/A"}`, passed: opMargin !== null && opMargin > 0, detail: "Core operating profitability buffer" }
        ];

    const piotroskiChecksLive = (Array.isArray(reported?.piotroskiChecks) && reported.piotroskiChecks.length)
      ? reported.piotroskiChecks
      : [
          { step: `1. Positive Profitability (Net Margin ${netMargin !== null ? netMargin.toFixed(1) + "%" : "N/A"})`, passed: netMargin !== null && netMargin > 0, detail: "Live Finnhub profitability check" },
          { step: `2. Return on Equity (ROE ${roe !== null ? roe.toFixed(1) + "%" : "N/A"})`, passed: roe !== null && roe > 0, detail: "Positive return on shareholder equity" },
          { step: `3. Balance Sheet Leverage (Debt/Eq ${typeof debtEq === "number" ? debtEq.toFixed(2) + "x" : "N/A"})`, passed: typeof debtEq !== "number" || debtEq <= 2.0 || isFinOrUtil, detail: "Low financial leverage risk" },
          { step: `4. Short-Term Liquidity (Current Ratio ${typeof currRatio === "number" ? currRatio.toFixed(2) : "N/A"})`, passed: typeof currRatio !== "number" || currRatio >= 1.0 || isFinOrUtil, detail: "Current assets cover current liabilities" }
        ];

    const beneishChecksLive = (Array.isArray(reported?.beneishChecks) && reported.beneishChecks.length)
      ? reported.beneishChecks
      : [
          { step: `Net Profit Margin: ${netMargin !== null ? netMargin.toFixed(1) + "%" : "N/A"}`, passed: netMargin !== null && netMargin > 0, detail: "Live Finnhub earnings quality proxy (add to update.py for full TATA accrual test)" },
          { step: `Operating Margin: ${opMargin !== null ? opMargin.toFixed(1) + "%" : "N/A"}`, passed: opMargin !== null && opMargin > 0, detail: "Core operating margin vs. bottom-line net margin" },
          { step: `Free Cash Flow / Share: ${fcfPsLiveTop !== null ? "$" + Number(fcfPsLiveTop).toFixed(2) : "N/A (Finnhub Free Tier)"}`, passed: fcfPsLiveTop === null || Number(fcfPsLiveTop) >= 0, detail: "Cash generation backing reported earnings" }
        ];

const hVolRatio = (bars.length >= 21 && avgVol20 > 0) ? Number((bars[bars.length - 1].v / avgVol20).toFixed(2)) : 1.0;
const hRet5d = (closes.length >= 6 && closes[closes.length - 6] > 0)
  ? Number((((closes[closes.length - 1] / closes[closes.length - 6]) - 1) * 100).toFixed(1))
  : 0.0;
const hDir = hRet5d < 0 ? -1 : 1;
let hPts = 0;
const hReasons = [];
if (hVolRatio >= 3.0) { hPts += 26; hReasons.push(`Volume ${hVolRatio}x 20d avg`); }
else if (hVolRatio >= 2.0) { hPts += 17; hReasons.push(`Volume ${hVolRatio}x 20d avg`); }
else if (hVolRatio >= 1.4) { hPts += 9; hReasons.push(`Volume ${hVolRatio}x 20d avg`); }
const hAbsRet = Math.abs(hRet5d);
if (hAbsRet >= 18) { hPts += 24; hReasons.push(`${hRet5d >= 0 ? "+" : ""}${hRet5d}% in 5d`); }
else if (hAbsRet >= 10) { hPts += 15; hReasons.push(`${hRet5d >= 0 ? "+" : ""}${hRet5d}% in 5d`); }
else if (hAbsRet >= 5) { hPts += 8; hReasons.push(`${hRet5d >= 0 ? "+" : ""}${hRet5d}% in 5d`); }
const hScore = Math.max(-100, Math.min(100, hDir * hPts));
const [hLevel, hStatus] =
  hScore >= 45 ? ["HEAVY BUZZ", "yellow"] :
  hScore >= 20 ? ["MILD OPTIMISM", "blue"] :
  hScore > 10 ? ["NORMAL (UP)", "green"] :
  hScore >= -10 ? ["DEAD QUIET", "slate"] :
  hScore > -20 ? ["NORMAL (DOWN)", "green"] :
  hScore > -45 ? ["MILD GLOOM", "indigo"] : ["HEAVY FEAR", "orange"];
const hDiv = (hScore >= 45 && wyckoffSignal.startsWith("DISTRIBUTION"))
  ? { type: "trap", label: "⚠️ RETAIL TRAP • SMART MONEY DISTRIBUTING" }
  : (hScore <= -45 && wyckoffSignal.startsWith("ACCUMULATION"))
    ? { type: "contrarian", label: "💎 CONTRARIAN BUY • SMART MONEY ACCUMULATING" }
    : null;

    
          const adhoc = {
                empirical_odds: (() => {
          if (!Array.isArray(closes) || closes.length < 75) return null;
          const n = closes.length;
          const vols = bars.map(b => Number(b.v || 0));
          const opens = bars.map(b => Number(b.o || b.c));
          const highs = bars.map(b => Number(b.h || b.c));
          const lows = bars.map(b => Number(b.l || b.c));

          const rets = [];
          for (let i = 1; i < n; i++) rets.push(Math.log(closes[i] / closes[i - 1]));

          const r20 = rets.slice(-20);
          const mean20 = r20.reduce((a, b) => a + b, 0) / r20.length;
          const var20 = r20.reduce((a, b) => a + (b - mean20) ** 2, 0) / Math.max(1, r20.length - 1);
          const sigma20 = Math.max(0.02, Math.sqrt(var20) * Math.sqrt(20));

          const getFeat = (idx) => {
            if (idx < 50) return null;
            const win20 = closes.slice(idx - 19, idx + 1);
            const s20 = win20.reduce((a, b) => a + b, 0) / 20;
            const sd20 = Math.max(1e-6, Math.sqrt(win20.reduce((a, b) => a + (b - s20) ** 2, 0) / 19));
            const pctB = Math.max(-0.5, Math.min(1.5, (closes[idx] - (s20 - 2 * sd20)) / (4 * sd20)));

            const s50 = closes.slice(idx - 49, idx + 1).reduce((a, b) => a + b, 0) / 50;
            const trend50 = (s20 - s50) / s50;

            const sd = arr => {
              if (arr.length < 2) return 0;
              const m = arr.reduce((a, b) => a + b, 0) / arr.length;
              return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
            };
            const hv10 = sd(rets.slice(Math.max(0, idx - 10), idx));
            const hv60 = sd(rets.slice(Math.max(0, idx - 60), idx));
            const vc = hv60 > 0 ? Math.min(2.5, Math.max(0.35, hv10 / hv60)) : 1.0;

            const r2Val = computeLiveRSI(closes.slice(Math.max(0, idx - 14), idx + 1), 2) / 100;

            let uVol = 0, dVol = 0;
            for (let k = idx - 19; k <= idx; k++) {
              if (closes[k] >= opens[k]) uVol += vols[k];
              else dVol += vols[k];
            }
            const volFlow = (uVol + dVol) > 0 ? Math.max(-1.5, Math.min(1.5, Math.log((uVol + 1) / (dVol + 1)))) : 0;

            return [pctB, trend50, vc, r2Val, volFlow];
          };

          const cur = getFeat(n - 1);
          if (!cur) return null;

          let wUp = 0, wDown = 0, wChop = 0, wEv = 0, wSq = 0, samples = 0, tbTp = 0, tbRes = 0;
          const upMoves = [], dnMoves = [];

          for (let i = 50; i < n - 20; i += 5) {
            const f = getFeat(i);
            if (!f) continue;

            const d2 =
              ((cur[0] - f[0]) / 0.25) ** 2 +
              ((cur[1] - f[1]) / 0.08) ** 2 +
              ((cur[2] - f[2]) / 0.25) ** 2 +
              ((cur[3] - f[3]) / 0.30) ** 2 +
              ((cur[4] - f[4]) / 0.45) ** 2;

            const decay = Math.exp(-Math.LN2 * (n - 1 - i) / 378);
            const w = Math.exp(-0.5 * d2) * decay;
            const fwd = (closes[i + 20] - closes[i]) / closes[i];

            wEv += w * fwd;
            wSq += w * w;
            if (fwd > sigma20 * 0.5) { wUp += w; upMoves.push(fwd * 100); }
            else if (fwd < -sigma20 * 0.5) { wDown += w; dnMoves.push(fwd * 100); }
            else wChop += w;

            if (d2 < 3.5) {
              const tpPx = closes[i] * (1 + sigma20);
              const slPx = closes[i] * (1 - sigma20);
              for (let d = 1; d <= 20; d++) {
                const hi = highs[i + d], lo = lows[i + d];
                if (hi >= tpPx && lo <= slPx) break;
                if (hi >= tpPx) { tbTp++; tbRes++; break; }
                if (lo <= slPx) { tbRes++; break; }
              }
            }
            samples++;
          }

          const tot = wUp + wDown + wChop;
          if (!tot || samples < 5) return null;

          const nEff = (tot * tot) / Math.max(wSq, 1e-9);
          const priorK = 8.0;
          const upShrunk = (nEff * (wUp / tot) + priorK * 0.35) / (nEff + priorK);
          const dnShrunk = (nEff * (wDown / tot) + priorK * 0.35) / (nEff + priorK);

          const up = Math.round(upShrunk * 100);
          const down = Math.round(dnShrunk * 100);
          const chop = Math.max(0, 100 - up - down);
          const evShrunk = ((nEff * (wEv / tot)) / (nEff + priorK)) * 100;

          const med = arr => {
            if (!arr.length) return null;
            const s = [...arr].sort((a, b) => a - b);
            const m = Math.floor(s.length / 2);
            return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
          };
          const sigPct = +(sigma20 * 100).toFixed(1);
          const bndPct = +(sigma20 * 50).toFixed(1);
          const medUp = med(upMoves);
          const medDn = med(dnMoves);

          return {
            up_pct: up,
            down_pct: down,
            chop_pct: chop,
            ev_pct: +evShrunk.toFixed(2),
            med_up_pct: medUp !== null ? +medUp.toFixed(1) : sigPct,
            med_dn_pct: medDn !== null ? +medDn.toFixed(1) : -sigPct,
            target_before_stop_pct: tbRes >= 5 ? Math.round((tbTp / tbRes) * 100) : null,
            vol_comp_ratio: +cur[2].toFixed(2),
            vol_regime: cur[2] <= 0.80 ? "COMPRESSED" : cur[2] >= 1.25 ? "EXPANDING" : "NORMAL",
            sigma_20d_pct: sigPct,
            band_pct: bndPct,
            threshold_pct: bndPct,
            n_analogues: Math.max(1, Math.round(nEff)),
            n_samples: samples,
            vol_source: "Realized 20D (5-Factor)",
            regime_matched: cur[1] > 0.01 ? "Bull" : cur[1] < -0.01 ? "Bear" : "Range",
            regime: cur[1] > 0.01 ? "5Y UPTREND" : cur[1] < -0.01 ? "5Y DOWNTREND" : "5Y RANGE"
          };
        })(),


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
        altman_z: altmanZLive,
        altman_model: reported?.altmanModel ?? (altmanZLive != null ? "Z''" : null),
        altman_checks: altmanChecksLive,
        interest_coverage: intCovLive,
        piotroski_f: fScoreLive ?? "N/A",
        piotroski_checks: piotroskiChecksLive,
        beneish_flag: beneishFlagLive,
        beneish_checks: beneishChecksLive,
        sec_audit: { jurisdiction: cur === "CAD" ? "CA" : "US", status: reported?.fScore != null ? "SEC EDGAR / TSX AUDIT CACHE" : "LIVE FINNHUB AUDIT", last_filing: null, flags: [] }
      },

      valuation: (() => {
        const bvps = Number(m.bookValuePerShareAnnual || m.bookValuePerShareQuarterly || 0);
        const cashPs = Number(m.cashPerSharePerShareQuarterly || m.cashPerSharePerShareAnnual || 0);
        const rawDebtEq = typeof debtEq === "number" ? debtEq : 0;
        const debtEqRatio = rawDebtEq > 10 ? rawDebtEq / 100 : rawDebtEq;

        const estDebtPs = bvps > 0 ? bvps * debtEqRatio : 0;
        const netCashPs = +(Math.max(0, cashPs - estDebtPs)).toFixed(2);
        const revG = Number(m.revenueGrowth5Y || m.revenueGrowthTTMYoy || 0) / 100;
        const divRate = (last * divY) / 100;

        let modelName = `Normalized Earnings Graham DCF (52W: ${rangePct}%)`;
        let iv = null;

        const isFeeFintech = /^(V|MA|AXP|PYPL|SQ|XYZ|FIS|FI|GPN|ADYEN|SPGI|MCO|MSCI|FDS|CME|ICE|NDAQ|CBOE)$/i.test(raw);
        if (!isFeeFintech && /bank|financ|insur/i.test(sector) && bvps > 0) {
          modelName = "Bank P/B & ROE Excess Return (Live)";
          const effRoe = roe !== null ? Math.max(0.04, Math.min(0.25, roe / 100)) : 0.09;
          iv = +(bvps * Math.max(0.65, Math.min(2.6, (effRoe - 0.03) / 0.065))).toFixed(2);
        } else if (/reit|real estate/i.test(sector) && divRate > 0) {
          modelName = "REIT Cap Rate Model (Live)";
          iv = +((divRate * 1.25) / 0.061).toFixed(2);
        } else if (/utilit|telecom/i.test(sector) && divRate > 0) {
          modelName = "Two-Stage Dividend Discount (Live)";
          iv = +((divRate * 1.03) / 0.052).toFixed(2);

        } else {
          const gRate = Math.min(0.15, Math.max(0.03, revG || 0.05));
          const mult = (8.5 + 2 * (gRate * 100)) * (4.4 / 5.0);
          const opsIv = eps > 0 ? +(eps * mult).toFixed(2) : 0;

          if (netCashPs >= last * 0.25) {
            iv = +(Math.max(0, opsIv * 0.5) + netCashPs).toFixed(2);
            modelName = "Net-Cash-Adjusted Fair Value Floor (Live)";
          } else if (opsIv > 0) {
            iv = opsIv;
          } else if (bvps > 0) {
            iv = +(bvps * 0.85).toFixed(2);
            modelName = "Tangible Book Floor (Live)";
          }
        }

        const mosPct = (iv && iv > 0) ? +(((iv - last) / iv) * 100).toFixed(1) : "N/A";
        const us10yLive = (telemetry?.macro?.bonds_credit?.us_10y) || 4.25;
        const oeYieldLive = ey ?? 0;
        const spreadLive = +(oeYieldLive - us10yLive).toFixed(2);
        const roeLive = roe !== null ? +roe.toFixed(1) : 0;
        const opmLive = opMargin !== null ? +opMargin.toFixed(1) : 0;
        const liveChecks = [
    { step: "1. Operating Track Record", passed: opmLive > 0, detail: `Operating Margin ${opmLive}% • Verify Circle of Competence yourself` },
    { step: "2. Durable Moat", passed: roeLive >= 15 && opmLive >= 12, detail: `ROE ${roeLive}% (req ≥15%) • Op Margin ${opmLive}%` },
    { step: "3. Cash & Debt Discipline", passed: (intCovLive === null || intCovLive >= 5.0) && (typeof debtEq !== "number" || debtEq <= 2.5 || isFinOrUtil) && (roe !== null && roe > 0), detail: `Interest Cov ${intCovLive ?? "N/A"}x (req ≥5x) • Debt/Eq ${typeof debtEq === "number" ? debtEq.toFixed(2) + "x" : "N/A"}` },
    { step: "4. Sensible Price (Equity Bond)", passed: spreadLive >= 2.0 && typeof mosPct === "number" && mosPct >= 15, detail: `Earnings Yield ${oeYieldLive}% vs 10Y Treasury ${us10yLive}% (${spreadLive >= 0 ? "+" : ""}${spreadLive}% spread)` }
  ];
    const grossMarginLive = Number(m["grossMarginTTM"] ?? m["grossMarginAnnual"] ?? opmLive ?? 0);
    const roicLive = Number(m["roicTTM"] ?? m["roicAnnual"] ?? roeLive ?? 0);
    const fcfPsRaw = m["freeCashFlowPerShareTTM"] ?? m["freeCashFlowPerShareAnnual"];
    const fcfPsLive = fcfPsRaw != null ? Number(fcfPsRaw) : null;
    const netDebtToEbitdaLive = Number(m["netDebtToEBITDA"] ?? m["totalDebt/totalEquityAnnual"] ?? 0);
    const cannibalLiveOk = fcfPsLive !== null ? fcfPsLive > 0 : (roeLive > 0 && netDebtToEbitdaLive <= 2.5);
    const mungerChecksLive = [
      { step: "1. High Return on Capital (ROIC ≥ 15%)", passed: roicLive >= 15, detail: `Est. ROIC ${roicLive.toFixed(1)}% (compounding engine without heavy leverage)` },
      { step: "2. Pricing Power Moat (Margin)", passed: grossMarginLive >= 40 || opmLive >= 18, detail: `Gross Margin ${grossMarginLive.toFixed(1)}% (req ≥40%) • Op Margin ${opmLive}% (req ≥18%)` },
      { step: "3. Fortress Balance Sheet (Low Net Debt)", passed: netDebtToEbitdaLive <= 2.5 && (fcfPsLive === null || fcfPsLive >= 0), detail: `Net Debt/EBITDA ${netDebtToEbitdaLive.toFixed(2)}x${fcfPsLive !== null ? ` • FCF/Share $${fcfPsLive.toFixed(2)}` : ""}` },
      { step: "4. Cannibal Discipline (Cash Generation)", passed: cannibalLiveOk, detail: fcfPsLive !== null ? "Positive Free Cash Flow per share supporting buybacks" : "Positive ROE with low leverage supporting buybacks" },
      { step: "5. Wonderful Business at a Fair Price", passed: typeof mosPct === "number" && mosPct >= -10, detail: `Margin of Safety ${mosPct}% (allows up to 10% premium for elite compounders)` }
    ];

  const wouldMungerBuyLive = mungerChecksLive.every(c => c.passed);
  const pctOffHighLive = (h52 && h52 > 0) ? +(((h52 - last) / h52) * 100).toFixed(1) : 100;
  const qEpsLive = +(m.epsGrowthQuarterlyYoy || m.epsGrowthTTMYoy || 0).toFixed(1);
  const annEpsLive = +(m.epsGrowth5Y || m.epsGrowth3Y || m.epsGrowthTTMYoy || 0).toFixed(1);
  const qRevLive = +(m.revenueGrowthQuarterlyYoy || m.revenueGrowthTTMYoy || 0).toFixed(1);
  const instPctLive = +(prof?.heldPercentInstitutions || m.institutionalOwnership || 0).toFixed(1);
  const mktCapM = Number(prof?.marketCap || 0);
  const avgVol10D = Number(m["10DayAverageTradingVolume"] || 0) * 1e6;
  const dollarVolM = (avgVol10D * last) / 1e6;
  const hasInstData = instPctLive > 0;
    const csILive = hasInstData
    ? (instPctLive >= 20 && instPctLive <= 85)
    : ((mktCapM >= 2000 && dollarVolM >= 20) || dollarVolM >= 25);
  const csIDetailLive = hasInstData
    ? `Institutional Ownership ${instPctLive}% (sweet spot: 20%–85%)`
    : `Institutional Liquidity: ${mktCapM > 0 ? `$${(mktCapM / 1000).toFixed(1)}B Cap • ` : ""}$${dollarVolM.toFixed(0)}M/day Vol (Finnhub free tier omits % held)`;

  const hasCandleVol = bars.some(b => b.v > 0);
  const finnhubRelVol = (m["10DayAverageTradingVolume"] && m["3MonthAverageTradingVolume"])
    ? +(m["10DayAverageTradingVolume"] / m["3MonthAverageTradingVolume"]).toFixed(2)
    : null;
  const effVolRatio = hasCandleVol ? volRatio : finnhubRelVol;
  const volLabel = hasCandleVol
    ? `20D Up/Down Vol Ratio ${effVolRatio ?? "N/A"}x (req ≥1.10x institutional accumulation)`
    : `10D/3M Relative Vol ${effVolRatio ?? "N/A"}x (req ≥1.05x accumulation; live candle vol throttled)`;

  const csCLive = qEpsLive >= 25 || (qEpsLive >= 18 && qRevLive >= 20);
  const csALive = annEpsLive >= 25 || roeLive >= 17;
  const regimeLive = (telemetry?.macro?.regime || "SIDEWAYS").toUpperCase();

  const oneilLiveChecks = [
    { step: "C — Current Quarterly EPS", passed: csCLive, detail: `Q-EPS Growth ${qEpsLive}% (req ≥25%, or ≥18% w/ ≥20% Rev; Q-Rev ${qRevLive}%)` },
    { step: "A — Annual Earnings / ROE", passed: csALive, detail: `Annual EPS Growth ${annEpsLive}% (req ≥25%) • ROE ${roeLive}% (req ≥17%)` },
    { step: "N — New Highs / Breakout Zone", passed: pctOffHighLive <= 15, detail: `${pctOffHighLive}% below 52W High (${h52 ?? "N/A"}) • Must be within 15% of high` },
    { step: "S — Supply & Demand (Volume)", passed: effVolRatio != null && effVolRatio >= (hasCandleVol ? 1.1 : 1.05), detail: volLabel },
    { step: "L — Leader vs. Laggard", passed: last > sma50 && last > sma200, detail: `Price ${last} vs 50-SMA (${sma50?.toFixed?.(2) ?? "N/A"}) & 200-SMA (${sma200?.toFixed?.(2) ?? "N/A"})` },
    { step: "I — Institutional Sponsorship", passed: csILive, detail: csIDetailLive },
    { step: "M — Market Direction", passed: regimeLive !== "BEAR", detail: `Market Regime: ${regimeLive} (O'Neil avoids buying breakouts in BEAR regimes)` }
  ];

        const isFinOrReitLive = /bank|financ|insur|reit|real estate/i.test(sector);
        const chanosLiveChecks = [
          { step: "1. Sub-Cost Return on Capital (ROIC < 8%)", passed: !isFinOrReitLive && roicLive < 8, detail: isFinOrReitLive ? "Financial/REIT exempt" : `Est. ROIC ${roicLive.toFixed(1)}% (below ~8% cost of capital)` },
          { step: "2. Weak Cash Conversion / FCF Burn", passed: (fcfPsLive !== null && fcfPsLive <= 0) || netMargin < 0, detail: `FCF/Share ${fcfPsLive !== null ? "$" + fcfPsLive.toFixed(2) : "N/A (Finnhub Free Tier)"} • Net Margin ${opmLive}%` },
          { step: "3. Heavy Leverage / Distress Zone", passed: !isFinOrReitLive && (netDebtToEbitdaLive > 3.5 || (altmanZLive !== null && altmanZLive < 1.81)), detail: isFinOrReitLive ? "Financial/REIT exempt" : `Leverage ${netDebtToEbitdaLive.toFixed(2)}x • Altman Z ${altmanZLive ?? "N/A"}` },
          { step: "4. Accounting & Fundamental Decay", passed: Boolean(beneishFlagLive) || (typeof fScoreLive === "number" && fScoreLive <= 4), detail: `Piotroski F ${fScoreLive ?? "N/A"}/9 • Beneish ${beneishFlagLive ? "FLAG" : "Clean"}` },
          { step: "5. Valuation Stretch or Trend Break", passed: (typeof mosPct === "number" && mosPct <= -15) || last < sma50, detail: `MoS ${mosPct}% • Price ${last} vs 50-SMA (${sma50?.toFixed?.(2) ?? "N/A"})` }
        ];
        const wouldChanosShortLive = !isFinOrReitLive && chanosLiveChecks.every(c => c.passed);


        return {
          model: modelName,
          intrinsic_value: iv ?? "N/A",
          net_cash_per_share: netCashPs,
          margin_of_safety_pct: mosPct,
          would_buffett_buy: liveChecks.every(c => c.passed),
          owner_earn_yield: oeYieldLive,
          us_10y_yield: us10yLive,
          treasury_spread: spreadLive,
          buffett_checks: liveChecks,
          would_munger_buy: wouldMungerBuyLive,
          munger_checks: mungerChecksLive,
          would_oneil_buy: oneilLiveChecks.every(c => c.passed),
          oneil_checks: oneilLiveChecks,
          would_chanos_short: wouldChanosShortLive,
          chanos_checks: chanosLiveChecks,
          roe_pct: roeLive
        };

      })(),

      technicals: {
        sma50,
        sma200,
        rsi2,
        rsi14,
        hv20: reported?.hv20 ?? null,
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
      hype: { score: hScore, level: hLevel, status: hStatus, vol_ratio: hVolRatio, ret_5d_pct: hRet5d, divergence: hDiv, reasons: hReasons },
      governance: (() => {
        const gFlags = [];
        let gPts = 0;
        const roePct = roe !== null ? +roe.toFixed(1) : null;
        if (roePct !== null) {
          if (roePct >= 12) gPts += 1;
          else if (roePct < 5) gFlags.push(`Weak capital return (ROE ${roePct}%)`);
        }
          if (isFinOrUtil) {
          if (roePct !== null && roePct >= 10) gPts += 1;
        } else if (typeof debtEq === "number" && debtEq <= 1.2) {
          gPts += 1;
        } else if (typeof debtEq === "number" && debtEq > 2.5) {
          gFlags.push(`High leverage (${debtEq.toFixed(2)}x D/E)`);
        }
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
    const savedAdhoc = JSON.parse(localStorage.getItem("telemetry_adhoc_cache_v20") || "{}");
    savedAdhoc[raw] = adhoc;
        localStorage.setItem("telemetry_adhoc_cache_v20", JSON.stringify(savedAdhoc));


    renderWatchlist();
    renderMacro();
    selectStock(adhoc);
    status.textContent = trackedTickers.includes(raw)
      ? `Loaded live chart & audit checks for ${raw}.`
      : `Loaded ${raw}. Want to add ${raw} to Tracked Holdings? Click "+ Add ${raw} to Tracked Holdings?" below.`;

  } catch (e) {
    status.textContent = `Could not fetch ${raw}. Check ticker symbol (use .TO for TSX).`;
  }
});

let livFilterBuyOnly = false;

function renderSimulator() {
  renderLivermoreAndHeader();
  renderLivermoreSim();
  renderLivermoreShortSim();
  renderMinerviniSim();
  renderChanosSim();
  renderConnorsSim();
  renderCramerSim();
  renderRaschkeSim();
  renderTudorSim();
  renderGreenblattSim();
  renderWeinsteinSim();
}

function buildCollapsibleSimShell({ key, title, accentClass, openCount, maxSlots, subtitle, marketOpen, marketStatus, cash, eq, pnl, pnlPct, closedCount, winRate, openHeader, openHtml, closedHeader, closedHtml, rerenderFnName }) {
  const isHidden = Boolean(panelCollapsed[key]);
  const pnlColor = pnl >= 0 ? "text-emerald-400" : "text-rose-400";
  const countBadgeClass = openCount > 0 ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/50" : "bg-slate-900 text-slate-300 border-slate-700";
    const stObj = getStrategySplitStatus(key);
  const regEnabled = stObj.active;
  const regStyle = stObj.split
    ? "background:#451a03;color:#fcd34d;border:1px solid #f59e0b;"
    : regEnabled
      ? "background:#064e3b;color:#6ee7b7;border:1px solid #10b981;"
      : "background:#0f172a;color:#94a3b8;border:1px solid #334155;";

  return `
    <div class="mt-4 pt-3.5 border-t border-slate-800 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-xs font-extrabold uppercase tracking-wider ${accentClass}">${title}</span>
        <div class="flex items-center gap-2 ml-auto">
          <button type="button" style="${regStyle}" onclick="window._toggleStrategyRegime('${key}', '${rerenderFnName}')" title="Auto-toggles based on ${getCurrentMacroRegime()} outlook (click to override)" class="px-2 py-0.5 rounded-full text-[10px] font-bold">Scan/Journal: ${stObj.badge}</button>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold border border-slate-800 bg-slate-950 ${pnlColor}">${pnlPct >= 0 ? "+" : ""}${pnlPct}%</span>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold border ${countBadgeClass}">${openCount}/${maxSlots} Open</span>
          <button type="button" onclick="togglePanelSection('${key}', ${rerenderFnName})" class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 transition">${isHidden ? "Show" : "Hide"}</button>
        </div>
      </div>


      ${isHidden ? "" : `
        <div class="space-y-3 pt-1">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${marketOpen ? "bg-emerald-950/80 text-emerald-300 border-emerald-700/60" : "bg-rose-950/80 text-rose-300 border-rose-700/60"}">${marketStatus || "Checking Market Hours"}</span>
              <span class="text-[11px] text-slate-400">${subtitle}</span>
            </div>
            <div class="text-[11px] text-slate-400">Cash Available: <strong class="text-white">$${cash.toLocaleString("en-CA", { maximumFractionDigits: 0 })} CAD</strong></div>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div class="bg-slate-950 border border-slate-800 rounded-lg p-2.5"><div class="text-[10px] uppercase text-slate-400">Starting Bankroll</div><div class="text-sm font-extrabold text-white mt-0.5">$40,000 CAD</div></div>
            <div class="bg-slate-950 border border-slate-800 rounded-lg p-2.5"><div class="text-[10px] uppercase text-slate-400">Live Portfolio Value</div><div class="text-sm font-extrabold text-white mt-0.5">$${eq.toLocaleString("en-CA", { maximumFractionDigits: 0 })} CAD</div></div>
            <div class="bg-slate-950 border border-slate-800 rounded-lg p-2.5"><div class="text-[10px] uppercase text-slate-400">Net Profit Tally</div><div class="text-sm font-extrabold ${pnlColor} mt-0.5">${pnl >= 0 ? "+" : ""}$${pnl.toLocaleString("en-CA", { maximumFractionDigits: 0 })} (${pnlPct >= 0 ? "+" : ""}${pnlPct}%)</div></div>
            <div class="bg-slate-950 border border-slate-800 rounded-lg p-2.5"><div class="text-[10px] uppercase text-slate-400">Record</div><div class="text-sm font-extrabold text-white mt-0.5">${openCount} Open • ${closedCount} Closed ${winRate !== null ? `(${winRate}% W)` : ""}</div></div>
          </div>
          <div class="bg-slate-950/90 border border-slate-800 rounded-xl p-3 space-y-2"><div class="text-[11px] font-bold uppercase ${accentClass}">${openHeader} (${openCount}/${maxSlots} Slots)</div>${openHtml}</div>
          <div class="bg-slate-950/90 border border-slate-800 rounded-xl p-3 space-y-2"><div class="text-[11px] font-bold uppercase text-slate-300">${closedHeader}</div>${closedHtml}</div>
        </div>
      `}
    </div>
  `;
}


function renderLivermoreAndHeader() {
  const liv = (telemetry && telemetry.livermore) || {};
  const banner = document.getElementById("topSectorBanner");
  const sub = document.getElementById("topSectorSub");
  const grid = document.getElementById("livermoreGrid");

    const flowUs = liv.flow_leader_us || liv.top_us;
  const flowCa = liv.flow_leader_ca || liv.top_ca;
  const outUs = liv.flow_laggard_us || (Array.isArray(liv.pairs) ? liv.pairs.filter(p => p.market === "US").sort((a, b) => (a.flow_score ?? 0) - (b.flow_score ?? 0))[0] : null);
  const outCa = liv.flow_laggard_ca || (Array.isArray(liv.pairs) ? liv.pairs.filter(p => p.market === "CA").sort((a, b) => (a.flow_score ?? 0) - (b.flow_score ?? 0))[0] : null);

  const fmtPct = (v) => (v != null ? `${Number(v) >= 0 ? "+" : ""}${Number(v).toFixed(2)}%` : "N/A");
  const fmtCmf = (v) => (v != null ? `${Number(v) >= 0 ? "+" : ""}${Number(v).toFixed(2)}` : "N/A");

  if (banner) {
    if (flowUs || flowCa) {
      const winner = (flowUs && (!flowCa || (flowUs.flow_score ?? flowUs.activity_score ?? 0) >= (flowCa.flow_score ?? flowCa.activity_score ?? 0)))
        ? flowUs
        : flowCa;
        const mktTag = winner.market === "CA" ? "TSX vs XIU.TO" : "U.S. vs SPY";
        const rsTxt = winner.rel_strength_20d != null
          ? `20D RS ${fmtPct(winner.rel_strength_20d)} • CMF ${fmtCmf(winner.cmf_20d)} — ${winner.flow_label || "INFLOW"}`
          : `${fmtPct(winner.etf_5d_pct)} (5D)`;
      banner.innerHTML = `💰 Institutional Money Flow Trend: ${esc(winner.sector)}<br>(${mktTag} • ${esc(winner.etf)} ${esc(rsTxt)})`;


    } else {
      banner.textContent = "💰 Institutional Money Flow Trend: Run update.py to refresh";
    }
  }

  if (sub && (flowUs || flowCa)) {
    const usIn = flowUs ? `🇺🇸 U.S. Inflow: ${flowUs.sector} (${flowUs.etf} vs SPY ${fmtPct(flowUs.rel_strength_20d)} • CMF ${fmtCmf(flowUs.cmf_20d)})` : "";
    const caIn = flowCa ? `🇨🇦 CA Inflow: ${flowCa.sector} (${flowCa.etf} vs XIU ${fmtPct(flowCa.rel_strength_20d)} • CMF ${fmtCmf(flowCa.cmf_20d)})` : "";
    const usOut = outUs ? `🇺🇸 U.S. Outflow: ${outUs.sector} (${outUs.etf} vs SPY ${fmtPct(outUs.rel_strength_20d)} • CMF ${fmtCmf(outUs.cmf_20d)})` : "";
    const caOut = outCa ? `🇨🇦 CA Outflow: ${outCa.sector} (${outCa.etf} vs XIU ${fmtPct(outCa.rel_strength_20d)} • CMF ${fmtCmf(outCa.cmf_20d)})` : "";
    sub.innerHTML = `
      <div>${[usIn, caIn].filter(Boolean).join(" &nbsp;|&nbsp; ")}</div>
      <div class="text-rose-400 mt-0.5">${[usOut, caOut].filter(Boolean).join(" &nbsp;|&nbsp; ")}</div>
    `;
  }

  if (!grid) return;
      const _livOuter = grid.parentElement;
  if (_livOuter && _livOuter.parentElement) {
    let _jBox = document.getElementById("edgeBottomTradeJournal");
    if (!_jBox) {
      _jBox = document.createElement("div");
      _jBox.id = "edgeBottomTradeJournal";
      _livOuter.parentElement.insertBefore(_jBox, _livOuter);
    }
        const _jList = JSON.parse(localStorage.getItem("edge_trade_journal") || "[]");
    const _allU = Object.values(telemetry || {}).flatMap(v => Array.isArray(v) ? v : (v && typeof v === "object" ? Object.values(v).flat().filter(x => x && typeof x === "object" && x.ticker) : []));
    window._removeJournalTrade = (idx) => {
      const list = JSON.parse(localStorage.getItem("edge_trade_journal") || "[]");
      list.splice(idx, 1);
      localStorage.setItem("edge_trade_journal", JSON.stringify(list));
      if (typeof renderLivermoreAndHeader === "function") renderLivermoreAndHeader();
    };
    const _regimeLabel = String(telemetry?.regime?.label || telemetry?.us?.regime || telemetry?.macro?.regime || "CHOPPY / SIDEWAYS GRIND").toUpperCase();
    const _isBull = /BULL|UPTREND|RISK-ON/i.test(_regimeLabel);
    const _isBear = /BEAR|CRASH|RISK-OFF|DEFENSIVE/i.test(_regimeLabel);
    const _regimeMode = _isBull ? "BULL UPTREND" : (_isBear ? "BEAR DEFENSIVE" : "SIDEWAYS GRIND");
      const { us: _usReg, ca: _caReg } = getMacroRegimes();
  window._latestMacroRegime = _usReg;
  const _jSimPills = Object.entries(STRATEGY_REGIME_MAP).map(([sKey, cfg]) => {
    const stObj = getStrategySplitStatus(sKey);
    const st = stObj.split
      ? "background:#451a03;color:#fcd34d;border:1px solid #f59e0b;"
      : stObj.active
        ? "background:#064e3b;color:#6ee7b7;border:1px solid #10b981;"
        : "background:#0f172a;color:#94a3b8;border:1px solid #334155;text-decoration:line-through;";
    return `<button type="button" style="${st}" onclick="window._toggleStrategyRegime('${sKey}', 'renderLivermoreAndHeader')" title="Best in ${cfg.fit.join("/")} • Click to toggle" class="px-1.5 py-0.5 rounded-full text-[9px] font-bold transition">${cfg.label}: ${stObj.badge}</button>`;
  }).join("");
    
    _jBox.innerHTML = _jList.length ? `
      <div class="mb-5 bg-slate-950/90 border border-indigo-500/40 rounded-xl p-3.5 space-y-2 shadow-lg">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-indigo-300">📒 Active Trade Journal • Regime: <span class="text-amber-300">${_usReg === _caReg ? _usReg : `🇺🇸 ${_usReg} / 🇨🇦 ${_caReg}`}</span> (${_jList.length} Open)</div>
          <div class="text-[10px] text-slate-400">Matches each stock's active strategy (Buffett Value, Wheel/CC, 50-SMA Trend) + DTE &amp; lot coverage</div>
        </div>
        <div class="flex flex-wrap items-center gap-1 bg-slate-900/70 border border-slate-800/80 rounded-lg px-2 py-1.5">
          <span class="text-[10px] font-extrabold text-indigo-200 mr-1">Active Bot Strategies:</span>
          ${_jSimPills}
        </div>
        <div class="space-y-1.5 text-xs">
          ${_jList.map((tr, idx) => {
            const live = _allU.find(x => String(x?.ticker || "").toUpperCase() === String(tr.ticker || "").toUpperCase()) || {};
            const curPx = Number(live.price || live.last_price || live.close || tr.stockPx || tr.entry);
            const isOpt = tr.type === "CALL" || tr.type === "PUT";
            const _botHits = getRegimeMatchedBadgesForTicker(tr.ticker);
            const _botHitHtml = _botHits.length ? _botHits.map(b => `<span class="ml-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">🤖 ${b}</span>`).join("") : "";
            const tkBtn = `<span onclick="selectStockByTicker('${tr.ticker}')" style="background:#1e1b4b;color:#a5b4fc;border:1px solid #4338ca;padding:2px 8px;border-radius:6px;cursor:pointer;" class="font-extrabold text-xs">${fmtTicker(tr.ticker)}</span>${_botHitHtml}`;
            if (tr.type === "CASH") {
              const amt = Number(tr.amount || 0);
              const apy = Number(tr.apy || 4.02);
              const daysHeld = tr.date ? Math.max(0, Math.floor((new Date() - new Date(tr.date + "T00:00:00")) / 86400000)) : 0;
              const accrued = amt * (apy / 100) * (daysHeld / 365);
              const moYield = amt * (apy / 100) / 12;
              const cashBadge = `<span style="background:#064e3b;color:#6ee7b7;border:1px solid #047857;padding:2px 8px;border-radius:6px;" class="font-extrabold text-xs">💵 ${tr.ticker}</span>`;
              const cashRec = daysHeld < 30
                ? `<span class="px-2 py-0.5 rounded bg-slate-900 text-emerald-300 border border-slate-700 font-semibold text-[10px]">⏳ CASH RESERVE (${apy.toFixed(2)}% APY): HOLD ≥30D (${30 - daysHeld}D LEFT) • +$${moYield.toFixed(2)}/MO</span>`
                : _isBull
                  ? `<span class="px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700 font-bold text-[10px]">🚀 BULL REGIME: DRY POWDER READY (T+1 SETTLEMENT) FOR PULLBACK ENTRY</span>`
                  : `<span class="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 font-bold text-[10px]">💵 ${_regimeMode}: EARNING ${apy.toFixed(2)}% APY — DEPLOY ONLY ON HIGH-CONVICTION SETUPS</span>`;
              return `
                <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-900/80 border border-slate-800 rounded-lg px-2.5 py-2">
                  <div class="flex flex-wrap items-center gap-2">
                    ${cashBadge}
                    <span class="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/60 font-bold text-[10px]">MONEY MARKET • ${(amt / 10).toFixed(3)} UNITS @ $10.00</span>
                    <span class="text-slate-300">$${amt.toFixed(2)} USD (${daysHeld}d held)</span>
                    <span class="font-bold text-emerald-300">Accrued: +$${accrued.toFixed(2)} (~$${moYield.toFixed(2)}/mo)</span>
                  </div>
                  <div class="flex items-center gap-2">
                    ${cashRec}
                    <button type="button" onclick="window._removeJournalTrade(${idx})" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-900/70 text-slate-300 hover:text-white text-[10px] font-bold">Close</button>
                  </div>
                </div>`;
            }

            if (isOpt) {
              const sideLabel = tr.side === "SHORT" ? "SHORT" : "LONG";
              const strikePx = Number(tr.strike || 0);
              const itm = tr.type === "CALL" ? curPx > strikePx : curPx < strikePx;
              const intrinsic = tr.type === "CALL" ? Math.max(0, curPx - strikePx) : Math.max(0, strikePx - curPx);
              const estPnl = tr.side === "SHORT"
                ? (Number(tr.entry) - intrinsic) * Number(tr.contracts || 1) * 100
                : (intrinsic - Number(tr.entry)) * Number(tr.contracts || 1) * 100;
              const distPct = strikePx > 0 ? ((strikePx - curPx) / curPx) * 100 : 0;
              const dte = tr.expiry && tr.expiry !== "N/A" ? Math.ceil((new Date(tr.expiry + "T16:00:00") - new Date()) / 86400000) : null;
              const dteTag = dte !== null ? `${dte}d` : "";
              const recAction = tr.side === "SHORT"
                ? (itm
                    ? `<span class="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 font-extrabold text-[10px]">⚠️ WHEEL: ROLL UP & OUT (ITM${dteTag ? ` • ${dteTag}` : ""})</span>`
                    : (dte !== null && dte > 60)
                      ? `<span class="px-2 py-0.5 rounded bg-slate-900 text-indigo-300 border border-indigo-700/60 font-semibold text-[10px]">⏳ LEAPS/LONG-DATED (${dte}d) — CHECK LIVE BID BEFORE CLOSING</span>`
                      : Math.abs(distPct) >= 20
                        ? `<span class="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 font-extrabold text-[10px]">💰 WHEEL: BUY TO CLOSE ≥50% PROFIT (${Math.abs(distPct).toFixed(0)}% OTM${dteTag ? ` • ${dteTag}` : ""})</span>`
                        : _isBull && tr.type === "CALL"
                          ? `<span class="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700 font-bold text-[10px]">⚡ BULL REGIME: WATCH CALL CAP (${Math.abs(distPct).toFixed(0)}% OTM)</span>`
                          : `<span class="px-2 py-0.5 rounded bg-slate-900 text-emerald-300 border border-slate-700 font-semibold text-[10px]">⏳ WHEEL: THETA DECAY WORKING (${Math.abs(distPct).toFixed(0)}% OTM${dteTag ? ` • ${dteTag}` : ""})</span>`)
                : (itm && intrinsic > Number(tr.entry)
                    ? `<span class="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 font-extrabold text-[10px]">🎯 LONG OPTION: TAKE PROFIT / SCALE OUT (ITM)</span>`
                    : `<span class="px-2 py-0.5 rounded bg-slate-900 text-indigo-300 border border-slate-700 font-semibold text-[10px]">⏳ LONG OPTION: HOLD — WATCH $${strikePx.toFixed(2)}${dteTag ? ` (${dteTag})` : ""}</span>`);
              return `
                <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-900/80 border border-slate-800 rounded-lg px-2.5 py-2">
                  <div class="flex flex-wrap items-center gap-2">
                    ${tkBtn}
                    <span class="px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/60 font-bold text-[10px]">${sideLabel} ${tr.contracts}x $${strikePx.toFixed(2)} ${tr.type} (${tr.expiry || "N/A"})</span>
                    <span class="text-slate-300">@ $${Number(tr.entry).toFixed(4)} prem</span>
                    <span class="text-slate-400">Stock: <strong class="text-white">$${curPx.toFixed(2)}</strong></span>
                    <span class="font-bold ${estPnl >= 0 ? "text-emerald-300" : "text-rose-300"}">Intrinsic P&L: ${estPnl >= 0 ? "+" : ""}$${estPnl.toFixed(0)}</span>
                  </div>
                  <div class="flex items-center gap-2">
                    ${recAction}
                    <button type="button" onclick="window._removeJournalTrade(${idx})" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-900/70 text-slate-300 hover:text-white text-[10px] font-bold">Close</button>
                  </div>
                </div>`;
            }
            const stopPx = Number(tr.stop || 0);
            const targetPx = Number(tr.target || 0);
            const s50 = Number(live.technicals?.sma50 || 0);
            const s200 = Number(live.technicals?.sma200 || 0);
            const rsi = Number(live.technicals?.rsi14 || 50);
            const iv = Number(live.options?.iv_pct ?? 0);
            const hv = Number(live.technicals?.hv20_pct ?? 0);
            const divYield = Number(live.fundamentals?.dividend_yield_pct || live.dividend_yield || 0);
            const isBuffett = Boolean(live.scanners?.buffett || live.buffett_pass || (live.fundamentals?.pe > 0 && live.fundamentals?.pe < 22));
            const totalLots = Math.floor(tr.shares / 100);
            const coveredLots = _jList
              .filter(o => String(o.ticker || "").toUpperCase() === String(tr.ticker || "").toUpperCase() && o.type === "CALL" && o.side === "SHORT")
              .reduce((sum, o) => sum + Number(o.contracts || 1), 0);
            const openLots = Math.max(0, totalLots - coveredLots);
            const pnl = (curPx - tr.entry) * tr.shares;
            const pnlPct = ((curPx - tr.entry) / tr.entry) * 100;

            let recAction = "";
            if (totalLots >= 1) {
              // COVERED CALL / WHEEL STRATEGY (100+ Share Board Lots)
              if (openLots === 0) {
                recAction = `<span class="px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700 font-extrabold text-[10px]">📞 WHEEL: ALL ${totalLots}/${totalLots} LOTS COVERED — LOWERING BASIS</span>`;
              } else {
                const covTag = coveredLots > 0 ? `${coveredLots}/${totalLots} COVERED • ` : "";
                const divTag = divYield >= 2 ? " • CHECK EX-DIV" : "";
                if (rsi < 45 || curPx < tr.entry * 0.96) {
                  recAction = `<span class="px-2 py-0.5 rounded bg-slate-900 text-indigo-300 border border-indigo-700/60 font-bold text-[10px]">⏳ WHEEL (${covTag}${openLots} OPEN): WAIT FOR GREEN BOUNCE TO SELL CALL${divTag}</span>`;
                } else if (iv > 0 && hv > 0 && iv >= hv) {
                  recAction = `<span class="px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700 font-extrabold text-[10px]">📞 WHEEL (${covTag}${openLots} OPEN): SELL CALL ≥ $${Math.max(tr.entry, curPx).toFixed(2)} (IV ${iv.toFixed(0)}% ≥ HV ${hv.toFixed(0)}%)${divTag}</span>`;
                } else {
                  recAction = `<span class="px-2 py-0.5 rounded bg-slate-900 text-emerald-300 border border-slate-700 font-semibold text-[10px]">⏳ WHEEL (${covTag}${openLots} OPEN): HOLD — LOW IV (${iv.toFixed(0)}%), WAIT FOR IV SPIKE${divTag}</span>`;
                }
              }
            } else if (isBuffett || tr.shares <= 10) {
              // BUFFETT / MUNGER VALUE OR SMALL ODD-LOT HOLD (Avoids $9.99 commission drag)
              if (s200 > 0 && curPx < s200 && !_isBull) {
                recAction = `<span class="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700 font-bold text-[10px]">⚠️ VALUE CHECK: BELOW 200-SMA ($${s200.toFixed(2)}) — VERIFY MOAT/EARNINGS</span>`;
              } else {
                recAction = `<span class="px-2 py-0.5 rounded bg-slate-900 text-emerald-300 border border-slate-700 font-semibold text-[10px]">💎 BUFFETT VALUE / CORE HOLD — THESIS INTACT (AVOID FEE DRAG)</span>`;
              }
            } else {
              // 50-SMA TREND / SWING STRATEGY
              if (stopPx > 0 && curPx <= stopPx && !_isBull) {
                recAction = `<span class="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 font-extrabold text-[10px]">🚨 SWING STOP HIT ($${stopPx.toFixed(2)}) — EXIT / ROTATE</span>`;
              } else if (s50 > 0 && curPx < s50) {
                recAction = `<span class="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700 font-bold text-[10px]">⚠️ TREND BREAK: BELOW 50-SMA ($${s50.toFixed(2)}) — TIGHTEN STOP</span>`;
              } else if (targetPx > 0 && curPx >= targetPx) {
                recAction = `<span class="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 font-extrabold text-[10px]">🎯 2R TARGET HIT — TRAIL STOP / PARTIAL TRIM</span>`;
              } else {
                recAction = `<span class="px-2 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-700/60 font-semibold text-[10px]">🚀 TREND INTACT: RIDE ABOVE 50-SMA</span>`;
              }
            }

            return `
              <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-900/80 border border-slate-800 rounded-lg px-2.5 py-2">
                <div class="flex flex-wrap items-center gap-2">
                  ${tkBtn}
                  <span class="text-slate-300">${tr.shares} shs @ $${Number(tr.entry).toFixed(2)}</span>
                  <span class="text-slate-400">Now: <strong class="text-white">$${curPx.toFixed(2)}</strong></span>
                  <span class="font-bold ${pnl >= 0 ? "text-emerald-300" : "text-rose-300"}">${pnl >= 0 ? "+" : ""}$${pnl.toFixed(2)} (${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(1)}%)</span>
                </div>
                <div class="flex items-center gap-2">
                  ${recAction}
                  <button type="button" onclick="window._removeJournalTrade(${idx})" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-900/70 text-slate-300 hover:text-white text-[10px] font-bold">Close</button>
                </div>
              </div>`;
          }).join("")}
        </div>
      </div>` : "";

    }

    const isRadarHidden = Boolean(panelCollapsed.livermore_radar);
  const headerWrap = grid.previousElementSibling;
  if (headerWrap) {
    headerWrap.classList.add("flex", "flex-wrap", "items-center", "justify-between", "gap-2", "w-full");
    let radarToggleBtn = document.getElementById("btnToggleLivermoreRadar");
    if (!radarToggleBtn) {
      radarToggleBtn = document.createElement("button");
      radarToggleBtn.id = "btnToggleLivermoreRadar";
      radarToggleBtn.type = "button";
      radarToggleBtn.className = "ml-auto px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 transition cursor-pointer";
      radarToggleBtn.addEventListener("click", () => togglePanelSection("livermore_radar", renderLivermoreAndHeader));
      headerWrap.appendChild(radarToggleBtn);
    }
    radarToggleBtn.textContent = isRadarHidden ? "Show" : "Hide";
    headerWrap.querySelectorAll("button:not(#btnToggleLivermoreRadar)").forEach(btn => btn.classList.toggle("hidden", isRadarHidden));
  }
  if (isRadarHidden) {
    grid.classList.add("hidden");
    return;
  }
  grid.classList.remove("hidden");

  const pairs = Array.isArray(liv.pairs) ? liv.pairs : [];
  const filtered = livFilterBuyOnly ? pairs.filter(p => String(p.signal || "").includes("BUY")) : pairs;

  if (!filtered.length) {
    grid.innerHTML = `<div class="col-span-full text-xs text-slate-400 bg-slate-950 border border-slate-800 rounded-lg p-3">${
      pairs.length
        ? "No sectors currently have a double Leader + Sister confirmation. Click 'All 22' to inspect every sector."
        : "No Livermore sector telemetry loaded yet — run update.py once to populate all 11 U.S. & 11 Canadian sector pairs."
    }</div>`;
    return;
  }

  grid.innerHTML = filtered.map(p => {
    const isBuy = String(p.signal || "").includes("BUY");
    const isWatch = String(p.signal || "").includes("WATCH");
    const cardBorder = isBuy ? "border-emerald-500/70 bg-emerald-950/30" : isWatch ? "border-amber-500/40 bg-slate-950" : "border-slate-800 bg-slate-950/70";
    const badge = isBuy
      ? `<span class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-500/50">🟢 LIVERMORE BUY</span>`
      : isWatch
      ? `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/40">🟡 WATCH</span>`
      : `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/40">🔴 AVOID</span>`;

    const leaderWins = (p.leader_5d_pct ?? 0) >= (p.sister_5d_pct ?? 0);
    const first = leaderWins
      ? { tk: p.leader, pct: p.leader_5d_pct, ok: p.leader_ok }
      : { tk: p.sister, pct: p.sister_5d_pct, ok: p.sister_ok };
    const second = leaderWins
      ? { tk: p.sister, pct: p.sister_5d_pct, ok: p.sister_ok }
      : { tk: p.leader, pct: p.leader_5d_pct, ok: p.leader_ok };

    const legBadge = (item, isPick) => `
      <button type="button" onclick="quickAnalyzeLivermore('${item.tk}')" class="px-1.5 py-0.5 rounded text-[11px] font-semibold cursor-pointer hover:brightness-125 transition ${
        item.ok ? "bg-emerald-950 text-emerald-300 border border-emerald-700/60" : "bg-slate-900 text-slate-400 border border-slate-800"
      }">
        ${isPick && isBuy ? "⭐ PICK " : (item.ok ? "✓ " : "· ")}${item.tk} (${item.pct >= 0 ? "+" : ""}${item.pct}%)
      </button>
    `;

    const flowTag = p.flow_label
      ? `<span class="text-[10px] font-semibold ${p.cmf_20d > 0 ? "text-emerald-400" : "text-slate-400"}">• ${p.flow_label} (CMF ${fmtCmf(p.cmf_20d)})</span>`
      : "";

    return `
      <div class="rounded-lg border ${cardBorder} p-3 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="text-xs font-bold text-white">${p.market === "CA" ? "🇨🇦" : "🇺🇸"} ${p.sector} <span class="text-slate-400 font-normal">(${p.etf})</span> ${flowTag}</div>
          ${badge}
        </div>
        <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
          ${legBadge(first, true)}
          <span class="text-[10px] text-slate-500">+</span>
          ${legBadge(second, false)}
        </div>
      </div>
    `;
  }).join("");

  renderLivermoreSim();
}



function quickAnalyzeLivermore(tk) {
  const inp = document.getElementById("tickerInput");
  const btn = document.getElementById("btnLookup");
  if (inp && btn) {
    inp.value = tk;
    btn.click();
    inp.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}


document.getElementById("btnLivAll")?.addEventListener("click", () => {
  livFilterBuyOnly = false;
  document.getElementById("btnLivAll").className = "px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold";
  document.getElementById("btnLivBuy").className = "px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold";
  renderLivermoreAndHeader();
});

document.getElementById("btnLivBuy")?.addEventListener("click", () => {
  livFilterBuyOnly = true;
  document.getElementById("btnLivBuy").className = "px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold";
  document.getElementById("btnLivAll").className = "px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold";
  renderLivermoreAndHeader();
});

function buildSimTablesHtml({ openPos, closed, isShort, hoverClass, emptyOpenMsg, emptyClosedMsg }) {
  const pfx = isShort ? "-" : "";
  const openHtml = openPos.length > 0 ? `
    <div class="overflow-x-auto"><table class="w-full text-left text-xs border-collapse">
      <thead><tr class="text-[10px] uppercase text-slate-400 border-b border-slate-800">
        <th class="py-1.5 pr-2">Ticker</th><th class="py-1.5 px-2">Tranches</th><th class="py-1.5 px-2">Shares</th>
        <th class="py-1.5 px-2">Avg Entry</th><th class="py-1.5 px-2">Current</th><th class="py-1.5 px-2">Stop</th>
        <th class="py-1.5 pl-2 text-right">Unrealized P&amp;L</th>
      </tr></thead>
      <tbody class="divide-y divide-slate-800/80">${openPos.map(p => {
        const entryPx = Number(p.avg_entry_price ?? p.avg_entry ?? 0);
        const curPx = Number(p.current_price ?? entryPx);
        const basisCad = Number(p.cost_basis_cad ?? p.collateral_cad ?? 0);
        const uCad = Number(p.unrealized_pnl_cad ?? 0);
        const uPct = p.unrealized_pnl_pct != null
          ? Number(p.unrealized_pnl_pct)
          : (basisCad > 0 ? (uCad / basisCad) * 100 : 0);
        const trancheTxt = p.tranche != null
          ? `${p.tranche}/4`
          : (p.tranches != null ? `${p.tranches}/4` : "1/1");
        return `<tr class="hover:bg-slate-900/60">
          <td class="py-2 pr-2 font-bold text-white cursor-pointer ${hoverClass}" onclick="quickAnalyzeLivermore('${p.ticker}')">${pfx}${fmtTicker(p.ticker)} <span class="text-[10px] text-slate-400 font-normal">(${p.currency})</span></td>
          <td class="py-2 px-2 text-slate-300">${trancheTxt}</td><td class="py-2 px-2 text-slate-300">${p.shares}</td>
          <td class="py-2 px-2 text-slate-300">${entryPx.toFixed(2)}</td><td class="py-2 px-2 text-white font-semibold">${curPx.toFixed(2)}</td>
          <td class="py-2 px-2 ${isShort ? "text-rose-300" : "text-amber-300"}">${Number(p.stop_price ?? 0).toFixed(2)}</td>
          <td class="py-2 pl-2 text-right font-bold ${uCad >= 0 ? "text-emerald-400" : "text-rose-400"}">${uCad >= 0 ? "+" : ""}$${uCad.toFixed(0)} CAD (${uPct >= 0 ? "+" : ""}${uPct.toFixed(1)}%)</td>
        </tr>`;
      }).join("")}</tbody>
    </table></div>` : `<div class="text-xs text-slate-400 py-1">${emptyOpenMsg}</div>`;

  const wins = closed.filter(t => Number(t.pnl_cad ?? 0) > 0);
  const losses = closed.filter(t => Number(t.pnl_cad ?? 0) <= 0);
  const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
  const avgWin = wins.length > 0
    ? wins.reduce((sum, t) => sum + Number(t.pnl_cad ?? 0), 0) / wins.length
    : 0;
  const avgLoss = losses.length > 0
    ? losses.reduce((sum, t) => sum + Number(t.pnl_cad ?? 0), 0) / losses.length
    : 0;
  const expectancy = closed.length > 0
    ? closed.reduce((sum, t) => sum + Number(t.pnl_cad ?? 0), 0) / closed.length
    : 0;
  const sampleNote = closed.length < 30 ? " • small sample (<30)" : "";

  const statsStrip = closed.length > 0 ? `
    <div class="text-[11px] text-slate-300 mb-2 flex flex-wrap gap-x-4 gap-y-1">
      <span>Trades: <strong>n=${closed.length}</strong>${sampleNote}</span>
      <span>Win Rate: <strong>${winRate.toFixed(1)}%</strong></span>
      <span>Avg Win / Loss: <strong class="text-emerald-400">+$${avgWin.toFixed(0)}</strong> / <strong class="text-rose-400">$${avgLoss.toFixed(0)}</strong></span>
      <span>Expectancy: <strong class="${expectancy >= 0 ? "text-emerald-400" : "text-rose-400"}">${expectancy >= 0 ? "+" : ""}$${expectancy.toFixed(0)} CAD/trade</strong></span>
    </div>` : "";

  const closedHtml = closed.length > 0 ? `${statsStrip}
    <div class="overflow-x-auto max-h-64 overflow-y-auto"><table class="w-full text-left text-xs border-collapse">
      <thead><tr class="text-[10px] uppercase text-slate-400 border-b border-slate-800">
        <th class="py-1.5 pr-2">Ticker</th><th class="py-1.5 px-2">Opened</th><th class="py-1.5 px-2">Size</th>
        <th class="py-1.5 px-2">Closed</th><th class="py-1.5 px-2 text-right">Realized P&amp;L</th><th class="py-1.5 pl-2 text-right">Bankroll</th>
      </tr></thead>
      <tbody class="divide-y divide-slate-800/80">${closed.slice().reverse().map(t => {
        const tPnl = Number(t.pnl_cad ?? 0);
        const tPct = Number(t.pnl_pct ?? 0);
        const reasonTxt = t.sell_reason ?? t.reason ?? "";
        return `<tr class="hover:bg-slate-900/60">
          <td class="py-1.5 pr-2 font-bold text-white">${pfx}${fmtTicker(t.ticker)}</td>
          <td class="py-1.5 px-2 text-slate-300">${t.buy_date} @ ${Number(t.buy_price ?? 0).toFixed(2)}</td>
          <td class="py-1.5 px-2 text-slate-300">${pfx}${t.shares} sh ($${Number(t.cost_cad ?? 0).toFixed(0)})</td>
          <td class="py-1.5 px-2 text-slate-200">${t.sell_date} @ ${Number(t.sell_price ?? 0).toFixed(2)} <span class="text-[11px] text-slate-400">(${reasonTxt})</span></td>
          <td class="py-1.5 px-2 text-right font-bold ${tPnl >= 0 ? "text-emerald-400" : "text-rose-400"}">${tPnl >= 0 ? "+" : ""}$${tPnl.toFixed(0)} (${tPct >= 0 ? "+" : ""}${tPct.toFixed(1)}%)</td>
          <td class="py-1.5 pl-2 text-right font-semibold text-slate-200">$${Number(t.running_equity_cad ?? 0).toLocaleString("en-CA", { maximumFractionDigits: 0 })}</td>
        </tr>`;
      }).join("")}</tbody>
    </table></div>` : `<div class="text-xs text-slate-400 py-1">${emptyClosedMsg}</div>`;

  return { openHtml, closedHtml };
}


function renderLivermoreShortSim() {
  renderShortBotCard({
    hostId: "livermoreShortSimWrap",
    simKey: "livermore_short_sim",
    title: "Jesse Livermore Bear-Side Short Simulator",
    subtitle: "Tandem Sector Distribution (Leader + Sister < 50-SMA) • 20D Support Breakdown on ≥1.3x Vol • Downside Pyramiding • +8.5% Cover Stop",
    initMsg: "Jesse Livermore Bear-Side Short $40,000 CAD Bot initializes on the next GitHub Actions sync.",
    emptyOpenMsg: "No active short positions — waiting for a non-BULL market regime + tandem Leader & Sister breakdown below 20-day support.",
    openHeader: "Active Livermore Short Positions",
    closedHeader: "Completed Livermore Short & Cover Ledger",
    maxSlots: 5
  });
}

function renderChanosSim() {
  renderShortBotCard({
    hostId: "chanosSimWrap",
    simKey: "chanos_sim",
    title: "Jim Chanos Fundamental Short-Seller Simulator",
    subtitle: "ROIC < 8% • FCF Burn / High Accruals • Net Debt/EBITDA > 3.5x or Altman Distress • Price < 50-SMA • 5% Max Kynikos Cap • +10% Stop",
    initMsg: "Jim Chanos Fundamental Short $40,000 CAD Bot initializes on the next GitHub Actions sync.",
    emptyOpenMsg: "No active Chanos shorts — scanning for non-financial stocks failing all 5 forensic short gates while trading below their 50-SMA.",
    openHeader: "Active Kynikos Short Book",
    closedHeader: "Completed Chanos Short & Cover Ledger",
    maxSlots: 15
  });
}

function renderShortBotCard(opts) {
  const host = document.getElementById(opts.hostId);
  if (!host) return;
  const sim = telemetry && telemetry[opts.simKey];
  if (!sim) { host.innerHTML = `<div class="mt-4 pt-3 border-t border-slate-800 text-xs text-slate-400">${opts.initMsg}</div>`; return; }
  const cash = Number(sim.cash_cad ?? 40000), eq = Number(sim.equity_cad ?? 40000);
  const pnl = Number(sim.net_pnl_cad ?? (eq - 40000)), pnlPct = Number(sim.net_pnl_pct ?? (((eq / 40000) - 1) * 100).toFixed(2));
  const openPos = Array.isArray(sim.open_positions) ? sim.open_positions : [];
  const closed = Array.isArray(sim.closed_trades) ? sim.closed_trades : [];
  const { openHtml, closedHtml } = buildSimTablesHtml({ openPos, closed, isShort: true, hoverClass: "hover:text-rose-300", emptyOpenMsg: opts.emptyOpenMsg, emptyClosedMsg: "No covered short trades logged yet." });
  const isShortLiv = opts.hostId === "livermoreShortSimWrap";
  host.innerHTML = buildCollapsibleSimShell({
    key: isShortLiv ? "sim_livermore_short" : "sim_chanos",
    title: isShortLiv ? "Jesse Livermore (Bear-Side Short)" : "Jim Chanos (Fundamental Short)",
    accentClass: "text-rose-300", openCount: openPos.length, maxSlots: opts.maxSlots, subtitle: opts.subtitle,
    marketOpen: sim.market_open, marketStatus: sim.market_status, cash, eq, pnl, pnlPct, closedCount: closed.length,
    winRate: sim.win_rate_pct ?? null, openHeader: opts.openHeader, openHtml, closedHeader: opts.closedHeader, closedHtml,
    rerenderFnName: isShortLiv ? "renderLivermoreShortSim" : "renderChanosSim"
  });
}

function renderLivermoreSim() {
  renderLongBotCard({
    hostId: "livermoreSimWrap", simKey: "livermore_sim", key: "sim_livermore", title: "Jesse Livermore (Long Breakout)",
    accentClass: "text-amber-300", hoverClass: "hover:text-emerald-300", rerenderFnName: "renderLivermoreSim",
    subtitle: "Tandem Sector Leader + Sister • 3-Tranche Pyramiding (+2.5% / +5%) • -7.5% Stop",
    initMsg: "Jesse Livermore $40,000 CAD Bot initializes on the next GitHub Actions sync.",
    emptyOpenMsg: "No active positions — sitting in cash awaiting confirmed tandem sector breakout.",
    openHeader: "Active Livermore Positions", closedHeader: "Completed Round-Trip Trade Ledger"
  });
}

function renderMinerviniSim() {
  renderLongBotCard({
    hostId: "minerviniSimWrap", simKey: "minervini_sim", key: "sim_minervini", title: "Mark Minervini (SEPA)",
    accentClass: "text-cyan-300", hoverClass: "hover:text-cyan-300", rerenderFnName: "renderMinerviniSim",
    subtitle: "Stage 2 Trend Template + VCP Contraction + CAN SLIM Earnings • -7.5% Hard Stop • Free-Roll Breakeven at +8%",
    initMsg: "Mark Minervini SEPA $40,000 CAD Bot initializes on the next GitHub Actions sync.",
    emptyOpenMsg: "No active SEPA positions — scanning for Stage 2 Trend Template + VCP breakout + CAN SLIM earnings.",
    openHeader: "Active Minervini SEPA Positions", closedHeader: "Completed SEPA Round-Trip Trade Ledger"
  });
}

function renderConnorsSim() {
  renderLongBotCard({
    hostId: "connorsSimWrap",
    simKey: "connors_sim",
    key: "sim_connors",
    title: "Larry Connors (RSI-2 Mean Reversion)",
    accentClass: "text-emerald-300",
    hoverClass: "hover:text-emerald-300",
    rerenderFnName: "renderConnorsSim",
    subtitle: "Safety Passed + Price > 200-SMA + 2-Day RSI ≤ 10 Panic Pullback • Exit on Close > 5-SMA or -7.5% Stop",
    initMsg: "Larry Connors RSI(2) Mean-Reversion $40,000 CAD Bot initializes on the next GitHub Actions sync.",
    emptyOpenMsg: "No active pullback trades — waiting for a safe stock above its 200-SMA to hit 2-day RSI ≤ 10.",
    openHeader: "Active Connors RSI(2) Pullbacks",
    closedHeader: "Completed RSI(2) Bounce Ledger"
  });
}

function renderCramerSim() {
  renderLongBotCard({
    hostId: "cramerSimWrap",
    simKey: "cramer_sim",
    key: "sim_cramer",
    title: "Inverse Cramer (Mad Money Fade)",
    accentClass: "text-amber-300",
    hoverClass: "hover:text-amber-300",
    rerenderFnName: "renderCramerSim",
    subtitle: "CNBC + Quiver Dual-Verified • Short Cramer Buys / Long Cramer Sells • Exit: 20-Day Hold, +12% Target, -8% Stop, or Flip",
    initMsg: "Inverse Cramer $40,000 CAD Bot initializes on the next GitHub Actions sync.",
    emptyOpenMsg: "No active Inverse Cramer positions — scanning CNBC Mad Money & Quiver Quant for calls.",
    openHeader: "Active Inverse Cramer Positions",
    closedHeader: "Completed Inverse Cramer Ledger"
  });
}

function renderRaschkeSim() {
  renderLongBotCard({
    hostId: "raschkeSimWrap",
    simKey: "raschke_sim",
    key: "sim_raschke",
    title: "Linda Raschke (Holy Grail ADX Pullback)",
    accentClass: "text-cyan-300",
    hoverClass: "hover:text-cyan-300",
    rerenderFnName: "renderRaschkeSim",
    subtitle: "Best in: BULL / SIDEWAYS • Strong Trend Pullback to 20-EMA • Exit: Swing High Target, 1.5x ATR Stop, or 7-Day Swing",
    initMsg: "Linda Raschke $40,000 CAD Bot initializes on the next GitHub Actions sync.",
    emptyOpenMsg: "No active Raschke Holy Grail setups — scanning for strong trends pulling back to 20-EMA.",
    openHeader: "Active Raschke Holy Grail Swings",
    closedHeader: "Completed Raschke Swing Ledger"
  });
}

function renderTudorSim() {
  renderLongBotCard({
    hostId: "tudorSimWrap",
    simKey: "tudor_sim",
    key: "sim_tudor",
    title: "Paul Tudor Jones (200-Day SMA Defense)",
    accentClass: "text-sky-300",
    hoverClass: "hover:text-sky-300",
    rerenderFnName: "renderTudorSim",
    subtitle: "Best in: BULL (Cash Defense in BEAR) • Trend Leaders > 200-SMA • Exit: Immediate Sell on Daily Close < 200-SMA",
    initMsg: "Paul Tudor Jones $40,000 CAD Bot initializes on the next GitHub Actions sync.",
    emptyOpenMsg: "No active 200-SMA trend positions — holding cash protection.",
    openHeader: "Active 200-SMA Trend Positions",
    closedHeader: "Completed 200-SMA Defense Ledger"
  });
}

function renderGreenblattSim() {
  renderLongBotCard({
    hostId: "greenblattSimWrap",
    simKey: "greenblatt_sim",
    key: "sim_greenblatt",
    title: "Joel Greenblatt (Magic Formula Value)",
    accentClass: "text-lime-300",
    hoverClass: "hover:text-lime-300",
    rerenderFnName: "renderGreenblattSim",
    subtitle: "Best in: SIDEWAYS / BULL • Top Ranked Earnings Yield + Return on Capital (Ex-Financials/Utilities) • Exit: 1-Year Cycle",
    initMsg: "Joel Greenblatt $40,000 CAD Bot initializes on the next GitHub Actions sync.",
    emptyOpenMsg: "No active Magic Formula holdings — ranking universe by Earnings Yield + ROE.",
    openHeader: "Active Magic Formula Value Positions",
    closedHeader: "Completed 1-Year Magic Formula Ledger"
  });
}

function renderWeinsteinSim() {
  renderLongBotCard({
    hostId: "weinsteinSimWrap",
    simKey: "weinstein_sim",
    key: "sim_weinstein",
    title: "Stan Weinstein (Stage 2 Breakout)",
    accentClass: "text-indigo-300",
    hoverClass: "hover:text-indigo-300",
    rerenderFnName: "renderWeinsteinSim",
    subtitle: "Best in: BULL • Stage 1 Base Breakout Above Rising 30-Wk (150-Day) MA on High Volume • Exit: Stage 4 Breakdown",
    initMsg: "Stan Weinstein $40,000 CAD Bot initializes on the next GitHub Actions sync.",
    emptyOpenMsg: "No active Stage 2 breakouts — scanning for high-volume breakouts above rising 150-day MA.",
    openHeader: "Active Weinstein Stage 2 Leaders",
    closedHeader: "Completed Stage 2 Cycle Ledger"
  });
}




function renderLongBotCard(opts) {
  const host = document.getElementById(opts.hostId);
  if (!host) return;
  const sim = telemetry && telemetry[opts.simKey];
  if (!sim) { host.innerHTML = `<div class="mt-4 pt-3 border-t border-slate-800 text-xs text-slate-400">${opts.initMsg}</div>`; return; }
  const cash = Number(sim.cash_cad ?? 40000), eq = Number(sim.total_equity_cad ?? sim.equity_cad ?? 40000);
  const pnl = Number(sim.net_profit_cad ?? sim.net_pnl_cad ?? (eq - 40000)), pnlPct = Number(sim.net_profit_pct ?? sim.net_pnl_pct ?? (((eq / 40000) - 1) * 100).toFixed(2));
  const openPos = Array.isArray(sim.open_positions) ? sim.open_positions : [];
  const closed = Array.isArray(sim.closed_trades) ? sim.closed_trades : [];
  const { openHtml, closedHtml } = buildSimTablesHtml({ openPos, closed, isShort: false, hoverClass: opts.hoverClass, emptyOpenMsg: opts.emptyOpenMsg, emptyClosedMsg: "No closed trades logged yet." });
  host.innerHTML = buildCollapsibleSimShell({
    key: opts.key, title: opts.title, accentClass: opts.accentClass, openCount: openPos.length, maxSlots: 5, subtitle: opts.subtitle,
    marketOpen: sim.market_open, marketStatus: sim.market_status, cash, eq, pnl, pnlPct, closedCount: closed.length,
    winRate: sim.win_rate_pct ?? null, openHeader: opts.openHeader, openHtml, closedHeader: opts.closedHeader, closedHtml,
    rerenderFnName: opts.rerenderFnName
  });
}




  

let maTrendChart = null;
let maActiveRange = "1Y";
const maHistoryCache = {};

async function fetchYahooChartSeries(ticker, range, interval) {
  const cacheKey = `${ticker}_${range}_${interval}`;
  if (maHistoryCache[cacheKey]) return maHistoryCache[cacheKey];
     const h1 = "query1" + ".finance" + ".yahoo.com";
  const h2 = "query2" + ".finance" + ".yahoo.com";
  const p1 = "corsproxy" + ".io";
  const p2 = "api.allorigins" + ".win";
  const p3 = "api.codetabs" + ".com";
  const targets = [
    ["https:", "", h1, "v8", "finance", "chart", `${encodeURIComponent(ticker)}?range=${range}&interval=${interval}`].join("/"),
    ["https:", "", h2, "v8", "finance", "chart", `${encodeURIComponent(ticker)}?range=${range}&interval=${interval}`].join("/")
  ];
  const urls = [
    ["https:", "", p1, "?"].join("/") + encodeURIComponent(targets[0]),
    ["https:", "", p2, "raw?url="].join("/") + encodeURIComponent(targets[1]),
    ["https:", "", p3, "v1", "proxy?quest="].join("/") + encodeURIComponent(targets[0])
  ];


  

  for (const url of urls) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6500);
      const r = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!r.ok) continue;
      const j = await r.json();
      const res = j && j.chart && j.chart.result && j.chart.result[0];
      if (!res || !Array.isArray(res.timestamp)) continue;
      const closes = res.indicators && res.indicators.quote && res.indicators.quote[0] && res.indicators.quote[0].close;
      if (!Array.isArray(closes)) continue;
      const pts = [];
      for (let i = 0; i < res.timestamp.length; i++) {
        const c = closes[i];
        if (typeof c === "number" && Number.isFinite(c)) {
          const dt = new Date(res.timestamp[i] * 1000);
          const lbl = interval === "5m"
            ? dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            : dt.toISOString().slice(0, 10);
          pts.push({ d: lbl, c: +c.toFixed(2) });
        }
      }
      if (pts.length >= 2) {
        maHistoryCache[cacheKey] = pts;
        return pts;
      }
    } catch (_) {}
  }
  return null;
}

function calcSMAArray(values, period) {
  return values.map((_, idx) => {
    if (idx + 1 < period) return null;
    let sum = 0;
    for (let j = idx - period + 1; j <= idx; j++) sum += values[j];
    return +(sum / period).toFixed(2);
  });
}

function calcEMAArray(values, period) {
  if (!values.length) return [];
  const k = 2 / (period + 1);
  let ema = values[0];
  return values.map((v, i) => {
    if (i > 0) ema = (v - ema) * k + ema;
    return +ema.toFixed(2);
  });
}

function drawMACanvas(s, reqRange, dailyPts, intraPts) {
    dailyPts = (dailyPts || []).filter(p => p && Number(p.c) > 0);
  if (Array.isArray(intraPts)) intraPts = intraPts.filter(p => p && Number(p.c) > 0);
  if (dailyPts.length < 2) return;
  const fullCloses = dailyPts.map(p => p.c);
  const fullSma10 = calcSMAArray(fullCloses, 10);
  const fullEma21 = calcEMAArray(fullCloses, 21);
  const fullSma50 = calcSMAArray(fullCloses, 50);
  const fullSma150 = calcSMAArray(fullCloses, 150);
  const fullSma200 = calcSMAArray(fullCloses, 200);

  let labels = [], priceData = [], s10 = [], e21 = [], s50 = [], s150 = [], s200 = [];
  if (reqRange === "1D") {
    const pts = (intraPts && intraPts.length >= 2) ? intraPts : dailyPts.slice(-2);
    labels = pts.map(p => p.d);
    priceData = pts.map(p => p.c);
    const lastIdx = fullCloses.length - 1;
    s10 = pts.map(() => fullSma10[lastIdx]);
    e21 = pts.map(() => fullEma21[lastIdx]);
    s50 = pts.map(() => fullSma50[lastIdx]);
    s150 = pts.map(() => fullSma150[lastIdx]);
    s200 = pts.map(() => fullSma200[lastIdx]);
  } else {
    const sliceMap = { "1W": 5, "1M": 21, "1Y": 252 };
    const n = sliceMap[reqRange] || 252;
    const start = Math.max(0, dailyPts.length - n);
    labels = dailyPts.slice(start).map(p => p.d);
    priceData = fullCloses.slice(start);
    s10 = fullSma10.slice(start);
    e21 = fullEma21.slice(start);
    s50 = fullSma50.slice(start);
    s150 = fullSma150.slice(start);
    s200 = fullSma200.slice(start);
  }

  const canvas = document.getElementById("maTrendCanvas");
  if (!canvas) return;
  if (maTrendChart) maTrendChart.destroy();

  maTrendChart = new Chart(canvas.getContext("2d"), {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: `Price (${s.currency})`, data: priceData, borderColor: "#ffffff", borderWidth: 2.2, pointRadius: 0, tension: 0.1 },
        { label: "10-Day SMA", data: s10, borderColor: "#38bdf8", borderWidth: 1.5, pointRadius: 0, tension: 0.1 },
        { label: "21-Day EMA", data: e21, borderColor: "#10b981", borderWidth: 1.5, pointRadius: 0, tension: 0.1 },
        { label: "50-Day SMA", data: s50, borderColor: "#f59e0b", borderWidth: 1.6, pointRadius: 0, tension: 0.1 },
        { label: "150-Day SMA", data: s150, borderColor: "#a855f7", borderWidth: 1.6, pointRadius: 0, tension: 0.1 },
        { label: "200-Day SMA", data: s200, borderColor: "#ef4444", borderWidth: 1.8, pointRadius: 0, tension: 0.1 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { labels: { color: "#e2e8f0", font: { size: 11 }, usePointStyle: true, boxWidth: 8 } }
      },
      scales: {
        x: { ticks: { color: "#64748b", maxTicksLimit: 8 }, grid: { color: "#1e293b" } },
        y: { ticks: { color: "#94a3b8" }, grid: { color: "#1e293b" } }
      }
    }
  });
}

async function renderMultiTimeframeMAChart(s, rangeOverride) {
  if (!s) return;
  if (rangeOverride) maActiveRange = rangeOverride;
  if (maActiveRange === "5Y") maActiveRange = "1Y";

  const metricsGrid = document.getElementById("detMetricsGrid");
  if (!metricsGrid) return;

  let card = document.getElementById("maMultiTimeframeCard");
  if (!card) {
    card = document.createElement("div");
    card.id = "maMultiTimeframeCard";
    card.className = "mt-4 bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3";
    card.innerHTML = `
      <div id="maCardHeader" class="flex flex-wrap items-center justify-between gap-2"></div>
      <div style="position: relative; height: 384px; width: 100%;">
        <canvas id="maTrendCanvas"></canvas>
      </div>
    `;
    metricsGrid.parentNode.insertBefore(card, metricsGrid.nextSibling);
  }

  const ranges = ["1D", "1W", "1M", "1Y"];
  const btnsHtml = ranges.map(r => {
    const active = r === maActiveRange;
    return `<button type="button" onclick="renderMultiTimeframeMAChart(selectedStock, '${r}')" class="px-2.5 py-1 rounded-lg text-xs font-bold transition ${
      active ? "bg-indigo-600 text-white" : "bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800"
    }">${r}</button>`;
  }).join("");

  const header = document.getElementById("maCardHeader");
  if (header) {
    header.innerHTML = `
      <div>
        <div class="font-bold text-white text-sm">${s.ticker} Multi-Timeframe Price & Moving Averages</div>
        <div id="maChartStatus" class="text-[11px] text-slate-400">${maActiveRange} View • Click any legend pill below to toggle lines</div>
      </div>
      <div class="flex items-center gap-1.5">${btnsHtml}</div>
    `;
  }

  const reqTicker = s.ticker;
  const reqRange = maActiveRange;
    const localPts = Array.isArray(s.ohlcv)
    ? s.ohlcv.filter(b => b && b.c !== null && b.c !== undefined && Number(b.c) > 0).map(b => ({ d: b.d, c: Number(b.c) }))
    : [];

  let dailyPts = localPts;
  if (dailyPts.length >= 2) {
    drawMACanvas(s, reqRange, dailyPts, maHistoryCache[`${reqTicker}_1d_5m`] || null);
  }

  if (dailyPts.length < 220) {
    const hist2y = await fetchYahooChartSeries(reqTicker, "2y", "1d");
    if (!selectedStock || selectedStock.ticker !== reqTicker) return;
    if (Array.isArray(hist2y) && hist2y.length > dailyPts.length) {
      dailyPts = hist2y.filter(b => b && Number(b.c) > 0);
      s.ohlcv = dailyPts;
      drawMACanvas(s, maActiveRange, dailyPts, maHistoryCache[`${reqTicker}_1d_5m`] || null);
    }
  }

  if (reqRange !== "1D" || maHistoryCache[`${reqTicker}_1d_5m`]) return;

  const intra1d = await fetchYahooChartSeries(reqTicker, "1d", "5m");
  if (!selectedStock || selectedStock.ticker !== reqTicker || maActiveRange !== "1D") return;
  if (dailyPts.length >= 2) {
    drawMACanvas(s, "1D", dailyPts, intra1d);
  }
}

document.getElementById("btnTestPush")?.addEventListener("click", async () => {
  const btn = document.getElementById("btnTestPush");
  const orig = btn.textContent;
  btn.textContent = "Checking...";
  try {
    if (!("Notification" in window)) {
      alert("This browser does not support push notifications.");
      return;
    }
    const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (perm !== "granted") {
      alert("Notifications are blocked. Click 'Enable Push Alerts' and allow notifications in your browser/phone settings.");
      return;
    }
    let subId = null;
    if (window.OneSignal) {
      subId = window.OneSignal.User?.PushSubscription?.id || null;
    }
    const title = "📈 Telemetry Test Alert";
    const body = subId
      ? `Device subscribed (ID: ${subId.slice(0, 8)}...). Simulator trade alerts are active!`
      : "Browser notifications are active! Click 'Enable Push Alerts' if OneSignal isn't linked yet.";
    const reg = await navigator.serviceWorker?.getRegistration("/Legacy_Printer_Driver_Backup_2014/");
    if (reg) {
      await reg.showNotification(title, { body, tag: "telemetry-test" });
    } else {
      new Notification(title, { body });
    }
    btn.textContent = "Sent ✓";
    setTimeout(() => { btn.textContent = orig; }, 2500);
  } catch (err) {
    alert("Alert test error: " + (err?.message || err));
    btn.textContent = orig;
  }
});


init();
