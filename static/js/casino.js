/* 1xAbbasia — casino games */

"use strict";

function casinoView() {
  const tab = state.casinoTab || "blackjack";
  return `<div class="wrap page">
    <header class="page-head">
      <span class="eyebrow">${t("casino.eyebrow")}</span>
      <h1 class="page-title">${t("casino.title")}</h1>
      <p class="page-sub">${t("casino.sub")}</p>
    </header>
    <div class="admin-tabs" style="margin-bottom:18px">
      <button type="button" class="${tab === "blackjack" ? "is-active" : ""}" data-action="casino-tab" data-tab="blackjack">${t("casino.tab.blackjack")}</button>
      <button type="button" class="${tab === "slots" ? "is-active" : ""}" data-action="casino-tab" data-tab="slots">${t("casino.tab.slots")}</button>
      <button type="button" class="${tab === "roulette" ? "is-active" : ""}" data-action="casino-tab" data-tab="roulette">${t("casino.tab.roulette")}</button>
    </div>
    ${tab === "blackjack" ? blackjackView() : tab === "slots" ? slotsView() : rouletteView()}
  </div>`;
}

function blackjackView() {
  const s = state.casinoBJ;
  const bet = s ? s.bet : 50;
  const playerCards = s ? s.player.map(cardHtml).join("") : "";
  const dealerCards = s ? s.dealer.map(cardHtml).join("") : "";
  const pv = s ? (s.player_value || 0) : 0;
  const dv = s ? (s.dealer_value || "?") : "?";
  const playing = s && s.status === "playing";
  const finished = s && s.status === "finished";
  const resultText = finished ? t("casino.bj.result." + (s.result || "lose")) : "";
  const payout = finished ? s.payout || 0 : 0;
  return `<section class="panel">
    <div class="panel-head">
      <h2 class="panel-title">${t("casino.bj.title")}</h2>
      <span class="muted" style="font-size:12px">${t("casino.bj.sub")}</span>
    </div>
    <div class="panel-pad" style="display:grid;gap:14px">
      <div class="bj-table">
        <div class="bj-hand">
          <div class="bj-label">${t("casino.bj.dealer")} (${dv})</div>
          <div class="bj-cards">${dealerCards || `<span class="muted">${t("casino.bj.empty")}</span>`}</div>
        </div>
        <div class="bj-hand">
          <div class="bj-label">${t("casino.bj.you")} (${pv})</div>
          <div class="bj-cards">${playerCards || `<span class="muted">${t("casino.bj.empty")}</span>`}</div>
        </div>
      </div>
      ${finished ? `<div class="winner-strip" style="font-size:14px">${resultText}${payout ? " · +" + fmtNum(payout) + " pts" : ""}</div>` : ""}
      <div class="slip" style="max-width:420px">
        <div class="field">
          <label>${t("bet.stake")}</label>
          <div class="stake-row">
            <input class="input" id="bj-bet" type="number" min="1" value="${bet}" ${playing ? "disabled" : ""}>
          </div>
        </div>
        <div class="admin-actions">
          ${playing
            ? `<button type="button" class="btn btn-primary btn-sm" data-action="bj-hit">${t("casino.bj.hit")}</button>
               <button type="button" class="btn btn-ghost btn-sm" data-action="bj-stand">${t("casino.bj.stand")}</button>
               <button type="button" class="btn btn-ghost btn-sm" data-action="bj-double">${t("casino.bj.double")}</button>`
            : `<button type="button" class="btn btn-primary btn-lg" data-action="bj-start">${t("casino.bj.deal")}</button>`
          }
          ${finished ? `<button type="button" class="btn btn-ghost btn-sm" data-action="bj-new">${t("casino.bj.new")}</button>` : ""}
        </div>
        <p class="hint">${t("casino.bj.hint")}</p>
      </div>
    </div>
  </section>`;
}

function cardHtml(c) {
  const red = c.suit === "♥" || c.suit === "♦";
  return `<span class="bj-card ${red ? "is-red" : ""}">${c.rank}<small>${c.suit}</small></span>`;
}

function slotsView() {
  const reels = state.casinoSlots || ["🍒", "🍋", "🍊"];
  const lastMult = state.casinoSlotsMult || 0;
  const lastPayout = state.casinoSlotsPayout || 0;
  const bet = state.casinoSlotsBet || 25;
  return `<section class="panel">
    <div class="panel-head">
      <h2 class="panel-title">${t("casino.slots.title")}</h2>
      <span class="muted" style="font-size:12px">${t("casino.slots.sub")}</span>
    </div>
    <div class="panel-pad" style="display:grid;gap:14px;justify-items:center">
      <div class="slot-machine">
        ${reels.map((r) => `<div class="slot-reel">${r}</div>`).join("")}
      </div>
      ${lastMult ? `<div class="winner-strip" style="font-size:14px">${t("casino.slots.win", { mult: lastMult })} · +${fmtNum(lastPayout)} pts</div>` : ""}
      <div class="slip" style="max-width:320px;width:100%">
        <div class="field">
          <label>${t("bet.stake")}</label>
          <div class="stake-row">
            <input class="input" id="slot-bet" type="number" min="1" value="${bet}">
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-lg btn-block" data-action="slot-spin">${t("casino.slots.spin")}</button>
        <p class="hint">${t("casino.slots.hint")}</p>
      </div>
      <div class="hint" style="max-width:420px;text-align:center">${t("casino.slots.paytable")}</div>
    </div>
  </section>`;
}

const ROULETTE_WHEEL = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];

function rouletteColor(n) {
  if (n === 0) return "green";
  const red = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
  return red.has(n) ? "red" : "black";
}

function rouletteWheelSvg() {
  const n = ROULETTE_WHEEL.length;
  const step = 360 / n;
  const R = 160;
  const cx = 180, cy = 180;
  let segs = "";
  for (let i = 0; i < n; i++) {
    const num = ROULETTE_WHEEL[i];
    const color = num === 0 ? "#0a7" : (rouletteColor(num) === "red" ? "#c00" : "#111");
    const mid = i * step - 90;
    const a0 = (mid - step / 2) * Math.PI / 180;
    const a1 = (mid + step / 2) * Math.PI / 180;
    const x0 = cx + R * Math.cos(a0);
    const y0 = cy + R * Math.sin(a0);
    const x1 = cx + R * Math.cos(a1);
    const y1 = cy + R * Math.sin(a1);
    const tx = cx + (R - 22) * Math.cos(mid * Math.PI / 180);
    const ty = cy + (R - 22) * Math.sin(mid * Math.PI / 180);
    segs += `<path d="M ${cx} ${cy} L ${x0} ${y0} A ${R} ${R} 0 0 1 ${x1} ${y1} Z" fill="${color}" stroke="rgba(255,255,255,0.15)" stroke-width="0.5"/>`;
    segs += `<text x="${tx}" y="${ty}" text-anchor="middle" dominant-baseline="middle" font-size="10" font-weight="700" fill="#fff" transform="rotate(${mid + 90}, ${tx}, ${ty})">${num}</text>`;
  }
  // outer ring
  segs += `<circle cx="${cx}" cy="${cy}" r="${R + 6}" fill="none" stroke="#444" stroke-width="3"/>`;
  segs += `<circle cx="${cx}" cy="${cy}" r="18" fill="#222" stroke="#666" stroke-width="2"/>`;
  return `<div style="position:relative;width:360px;height:360px;">
    <div class="roulette-wheel" style="width:360px;height:360px;transform:rotate(${state.rouletteRotation || 0}deg);transform-origin:center;transition:transform 4s cubic-bezier(0.17,0.67,0.12,0.99);">
      <svg width="360" height="360" viewBox="0 0 360 360">
        ${segs}
      </svg>
    </div>
    <div class="roulette-pointer">▼</div>
  </div>`;
}

function rouletteNumColor(n) {
  if (n === 0) return "green";
  const red = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
  return red.has(n) ? "red" : "black";
}

function rouletteView() {
  const last = state.rouletteSpinning ? null : state.casinoRoulette;
  const spinning = state.rouletteSpinning || false;
  const chip = state.rouletteChip || 10;
  const bets = state.rouletteBets || [];
  const total = bets.reduce((s, b) => s + (b.amount || 0), 0);
  // number grid
  const nums = [];
  for (let r = 0; r < 12; r++) {
    const row = [r * 3 + 1, r * 3 + 2, r * 3 + 3];
    nums.push(row);
  }
  const numGrid = nums.map((row) =>
    row.map((n) => `<button type="button" class="rl-num ${rouletteNumColor(n)}" data-action="rl-add" data-type="number" data-value="${n}">${n}</button>`).join("")
  ).join("");
  const placed = bets.map((b, i) => {
    const label = b.type === "number" ? `#${b.value}` : b.type === "dozen" ? `Dozen ${b.value}` : b.type === "column" ? `Col ${b.value}` : b.type;
    return `<div class="rl-placed"><span>${label} · ${fmtNum(b.amount)} pts</span><button type="button" class="icon-btn" data-action="rl-remove" data-index="${i}">×</button></div>`;
  }).join("");
  return `<section class="panel">
    <div class="panel-head">
      <h2 class="panel-title">${t("casino.roulette.title")}</h2>
      <span class="muted" style="font-size:12px">${t("casino.roulette.sub")}</span>
    </div>
    <div class="panel-pad">
      <div class="rl-layout">
        <div class="rl-wheel">
          ${rouletteWheelSvg()}
          ${last ? `<div class="winner-strip" style="font-size:14px">#${last.number} (${last.color}) · ${t("casino.roulette.winnings")}: +${fmtNum(last.winnings)} pts</div>` : `<div class="muted">${t("casino.roulette.empty")}</div>`}
        </div>
        <div class="rl-side">
          <div class="rl-chip-row">
        <label class="hint">${t("casino.roulette.chip")}</label>
        <input class="input" id="rl-chip" type="number" min="1" value="${chip}" style="max-width:120px">
        <button type="button" class="btn btn-ghost btn-sm" data-action="rl-clear">${t("casino.roulette.clear")}</button>
      </div>
      <div class="rl-table">
        <button type="button" class="rl-zero ${rouletteNumColor(0)}" data-action="rl-add" data-type="number" data-value="0">0</button>
        <div class="rl-nums">${numGrid}</div>
        <div class="rl-outsides">
          <button type="button" class="rl-out" data-action="rl-add" data-type="dozen" data-value="1">1st 12 (3×)</button>
          <button type="button" class="rl-out" data-action="rl-add" data-type="dozen" data-value="2">2nd 12 (3×)</button>
          <button type="button" class="rl-out" data-action="rl-add" data-type="dozen" data-value="3">3rd 12 (3×)</button>
          <button type="button" class="rl-out" data-action="rl-add" data-type="low">${t("casino.roulette.low")} (2×)</button>
          <button type="button" class="rl-out" data-action="rl-add" data-type="even">${t("casino.roulette.even")} (2×)</button>
          <button type="button" class="rl-out red" data-action="rl-add" data-type="red">${t("casino.roulette.red")} (2×)</button>
          <button type="button" class="rl-out black" data-action="rl-add" data-type="black">${t("casino.roulette.black")} (2×)</button>
          <button type="button" class="rl-out" data-action="rl-add" data-type="odd">${t("casino.roulette.odd")} (2×)</button>
          <button type="button" class="rl-out" data-action="rl-add" data-type="high">${t("casino.roulette.high")} (2×)</button>
          <button type="button" class="rl-out" data-action="rl-add" data-type="column" data-value="1">Col 1 (3×)</button>
          <button type="button" class="rl-out" data-action="rl-add" data-type="column" data-value="2">Col 2 (3×)</button>
          <button type="button" class="rl-out" data-action="rl-add" data-type="column" data-value="3">Col 3 (3×)</button>
        </div>
      </div>
      <div class="rl-placed-list">${spinning ? "" : (placed || `<p class="hint">${t("casino.roulette.nobets")}</p>`)}</div>
      <div class="hint">${t("casino.roulette.total")}: ${fmtNum(total)} pts</div>
      <button type="button" class="btn btn-primary btn-lg" data-action="roulette-spin" ${spinning || bets.length === 0 ? "disabled" : ""}>${t("casino.roulette.spin")}</button>
      <p class="hint">${t("casino.roulette.hint")}</p>
        </div>
      </div>
    </div>
  </section>`;
}