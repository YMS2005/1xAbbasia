/* ==========================================================================
   1xAbbasia — application chrome, router and data loading
   ========================================================================== */

"use strict";

/* --------------------------------------------------------------------------
   Header / navigation
   -------------------------------------------------------------------------- */

function isActiveRoute(name) {
  const current = state.route.name;
  if (name === "markets") return current === "markets" || current === "market";
  return current === name;
}

function navLink(name, href, key) {
  return `<a class="nav-link ${isActiveRoute(name) ? "is-active" : ""}" href="${href}">${t(key)}</a>`;
}

function mobileNavItem(name, href, key, icon) {
  return `<a class="mn-item ${isActiveRoute(name) ? "is-active" : ""}" href="${href}">
    <span class="mn-ico">${icon}</span><span>${t(key)}</span>
  </a>`;
}

function renderHeader() {
  const header = $("#site-header");
  if (!header) return;
  const user = state.user;
  const lang = getLang();

  const nav = user
    ? `<nav class="nav">
        ${navLink("home", "#/home", "nav.home")}
        ${navLink("markets", "#/markets", "nav.bets")}
        ${navLink("casino", "#/casino", "nav.casino")}
        ${navLink("leaderboard", "#/leaderboard", "nav.board")}
        ${navLink("hall", "#/hall", "nav.hall")}
        ${navLink("updates", "#/updates", "nav.updates")}
        ${navLink("wallet", "#/wallet", "nav.wallet")}
        ${user.role === "admin" ? navLink("admin", "#/admin", "nav.admin") : ""}
      </nav>`
    : "";

  const userMenu = user
    ? `<details class="user-menu">
        <summary>
          <span class="avatar ${user.role === "admin" ? "is-admin" : ""}">${esc(initials(user.display_name))}</span>
          <span class="menu-name">${esc(user.display_name)}</span>
        </summary>
        <div class="menu-panel">
          <div class="menu-head">
            <b>${esc(user.display_name)}</b>
            <span>@${esc(user.username)} · ${fmtNum(user.points)} ${t("admin.points_short")}</span>
          </div>
          <a class="menu-item" href="#/wallet"><span class="mi">◈</span>${t("nav.wallet")}</a>
          ${
            user.role === "admin"
              ? `<a class="menu-item" href="#/admin"><span class="mi">★</span>${t("nav.admin")}</a>`
              : ""
          }
          <button type="button" class="menu-item danger" data-action="logout">
            <span class="mi">⏻</span>${t("common.signout")}
          </button>
        </div>
      </details>`
    : "";

  header.innerHTML = `<div class="wrap topbar">
    <a class="brand" href="#/home" aria-label="1xAbbasia">
      <span class="brand-mark">1x</span>
      <span class="brand-name">1xAbbasia<small>${t("brand.tagline")}</small></span>
    </a>
    ${nav}
    <div class="top-right">
      ${
        user
          ? `<a class="points-chip" href="#/wallet" title="${t("nav.wallet")}">
              <span class="pt-mark">◈</span><b id="hdr-points">${fmtNum(user.points)}</b>
              <span class="pt-unit">${t("admin.points_short")}</span>
            </a>`
          : ""
      }
      <div class="lang-switch" role="group" aria-label="Language">
        <button type="button" data-action="lang" data-lang="en" class="${lang === "en" ? "is-active" : ""}">EN</button>
        <button type="button" data-action="lang" data-lang="ar" class="${lang === "ar" ? "is-active" : ""}">ع</button>
      </div>
      ${
        user
          ? userMenu
          : `<button type="button" class="btn btn-primary btn-sm" data-action="go-login">${t("nav.signin")}</button>`
      }
    </div>
  </div>`;
}

function renderMobileNav() {
  const nav = $("#mobile-nav");
  if (!nav) return;
  if (!state.user) {
    nav.innerHTML = "";
    return;
  }
  nav.innerHTML = [
    mobileNavItem("home", "#/home", "nav.home", "⌂"),
    mobileNavItem("markets", "#/markets", "nav.bets", "◉"),
    mobileNavItem("casino", "#/casino", "nav.casino", "🎰"),
    mobileNavItem("wallet", "#/wallet", "nav.wallet", "◈"),
    mobileNavItem("leaderboard", "#/leaderboard", "nav.board", "♛"),
    mobileNavItem("hall", "#/hall", "nav.hall", "🏆"),
    state.user.role === "admin" ? mobileNavItem("admin", "#/admin", "nav.admin", "★") : "",
  ].join("");
}

function renderFooter() {
  const footer = $("#site-footer");
  if (!footer) return;
  footer.innerHTML = `<div class="wrap footer-inner">
    <div class="brand">
      <span class="brand-mark">1x</span>
      <span class="brand-name">1xAbbasia<small>${t("brand.tagline")}</small></span>
    </div>
    <div class="footer-note">🔒 ${t("footer.note")}</div>
    <div>${t("footer.credit")}</div>
  </div>`;
}

function renderUrgent() {
  const strip = $("#urgent-strip");
  if (!strip) return;
  const urgent = state.announcements.filter((item) => item.urgent);
  if (!state.user || !urgent.length) {
    strip.innerHTML = "";
    return;
  }
  const latest = urgent[0];
  strip.innerHTML = `<div class="urgent-bar"><div class="wrap urgent-inner">
    <span class="urgent-tag"><i class="pulse-dot"></i>${t("home.urgent")}</span>
    <span class="urgent-text">${esc(latest.title)}</span>
    <button type="button" class="link-btn urgent-link" data-action="show-announcements">${t("home.announcements")}</button>
  </div></div>`;
}

/* --------------------------------------------------------------------------
   Render pipeline
   -------------------------------------------------------------------------- */

function renderAll() {
  renderHeader();
  renderMobileNav();
  renderFooter();
  renderUrgent();
  renderApp();
  recalcAllPotentials();
  if (state.playerQuery) filterPlayers(state.playerQuery);
  if (state.route.name === "admin" && state.adminTab === "bets") applyFootballRule();
}

function snapshot() {
  return JSON.stringify({
    lang: getLang(),
    route: state.route,
    user: state.user
      ? [state.user.id, state.user.points, state.user.role, state.user.display_name]
      : null,
    markets: state.markets,
    market: state.market,
    profile: state.profile,
    hall: state.hall,
    announcements: state.announcements,
    leaderboard: state.leaderboard,
    wallet: state.wallet,
    daily: state.daily,
    myBets: state.myBets,
    admin: state.admin,
    adminAudit: state.adminAudit,
    adminInvites: state.adminInvites,
    adminSettings: state.adminSettings,
    adminTab: state.adminTab,
    filter: state.filter,
    playerQuery: state.playerQuery,
    mktForm: state.mktForm,
    annForm: state.annForm,
  });
}

/* --------------------------------------------------------------------------
   Route parsing + data loaders
   -------------------------------------------------------------------------- */

function parseHash() {
  const raw = (window.location.hash || "").replace(/^#\/?/, "");
  const [name, param] = raw.split("/");
  if (name === "market" && param) return { name: "market", id: Number(param) };
  if (name === "player" && param) return { name: "player", id: Number(param) };
  if (name === "hall") return { name: "hall", id: null };
  if (name === "casino") return { name: "casino", id: null };
  if (name === "updates") return { name: "updates", id: null };
  if (["home", "markets", "leaderboard", "wallet", "admin", "login"].includes(name)) {
    return { name, id: null };
  }
  return { name: "home", id: null };
}

async function loadHome() {
  const [markets, announcements, leaderboard] = await Promise.all([
    api("/markets"),
    api("/announcements"),
    api("/leaderboard"),
  ]);
  state.markets = markets.markets || [];
  state.announcements = announcements.announcements || [];
  state.leaderboard = leaderboard.leaderboard || [];
}

async function loadMarkets() {
  const [markets, announcements] = await Promise.all([api("/markets"), api("/announcements")]);
  state.markets = markets.markets || [];
  state.announcements = announcements.announcements || [];
}

async function loadMarket(id) {
  const data = await api(`/markets/${id}`);
  state.market = data.market || null;
}

async function loadPlayer(id) {
  const data = await api(`/users/${id}`);
  state.profile = data.profile || null;
}

async function loadHall() {
  state.hall = await api("/hall-of-fame");
}

async function loadLeaderboard() {
  const data = await api("/leaderboard");
  state.leaderboard = data.leaderboard || [];
}

async function loadWallet() {
  const [history, bets, loan] = await Promise.all([api("/wallet/history"), api("/my/bets"), api("/loan")]);
  state.wallet = history.entries || [];
  state.daily = history.daily || null;
  state.user.points = history.balance;
  state.myBets = bets.bets || [];
  state.loan = loan || null;
}

async function loadAdmin() {
  const [overview, users, markets, announcements, audit, invites, settings, loans] = await Promise.all([
    api("/admin/stats"),
    api("/admin/users"),
    api("/markets"),
    api("/announcements"),
    api("/admin/audit"),
    api("/admin/invites"),
    api("/admin/settings"),
    api("/admin/loans"),
  ]);
  state.admin = {
    stats: overview.stats,
    recent_bets: overview.recent_bets || [],
    recent_signups: overview.recent_signups || [],
    users: users.users || [],
    me: users.me,
  };
  state.markets = markets.markets || [];
  state.announcements = announcements.announcements || [];
  state.adminAudit = audit || null;
  state.adminInvites = invites || null;
  state.adminSettings = settings || null;
  state.adminLoans = loans || null;
}

async function refreshRoute(options = {}) {
  const { silent = false, force = false } = options;
  if (!state.user) {
    renderAll();
    return;
  }
  if (state.route.name === "login") {
    window.location.hash = "#/home";
    return;
  }
  if (state.route.name === "admin" && state.user.role !== "admin") {
    window.location.hash = "#/home";
    return;
  }

  if (!silent) {
    state.loading = true;
    state.error = null;
    renderAll();
  }
  if (force) state.snapshot = null;

  try {
    switch (state.route.name) {
      case "home":
        await loadHome();
        break;
      case "markets":
        await loadMarkets();
        break;
      case "market":
        await loadMarket(state.route.id);
        break;
      case "player":
        await loadPlayer(state.route.id);
        break;
      case "hall":
        await loadHall();
        break;
      case "casino":
        // no loader needed; stateless
        break;
      case "leaderboard":
        await loadLeaderboard();
        break;
      case "wallet":
        await loadWallet();
        break;
      case "admin":
        await loadAdmin();
        break;
      default:
        await loadHome();
        break;
    }
    state.error = null;
  } catch (error) {
    if (!silent) state.error = error;
  }

  state.loading = false;
  const next = snapshot();
  if (silent && !force && next === state.snapshot) {
    updateBalanceUI();
    return;
  }
  state.snapshot = next;
  renderAll();
}

function onRoute() {
  closeModal();
  state.route = parseHash();
  state.filter = "all";
  state.snapshot = null;
  if (!state.user) {
    renderAll();
    return;
  }
  refreshRoute();
}

function go(hash) {
  if (window.location.hash === hash) {
    onRoute();
  } else {
    window.location.hash = hash;
  }
}

/* --------------------------------------------------------------------------
   Live updates
   -------------------------------------------------------------------------- */

function tickCountdowns() {
  $$("[data-countdown]").forEach((el) => {
    const deadline = new Date(el.dataset.deadline).getTime();
    if (Number.isNaN(deadline)) return;
    const ms = deadline - Date.now();
    el.textContent = ms <= 0 ? t("time.ended") : formatRemaining(ms);
  });
}

async function poll() {
  if (!state.user || document.hidden) return;
  if (document.querySelector(".modal-backdrop")) return;
  const active = document.activeElement;
  if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
  if (!["home", "markets", "market", "player", "hall", "casino", "leaderboard", "wallet", "admin"].includes(state.route.name)) {
    return;
  }

  try {
    const data = await api("/me");
    if (!data.user) {
      state.user = null;
      state.snapshot = null;
      renderAll();
      return;
    }
    state.user = data.user;
    if (data.config) state.config = data.config;
  } catch (_err) {
    return;
  }

  await refreshRoute({ silent: true });
}

let pollTimer = null;

function startTimers() {
  window.setInterval(tickCountdowns, 1000);
  if (pollTimer) window.clearInterval(pollTimer);
  pollTimer = window.setInterval(poll, 15000);
  window.setInterval(pollChat, 5000);
}

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */

async function boot() {
  setLang(storedLang());
  try {
    const data = await api("/me");
    state.user = data.user || null;
    if (data.config) state.config = data.config;
  } catch (_err) {
    state.user = null;
  }

  state.mktForm = defaultMarketForm();
  state.route = parseHash();
  bindEvents();
  startTimers();

  if (state.user) {
    state.loading = true;
    renderAll();
    await refreshRoute({ silent: true, force: true });
  } else {
    renderAll();
  }
}
