/* 1xAbbasia — admin loan management */

"use strict";

function adminLoans() {
  const data = state.adminLoans || { loans: [] };
  const loans = data.loans || [];
  const rows = loans.map((l) => `
    <div class="admin-market">
      <div class="am-top">
        <div style="min-width:0">
          <div class="am-title">${esc(l.display_name)} <span class="muted">@${esc(l.username)}</span></div>
          <div class="am-meta">${t("loan.debt")}: ${fmtNum(l.debt)} pts · ${t("admin.player_points")}: ${fmtNum(l.points)} · ${t("loan.borrowed")}: ${fmtNum(l.loans)} · ${l.direct ? `${t("loan.house_added")}: ${fmtNum(l.direct)} · ` : ""}${t("loan.repaid")}: ${fmtNum(l.repayments)} · ${t("loan.waived")}: ${fmtNum(l.waived)}</div>
        </div>
        <div class="admin-actions">
          ${l.debt > 0 ? `<form data-form="loan-waive" data-user="${l.id}" style="display:flex;gap:6px">
            <input class="input" name="amount" type="number" min="1" placeholder="${t("loan.waive_ph")}" style="width:90px;padding:6px 9px;font-size:12.5px">
            <button class="btn btn-sm btn-ghost" type="submit">${t("loan.waive")}</button>
          </form>` : ""}
          <form data-form="loan-add" data-user="${l.id}" style="display:flex;gap:6px">
            <input class="input" name="amount" type="number" min="1" placeholder="${t("loan.add_ph")}" style="width:110px;padding:6px 9px;font-size:12.5px">
            <button class="btn btn-sm btn-primary" type="submit">${t("loan.add")}</button>
          </form>
        </div>
      </div>
    </div>`).join("");
  return `<div class="admin-grid" style="grid-template-columns:1fr">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${t("admin.loans_title")}<span class="count">${loans.length}</span></h2>
          <p class="hint" style="margin-top:2px">${t("admin.loans_sub")}</p>
        </div>
      </div>
      <div class="panel-pad">
        ${loans.length ? rows : `<p class="hint">${t("admin.loans_none")}</p>`}
      </div>
    </section>
  </div>`;
}
