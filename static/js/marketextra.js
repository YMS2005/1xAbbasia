/* 1xAbbasia — pot history sparkline + market chat */

"use strict";

function potHistoryPanel(market) {
  const history = market.history || [];
  const spark = history.length
    ? `<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none">${sparkPath(history)}</svg>`
    : "";
  return `<section class="panel" style="margin-top:14px">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">${t("market.pot_history")}</h2>
        <p class="hint" style="margin-top:2px">${t("market.pot_history_sub")}</p>
      </div>
      <span class="muted" style="font-size:12px">${history.length} ${t("market.bets").toLowerCase()}</span>
    </div>
    <div class="panel-pad">
      ${history.length ? spark : `<p class="hint">${t("market.pot_history_empty")}</p>`}
    </div>
  </section>`;
}

function sparkPath(points) {
  if (!points.length) return "";
  const maxPot = Math.max(...points.map((p) => p.pot), 1);
  const coords = points.map((p, i) => {
    const x = points.length === 1 ? 50 : (i / (points.length - 1)) * 100;
    const y = 40 - (p.pot / maxPot) * 36 - 2;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const line = coords.map((c, i) => (i === 0 ? "M" : "L") + c).join(" ");
  const area = line + ` L100,40 L0,40 Z`;
  return `<defs><linearGradient id="sparkGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#26e08c" stop-opacity="0.35"/><stop offset="100%" stop-color="#26e08c" stop-opacity="0"/></linearGradient></defs>
    <path d="${area}" fill="url(#sparkGrad)" />
    <path d="${line}" fill="none" stroke="#26e08c" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />`;
}

function chatPanel(market) {
  const enabled = market.chat_enabled !== false;
  const messages = market.messages || [];
  const quick = quickLines().slice(0, 6);
  const chips = quick
    .map(
      (line) =>
        `<button type="button" class="chip chat-chip" data-action="quick-chat" data-line="${esc(line)}">${esc(line)}</button>`
    )
    .join("");
  return `<section class="panel" style="margin-top:14px">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">${t("chat.title")}<span class="count">${messages.length}</span></h2>
        <p class="hint" style="margin-top:2px">${t("chat.sub")}</p>
      </div>
      ${enabled ? "" : `<span class="badge badge-muted">${t("chat.disabled")}</span>`}
    </div>
    <div class="panel-pad">
      <div class="chat-stream" id="chat-stream">${chatStreamHtml(messages)}</div>
      ${
        enabled
          ? `<div class="chat-quick">${chips}</div>
             <form class="chat-form" data-form="chat" data-market="${market.id}" novalidate>
               <textarea class="textarea chat-input" id="chat-input" name="body" maxlength="300" rows="2" placeholder="${t("chat.placeholder")}"></textarea>
               <div class="chat-foot">
                 <span class="hint" id="chat-count">0 / 300</span>
                 <button class="btn btn-primary btn-sm" type="submit">${t("chat.send")}</button>
               </div>
             </form>`
          : `<p class="hint">${t("chat.disabled_body")}</p>`
      }
    </div>
  </section>`;
}

function chatStreamHtml(messages) {
  if (!messages.length) return `<p class="hint">${t("chat.empty")}</p>`;
  return messages
    .map((m) => {
      const mine = m.user_id === state.user.id;
      const canDelete = state.user.role === "admin" && m.user_id !== state.user.id;
      return `<div class="chat-msg ${mine ? "is-mine" : ""}">
        <a class="chat-avatar" href="#/player/${m.user_id}">${esc(initials(m.display_name))}</a>
        <div class="chat-body">
          <div class="chat-meta">
            <a class="chat-name" href="#/player/${m.user_id}">${esc(m.display_name)}</a>
            <span class="chat-time">${formatRelative(m.created_at)}</span>
            ${canDelete ? `<button type="button" class="chat-del" data-action="delete-message" data-message="${m.id}" aria-label="${t("chat.delete")}">×</button>` : ""}
          </div>
          <div class="chat-text">${esc(m.body)}</div>
        </div>
      </div>`;
    })
    .join("");
}

async function pollChat() {
  if (!state.user || state.route.name !== "market" || !state.market) return;
  if (document.querySelector(".modal-backdrop")) return;
  const active = document.activeElement;
  if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
  try {
    const data = await api(`/markets/${state.market.id}/messages`);
    state.market.messages = data.messages || [];
    state.market.chat_enabled = data.chat_enabled !== false;
    const stream = document.getElementById("chat-stream");
    if (stream) stream.innerHTML = chatStreamHtml(state.market.messages);
  } catch (_err) {
    /* ignore */
  }
}

function quickLines() {
  const table = window.QUICK_LINES || {};
  const lang = getLang();
  return (table[lang] && table[lang].length ? table[lang] : table.en) || [];
}
