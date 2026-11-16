/* ==========================================================================
   1xAbbasia — core: helpers, state, API, toasts, modals
   ========================================================================== */

"use strict";

/* --------------------------------------------------------------------------
   DOM + formatting helpers
   -------------------------------------------------------------------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (value) =>
  String(value === null || value === undefined ? "" : value).replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);

const fmtNum = (value) => Number(value || 0).toLocaleString("en-US");
const pad2 = (num) => String(num).padStart(2, "0");
const locale = () => (getLang() === "ar" ? "ar-EG-u-nu-latn" : "en-GB");

function fmtSigned(value) {
  const n = Number(value || 0);
  return `${n > 0 ? "+" : n < 0 ? "-" : ""}${fmtNum(Math.abs(n))}`;
}

function formatRemaining(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return t("time.ended");
  const total = Math.floor(ms / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}${t("time.d")} ${hours}${t("time.h")}`;
  if (hours > 0) return `${hours}${t("time.h")} ${minutes}${t("time.m")}`;
  if (minutes > 0) return `${minutes}${t("time.m")} ${seconds}${t("time.s")}`;
  return `${seconds}${t("time.s")}`;
}

function formatDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatRelative(iso) {
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  if (Number.isNaN(diff)) return "—";
  if (diff < 45 * 1000) return t("time.just_now");
  if (diff < 3600 * 1000) {
    return t("time.ago", { time: `${Math.max(1, Math.floor(diff / 60000))}${t("time.m")}` });
  }
  if (diff < 86400 * 1000) {
    return t("time.ago", { time: `${Math.floor(diff / 3600000)}${t("time.h")}` });
  }
  if (diff < 7 * 86400 * 1000) {
    return t("time.ago", { time: `${Math.floor(diff / 86400000)}${t("time.d")}` });
  }
  return formatDateTime(iso);
}

function toLocalInput(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}`;
}

function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/).slice(0, 2);
  const letters = parts.map((part) => Array.from(part)[0] || "").join("");
  return letters.toUpperCase() || "?";
}

function catIcon(category) {
  if (category === "football") return "⚽";
  if (category === "gaming") return "🎮";
  return "✨";
}

function catLabel(category) {
  return t("cat." + (category === "football" || category === "gaming" ? category : "other"));
}

function multText(option) {
  return option.multiplier ? t("market.multiplier", { n: option.multiplier }) : "—";
}

function sharePct(share) {
  return Math.round((Number(share) || 0) * 100);
}

function reasonLabel(reason) {
  const raw = String(reason || "");
  if (raw.startsWith("admin_grant")) {
    const custom = raw.includes(":") ? raw.split(":").slice(1).join(":").trim() : "";
    return custom ? `${t("reason.admin_grant")} — ${custom}` : t("reason.admin_grant");
  }
  const key = "reason." + raw;
  const value = t(key);
  return value === key ? raw : value;
}

/* --------------------------------------------------------------------------
   State
   -------------------------------------------------------------------------- */

const state = {
  user: null,
  config: { starting_points: 1000, daily_bonus: 100 },
  route: { name: "home", id: null },
  loading: false,
  error: null,
  announcements: [],
  markets: [],
  market: null,
  leaderboard: [],
  wallet: null,
  loan: null,
  daily: null,
  myBets: [],
  admin: null,
  adminTab: "overview",
  adminAudit: null,
  adminInvites: null,
  adminSettings: null,
  adminLoans: null,
  adminAuditFilter: "",
  profile: null,
  hall: null,
  casinoBJ: null,
  casinoSlots: ["🍒", "🍋", "🍊"],
  casinoSlotsSpinning: false,
  casinoSlotsMult: 0,
  casinoSlotsPayout: 0,
  casinoSlotsBet: 25,
  casinoRoulette: null,
  casinoRouletteBet: 10,
  casinoTab: "blackjack",
  rouletteRotation: 0,
  rouletteSpinning: false,
  rouletteBets: [],
  rouletteChip: 10,
  filter: "all",
  authTab: "login",
  mktForm: null,
  annForm: { title: "", body: "", urgent: false, pinned: false, market_id: "" },
  playerQuery: "",
  modalMarket: null,
  confirmHandler: null,
  snapshot: null,
};

/* --------------------------------------------------------------------------
   API
   -------------------------------------------------------------------------- */

async function api(path, options = {}) {
  const { method = "GET", body } = options;
  const response = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  let data = null;
  try {
    data = await response.json();
  } catch (_err) {
    data = null;
  }

  if (!response.ok) {
    const error = new Error((data && data.error) || "request_failed");
    error.code = data && data.error;
    error.data = data;
    error.status = response.status;
    throw error;
  }
  return data || {};
}

function errorText(error) {
  if (error && error.code) {
    const key = "err." + error.code;
    const value = t(key);
    if (value !== key) return value;
  }
  return t("err.generic");
}

/* --------------------------------------------------------------------------
   Toasts
   -------------------------------------------------------------------------- */

function toast(message, type = "info") {
  const root = $("#toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast is-${type}`;
  const icon = type === "success" ? "✓" : type === "error" ? "!" : "◈";
  el.innerHTML = `<span class="t-ico">${icon}</span><span>${esc(message)}</span>`;
  root.appendChild(el);
  window.setTimeout(() => {
    el.classList.add("is-out");
    window.setTimeout(() => el.remove(), 240);
  }, 4000);
}

function toastError(error) {
  toast(errorText(error), "error");
}

/* --------------------------------------------------------------------------
   Modals
   -------------------------------------------------------------------------- */

function openModal(html, size = "") {
  const root = $("#modal-root");
  if (!root) return;
  root.innerHTML = `<div class="modal-backdrop"><div class="modal-card ${size}" role="dialog" aria-modal="true">${html}</div></div>`;
  document.body.classList.add("is-locked");
}

function closeModal() {
  const root = $("#modal-root");
  if (root) root.innerHTML = "";
  document.body.classList.remove("is-locked");
  state.modalMarket = null;
  state.confirmHandler = null;
}

function modalHead(title, subtitle) {
  return `<div class="modal-head">
    <div><h3>${esc(title)}</h3>${subtitle ? `<p>${esc(subtitle)}</p>` : ""}</div>
    <button type="button" class="modal-close" data-action="close-modal" aria-label="${t("common.close")}">×</button>
  </div>`;
}

function openConfirm(options) {
  const { title, body, okText, cancelText, danger = false, onConfirm } = options;
  openModal(
    `${modalHead(title)}<div class="modal-body"><p class="confirm-text">${body}</p></div>
     <div class="modal-foot">
       <button type="button" class="btn btn-ghost" data-action="close-modal">${esc(cancelText || t("confirm.cancel"))}</button>
       <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" data-action="modal-confirm">${esc(
      okText || t("confirm.ok")
    )}</button>
     </div>`,
    "slim"
  );
  state.confirmHandler = onConfirm || null;
}

/* --------------------------------------------------------------------------
   Shared bits
   -------------------------------------------------------------------------- */

function findMarket(id) {
  if (state.market && String(state.market.id) === String(id)) return state.market;
  return state.markets.find((market) => String(market.id) === String(id)) || null;
}

function syncMe() {
  return api("/me")
    .then((data) => {
      if (data.user) state.user = data.user;
      if (data.config) state.config = data.config;
    })
    .catch(() => {});
}

function updateBalanceUI() {
  if (!state.user) return;
  const headerPoints = $("#hdr-points");
  if (headerPoints) headerPoints.textContent = fmtNum(state.user.points);
  $$("[data-balance]").forEach((el) => {
    el.textContent = fmtNum(state.user.points);
  });
}

function emptyState(icon, title, subtitle) {
  return `<div class="empty">
    <div class="empty-ico">${icon}</div>
    <b>${esc(title)}</b>
    ${subtitle ? `<span>${esc(subtitle)}</span>` : ""}
  </div>`;
}

function loadingView() {
  return `<div class="wrap page">
    <div class="skeleton" style="height:88px;margin-bottom:18px"></div>
    <div class="skeleton" style="height:52px;margin-bottom:24px;max-width:420px"></div>
    <div class="grid grid-markets">
      <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>
    </div>
  </div>`;
}

function errorView() {
  return `<div class="wrap page">
    ${emptyState(
      "⚠️",
      errorText(state.error),
      ""
    )}
    <div style="text-align:center;margin-top:16px">
      <button type="button" class="btn btn-primary" data-action="retry">${t("common.retry")}</button>
    </div>
  </div>`;
}
