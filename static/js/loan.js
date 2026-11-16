/* 1xAbbasia — loan panel */

"use strict";

function loanPanel() {
  const loan = state.loan || { debt: 0, loans: 0, repayments: 0 };
  const debt = loan.debt || 0;
  return `<div class="loan-box">
    <div class="loan-row">
      <span>${t("loan.debt")}</span>
      <b class="${debt > 0 ? "neg" : ""}">${fmtNum(debt)} pts</b>
    </div>
    <div class="loan-row">
      <span>${t("loan.borrowed")}</span>
      <span>${fmtNum(loan.loans || 0)} pts</span>
    </div>
    ${loan.direct ? `<div class="loan-row">
      <span>${t("loan.house_added")}</span>
      <span>${fmtNum(loan.direct || 0)} pts</span>
    </div>` : ""}
    <div class="loan-row">
      <span>${t("loan.repaid")}</span>
      <span>${fmtNum(loan.repayments || 0)} pts</span>
    </div>
    <div class="loan-row">
      <span>${t("loan.interest")}</span>
      <span>${Math.round(((loan.interest || 1.1) - 1) * 100)}%</span>
    </div>
    <div class="form-row" style="margin-top:12px">
      <form data-form="loan-take" style="display:flex;gap:6px;flex:1">
        <input class="input" name="amount" type="number" min="1" placeholder="${t("loan.take_ph")}" style="flex:1">
        <button class="btn btn-primary btn-sm" type="submit">${t("loan.take")}</button>
      </form>
      <form data-form="loan-repay" style="display:flex;gap:6px;flex:1">
        <input class="input" name="amount" type="number" min="1" placeholder="${t("loan.repay_ph")}" style="flex:1">
        <button class="btn btn-ghost btn-sm" type="submit">${t("loan.repay")}</button>
      </form>
    </div>
    <p class="hint" style="margin-top:8px">${t("loan.hint")}</p>
  </div>`;
}
