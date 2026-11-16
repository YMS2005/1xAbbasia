/* 1xAbbasia — changelog / update page */

"use strict";

const CHANGELOG = [
  { v: "v1", date: "2026-11-10", keys: ["cl.v1.1", "cl.v1.2", "cl.v1.3"] },
  { v: "v2", date: "2026-11-12", keys: ["cl.v2.1", "cl.v2.2", "cl.v2.3"] },
  { v: "v3", date: "2026-11-13", keys: ["cl.v3.1", "cl.v3.2", "cl.v3.3"] },
  { v: "v4", date: "2026-11-14", keys: ["cl.v4.1", "cl.v4.2", "cl.v4.3"] },
  { v: "v5", date: "2026-11-15", keys: ["cl.v5.1", "cl.v5.2", "cl.v5.3"] },
  { v: "v6", date: "2026-11-16", keys: ["cl.v6.1", "cl.v6.2", "cl.v6.3"] },
];

function changelogView() {
  const items = CHANGELOG.map((entry) => `
    <section class="panel" style="margin-bottom:14px">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${esc(entry.v)}</h2>
          <p class="hint" style="margin-top:2px">${formatDateTime(entry.date + "T00:00:00Z")}</p>
        </div>
        <span class="badge badge-accent">${t("cl.badge")}</span>
      </div>
      <div class="panel-pad">
        <ul style="display:grid;gap:6px">
          ${entry.keys.map((k) => `<li style="font-size:13.5px;color:var(--text-soft)">• ${t(k)}</li>`).join("")}
        </ul>
      </div>
    </section>`).join("");
  return `<div class="wrap page">
    <header class="page-head">
      <span class="eyebrow">${t("cl.eyebrow")}</span>
      <h1 class="page-title">${t("cl.title")}</h1>
      <p class="page-sub">${t("cl.sub")}</p>
    </header>
    ${items}
  </div>`;
}
