/* ==========================================================================
   1xAbbasia — public views and betting components
   ========================================================================== */

"use strict";

/* --------------------------------------------------------------------------
   App switch
   -------------------------------------------------------------------------- */

function renderApp() {
  const app = $("#app");
  if (!app) return;

  if (!state.user) {
    app.innerHTML = authView();
    return;
  }
  if (state.loading) {
    app.innerHTML = loadingView();
    return;
  }
  if (state.error) {
    app.innerHTML = errorView();
    return;
  }

  switch (state.route.name) {
    case "home":
      app.innerHTML = homeView();
      break;
    case "markets":
      app.innerHTML = marketsView();
      break;
    case "market":
      app.innerHTML = marketView();
      break;
    case "player":
      app.innerHTML = playerView();
      break;
    case "hall":
      app.innerHTML = hallView();
      break;
    case "casino":
      app.innerHTML = casinoView();
      break;
    case "updates":
      app.innerHTML = changelogView();
      break;
    case "leaderboard":
      app.innerHTML = leaderboardView();
      break;
    case "wallet":
      app.innerHTML = walletView();
      break;
    case "admin":
      app.innerHTML = state.user.role === "admin" ? adminView() : homeView();
      break;
    default:
      app.innerHTML = homeView();
  }
}

/* --------------------------------------------------------------------------
   Auth
   -------------------------------------------------------------------------- */

function authStep(number, titleKey, bodyKey) {
  return `<div class="step">
    <span class="step-no">${number}</span>
    <div><b>${t(titleKey)}</b><span>${t(bodyKey)}</span></div>
  </div>`;
}

function authView() {
  const isRegister = state.authTab === "register";
  return `<div class="wrap auth-layout">
    <section class="auth-hero">
      <span class="eyebrow">${t("auth.eyebrow")}</span>
      <h1>${t("auth.h1a")}<br><span class="grad">${t("auth.h1b")}</span></h1>
      <p>${t("auth.lede")}</p>
      <div class="steps">
        ${authStep("1", "auth.step1.title", "auth.step1.body")}
        ${authStep("2", "auth.step2.title", "auth.step2.body")}
        ${authStep("3", "auth.step3.title", "auth.step3.body")}
      </div>
    </section>
    <section class="auth-card">
      <div class="auth-tabs">
        <button type="button" data-action="auth-tab" data-tab="login" class="${!isRegister ? "is-active" : ""}">${t("auth.signin_link")}</button>
        <button type="button" data-action="auth-tab" data-tab="register" class="${isRegister ? "is-active" : ""}">${t("auth.register_link")}</button>
      </div>
      <form class="auth-form" data-form="auth" novalidate>
        ${
          isRegister
            ? `<div class="field">
                <label for="auth-name">${t("auth.name")}</label>
                <input class="input" id="auth-name" name="display_name" maxlength="32" placeholder="${t("auth.name_ph")}" autocomplete="name">
              </div>`
            : ""
        }
        <div class="field">
          <label for="auth-user">${t("auth.username")}</label>
          <input class="input" id="auth-user" name="username" maxlength="24" placeholder="${t("auth.username_ph")}" autocomplete="username" required>
          <span class="hint">${t("auth.username_hint")}</span>
        </div>
        <div class="field">
          <label for="auth-pass">${t("auth.password")}</label>
          <input class="input" id="auth-pass" name="password" type="password" maxlength="200" placeholder="${t("auth.password_ph")}" autocomplete="${isRegister ? "new-password" : "current-password"}" required>
        </div>
        <div class="auth-error is-hidden" id="auth-error"></div>
        <button class="btn btn-primary btn-lg btn-block" type="submit">
          ${isRegister ? t("auth.submit_register") : t("auth.submit_login")}
        </button>
      </form>
      <div class="auth-foot">
        ${t("auth.welcome_bonus", { n: fmtNum(state.config.starting_points) })}<br>
        ${t("auth.secure_note")}
      </div>
    </section>
  </div>`;
}

function showAuthError(message) {
  const box = $("#auth-error");
  if (!box) return;
  box.textContent = message;
  box.classList.remove("is-hidden");
}

/* --------------------------------------------------------------------------
   Shared pieces
   -------------------------------------------------------------------------- */

function closesSoon(market) {
  if (market.status !== "open") return false;
  const ms = new Date(market.closes_at).getTime() - Date.now();
  return ms > 0 && ms <= 3600000;
}

function statusGroup(market) {
  return `<div class="status-group">${closesSoon(market) ? `<span class="status is-soon"><i class="dot"></i>${t("market.closing_soon")}</span>` : ""}${statusPill(market)}</div>`;
}

function statusPill(market) {
  if (market.status === "open") {
    return `<span class="status is-open"><i class="dot"></i><span data-countdown data-deadline="${market.closes_at}">${formatRemaining(
      new Date(market.closes_at).getTime() - Date.now()
    )}</span></span>`;
  }
  if (market.status === "locked") {
    return `<span class="status is-locked">${t("status.locked")}</span>`;
  }
  if (market.status === "settled") {
    return `<span class="status is-settled">${t("status.settled")}</span>`;
  }
  return `<span class="status is-void">${t("status.void")}</span>`;
}

function announcementCard(item) {
  return `<article class="announce ${item.urgent ? "is-urgent" : ""}">
    <div class="announce-top">
      ${item.urgent ? `<span class="badge badge-danger">${t("home.urgent")}</span>` : ""}
      ${item.pinned ? `<span class="badge badge-gold">${t("admin.announce.pinned_label")}</span>` : ""}
      <span class="cat">${t("home.announcements")}</span>
    </div>
    <h3 class="announce-title">${esc(item.title)}</h3>
    ${item.body ? `<p class="announce-body">${esc(item.body)}</p>` : ""}
    <div class="announce-meta">
      <span>${esc(item.author_name)}</span><span>·</span><span>${formatRelative(item.created_at)}</span>
      ${
        item.market_id
          ? `<a class="link-btn" href="#/market/${item.market_id}">${t("market.details")}</a>`
          : ""
      }
    </div>
  </article>`;
}

function statCard(labelKey, value, sub) {
  return `<div class="stat">
    <div class="stat-label">${t(labelKey)}</div>
    <div class="stat-value">${value}</div>
    <div class="stat-sub">${sub}</div>
  </div>`;
}

function marketCard(market) {
  const mine = new Set((market.my_bets || []).map((bet) => bet.option_id));
  const sorted = [...market.options].sort((a, b) => {
    if (market.settled_option_id) {
      const aw = a.id === market.settled_option_id ? 1 : 0;
      const bw = b.id === market.settled_option_id ? 1 : 0;
      if (aw !== bw) return bw - aw;
    }
    return b.pool - a.pool || a.id - b.id;
  });
  const shown = sorted.slice(0, 3);
  const rest = sorted.length - shown.length;

  const optionsHtml = shown
    .map((option) => {
      const isWinner = market.settled_option_id === option.id;
      const width = Math.max(sharePct(option.share), option.pool > 0 ? 2 : 0);
      return `<div class="opt-row ${mine.has(option.id) ? "is-mine" : ""} ${isWinner ? "is-winner" : ""}">
        <div class="opt-top">
          <span class="opt-label">${esc(option.label)}${isWinner ? " 🏆" : ""}</span>
          <span class="mult">${multText(option)}</span>
        </div>
        <div class="bar"><i style="width:${width}%"></i></div>
        <div class="opt-meta"><span>${fmtNum(option.pool)} pts</span><span>${sharePct(option.share)}%</span></div>
      </div>`;
    })
    .join("");

  const winnerStrip =
    market.status === "settled" && market.settled_option_label
      ? `<div class="winner-strip">🏆 ${t("market.won_banner", { name: esc(market.settled_option_label) })}</div>`
      : "";

  const voidStrip =
    market.status === "void"
      ? `<div class="winner-strip" style="background:var(--danger-soft);border-color:rgba(255,84,112,.25);color:#ff9fb0">${t(
          "market.void_banner"
        )}</div>`
      : "";

  return `<article class="market-card" data-status="${market.status}">
    <div class="market-top">
      <span class="cat"><span class="cat-ico">${catIcon(market.category)}</span>${catLabel(market.category)}</span>
      ${statusGroup(market)}
    </div>
    <h3 class="market-title"><a href="#/market/${market.id}">${esc(market.title)}</a></h3>
    ${market.description ? `<p class="market-desc">${esc(market.description)}</p>` : ""}
    <div class="pool-line"><span>${t("market.pot")}</span><b>${fmtNum(market.total_pool)} pts</b></div>
    <div class="opt-list">${optionsHtml}</div>
    ${rest > 0 ? `<div class="opt-meta" style="margin-top:8px"><span>${t("market.more_options", { n: rest })}</span></div>` : ""}
    ${winnerStrip}
    ${voidStrip}
    ${market.my_stake ? `<div class="my-stake-note"><span>${t("market.your_stake", { n: fmtNum(market.my_stake) })}</span></div>` : ""}
    <div class="market-foot">
      <span class="foot-info">${t("market.bets", { n: market.bet_count })}</span>
      ${
        market.status === "open"
          ? `<button type="button" class="btn btn-primary btn-sm" data-action="open-bet" data-market="${market.id}">${t("market.bet_now")}</button>`
          : `<a class="btn btn-ghost btn-sm" href="#/market/${market.id}">${t("market.view")}</a>`
      }
    </div>
  </article>`;
}

/* --------------------------------------------------------------------------
   Home
   -------------------------------------------------------------------------- */

function homeView() {
  const user = state.user;
  const open = state.markets.filter((market) => market.status === "open");
  const visible = state.markets.filter((market) => market.status === "open" || market.status === "locked");
  const pot = visible.reduce((sum, market) => sum + market.total_pool, 0);
  const rank = state.leaderboard.find((row) => row.id === user.id);
  const announcements = state.announcements.slice(0, 4);
  const cards = visible.slice(0, 6);
  const results = state.markets
    .filter((market) => market.status === "settled")
    .sort((a, b) => String(b.settled_at || "").localeCompare(String(a.settled_at || "")))
    .slice(0, 3);

  return `<div class="wrap page">
    <section class="hero">
      <div>
        <span class="eyebrow">${t("home.eyebrow")}</span>
        <h1>${t("home.h1a")}<br><span class="grad">${t("home.h1b")}</span></h1>
        <p class="lede">${t("home.lede")}</p>
        <div class="hero-actions">
          <a class="btn btn-primary btn-lg" href="#/markets">${t("home.hero_cta")}</a>
          <a class="btn btn-ghost btn-lg" href="#/wallet">${t("home.hero_cta2")}</a>
        </div>
        <div class="hero-note"><i class="dot"></i>${t("home.live_note", { n: open.length })}</div>
      </div>
      <div class="stat-grid">
        ${statCard("stats.balance", fmtNum(user.points), t("stats.balance_sub"))}
        ${statCard("stats.open", fmtNum(open.length), t("stats.open_sub"))}
        ${statCard("stats.pot", fmtNum(pot), t("stats.pot_sub"))}
        ${statCard(
          "stats.rank",
          rank ? "#" + rank.rank : "—",
          rank ? t("stats.rank_sub", { n: state.leaderboard.length }) : t("stats.no_rank")
        )}
      </div>
    </section>

    <div class="section-head">
      <h2 class="section-title">${t("home.announcements")}<span class="count">${state.announcements.length}</span></h2>
      <span class="muted" style="font-size:12.5px">${t("home.announcements_sub")}</span>
    </div>
    ${
      announcements.length
        ? `<div class="announce-stack">${announcements.map(announcementCard).join("")}</div>`
        : emptyState("📣", t("home.no_announcements"), t("home.no_announcements_sub"))
    }
    ${
      state.announcements.length > announcements.length
        ? `<div style="margin-top:12px"><button type="button" class="link-btn" data-action="show-announcements">${t("common.view_all")}</button></div>`
        : ""
    }

    <div class="section-head">
      <h2 class="section-title">${t("home.markets")}<span class="count">${visible.length}</span></h2>
      <a class="link-btn" href="#/markets" style="font-size:13px">${t("common.view_all")}</a>
    </div>
    ${
      cards.length
        ? `<div class="grid grid-markets">${cards.map(marketCard).join("")}</div>`
        : emptyState("🎯", t("home.no_markets"), t("home.no_markets_sub"))
    }

    ${
      results.length
        ? `<div class="section-head">
            <h2 class="section-title">${t("home.results")}</h2>
            <span class="muted" style="font-size:12.5px">${t("home.results_sub")}</span>
          </div>
          <div class="grid grid-markets">${results.map(marketCard).join("")}</div>`
        : ""
    }
  </div>`;
}

/* --------------------------------------------------------------------------
   Markets list
   -------------------------------------------------------------------------- */

const FILTERS = ["all", "open", "football", "gaming", "settled"];

function marketsView() {
  const filter = state.filter;
  let list = state.markets;
  if (filter === "open") list = list.filter((market) => market.status === "open");
  else if (filter === "football") list = list.filter((market) => market.category === "football");
  else if (filter === "gaming") list = list.filter((market) => market.category === "gaming");
  else if (filter === "settled") {
    list = list.filter((market) => market.status === "settled" || market.status === "void");
  }

  return `<div class="wrap page">
    <header class="page-head">
      <span class="eyebrow">${t("nav.bets")}</span>
      <h1 class="page-title">${t("home.markets")}</h1>
      <p class="page-sub">${t("home.markets_sub")}</p>
      <div style="margin-top:12px">
        <button type="button" class="btn btn-primary btn-sm" data-action="create-bet">${t("market.create")}</button>
      </div>
    </header>
    <div class="chip-row" style="margin-bottom:20px">
      ${FILTERS.map(
        (key) =>
          `<button type="button" class="chip ${filter === key ? "is-active" : ""}" data-action="filter" data-filter="${key}">${t(
            "filters." + key
          )}</button>`
      ).join("")}
    </div>
    ${
      list.length
        ? `<div class="grid grid-markets">${list.map(marketCard).join("")}</div>`
        : emptyState("🎯", t("home.no_markets"), t("home.no_markets_sub"))
    }
  </div>`;
}

/* --------------------------------------------------------------------------
   Market detail
   -------------------------------------------------------------------------- */

function detailOptionRow(market, option) {
  const isMine = (market.my_bets || []).some((bet) => bet.option_id === option.id);
  const isWinner = market.settled_option_id === option.id;
  return `<div class="pick-row ${isMine ? "is-mine" : ""} ${isWinner ? "is-winner" : ""}">
    <div class="pr-label">${esc(option.label)}${isWinner ? " 🏆" : ""}</div>
    <div class="pr-right">
      <span class="pr-pool">${fmtNum(option.pool)} pts</span>
      <span class="mult">${multText(option)}</span>
    </div>
    <div class="bar"><i style="width:${Math.max(sharePct(option.share), option.pool > 0 ? 2 : 0)}%"></i></div>
    <div class="pr-sub">
      <span>${sharePct(option.share)}%</span>
      <span>${t("market.bets", { n: option.backers })}</span>
    </div>
  </div>`;
}

function potHero(market) {
  return `<div class="pot-hero">
    <div style="display:grid">
      <span class="pot-num">${fmtNum(market.total_pool)}</span>
      <span class="pot-unit">${t("market.pot")}</span>
    </div>
    <div style="margin-inline-start:auto;text-align:end">
      <div class="detail-meta"><span class="k">${t("market.bets", { n: market.bet_count })}</span></div>
    </div>
  </div>`;
}

function resultPanel(market) {
  let body = "";
  if (market.status === "settled") {
    const mine = (market.my_bets || []).filter((bet) => bet.option_id === market.settled_option_id);
    const staked = mine.reduce((sum, bet) => sum + bet.amount, 0);
    const paid = mine.reduce((sum, bet) => sum + (bet.payout || 0), 0);
    body = `<div class="winner-strip" style="font-size:14px">🏆 ${t("market.won_banner", {
      name: esc(market.settled_option_label || "—"),
    })}</div>
    <p class="hint" style="margin-top:10px">${
      mine.length
        ? `<span class="${paid >= staked ? "pos" : "neg"}">${fmtSigned(paid - staked)} pts</span>`
        : t("market.no_my_bets")
    }</p>`;
  } else if (market.status === "void") {
    body = `<div class="winner-strip" style="background:var(--danger-soft);border-color:rgba(255,84,112,.25);color:#ff9fb0">${t(
      "market.void_banner"
    )}</div>`;
  } else {
    body = `<p class="hint">${t("bet.closed_body")}</p>`;
  }

  return `<section class="panel panel-pad">
    <h2 class="panel-title" style="margin-bottom:12px">${t("status." + market.status)}</h2>
    ${body}
  </section>`;
}

function myBetsPanel(market) {
  const bets = market.my_bets || [];
  if (!bets.length) return "";
  const rows = bets
    .map((bet) => {
      const label = (market.options.find((option) => option.id === bet.option_id) || {}).label || "—";
      let status;
      if (bet.payout === null) {
        status = `<span class="badge badge-gold">${t("wallet.pending")}</span>`;
      } else if (bet.payout > bet.amount) {
        status = `<span class="badge badge-accent">+${fmtNum(bet.payout - bet.amount)}</span>`;
      } else {
        status = `<span class="badge badge-muted">${fmtNum(bet.payout)} pts</span>`;
      }
      return `<div class="feed-item">
        <div class="feed-avatar">${esc(initials(label))}</div>
        <div class="feed-body"><b>${esc(label)}</b><span> · ${fmtNum(bet.amount)} pts</span></div>
        ${status}
      </div>`;
    })
    .join("");

  return `<section class="panel" style="margin-top:14px">
    <div class="panel-head"><h2 class="panel-title">${t("market.my_bets")}</h2></div>
    <div class="panel-pad"><div class="feed">${rows}</div></div>
  </section>`;
}

function feedPanel(market) {
  const feed = market.feed || [];
  const rows = feed
    .map(
      (item) => `<div class="feed-item">
        <div class="feed-avatar">${esc(initials(item.display_name))}</div>
        <div class="feed-body">
          <b>${esc(item.display_name)}</b> <span>${t("market.backed")}</span> <b>${esc(item.option_label)}</b>
        </div>
        <div style="text-align:end">
          <div class="feed-amt">${fmtNum(item.amount)} pts</div>
          <div class="feed-time">${formatRelative(item.created_at)}</div>
        </div>
      </div>`
    )
    .join("");

  return `<section class="panel" style="margin-top:14px">
    <div class="panel-head">
      <h2 class="panel-title">${t("market.feed")}</h2>
      <span class="muted" style="font-size:12px">${t("market.feed_sub")}</span>
    </div>
    <div class="panel-pad">${feed.length ? `<div class="feed">${rows}</div>` : `<p class="hint">${t("market.no_feed")}</p>`}</div>
  </section>`;
}

function marketView() {
  const market = state.market;
  if (!market) {
    return `<div class="wrap page">
      ${emptyState("🔍", t("err.not_found"), "")}
      <div style="text-align:center;margin-top:14px"><a class="btn btn-ghost" href="#/markets">${t("common.back")}</a></div>
    </div>`;
  }

  const isAdmin = state.user.role === "admin";
  const canManage = isAdmin || market.creator_id === state.user.id;
  const canBet = market.status === "open";
  const settleBox = canManage && (market.status === "open" || market.status === "locked") ? adminSettleBox(market) : "";

  return `<div class="wrap page">
    <div style="margin-bottom:10px"><a class="link-btn" href="#/markets">${t("nav.bets")}</a></div>
    <header class="detail-head">
      <div class="market-top" style="justify-content:flex-start;gap:12px;margin-bottom:8px">
        <span class="cat"><span class="cat-ico">${catIcon(market.category)}</span>${catLabel(market.category)}</span>
        ${statusGroup(market)}
      </div>
      <h1 class="detail-title">${esc(market.title)}</h1>
      ${market.description ? `<p class="detail-desc">${esc(market.description)}</p>` : ""}
      <div class="detail-meta-row">
        <div class="detail-meta"><span class="k">${t("market.closed_at")}</span><span class="v">${formatDateTime(
          market.closes_at
        )}</span></div>
        <div class="detail-meta"><span class="k">${t("market.pot")}</span><span class="v gold">${fmtNum(
          market.total_pool
        )} pts</span></div>
        <div class="detail-meta"><span class="k">${t("market.participants")}</span><span class="v">${market.options.length}</span></div>
        <div class="detail-meta"><span class="k">${t("board.bets")}</span><span class="v">${market.bet_count}</span></div>
      </div>
    </header>

    <div class="detail-layout">
      <div>
        <section class="panel">
          <div class="panel-head">
            <h2 class="panel-title">${t("market.participants")}</h2>
            <span class="muted" style="font-size:12px">${t("market.participants_sub")}</span>
          </div>
          <div class="panel-pad">
            <div class="pick-list">${market.options.map((option) => detailOptionRow(market, option)).join("")}</div>
            <p class="hint" style="margin-top:12px">${t("market.parimutuel")}</p>
            ${settleBox}
          </div>
        </section>
        ${myBetsPanel(market)}
        ${feedPanel(market)}
        ${potHistoryPanel(market)}
        ${chatPanel(market)}
      </div>
      <aside class="detail-aside">
        <div style="display:flex;justify-content:flex-end;gap:6px;margin-bottom:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-ghost btn-sm" data-action="share-market" data-market="${market.id}">↗ ${t("market.share")}</button>
          ${
            canManage
              ? `<button type="button" class="btn btn-ghost btn-sm" data-action="duplicate-market" data-market="${market.id}">${t("admin.duplicate")}</button>`
              : ""
          }
          ${
            canManage && market.bet_count === 0
              ? `<button type="button" class="btn btn-ghost btn-sm" data-action="edit-market" data-market="${market.id}">${t("admin.edit")}</button>`
              : ""
          }
        </div>
        ${potHero(market)}
        ${canBet ? betPanel(market) : resultPanel(market)}
      </aside>
    </div>
  </div>`;
}

/* --------------------------------------------------------------------------
   Betting
   -------------------------------------------------------------------------- */

function defaultStake() {
  const balance = Math.max(0, Math.floor(Number(state.user.points) || 0));
  return Math.min(50, balance) || "";
}

function betForm(market) {
  const choices = market.options
    .map(
      (option, index) => `<label class="choose">
        <input type="radio" name="option_id" value="${option.id}" ${index === 0 ? "checked" : ""}>
        <span class="ch-left"><span class="chk"></span><span class="ch-name">${esc(option.label)}</span></span>
        <span class="ch-mult">${multText(option)}</span>
      </label>`
    )
    .join("");

  return `<form class="slip" data-form="bet" data-market="${market.id}" novalidate>
    <div class="field">
      <span class="label">${t("bet.pick")}</span>
      <div class="pick-list">${choices}</div>
    </div>
    <div class="field">
      <label for="stake-${market.id}">${t("bet.stake")}</label>
      <div class="stake-row">
        <input class="input" id="stake-${market.id}" name="amount" type="number" min="1" step="1" inputmode="numeric" value="${defaultStake()}" placeholder="50">
        <button type="button" class="btn btn-ghost" data-action="stake-max">${t("bet.max")}</button>
      </div>
      <div class="quick-row">
        ${[10, 50, 100]
          .map(
            (value) =>
              `<button type="button" class="quick" data-action="stake-quick" data-amount="${value}">${fmtNum(value)}</button>`
          )
          .join("")}
      </div>
    </div>
    <div class="potential" data-role="potential"></div>
    <div class="balance-line">
      <span>${t("bet.balance", { n: fmtNum(state.user.points) })}</span>
      <span data-role="stake-warning"></span>
    </div>
    <button class="btn btn-primary btn-lg btn-block" type="submit">${t("bet.place")}</button>
    <p class="hint">${t("bet.note")}</p>
  </form>`;
}

function betPanel(market) {
  return `<section class="panel panel-pad slip">
    <div>
      <h2 class="panel-title">${t("bet.title")}</h2>
      <p class="hint" style="margin-top:4px">${t("bet.sub")}</p>
    </div>
    ${betForm(market)}
  </section>`;
}

function recalcPotential(form) {
  const market = findMarket(form.dataset.market);
  if (!market) return;
  const checked = form.querySelector('input[name="option_id"]:checked');
  const amountInput = form.querySelector('input[name="amount"]');
  const box = form.querySelector('[data-role="potential"]');
  const warning = form.querySelector('[data-role="stake-warning"]');
  if (!checked || !amountInput || !box) return;

  const option = market.options.find((item) => String(item.id) === checked.value);
  if (!option) return;

  const amount = Math.max(0, Math.floor(Number(amountInput.value) || 0));
  const newTotal = market.total_pool + amount;
  const newPool = option.pool + amount;
  const payout = amount > 0 && newPool > 0 ? Math.floor((amount * newTotal) / newPool) : 0;

  const overBalance = amount > state.user.points;
  box.classList.toggle("is-warn", overBalance);
  box.innerHTML = `<span>${t("bet.potential", { name: esc(option.label) })}</span>
    <b>${amount > 0 ? fmtNum(payout) : "—"} <small>pts</small></b>`;

  if (warning) {
    warning.innerHTML = overBalance ? `<span class="neg">${t("bet.insufficient")}</span>` : "";
  }
}

function recalcAllPotentials() {
  $$('form[data-form="bet"]').forEach((form) => recalcPotential(form));
}

function openBetModal(marketId) {
  const market = findMarket(marketId);
  if (!market) {
    toast(t("err.not_found"), "error");
    return;
  }
  if (market.status !== "open") {
    toast(t("err.market_closed"), "error");
    return;
  }
  state.modalMarket = market;
  openModal(`${modalHead(t("bet.title"), market.title)}<div class="modal-body">${betForm(market)}</div>`, "wide");
  recalcAllPotentials();
}

function openAnnouncementsModal() {
  const items = state.announcements;
  openModal(
    `${modalHead(t("home.announcements"), t("home.announcements_sub"))}
     <div class="modal-body">${
       items.length
         ? `<div class="announce-stack">${items.map(announcementCard).join("")}</div>`
         : emptyState("📣", t("home.no_announcements"), t("home.no_announcements_sub"))
     }</div>`,
    "wide"
  );
}

/* --------------------------------------------------------------------------
   Leaderboard
   -------------------------------------------------------------------------- */

function leaderboardView() {
  const board = state.leaderboard;
  const medals = ["🥇", "🥈", "🥉"];
  const top = board.slice(0, 3);

  const podium = top.length
    ? `<div class="stat-grid podium-grid">
        ${top
          .map(
            (row, index) => `<div class="stat podium-card ${["is-first", "is-second", "is-third"][index]}">
              <div class="stat-label"><span class="medal">${medals[index]}</span>${esc(row.display_name)}</div>
              <div class="stat-value">${fmtNum(row.points)}</div>
              <div class="stat-sub">${t("board.points")}${row.id === state.user.id ? ` · ${t("board.you")}` : ""}</div>
            </div>`
          )
          .join("")}
      </div>`
    : "";

  const rows = board
    .map(
      (row) => `<tr class="${row.id === state.user.id ? "is-me" : ""}">
        <td class="rank-cell ${row.rank <= 3 ? "top" + row.rank : ""}">${row.rank}</td>
        <td>
          <div class="player-cell">
            <span class="avatar ${row.role === "admin" ? "is-admin" : ""}">${esc(initials(row.display_name))}</span>
            <div style="min-width:0">
              <div class="pname"><a href="#/player/${row.id}">${esc(row.display_name)}</a>${row.id === state.user.id ? ` <span class="badge badge-accent">${t("board.you")}</span>` : ""}</div>
              <div class="puser">@${esc(row.username)}${row.role === "admin" ? " · " + t("board.house") : ""}</div>
            </div>
          </div>
        </td>
        <td class="tnum"><b class="gold">${fmtNum(row.points)}</b></td>
        <td class="tnum">${fmtNum(row.wins)}</td>
        <td class="tnum ${row.net > 0 ? "pos" : row.net < 0 ? "neg" : ""}">${fmtSigned(row.net)}</td>
      </tr>`
    )
    .join("");

  return `<div class="wrap page">
    <header class="page-head">
      <span class="eyebrow">${t("nav.board")}</span>
      <h1 class="page-title">${t("board.title")}</h1>
      <p class="page-sub">${t("board.sub")}</p>
    </header>
    ${podium}
    ${
      board.length
        ? `<div class="panel table-wrap">
            <table class="table">
              <thead><tr>
                <th>#</th>
                <th>${t("board.player")}</th>
                <th>${t("board.points")}</th>
                <th>${t("board.wins")}</th>
                <th>${t("board.net")}</th>
              </tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>`
        : emptyState("🏆", t("board.empty"), "")
    }
  </div>`;
}

/* --------------------------------------------------------------------------
   Wallet
   -------------------------------------------------------------------------- */

function betOutcome(bet) {
  if (bet.payout === null || bet.payout === undefined) {
    return `<span class="badge badge-gold">${t("wallet.pending")}</span>`;
  }
  if (bet.payout > bet.amount) {
    return `<span class="pos">+${fmtNum(bet.payout - bet.amount)} pts</span>`;
  }
  if (bet.payout === bet.amount) {
    return `<span class="muted">${t("reason.bet_refund")}</span>`;
  }
  return `<span class="neg">−${fmtNum(bet.amount - bet.payout)} pts</span>`;
}

function walletView() {
  const user = state.user;
  const daily = state.daily || {
    available: false,
    amount: state.config.daily_bonus || 100,
    next_at: null,
  };

  let dailyText = "";
  if (daily.available) {
    dailyText = t("wallet.daily_ready", { n: fmtNum(daily.amount) });
  } else if (daily.next_at) {
    dailyText = t("wallet.daily_wait", {
      time: `<span data-countdown data-deadline="${daily.next_at}">${formatRemaining(
        new Date(daily.next_at).getTime() - Date.now()
      )}</span>`,
    });
  }

  const entries = state.wallet || [];
  const txRows = entries
    .map((entry) => {
      const up = entry.delta > 0;
      return `<div class="tx">
        <div class="tx-ico ${up ? "up" : "down"}">${up ? "▲" : "▼"}</div>
        <div class="tx-body">
          <b>${esc(reasonLabel(entry.reason))}</b>
          <span>${formatRelative(entry.created_at)}${entry.market_title ? " · " + esc(entry.market_title) : ""}</span>
        </div>
        <div class="tx-amt ${up ? "pos" : "neg"}">${up ? "+" : "−"}${fmtNum(Math.abs(entry.delta))}</div>
      </div>`;
    })
    .join("");

  const betRows = state.myBets
    .map((bet) => {
      const pending = bet.payout === null || bet.payout === undefined;
      return `<div class="tx">
        <div class="tx-ico ${pending ? "" : bet.payout > bet.amount ? "up" : "down"}">${pending ? "⏳" : bet.payout >= bet.amount ? "🏆" : "✕"}</div>
        <div class="tx-body">
          <b><a href="#/market/${bet.market_id}">${esc(bet.market_title)}</a></b>
          <span>${esc(bet.option_label)} · ${fmtNum(bet.amount)} pts · ${formatRelative(bet.created_at)}</span>
        </div>
        <div class="tx-amt">${betOutcome(bet)}</div>
      </div>`;
    })
    .join("");

  return `<div class="wrap page">
    <header class="page-head">
      <span class="eyebrow">${t("nav.wallet")}</span>
      <h1 class="page-title">${t("wallet.title")}</h1>
      <p class="page-sub">${t("wallet.sub")}</p>
    </header>

    <div class="wallet-grid">
      <section class="balance-card">
        <div class="bl-label">${t("wallet.balance")}</div>
        <div class="bl-value" data-balance>${fmtNum(user.points)}</div>
        <div class="bl-sub">${t("wallet.balance_sub")}</div>
        <div class="daily-box">
          <div class="db-text">
            <b>${t("wallet.daily_title")}</b>
            <span>${dailyText}</span>
          </div>
          ${
            daily.available
              ? `<button type="button" class="btn btn-primary btn-sm" data-action="claim-daily">${t("wallet.claim", {
                  n: fmtNum(daily.amount),
                })}</button>`
              : ""
          }
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2 class="panel-title">${t("wallet.history")}</h2>
          <span class="muted" style="font-size:12px">${t("wallet.history_sub")}</span>
        </div>
        <div class="panel-pad">
          ${entries.length ? `<div class="tx-list">${txRows}</div>` : `<p class="hint">${t("wallet.no_history")}</p>`}
        </div>
      </section>
    </div>

    <div class="section-head">
      <h2 class="section-title">${t("loan.title")}<span class="count">${fmtNum((state.loan && state.loan.debt) || 0)}</span></h2>
      <span class="muted" style="font-size:12.5px">${t("loan.sub")}</span>
    </div>
    <section class="panel">
      <div class="panel-pad">
        ${loanPanel()}
      </div>
    </section>

    <div class="section-head">
      <h2 class="section-title">${t("wallet.bets")}<span class="count">${state.myBets.length}</span></h2>
      <span class="muted" style="font-size:12.5px">${t("wallet.bets_sub")}</span>
    </div>
    <section class="panel">
      <div class="panel-pad">
        ${betRows ? `<div class="tx-list">${betRows}</div>` : `<p class="hint">${t("wallet.no_bets")}</p>`}
      </div>
    </section>
  </div>`;
}
