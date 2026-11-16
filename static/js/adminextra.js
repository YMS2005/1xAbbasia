/* 1xAbbasia — admin audit, invites, settings, exports */

"use strict";

function adminAudit() {
  const data = state.adminAudit || {};
  const entries = data.entries || [];
  const actions = data.actions || [];
  const filter = state.adminAuditFilter || "";
  const filtered = filter ? entries.filter((e) => e.action === filter) : entries;

  const rows = filtered
    .map(
      (e) => `<tr>
        <td class="tnum">${e.id}</td>
        <td>${esc(e.actor_name)}<div class="puser">@${esc(e.actor_username)}</div></td>
        <td><span class="badge badge-violet">${esc(e.action)}</span></td>
        <td>${esc(e.target_type)}${e.target_id ? " #" + e.target_id : ""}</td>
        <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(e.detail)}">${esc(e.detail || "—")}</td>
        <td class="feed-time">${formatRelative(e.created_at)}</td>
      </tr>`
    )
    .join("");

  return `<div class="admin-grid" style="grid-template-columns:1fr">
    <section class="panel">
      <div class="panel-head" style="flex-wrap:wrap;gap:10px">
        <div>
          <h2 class="panel-title">${t("admin.audit_title")}</h2>
          <p class="hint" style="margin-top:2px">${t("admin.audit_sub")}</p>
        </div>
        <select class="select" data-role="audit-filter" style="max-width:220px">
          <option value="">${t("admin.audit_all")}</option>
          ${actions.map((a) => `<option value="${esc(a)}" ${filter === a ? "selected" : ""}>${esc(a)}</option>`).join("")}
        </select>
      </div>
      <div class="panel-pad" style="padding:0">
        ${
          filtered.length
            ? `<div class="table-wrap"><table class="table">
                <thead><tr>
                  <th>#</th><th>${t("admin.audit_actor")}</th><th>${t("admin.audit_action")}</th>
                  <th>${t("admin.audit_target")}</th><th>${t("admin.audit_detail")}</th><th>${t("admin.audit_when")}</th>
                </tr></thead>
                <tbody>${rows}</tbody>
              </table></div>`
            : `<div class="panel-pad"><p class="hint">${t("admin.audit_empty")}</p></div>`
        }
      </div>
    </section>
  </div>`;
}

function adminInvites() {
  const data = state.adminInvites || {};
  const invites = data.invites || [];
  const mode = data.registration_mode || "open";

  const rows = invites
    .map((inv) => {
      const status = inv.revoked
        ? `<span class="badge badge-danger">${t("admin.invite_revoked_label")}</span>`
        : inv.expired
        ? `<span class="badge badge-muted">${t("admin.invite_expired")}</span>`
        : `<span class="badge badge-accent">${t("status.open")}</span>`;
      return `<div class="admin-market">
        <div class="am-top">
          <div style="min-width:0">
            <div class="am-title"><code class="mono">${esc(inv.code)}</code> ${status}</div>
            <div class="am-meta">${esc(inv.note || "—")} · ${inv.uses}/${inv.max_uses} ${t("admin.invite_uses")} · ${t("admin.invite_creator")}: ${esc(inv.creator_name || "")}</div>
            ${inv.expires_at ? `<div class="am-meta">${t("admin.invite_expires")}: ${formatDateTime(inv.expires_at)}</div>` : ""}
          </div>
          <div class="admin-actions">
            <button type="button" class="btn btn-sm btn-ghost" data-action="copy-invite" data-code="${esc(inv.code)}">${t("admin.invite_copy")}</button>
            ${
              inv.revoked
                ? ""
                : `<button type="button" class="btn btn-sm btn-danger" data-action="revoke-invite" data-invite="${inv.id}">${t("admin.invite_revoke")}</button>`
            }
          </div>
        </div>
      </div>`;
    })
    .join("");

  return `<div class="admin-grid">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${t("admin.invites_title")}</h2>
          <p class="hint" style="margin-top:2px">${t("admin.invites_sub")} · ${t("admin.registration_mode_label")}: <b>${esc(mode)}</b></p>
        </div>
      </div>
      <div class="panel-pad">
        <form data-form="invite" class="slip" novalidate>
          <div class="field">
            <label>${t("admin.invite_note")}</label>
            <input class="input" name="note" maxlength="60" placeholder="${t("admin.invite_note_ph")}">
          </div>
          <div class="form-row">
            <div class="field">
              <label>${t("admin.invite_max_uses")}</label>
              <input class="input" name="max_uses" type="number" min="1" max="100" value="1">
            </div>
            <div class="field">
              <label>${t("admin.invite_expires")}</label>
              <input class="input" name="expires_at" type="datetime-local">
            </div>
          </div>
          <button class="btn btn-primary" type="submit">${t("admin.invite_create")}</button>
        </form>
      </div>
    </section>
    <section class="panel">
      <div class="panel-head"><h2 class="panel-title">${t("admin.invites_title")}<span class="count">${invites.length}</span></h2></div>
      <div class="panel-pad">
        ${invites.length ? rows : `<p class="hint">${t("admin.invite_none")}</p>`}
      </div>
    </section>
  </div>`;
}

function adminSettings() {
  const s = state.adminSettings || {};
  const settings = s.settings || {};
  const mode = settings.registration_mode || "open";
  return `<div class="admin-grid" style="grid-template-columns:1fr">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${t("admin.settings_title")}</h2>
          <p class="hint" style="margin-top:2px">${t("admin.settings_sub")}</p>
        </div>
      </div>
      <div class="panel-pad">
        <form data-form="settings" class="slip" novalidate>
          <div class="field">
            <label>${t("admin.setting.registration_mode")}</label>
            <select class="select" name="registration_mode">
              <option value="open" ${mode === "open" ? "selected" : ""}>open</option>
              <option value="invite" ${mode === "invite" ? "selected" : ""}>invite</option>
              <option value="closed" ${mode === "closed" ? "selected" : ""}>closed</option>
            </select>
          </div>
          <label class="check">
            <input type="checkbox" name="auto_announce_close" ${settings.auto_announce_close === "1" || settings.auto_announce_close === true ? "checked" : ""}>
            ${t("admin.setting.auto_announce_close")}
          </label>
          <label class="check">
            <input type="checkbox" name="chat_default" ${settings.chat_default === "1" || settings.chat_default === true ? "checked" : ""}>
            ${t("admin.setting.chat_default")}
          </label>
          <div class="field">
            <label>${t("admin.setting.season_days")}</label>
            <input class="input" name="season_days" type="number" min="1" max="90" value="${esc(settings.season_days || 7)}">
          </div>
          <button class="btn btn-primary" type="submit">${t("common.save")}</button>
        </form>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${t("admin.export_title")}</h2>
          <p class="hint" style="margin-top:2px">${t("admin.export_sub")}</p>
        </div>
      </div>
      <div class="panel-pad" style="display:grid;gap:10px">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-ghost btn-sm" data-action="export-csv" data-kind="users">${t("admin.export_users")}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="export-csv" data-kind="bets">${t("admin.export_bets")}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="export-csv" data-kind="ledger">${t("admin.export_ledger")}</button>
        </div>
        <div class="hint">${t("admin.backup_hint")}</div>
        <div>
          <button type="button" class="btn btn-primary btn-sm" data-action="backup-db">${t("admin.backup_btn")}</button>
        </div>
      </div>
    </section>
  </div>`;
}
