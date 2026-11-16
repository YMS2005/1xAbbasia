/* ==========================================================================
   1xAbbasia — the House (admin) console
   ========================================================================== */

"use strict";

/* --------------------------------------------------------------------------
   Forms state
   -------------------------------------------------------------------------- */

function defaultMarketForm() {
  return {
    title: "",
    description: "",
    category: "gaming",
    closes_at: toLocalInput(new Date(Date.now() + 2 * 3600 * 1000)),
    options: ["", ""],
    announce: true,
    urgent: false,
  };
}

function syncMarketForm(form) {
  const target = state.mktForm || defaultMarketForm();
  target.title = form.elements.title ? form.elements.title.value : "";
  target.description = form.elements.description ? form.elements.description.value : "";
  target.category = form.elements.category ? form.elements.category.value : "other";
  target.closes_at = form.elements.closes_at ? form.elements.closes_at.value : "";
  target.announce = form.elements.announce ? form.elements.announce.checked : true;
  target.urgent = form.elements.urgent ? form.elements.urgent.checked : false;
  target.options = $$('[name="option"]', form).map((input) => input.value);
  state.mktForm = target;
  return target;
}

function syncAnnouncementForm(form) {
  state.annForm = {
    title: form.elements.title ? form.elements.title.value : "",
    body: form.elements.body ? form.elements.body.value : "",
    urgent: form.elements.urgent ? form.elements.urgent.checked : false,
    pinned: form.elements.pinned ? form.elements.pinned.checked : false,
    market_id: form.elements.market_id ? form.elements.market_id.value : "",
  };
  return state.annForm;
}

function applyFootballRule() {
  const form = $('form[data-form="market"]');
  if (!form) return;
  const category = form.elements.category.value;
  const urgent = form.elements.urgent;
  const note = form.querySelector('[data-role="football-note"]');
  const isFootball = category === "football";
  if (isFootball) {
    urgent.checked = true;
    urgent.disabled = true;
  } else {
    urgent.disabled = false;
  }
  if (note) note.textContent = isFootball ? t("admin.form.football_rule") : t("admin.form.urgent_hint");
  if (state.mktForm) {
    state.mktForm.category = category;
    state.mktForm.urgent = urgent.checked;
  }
}

/* --------------------------------------------------------------------------
   Admin shell
   -------------------------------------------------------------------------- */

const ADMIN_TABS = ["overview", "bets", "announce", "guests", "audit", "invites", "settings"];

function adminView() {
  if (!state.admin) return loadingView();
  const tab = state.adminTab;

  const tabs = ADMIN_TABS.map(
    (key) => `<button type="button" class="${tab === key ? "is-active" : ""}" data-action="admin-tab" data-tab="${key}">${t(
      "admin.tab." + key
    )}</button>`
  ).join("");

  let body = "";
  if (tab === "overview") body = adminOverview();
  else if (tab === "bets") body = adminBets();
  else if (tab === "announce") body = adminAnnouncements();
  else if (tab === "guests") body = adminPlayers();
  else if (tab === "audit") body = adminAudit();
  else if (tab === "invites") body = adminInvites();
  else body = adminSettings();

  return `<div class="wrap page">
    <header class="page-head">
      <span class="eyebrow">${t("nav.admin")}</span>
      <h1 class="page-title">${t("admin.title")}</h1>
      <p class="page-sub">${t("admin.sub")}</p>
    </header>
    <div class="admin-tabs">${tabs}</div>
    ${body}
  </div>`;
}

function miniStat(labelKey, value) {
  return `<div class="mini-stat"><div class="k">${t(labelKey)}</div><div class="v">${value}</div></div>`;
}

function adminOverview() {
  const data = state.admin;
  const stats = data.stats;

  const betRows = data.recent_bets
    .map(
      (entry) => `<div class="feed-item">
        <div class="feed-avatar">${esc(initials(entry.display_name))}</div>
        <div class="feed-body">
          <b>${esc(entry.display_name)}</b> <span>${t("market.backed")}</span> <b>${esc(entry.label)}</b>
          <div class="feed-time">${esc(entry.title)}</div>
        </div>
        <div style="text-align:end">
          <div class="feed-amt">${fmtNum(entry.amount)} pts</div>
          <div class="feed-time">${formatRelative(entry.created_at)}</div>
        </div>
      </div>`
    )
    .join("");

  const signupRows = data.recent_signups
    .map(
      (entry) => `<div class="feed-item">
        <div class="feed-avatar">${esc(initials(entry.display_name))}</div>
        <div class="feed-body"><b>${esc(entry.display_name)}</b><div class="feed-time">@${esc(entry.username)}</div></div>
        <div style="text-align:end">
          <div class="feed-amt gold">${fmtNum(entry.points)} pts</div>
          <div class="feed-time">${formatRelative(entry.created_at)}</div>
        </div>
      </div>`
    )
    .join("");

  return `<div class="mini-stats">
      ${miniStat("admin.stat.guests", fmtNum(stats.guests))}
      ${miniStat("admin.stat.open", fmtNum(stats.open_markets))}
      ${miniStat("admin.stat.points", fmtNum(stats.points_in_circulation))}
      ${miniStat("admin.stat.volume", fmtNum(stats.total_volume))}
      ${miniStat("admin.stat.paid", fmtNum(stats.paid_out))}
      ${miniStat("admin.stat.settled", fmtNum(stats.settled_markets))}
    </div>
    <div class="admin-grid" style="margin-top:18px">
      <section class="panel">
        <div class="panel-head"><h2 class="panel-title">${t("admin.recent_bets")}</h2></div>
        <div class="panel-pad">${
          data.recent_bets.length ? `<div class="feed">${betRows}</div>` : `<p class="hint">${t("admin.no_activity")}</p>`
        }</div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2 class="panel-title">${t("admin.recent_players")}</h2></div>
        <div class="panel-pad">${
          data.recent_signups.length ? `<div class="feed">${signupRows}</div>` : `<p class="hint">${t("admin.no_activity")}</p>`
        }</div>
      </section>
    </div>`;
}

/* --------------------------------------------------------------------------
   Bet creation
   -------------------------------------------------------------------------- */

function dynamicOptionRow(value, index, count) {
  return `<div class="dyn-row">
    <input class="input" name="option" data-index="${index}" maxlength="60" value="${esc(value)}" placeholder="${t(
    "admin.form.option_ph"
  )}">
    <button type="button" class="icon-btn" data-action="remove-option" data-index="${index}" ${
    count <= 2 ? "disabled" : ""
  } aria-label="Remove">×</button>
  </div>`;
}

function marketFormView() {
  const form = state.mktForm || defaultMarketForm();
  state.mktForm = form;
  const isFootball = form.category === "football";
  const options = form.options.length >= 2 ? form.options : ["", ""];

  return `<form data-form="market" class="slip" novalidate>
    <div class="field">
      <label for="mkt-title">${t("admin.form.title")}</label>
      <input class="input" id="mkt-title" name="title" maxlength="140" value="${esc(form.title)}" placeholder="${t(
    "admin.form.title_ph"
  )}" required>
    </div>
    <div class="field">
      <label for="mkt-desc">${t("admin.form.desc")}</label>
      <textarea class="textarea" id="mkt-desc" name="description" maxlength="1000" placeholder="${t(
        "admin.form.desc_ph"
      )}">${esc(form.description)}</textarea>
    </div>
    <div class="form-row">
      <div class="field">
        <label for="mkt-cat">${t("admin.form.category")}</label>
        <select class="select" id="mkt-cat" name="category">
          <option value="gaming" ${form.category === "gaming" ? "selected" : ""}>${t("cat.gaming")}</option>
          <option value="football" ${form.category === "football" ? "selected" : ""}>${t("cat.football")}</option>
          <option value="other" ${form.category === "other" ? "selected" : ""}>${t("cat.other")}</option>
        </select>
      </div>
      <div class="field">
        <label for="mkt-closes">${t("admin.form.closes")}</label>
        <input class="input" id="mkt-closes" name="closes_at" type="datetime-local" value="${esc(form.closes_at)}">
      </div>
    </div>
    ${
      form.category === "football"
        ? `<div class="field">
            <label>${t("admin.form.football_preset")}</label>
            <select class="select" name="football_preset" data-role="football-preset">
              <option value="">${t("admin.form.custom")}</option>
              <option value="result">${t("admin.form.preset_result")}</option>
              <option value="goals">${t("admin.form.preset_goals")}</option>
              <option value="btts">${t("admin.form.preset_btts")}</option>
              <option value="cards">${t("admin.form.preset_cards")}</option>
              <option value="corners">${t("admin.form.preset_corners")}</option>
              <option value="exact">${t("admin.form.preset_exact")}</option>
            </select>
          </div>`
        : ""
    }
    <div class="field">
      <span class="label">${t("admin.form.options")}</span>
      <div class="dyn-options" data-role="dyn-options">
        ${options.map((value, index) => dynamicOptionRow(value, index, options.length)).join("")}
      </div>
      <button type="button" class="btn btn-ghost btn-sm" data-action="add-option">+ ${t("admin.form.add")}</button>
    </div>
    <label class="check"><input type="checkbox" name="announce" ${form.announce ? "checked" : ""}> ${t(
    "admin.form.announce"
  )}</label>
    <label class="check"><input type="checkbox" name="urgent" ${form.urgent || isFootball ? "checked" : ""} ${
    isFootball ? "disabled" : ""
  }> ${t("admin.form.urgent")}</label>
    <p class="hint" data-role="football-note">${isFootball ? t("admin.form.football_rule") : t("admin.form.urgent_hint")}</p>
    <button class="btn btn-primary btn-lg" type="submit">${t("admin.form.submit")}</button>
  </form>`;
}

function renderDynOptions() {
  const box = $('[data-role="dyn-options"]');
  if (!box || !state.mktForm) return;
  const options = state.mktForm.options;
  box.innerHTML = options.map((value, index) => dynamicOptionRow(value, index, options.length)).join("");
}

/* --------------------------------------------------------------------------
   Manage markets
   -------------------------------------------------------------------------- */

function adminSettleBox(market) {
  const canLock = market.status === "open";
  return `<div class="admin-market" style="margin-top:16px">
    <div class="am-top">
      <div>
        <div class="am-title">${t("admin.settle")}</div>
        <div class="am-meta">${t("market.admin_settle_hint")}</div>
      </div>
    </div>
    <div class="admin-actions">
      <select class="select" data-role="winner" data-market="${market.id}">
        <option value="">${t("admin.pick_winner")}</option>
        ${market.options.map((option) => `<option value="${option.id}">${esc(option.label)}</option>`).join("")}
      </select>
      <button type="button" class="btn btn-sm btn-primary" data-action="settle" data-market="${market.id}">${t(
    "admin.settle"
  )}</button>
      ${canLock ? `<button type="button" class="btn btn-sm btn-ghost" data-action="lock" data-market="${market.id}">${t("admin.lock")}</button>` : ""}
      <button type="button" class="btn btn-sm btn-danger" data-action="cancel-market" data-market="${market.id}">${t("admin.cancel_refund")}</button>
    </div>
  </div>`;
}

function adminMarketRow(market) {
  const canSettle = market.status === "open" || market.status === "locked";
  return `<div class="admin-market">
    <div class="am-top">
      <div style="min-width:0">
        <div class="am-title">${esc(market.title)}</div>
        <div class="am-meta">${catLabel(market.category)} · ${t("admin.bets_count", {
    n: market.bet_count,
  })} · ${fmtNum(market.total_pool)} pts</div>
      </div>
      ${statusPill(market)}
    </div>
    ${
      market.status === "settled" && market.settled_option_label
        ? `<div class="am-meta">🏆 ${esc(market.settled_option_label)}</div>`
        : ""
    }
    <div class="admin-actions">
      ${
        canSettle
          ? `<select class="select" data-role="winner" data-market="${market.id}">
              <option value="">${t("admin.pick_winner")}</option>
              ${market.options.map((option) => `<option value="${option.id}">${esc(option.label)}</option>`).join("")}
            </select>
            <button type="button" class="btn btn-sm btn-primary" data-action="settle" data-market="${market.id}">${t(
              "admin.settle"
            )}</button>`
          : ""
      }
      ${
        market.status === "open" || market.status === "locked"
          ? `<button type="button" class="btn btn-sm btn-ghost" data-action="lock" data-market="${market.id}" ${
              market.status === "locked" ? "disabled" : ""
            }>${t("admin.lock")}</button>
             <button type="button" class="btn btn-sm btn-danger" data-action="cancel-market" data-market="${market.id}">${t(
               "admin.cancel_refund"
             )}</button>`
          : ""
      }
      <button type="button" class="btn btn-sm btn-ghost" data-action="edit-market" data-market="${market.id}">${t(
        "admin.edit"
      )}</button>
      <button type="button" class="btn btn-sm btn-ghost" data-action="duplicate-market" data-market="${market.id}">${t(
        "admin.duplicate"
      )}</button>
      ${
        market.bet_count === 0
          ? `<button type="button" class="btn btn-sm btn-ghost" data-action="delete-market" data-market="${market.id}">${t(
              "admin.delete"
            )}</button>`
          : ""
      }
      <a class="btn btn-sm btn-ghost" href="#/market/${market.id}">${t("market.view")}</a>
    </div>
  </div>`;
}

function adminBets() {
  const markets = state.markets;
  return `<div class="admin-grid">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${t("admin.create_title")}</h2>
          <p class="hint" style="margin-top:2px">${t("admin.create_sub")}</p>
        </div>
      </div>
      <div class="panel-pad">${marketFormView()}</div>
    </section>
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${t("admin.manage_title")}</h2>
          <p class="hint" style="margin-top:2px">${t("admin.manage_sub")}</p>
        </div>
      </div>
      <div class="panel-pad">
        ${markets.length ? markets.map(adminMarketRow).join("") : `<p class="hint">${t("admin.no_markets")}</p>`}
      </div>
    </section>
  </div>`;
}

/* --------------------------------------------------------------------------
   Announcements
   -------------------------------------------------------------------------- */

function adminAnnouncements() {
  const form = state.annForm;
  const items = state.announcements;

  const rows = items
    .map(
      (item) => `<div class="admin-market">
        <div class="am-top">
          <div style="min-width:0">
            <div class="am-title">${esc(item.title)}</div>
            <div class="am-meta">${formatRelative(item.created_at)} · ${esc(item.author_name)}</div>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            ${item.urgent ? `<span class="badge badge-danger">${t("home.urgent")}</span>` : ""}
            ${item.pinned ? `<span class="badge badge-gold">${t("admin.announce.pinned_label")}</span>` : ""}
          </div>
        </div>
        ${item.body ? `<div class="am-meta" style="white-space:pre-line">${esc(item.body)}</div>` : ""}
        <div class="admin-actions">
          <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-pin" data-announcement="${item.id}" data-pinned="${
        item.pinned ? 1 : 0
      }">${item.pinned ? t("admin.announce.pinned_label") : t("admin.announce.pin_action")}</button>
          ${
            item.market_id
              ? `<a class="btn btn-sm btn-ghost" href="#/market/${item.market_id}">${t("market.view")}</a>`
              : ""
          }
          <button type="button" class="btn btn-sm btn-danger" data-action="delete-announcement" data-announcement="${item.id}">${t(
        "admin.delete"
      )}</button>
        </div>
      </div>`
    )
    .join("");

  return `<div class="admin-grid">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${t("admin.announce_title")}</h2>
          <p class="hint" style="margin-top:2px">${t("admin.announce_sub")}</p>
        </div>
      </div>
      <div class="panel-pad">
        <form data-form="announcement" class="slip" novalidate>
          <div class="field">
            <label for="ann-title">${t("admin.announce.headline")}</label>
            <input class="input" id="ann-title" name="title" maxlength="140" value="${esc(form.title)}" placeholder="${t(
    "admin.announce.headline_ph"
  )}" required>
          </div>
          <div class="field">
            <label for="ann-body">${t("admin.announce.body")}</label>
            <textarea class="textarea" id="ann-body" name="body" maxlength="1200" placeholder="${t(
              "admin.announce.body_ph"
            )}">${esc(form.body)}</textarea>
          </div>
          <div class="field">
            <label for="ann-market">${t("admin.announce.attach")}</label>
            <select class="select" id="ann-market" name="market_id">
              <option value="">${t("admin.announce.no_link")}</option>
              ${state.markets
                .map(
                  (market) =>
                    `<option value="${market.id}" ${String(form.market_id) === String(market.id) ? "selected" : ""}>${esc(
                      market.title
                    )}</option>`
                )
                .join("")}
            </select>
          </div>
          <label class="check"><input type="checkbox" name="urgent" ${form.urgent ? "checked" : ""}> ${t(
    "admin.announce.urgent"
  )}</label>
          <label class="check"><input type="checkbox" name="pinned" ${form.pinned ? "checked" : ""}> ${t(
    "admin.announce.pinned"
  )}</label>
          <button class="btn btn-primary btn-lg" type="submit">${t("admin.announce.post")}</button>
        </form>
      </div>
    </section>
    <section class="panel">
      <div class="panel-head"><h2 class="panel-title">${t("home.announcements")}</h2></div>
      <div class="panel-pad">${items.length ? rows : `<p class="hint">${t("admin.announce.none")}</p>`}</div>
    </section>
  </div>`;
}

/* --------------------------------------------------------------------------
   Players
   -------------------------------------------------------------------------- */

function filterPlayers(query) {
  state.playerQuery = query;
  const needle = String(query || "").trim().toLowerCase();
  $$("tr[data-search]").forEach((row) => {
    const haystack = row.dataset.search || "";
    row.classList.toggle("is-hidden", Boolean(needle) && !haystack.includes(needle));
  });
}

function adminPlayers() {
  const data = state.admin;
  const users = data.users;

  const rows = users
    .map((user) => {
      const isMe = user.id === state.user.id;
      const search = `${user.display_name} ${user.username}`.toLowerCase();
      return `<tr data-search="${esc(search)}">
        <td>
          <div class="player-cell">
            <span class="avatar ${user.role === "admin" ? "is-admin" : ""}">${esc(initials(user.display_name))}</span>
            <div style="min-width:0">
              <div class="pname">${esc(user.display_name)}${
        isMe ? ` <span class="badge badge-accent">${t("common.you")}</span>` : ""
      }</div>
              <div class="puser">@${esc(user.username)}${
        user.role === "admin" ? " · " + t("board.house") : ""
      }</div>
            </div>
          </div>
        </td>
        <td class="tnum"><b class="gold">${fmtNum(user.points)}</b></td>
        <td class="tnum">${fmtNum(user.bets)}</td>
        <td class="tnum ${user.net > 0 ? "pos" : user.net < 0 ? "neg" : ""}">${fmtSigned(user.net)}</td>
        <td>
          <div class="admin-actions">
            <form data-form="grant" data-user="${user.id}" style="display:flex;gap:6px">
              <input class="input" name="delta" placeholder="${t("admin.grant_ph")}" inputmode="numeric"
                style="width:96px;padding:6px 9px;font-size:12.5px">
              <button class="btn btn-sm btn-ghost" type="submit">${t("admin.grant")}</button>
            </form>
            <button type="button" class="btn btn-sm btn-ghost" data-action="reset-pw" data-user="${user.id}" data-name="${esc(
        user.display_name
      )}">${t("admin.reset_pw")}</button>
            ${
              isMe
                ? ""
                : `<button type="button" class="btn btn-sm btn-ghost" data-action="role" data-user="${user.id}" data-role="${
                    user.role === "admin" ? "guest" : "admin"
                  }">${user.role === "admin" ? t("admin.role_demote") : t("admin.role_promote")}</button>
                   <button type="button" class="btn btn-sm btn-danger" data-action="remove-user" data-user="${user.id}" data-name="${esc(
                    user.display_name
                  )}">${t("admin.remove")}</button>`
            }
          </div>
        </td>
      </tr>`;
    })
    .join("");

  return `<section class="panel">
    <div class="panel-head" style="flex-wrap:wrap">
      <div>
        <h2 class="panel-title">${t("admin.players_title")}</h2>
        <p class="hint" style="margin-top:2px">${t("admin.players_sub")}</p>
      </div>
      <input class="input" type="search" data-role="player-search" value="${esc(state.playerQuery)}"
        placeholder="${t("admin.players.search")}" style="max-width:220px;padding-block:8px">
    </div>
    ${
      users.length
        ? `<div class="table-wrap"><table class="table">
            <thead><tr>
              <th>${t("board.player")}</th>
              <th>${t("board.points")}</th>
              <th>${t("board.bets")}</th>
              <th>${t("board.net")}</th>
              <th></th>
            </tr></thead>
            <tbody>${rows}</tbody>
          </table></div>`
        : `<div class="panel-pad"><p class="hint">${t("board.empty")}</p></div>`
    }
  </section>`;
}

function openResetPasswordModal(userId, name) {
  openModal(
    `${modalHead(t("admin.reset_pw_title"))}
     <div class="modal-body">
       <p class="confirm-text">${t("admin.reset_pw_body", { name: esc(name) })}</p>
       <form class="slip" data-form="reset-pw" data-user="${userId}" style="margin-top:16px" novalidate>
         <div class="field">
           <label for="new-password">${t("admin.new_password")}</label>
           <input class="input" id="new-password" name="password" type="password" minlength="6" maxlength="200"
             placeholder="${t("auth.password_ph")}" required>
         </div>
         <button class="btn btn-primary btn-block" type="submit">${t("common.save")}</button>
       </form>
     </div>`
  );
}
