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
  const R = 130;
  const cx = 150, cy = 150;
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
  return `<svg width="300" height="300" viewBox="0 0 300 300" class="roulette-wheel-svg">
    <g class="roulette-wheel" style="transform: rotate(${state.rouletteRotation || 0}deg); transform-origin: 150px 150px; transition: transform 4s cubic-bezier(0.17,0.67,0.12,0.99);">
      ${segs}
    </g>
    <polygon points="150,22 144,8 156,8" fill="#ffc857" />
  </svg>`;
}

function rouletteView() {
  const last = state.casinoRoulette;
  const bet = state.casinoRouletteBet || 10;
  const spinning = state.rouletteSpinning || false;
  return `<section class="panel">
    <div class="panel-head">
      <h2 class="panel-title">${t("casino.roulette.title")}</h2>
      <span class="muted" style="font-size:12px">${t("casino.roulette.sub")}</span>
    </div>
    <div class="panel-pad" style="display:grid;gap:14px;justify-items:center">
      ${rouletteWheelSvg()}
      ${last ? `<div class="winner-strip" style="font-size:14px">${t("casino.roulette.winnings")}: +${fmtNum(last.winnings)} pts · #${last.number}</div>` : `<div class="muted">${t("casino.roulette.empty")}</div>`}
      <div class="slip" style="max-width:420px;width:100%">
        <div class="field">
          <label>${t("casino.roulette.bettype")}</label>
          <select class="select" id="rl-type">
            <option value="red">${t("casino.roulette.red")} (2×)</option>
            <option value="black">${t("casino.roulette.black")} (2×)</option>
            <option value="even">${t("casino.roulette.even")} (2×)</option>
            <option value="odd">${t("casino.roulette.odd")} (2×)</option>
            <option value="low">${t("casino.roulette.low")} (2×)</option>
            <option value="high">${t("casino.roulette.high")} (2×)</option>
            <option value="dozen">${t("casino.roulette.dozen")} (3×)</option>
            <option value="column">${t("casino.roulette.column")} (3×)</option>
            <option value="number">${t("casino.roulette.number")} (36×)</option>
          </select>
        </div>
        <div class="field" id="rl-value-wrap" style="display:none">
          <label>${t("casino.roulette.value")}</label>
          <input class="input" id="rl-value" type="number" min="0" max="36" value="17">
        </div>
        <div class="field">
          <label>${t("bet.stake")}</label>
          <div class="stake-row">
            <input class="input" id="rl-bet" type="number" min="1" value="${bet}">
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-lg btn-block" data-action="roulette-spin" ${spinning ? "disabled" : ""}>${t("casino.roulette.spin")}</button>
        <p class="hint">${t("casino.roulette.hint")}</p>
      </div>
    </div>
  </section>`;
}