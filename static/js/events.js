/* ==========================================================================
   1xAbbasia — interactions
   ========================================================================== */

"use strict";

/* --------------------------------------------------------------------------
   Helpers used by handlers
   -------------------------------------------------------------------------- */

function setBusy(button, busy) {
  if (!button) return;
  if (busy) {
    if (!button.dataset.original) button.dataset.original = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner"></span>`;
  } else {
    button.disabled = false;
    if (button.dataset.original) button.innerHTML = button.dataset.original;
  }
}

function findBetForm(el) {
  return el && el.closest ? el.closest('form[data-form="bet"]') : null;
}

function setStake(form, value) {
  if (!form) return;
  const input = form.querySelector('input[name="amount"]');
  if (!input) return;
  input.value = String(value);
  recalcPotential(form);
}

/* --------------------------------------------------------------------------
   Form handlers
   -------------------------------------------------------------------------- */

async function handleAuth(form) {
  const data = new FormData(form);
  const username = String(data.get("username") || "").trim();
  const password = String(data.get("password") || "");
  const displayName = String(data.get("display_name") || "").trim();

  if (!username || !password) {
    showAuthError(t("err.invalid_input"));
    return;
  }

  if (state.authTab === "register") {
    const result = await api("/auth/register", {
      method: "POST",
      body: { username, password, display_name: displayName || username },
    });
    state.user = result.user;
    toast(t("auth.submit_register"), "success");
  } else {
    const result = await api("/auth/login", { method: "POST", body: { username, password } });
    state.user = result.user;
    toast(t("nav.signin"), "success");
  }

  state.snapshot = null;
  state.error = null;
  if (window.location.hash !== "#/home") {
    window.location.hash = "#/home";
  } else {
    state.loading = true;
    renderAll();
    await refreshRoute({ silent: true, force: true });
  }
}

async function handleBet(form) {
  const marketId = Number(form.dataset.market);
  const data = new FormData(form);
  const optionId = Number(data.get("option_id") || 0);
  const amount = Math.floor(Number(data.get("amount") || 0));

  if (!optionId) {
    toast(t("bet.pick_required"), "error");
    return;
  }
  if (!Number.isFinite(amount) || amount < 1) {
    toast(t("bet.stake_required"), "error");
    return;
  }
  if (amount > state.user.points) {
    toast(t("err.insufficient_points"), "error");
    return;
  }

  const result = await api(`/markets/${marketId}/bet`, {
    method: "POST",
    body: { option_id: optionId, amount },
  });

  state.user.points = result.balance;
  closeModal();
  toast(t("bet.placed"), "success");
  await syncMe();
  await refreshRoute({ silent: true, force: true });
}

async function handleCreateMarket(form) {
  const data = syncMarketForm(form);
  const title = data.title.trim();
  const options = data.options.map((value) => value.trim()).filter(Boolean);
  const unique = new Set(options.map((value) => value.toLowerCase()));

  if (title.length < 3) {
    toast(t("admin.form.need_title"), "error");
    return;
  }
  if (unique.size < 2) {
    toast(t("admin.form.min_options"), "error");
    return;
  }

  const closes = new Date(data.closes_at);
  if (!data.closes_at || Number.isNaN(closes.getTime()) || closes.getTime() < Date.now() + 20000) {
    toast(t("admin.form.need_date"), "error");
    return;
  }

  await api("/admin/markets", {
    method: "POST",
    body: {
      title,
      description: data.description,
      category: data.category,
      closes_at: closes.toISOString(),
      options,
      announce: data.announce,
      urgent: data.urgent,
    },
  });

  state.mktForm = defaultMarketForm();
  toast(t("admin.form.created"), "success");
  await refreshRoute({ silent: true, force: true });
}

async function handleCreateAnnouncement(form) {
  const data = syncAnnouncementForm(form);
  if (data.title.trim().length < 3) {
    toast(t("err.title_short"), "error");
    return;
  }

  await api("/admin/announcements", {
    method: "POST",
    body: {
      title: data.title.trim(),
      body: data.body,
      urgent: data.urgent,
      pinned: data.pinned,
      market_id: data.market_id ? Number(data.market_id) : null,
    },
  });

  state.annForm = { title: "", body: "", urgent: false, pinned: false, market_id: "" };
  toast(t("admin.announce.posted"), "success");
  await refreshRoute({ silent: true, force: true });
}

async function handleGrant(form) {
  const userId = Number(form.dataset.user);
  const delta = Math.trunc(Number(form.elements.delta.value));

  if (!Number.isFinite(delta) || delta === 0) {
    toast(t("err.invalid_input"), "error");
    return;
  }

  const result = await api(`/admin/users/${userId}/points`, { method: "POST", body: { delta } });
  const target = state.admin && state.admin.users.find((user) => user.id === userId);
  if (target) target.points = result.balance;
  if (state.user.id === userId) state.user.points = result.balance;

  toast(
    t("admin.grant_ok", { name: target ? target.display_name : "—", n: fmtNum(result.balance) }),
    "success"
  );
  await refreshRoute({ silent: true, force: true });
}

async function handleResetPassword(form) {
  const userId = Number(form.dataset.user);
  const password = String(new FormData(form).get("password") || "");
  if (password.length < 6) {
    toast(t("err.password_short"), "error");
    return;
  }
  const target = state.admin && state.admin.users.find((user) => user.id === userId);
  await api(`/admin/users/${userId}/password`, { method: "POST", body: { password } });
  closeModal();
  toast(t("admin.reset_pw_done", { name: target ? target.display_name : "—" }), "success");
}

/* --------------------------------------------------------------------------
   Click actions
   -------------------------------------------------------------------------- */

async function handleSettle(marketId) {
  const select = document.querySelector(`select[data-role="winner"][data-market="${marketId}"]`);
  const optionId = select ? Number(select.value) : 0;
  const market = findMarket(marketId);

  if (!optionId) {
    toast(t("admin.pick_winner"), "error");
    return;
  }

  openConfirm({
    title: t("admin.settle_confirm_title"),
    body: t("admin.settle_confirm_body", { pot: fmtNum(market ? market.total_pool : 0) }),
    okText: t("confirm.settle"),
    onConfirm: async () => {
      const result = await api(`/admin/markets/${marketId}/settle`, {
        method: "POST",
        body: { option_id: optionId },
      });
      const summary = result.summary || {};
      if (summary.refunded) {
        toast(t("admin.settled_refund", { n: fmtNum(summary.paid_out || 0) }), "success");
      } else {
        toast(t("admin.settled_ok", { n: fmtNum(summary.paid_out || 0) }), "success");
      }
      await syncMe();
      await refreshRoute({ silent: true, force: true });
    },
  });
}

function handleLock(marketId) {
  const market = findMarket(marketId);
  openConfirm({
    title: t("admin.lock_confirm_title"),
    body: t("admin.lock_confirm_body"),
    okText: t("confirm.lock"),
    onConfirm: async () => {
      await api(`/admin/markets/${marketId}/lock`, { method: "POST" });
      toast(t("admin.locked_ok"), "success");
      await refreshRoute({ silent: true, force: true });
    },
  });
  if (market) state.modalMarket = market;
}

function handleVoid(marketId) {
  openConfirm({
    title: t("admin.void_confirm_title"),
    body: t("admin.void_confirm_body"),
    okText: t("admin.void"),
    danger: true,
    onConfirm: async () => {
      const result = await api(`/admin/markets/${marketId}/void`, { method: "POST" });
      toast(t("admin.void_ok", { n: fmtNum(result.refunded || 0) }), "success");
      await syncMe();
      await refreshRoute({ silent: true, force: true });
    },
  });
}

function handleDeleteMarket(marketId) {
  openConfirm({
    title: t("admin.delete_confirm_title"),
    body: t("admin.delete_confirm_body"),
    okText: t("confirm.delete"),
    danger: true,
    onConfirm: async () => {
      await api(`/admin/markets/${marketId}`, { method: "DELETE" });
      toast(t("admin.deleted_ok"), "success");
      await refreshRoute({ silent: true, force: true });
    },
  });
}

function handleDeleteAnnouncement(id) {
  openConfirm({
    title: t("admin.announce.delete_title"),
    body: t("admin.announce.delete_body"),
    okText: t("confirm.delete"),
    danger: true,
    onConfirm: async () => {
      await api(`/admin/announcements/${id}`, { method: "DELETE" });
      toast(t("admin.announce.deleted"), "success");
      await refreshRoute({ silent: true, force: true });
    },
  });
}

async function handleTogglePin(id, pinned) {
  await api(`/admin/announcements/${id}`, { method: "PATCH", body: { pinned: !pinned } });
  await refreshRoute({ silent: true, force: true });
}

async function handleRole(userId, role) {
  await api(`/admin/users/${userId}/role`, { method: "POST", body: { role } });
  toast(t("admin.role_ok"), "success");
  await refreshRoute({ silent: true, force: true });
}

function handleRemoveUser(userId, name) {
  openConfirm({
    title: t("admin.remove_confirm_title"),
    body: t("admin.remove_confirm_body", { name: esc(name) }),
    okText: t("admin.remove"),
    danger: true,
    onConfirm: async () => {
      await api(`/admin/users/${userId}/remove`, { method: "POST" });
      toast(t("admin.remove_ok", { name }), "success");
      await refreshRoute({ silent: true, force: true });
    },
  });
}

async function handleDuplicateMarket(marketId) {
  const result = await api(`/admin/markets/${marketId}/duplicate`, { method: "POST" });
  toast(t("admin.duplicated"), "success");
  await refreshRoute({ silent: true, force: true });
  if (result.market_id) window.location.hash = "#/market/" + result.market_id;
}

function openEditMarketModal(marketId) {
  const market = findMarket(marketId);
  if (!market) return;
  const closes = market.closes_at ? toLocalInput(new Date(market.closes_at)) : "";
  openModal(
    `${modalHead(t("admin.edit_title"), t("admin.edit_sub"))}
     <div class="modal-body">
       <form data-form="market-edit" data-market="${market.id}" class="slip" novalidate>
         <div class="field">
           <label>${t("admin.form.title")}</label>
           <input class="input" name="title" maxlength="140" value="${esc(market.title)}" required>
         </div>
         <div class="field">
           <label>${t("admin.form.desc")}</label>
           <textarea class="textarea" name="description" maxlength="1000">${esc(market.description || "")}</textarea>
         </div>
         <div class="form-row">
           <div class="field">
             <label>${t("admin.form.category")}</label>
             <select class="select" name="category">
               <option value="gaming" ${market.category === "gaming" ? "selected" : ""}>${t("cat.gaming")}</option>
               <option value="football" ${market.category === "football" ? "selected" : ""}>${t("cat.football")}</option>
               <option value="other" ${market.category === "other" ? "selected" : ""}>${t("cat.other")}</option>
             </select>
           </div>
           <div class="field">
             <label>${t("admin.form.closes")}</label>
             <input class="input" name="closes_at" type="datetime-local" value="${esc(closes)}">
           </div>
         </div>
         <label class="check"><input type="checkbox" name="chat_enabled" ${market.chat_enabled ? "checked" : ""}> ${t("admin.chat_enabled")}</label>
         <button class="btn btn-primary btn-block" type="submit">${t("common.save")}</button>
       </form>
     </div>`,
    "wide"
  );
}

async function handleEditMarket(form) {
  const marketId = Number(form.dataset.market);
  const data = new FormData(form);
  const title = String(data.get("title") || "").trim();
  const description = String(data.get("description") || "");
  const category = String(data.get("category") || "");
  const closesRaw = String(data.get("closes_at") || "");
  const closes = closesRaw ? new Date(closesRaw) : null;
  const body = { title, description, category, chat_enabled: form.elements.chat_enabled.checked };
  if (closes && !Number.isNaN(closes.getTime())) body.closes_at = closes.toISOString();
  await api(`/admin/markets/${marketId}`, { method: "PATCH", body });
  closeModal();
  toast(t("admin.saved"), "success");
  await refreshRoute({ silent: true, force: true });
}

async function handleDeleteMessage(id) {
  await api(`/admin/messages/${id}`, { method: "DELETE" });
  toast(t("chat.deleted"), "success");
  await refreshRoute({ silent: true, force: true });
}

async function handleRevokeInvite(id) {
  await api(`/admin/invites/${id}/revoke`, { method: "POST" });
  toast(t("admin.invite_revoked"), "success");
  await refreshRoute({ silent: true, force: true });
}

async function handleCreateInvite(form) {
  const data = new FormData(form);
  const note = String(data.get("note") || "").trim();
  const maxUses = Math.max(1, Math.min(100, Number(data.get("max_uses") || 1)));
  const expiresRaw = String(data.get("expires_at") || "");
  const body = { note, max_uses: maxUses };
  if (expiresRaw) {
    const d = new Date(expiresRaw);
    if (!Number.isNaN(d.getTime())) body.expires_at = d.toISOString();
  }
  await api("/admin/invites", { method: "POST", body });
  toast(t("admin.invite_created"), "success");
  form.reset();
  await refreshRoute({ silent: true, force: true });
}

async function handleSettings(form) {
  const data = new FormData(form);
  const body = {
    registration_mode: String(data.get("registration_mode") || "open"),
    auto_announce_close: form.elements.auto_announce_close.checked,
    chat_default: form.elements.chat_default.checked,
    season_days: Number(data.get("season_days") || 7),
  };
  await api("/admin/settings", { method: "POST", body });
  toast(t("admin.settings_saved"), "success");
  await refreshRoute({ silent: true, force: true });
}

async function handleChat(form) {
  const marketId = Number(form.dataset.market);
  const body = String(new FormData(form).get("body") || "").trim();
  if (!body) {
    toast(t("err.message_empty"), "error");
    return;
  }
  const result = await api(`/markets/${marketId}/messages`, { method: "POST", body: { body } });
  form.reset();
  const counter = $("#chat-count");
  if (counter) counter.textContent = "0 / 300";
  if (state.market && state.market.id === marketId) {
    state.market.messages = [...(state.market.messages || []), result.message];
    const stream = $("#chat-stream");
    if (stream) stream.innerHTML = chatStreamHtml(state.market.messages);
  }
  if (result.earned && result.earned.length) {
    result.earned.forEach((code) => toast(t("toast.achievement", { name: t("ach." + code + ".name") }), "success"));
  }
  await syncMe();
}

async function handleCasinoTab(tab) {
  state.casinoTab = tab;
  renderAll();
}

async function bjStart() {
  const bet = Math.floor(Number($("#bj-bet").value || 0));
  const result = await api("/casino/blackjack/start", { method: "POST", body: { bet } });
  state.casinoBJ = result.state;
  await syncMe();
  renderAll();
}

async function bjAction(action) {
  const result = await api("/casino/blackjack/action", { method: "POST", body: { action } });
  state.casinoBJ = result.state;
  await syncMe();
  renderAll();
  if (result.state && result.state.status === "finished") {
    const r = result.state.result;
    if (r === "blackjack") toast(t("casino.bj.toast.blackjack"), "success");
    else if (r === "win") toast(t("casino.bj.toast.win"), "success");
    else if (r === "push") toast(t("casino.bj.toast.push"), "info");
    else toast(t("casino.bj.toast.lose"), "error");
  }
}

const SLOT_SYMBOLS = ["🍒", "🍋", "🍊", "🍇", "🔔", "⭐", "7", "💎"];

async function slotSpin() {
  const bet = Math.floor(Number($("#slot-bet").value || 0));
  state.casinoSlotsSpinning = true;
  state.casinoSlotsBet = bet;
  renderAll();
  const interval = setInterval(() => {
    state.casinoSlots = [
      SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)],
      SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)],
      SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)],
    ];
    const machine = document.querySelector(".slot-machine");
    if (machine) machine.innerHTML = state.casinoSlots.map((r) => `<div class="slot-reel spinning">${r}</div>`).join("");
  }, 90);
  let result;
  try {
    const [res] = await Promise.all([
      api("/casino/slots/spin", { method: "POST", body: { bet } }),
      new Promise((resolve) => setTimeout(resolve, 1000)),
    ]);
    result = res;
  } finally {
    clearInterval(interval);
  }
  state.casinoSlots = result.reels;
  state.casinoSlotsMult = result.multiplier;
  state.casinoSlotsPayout = result.payout;
  state.casinoSlotsBet = bet;
  state.casinoSlotsSpinning = false;
  await syncMe();
  renderAll();
  if (result.payout > 0) toast(t("casino.slots.toast.win", { n: fmtNum(result.payout) }), "success");
  else toast(t("casino.slots.toast.lose"), "error");
}

async function rouletteSpin() {
  const bets = state.rouletteBets || [];
  if (!bets.length) {
    toast(t("casino.roulette.nobets"), "error");
    return;
  }
  state.rouletteSpinning = true;
  const result = await api("/casino/roulette/spin", { method: "POST", body: { bets } });
  await syncMe();
  const idx = ROULETTE_WHEEL.indexOf(result.number);
  const step = 360 / ROULETTE_WHEEL.length;
  const target = 360 * 5 - idx * step;
  // keep bets visible during spin; show result after wheel stops
  state.rouletteRotation = 0;
  renderAll();
  const wheel = document.querySelector(".roulette-wheel");
  if (wheel) {
    wheel.style.transition = "none";
    wheel.style.transform = "rotate(0deg)";
    void wheel.offsetWidth;
    const anim = wheel.animate(
      [{ transform: "rotate(0deg)" }, { transform: `rotate(${target}deg)` }],
      { duration: 2500, easing: "cubic-bezier(0.17,0.67,0.12,0.99)", fill: "forwards" }
    );
    anim.onfinish = () => {
      wheel.style.transform = `rotate(${target}deg)`;
      anim.cancel();
    };
  }
  state.rouletteRotation = target;
  setTimeout(() => {
    state.casinoRoulette = { number: result.number, color: result.color, winnings: result.winnings };
    state.rouletteBets = [];
    state.rouletteSpinning = false;
    renderAll();
    if (result.winnings > 0) toast(t("casino.roulette.toast.win", { n: fmtNum(result.winnings) }), "success");
    else toast(t("casino.roulette.toast.lose"), "error");
  }, 2700);
}

async function handleLoanTake(form) {
  const amount = Math.floor(Number(new FormData(form).get("amount") || 0));
  const result = await api("/loan/take", { method: "POST", body: { amount } });
  toast(t("loan.taken", { n: fmtNum(result.amount) }), "success");
  form.reset();
  await refreshRoute({ silent: true, force: true });
}

async function handleLoanRepay(form) {
  const amount = Math.floor(Number(new FormData(form).get("amount") || 0));
  const result = await api("/loan/repay", { method: "POST", body: { amount } });
  toast(t("loan.repaid_ok", { n: fmtNum(result.amount) }), "success");
  form.reset();
  await refreshRoute({ silent: true, force: true });
}

async function handleCancelMarket(marketId) {
  const market = findMarket(marketId);
  openConfirm({
    title: t("admin.cancel_title"),
    body: t("admin.cancel_body"),
    okText: t("confirm.delete"),
    danger: true,
    onConfirm: async () => {
      if (market && market.bet_count === 0) {
        await api(`/admin/markets/${marketId}`, { method: "DELETE" });
        toast(t("admin.deleted_ok"), "success");
      } else {
        const result = await api(`/admin/markets/${marketId}/void`, { method: "POST" });
        toast(t("admin.void_ok", { n: fmtNum(result.refunded || 0) }), "success");
      }
      await refreshRoute({ silent: true, force: true });
    },
  });
}

async function handleAdminLoanWaive(form) {
  const userId = Number(form.dataset.user);
  const amount = Math.floor(Number(new FormData(form).get("amount") || 0));
  await api(`/admin/loans/${userId}/waive`, { method: "POST", body: { amount } });
  toast(t("loan.waived_ok"), "success");
  form.reset();
  await refreshRoute({ silent: true, force: true });
}

async function handleAdminLoanAdd(form) {
  const userId = Number(form.dataset.user);
  const amount = Math.floor(Number(new FormData(form).get("amount") || 0));
  await api(`/admin/loans/${userId}/add`, { method: "POST", body: { amount } });
  toast(t("loan.added_ok"), "success");
  form.reset();
  await refreshRoute({ silent: true, force: true });
}

async function handleClaimDaily() {
  const result = await api("/wallet/daily", { method: "POST" });
  state.user.points = result.balance;
  state.daily = result.daily || null;
  toast(t("wallet.claimed", { n: fmtNum((result.daily && result.daily.amount) || state.config.daily_bonus) }), "success");
  await syncMe();
  await refreshRoute({ silent: true, force: true });
}

async function handleLogout() {
  try {
    await api("/auth/logout", { method: "POST" });
  } catch (_err) {
    /* ignore */
  }
  state.user = null;
  state.snapshot = null;
  state.error = null;
  state.market = null;
  state.admin = null;
  closeModal();
  if (window.location.hash !== "#/login") {
    window.location.hash = "#/login";
  } else {
    renderAll();
  }
}

function onClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  if (!target.closest(".user-menu")) {
    $$(".user-menu[open]").forEach((menu) => menu.removeAttribute("open"));
  }
  if (target.closest(".menu-item")) {
    $$(".user-menu[open]").forEach((menu) => menu.removeAttribute("open"));
  }

  const actionEl = target.closest("[data-action]");
  if (!actionEl) return;

  const action = actionEl.dataset.action;
  const marketId = Number(actionEl.dataset.market || 0);
  const userId = Number(actionEl.dataset.user || 0);

  const run = async () => {
    switch (action) {
      case "lang": {
        setLang(actionEl.dataset.lang);
        state.snapshot = null;
        renderAll();
        break;
      }
      case "go-login":
        go("#/login");
        break;
      case "logout":
        await handleLogout();
        break;
      case "auth-tab":
        state.authTab = actionEl.dataset.tab === "register" ? "register" : "login";
        renderApp();
        break;
      case "filter":
        state.filter = actionEl.dataset.filter || "all";
        renderApp();
        break;
      case "open-bet":
        openBetModal(marketId);
        break;
      case "stake-quick":
        setStake(findBetForm(actionEl), Number(actionEl.dataset.amount || 0));
        break;
      case "stake-max":
        setStake(findBetForm(actionEl), Math.max(1, state.user.points));
        break;
      case "close-modal":
        closeModal();
        break;
      case "modal-confirm": {
        const handler = state.confirmHandler;
        if (!handler) break;
        actionEl.disabled = true;
        actionEl.innerHTML = `<span class="spinner"></span>`;
        try {
          await handler();
          closeModal();
        } catch (error) {
          toastError(error);
          actionEl.disabled = false;
          actionEl.innerHTML = t("confirm.ok");
        }
        break;
      }
      case "claim-daily":
        actionEl.disabled = true;
        try {
          await handleClaimDaily();
        } finally {
          actionEl.disabled = false;
        }
        break;
      case "show-announcements":
        openAnnouncementsModal();
        break;
      case "admin-tab":
        state.adminTab = actionEl.dataset.tab || "overview";
        renderAll();
        break;
      case "add-option": {
        const form = $('form[data-form="market"]');
        if (!form) break;
        const data = syncMarketForm(form);
        if (data.options.length >= 12) break;
        data.options.push("");
        state.mktForm = data;
        renderDynOptions();
        break;
      }
      case "remove-option": {
        const form = $('form[data-form="market"]');
        if (!form) break;
        const data = syncMarketForm(form);
        const index = Number(actionEl.dataset.index);
        if (data.options.length <= 2 || Number.isNaN(index)) break;
        data.options.splice(index, 1);
        state.mktForm = data;
        renderDynOptions();
        break;
      }
      case "settle":
        await handleSettle(marketId);
        break;
      case "lock":
        handleLock(marketId);
        break;
      case "cancel-market":
        await handleCancelMarket(marketId);
        break;
      case "delete-market":
        handleDeleteMarket(marketId);
        break;
      case "delete-announcement":
        handleDeleteAnnouncement(Number(actionEl.dataset.announcement || 0));
        break;
      case "toggle-pin":
        await handleTogglePin(
          Number(actionEl.dataset.announcement || 0),
          actionEl.dataset.pinned === "1"
        );
        break;
      case "reset-pw":
        openResetPasswordModal(userId, actionEl.dataset.name || "");
        break;
      case "role":
        await handleRole(userId, actionEl.dataset.role);
        break;
      case "remove-user":
        handleRemoveUser(userId, actionEl.dataset.name || "");
        break;
      case "retry":
        state.error = null;
        await refreshRoute({ force: true });
        break;
      case "rl-add": {
        const chip = Math.max(1, Math.floor(Number($("#rl-chip").value || state.rouletteChip || 10)));
        state.rouletteChip = chip;
        const type = actionEl.dataset.type;
        const value = actionEl.dataset.value;
        const bet = { type, amount: chip };
        if (value !== undefined && value !== null && value !== "") bet.value = Number(value);
        state.rouletteBets = [...(state.rouletteBets || []), bet];
        renderAll();
        toast(t("casino.roulette.betplaced"), "info");
        break;
      }
      case "rl-remove": {
        const idx = Number(actionEl.dataset.index);
        state.rouletteBets = (state.rouletteBets || []).filter((_, i) => i !== idx);
        renderAll();
        break;
      }
      case "rl-clear": {
        state.rouletteBets = [];
        renderAll();
        break;
      }
      case "casino-tab":
        handleCasinoTab(actionEl.dataset.tab || "blackjack");
        break;
      case "bj-start":
        await bjStart();
        break;
      case "bj-hit":
        await bjAction("hit");
        break;
      case "bj-stand":
        await bjAction("stand");
        break;
      case "bj-double":
        await bjAction("double");
        break;
      case "bj-new":
        state.casinoBJ = null;
        renderAll();
        break;
      case "slot-spin":
        await slotSpin();
        break;
      case "roulette-spin":
        await rouletteSpin();
        break;
      case "create-bet": {
        state.mktForm = defaultMarketForm();
        openModal(
          `${modalHead(t("admin.create_title"), t("admin.create_sub"))}<div class="modal-body">${marketFormView()}</div>`,
          "wide"
        );
        applyFootballRule();
        break;
      }
      case "share-market": {
        const url = `${window.location.origin}/m/${marketId}`;
        if (navigator.share) {
          try { await navigator.share({ title: document.title, url }); break; } catch (_e) { /* fall through */ }
        }
        try {
          await navigator.clipboard.writeText(url);
          toast(t("market.share_copied"), "success");
        } catch (_e) {
          window.prompt(t("market.share"), url);
        }
        break;
      }
      case "edit-market":
        openEditMarketModal(marketId);
        break;
      case "duplicate-market":
        await handleDuplicateMarket(marketId);
        break;
      case "delete-message":
        await handleDeleteMessage(Number(actionEl.dataset.message || 0));
        break;
      case "quick-chat": {
        const input = $("#chat-input");
        if (input) {
          input.value = actionEl.dataset.line || "";
          input.focus();
        }
        break;
      }
      case "revoke-invite":
        await handleRevokeInvite(Number(actionEl.dataset.invite || 0));
        break;
      case "copy-invite": {
        try {
          await navigator.clipboard.writeText(actionEl.dataset.code || "");
          toast(t("admin.invite_copied"), "success");
        } catch (_e) {}
        break;
      }
      case "export-csv":
        window.open(`/api/admin/export/${actionEl.dataset.kind}.csv`, "_blank");
        break;
      case "backup-db":
        window.open("/api/admin/backup", "_blank");
        break;
      default:
        break;
    }
  };

  run().catch((error) => toastError(error));
}

/* --------------------------------------------------------------------------
   Submit
   -------------------------------------------------------------------------- */

function onSubmit(event) {
  const form = event.target instanceof Element ? event.target.closest("form[data-form]") : null;
  if (!form) return;
  event.preventDefault();

  const kind = form.dataset.form;
  const submit = form.querySelector('button[type="submit"]');

  const run = async () => {
    setBusy(submit, true);
    try {
      if (kind === "auth") await handleAuth(form);
      else if (kind === "bet") await handleBet(form);
      else if (kind === "market") await handleCreateMarket(form);
      else if (kind === "announcement") await handleCreateAnnouncement(form);
      else if (kind === "grant") await handleGrant(form);
      else if (kind === "reset-pw") await handleResetPassword(form);
      else if (kind === "market-edit") await handleEditMarket(form);
      else if (kind === "chat") await handleChat(form);
      else if (kind === "invite") await handleCreateInvite(form);
      else if (kind === "settings") await handleSettings(form);
      else if (kind === "loan-take") await handleLoanTake(form);
      else if (kind === "loan-repay") await handleLoanRepay(form);
      else if (kind === "loan-waive") await handleAdminLoanWaive(form);
      else if (kind === "loan-add") await handleAdminLoanAdd(form);
    } catch (error) {
      if (kind === "auth") showAuthError(errorText(error));
      else toastError(error);
    } finally {
      setBusy(submit, false);
    }
  };

  run();
}

/* --------------------------------------------------------------------------
   Input / change
   -------------------------------------------------------------------------- */

function onInput(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const betForm = target.closest('form[data-form="bet"]');
  if (betForm) {
    recalcPotential(betForm);
    return;
  }

  const marketForm = target.closest('form[data-form="market"]');
  if (marketForm) {
    syncMarketForm(marketForm);
    return;
  }

  const announcementForm = target.closest('form[data-form="announcement"]');
  if (announcementForm) {
    syncAnnouncementForm(announcementForm);
    return;
  }

  if (target.matches('[data-role="player-search"]')) {
    filterPlayers(target.value);
  }
  if (target.matches("#chat-input")) {
    const counter = $("#chat-count");
    if (counter) counter.textContent = `${target.value.length} / 300`;
  }
  if (target.matches('[data-role="audit-filter"]')) {
    state.adminAuditFilter = target.value || "";
    renderAll();
  }
  if (target.matches("#rl-type")) {
    const wrap = $("#rl-value-wrap");
    if (wrap) wrap.style.display = /number|dozen|column/.test(target.value) ? "" : "none";
  }
}

function onChange(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const betForm = target.closest('form[data-form="bet"]');
  if (betForm) {
    recalcPotential(betForm);
    return;
  }

  const marketForm = target.closest('form[data-form="market"]');
  if (marketForm) {
    syncMarketForm(marketForm);
    if (target.name === "category") applyFootballRule();
    if (target.name === "football_preset" && target.value) {
      const presets = {
        result: { title: "Who wins the match?", options: ["Home win", "Draw", "Away win"] },
        goals: { title: "Total goals Over/Under 2.5?", options: ["Over 2.5", "Under 2.5"] },
        btts: { title: "Both teams to score?", options: ["Yes", "No"] },
        cards: { title: "Total cards Over/Under 4.5?", options: ["Over 4.5", "Under 4.5"] },
        corners: { title: "Total corners Over/Under 9.5?", options: ["Over 9.5", "Under 9.5"] },
        exact: { title: "Exact final score?", options: ["1-0", "2-0", "2-1", "1-1", "0-0"] },
      };
      const p = presets[target.value];
      if (p) {
        if (marketForm.elements.category) marketForm.elements.category.value = "football";
        if (marketForm.elements.title) marketForm.elements.title.value = p.title;
        state.mktForm.category = "football";
        state.mktForm.title = p.title;
        state.mktForm.options = p.options.slice();
        applyFootballRule();
        renderDynOptions();
      }
    }
  }
}

/* --------------------------------------------------------------------------
   Wiring
   -------------------------------------------------------------------------- */

function bindEvents() {
  document.addEventListener("click", onClick);
  document.addEventListener("submit", onSubmit);
  document.addEventListener("input", onInput);
  document.addEventListener("change", onChange);
  window.addEventListener("hashchange", onRoute);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (document.querySelector(".modal-backdrop")) closeModal();
      $$(".user-menu[open]").forEach((menu) => menu.removeAttribute("open"));
    }
  });

  const modalRoot = $("#modal-root");
  if (modalRoot) {
    modalRoot.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.classList.contains("modal-backdrop")) {
        closeModal();
      }
    });
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) poll();
  });
}

boot();
