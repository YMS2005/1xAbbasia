/* 1xAbbasia — player profiles & hall of fame views */

"use strict";

const ACHIEVEMENTS = [
  { code: "first_bet", icon: "🎟" },
  { code: "first_win", icon: "🏆" },
  { code: "win_streak_3", icon: "🔥" },
  { code: "win_streak_5", icon: "⚡" },
  { code: "big_win", icon: "💰" },
  { code: "underdog", icon: "🐺" },
  { code: "ten_bets", icon: "🎯" },
  { code: "high_roller", icon: "🎰" },
  { code: "points_5k", icon: "💎" },
  { code: "daily_7", icon: "📅" },
  { code: "chatterbox", icon: "🗣" },
  { code: "comeback", icon: "🚀" },
];

function playerView() {
  const profile = state.profile;
  if (!profile) return loadingView();
  const u = profile.user;
  const s = profile.stats;
  const isMe = u.id === state.user.id;
  const earnedMap = new Map((profile.achievements || []).map((a) => [a.code, a.earned_at]));

  const statCards = [
    ["profile.points", fmtNum(u.points), "profile.points_sub"],
    ["profile.rank", "#" + s.rank, "profile.rank_sub"],
    ["profile.wins", fmtNum(s.wins), "profile.wins_sub"],
    ["profile.win_rate", Math.round((s.win_rate || 0) * 100) + "%", "profile.win_rate_sub"],
    ["profile.net", fmtSigned(s.net), "profile.net_sub"],
    ["profile.streak", fmtNum(s.streak), "profile.streak_sub"],
    ["profile.best_streak", fmtNum(s.best_streak), "profile.best_streak_sub"],
    ["profile.biggest_win", fmtNum(s.biggest_win), "profile.biggest_win_sub"],
    ["profile.best_mult", s.best_multiplier ? s.best_multiplier + "×" : "—", "profile.best_mult_sub"],
    ["profile.staked", fmtNum(s.staked), "profile.staked_sub"],
  ]
    .map(([label, value, sub]) => statCard(label, value, t(sub)))
    .join("");

  const achHtml = ACHIEVEMENTS.map((ach) => {
    const earnedAt = earnedMap.get(ach.code);
    const earned = !!earnedAt;
    return `<div class="ach ${earned ? "is-earned" : "is-locked"}">
      <div class="ach-ico">${ach.icon}</div>
      <div class="ach-body">
        <b>${t("ach." + ach.code + ".name")}</b>
        <span>${t("ach." + ach.code + ".desc")}</span>
        <small>${earned ? formatDateTime(earnedAt) : t("profile.locked")}</small>
      </div>
    </div>`;
  }).join("");

  const rivalsHtml = (profile.rivals || []).length
    ? (profile.rivals || [])
        .map(
          (r) => `<a class="rival-card" href="#/player/${r.id}">
            <span class="avatar ${r.role === "admin" ? "is-admin" : ""}">${esc(initials(r.display_name))}</span>
            <div class="rival-info">
              <b>${esc(r.display_name)}</b>
              <span>@${esc(r.username)}</span>
            </div>
            <div class="rival-record">${r.wins}W – ${r.losses}L</div>
            <div class="rival-net ${r.net > 0 ? "pos" : r.net < 0 ? "neg" : ""}">${fmtSigned(r.net)}</div>
          </a>`
        )
        .join("")
    : `<p class="hint">${t("profile.no_rivals")}</p>`;

  const recentHtml = (profile.recent || []).length
    ? (profile.recent || [])
        .map(
          (b) => `<div class="tx">
            <div class="tx-ico ${b.won ? "up" : "down"}">${b.won ? "🏆" : "✕"}</div>
            <div class="tx-body">
              <b><a href="#/market/${b.market_id}">${esc(b.market_title)}</a></b>
              <span>${esc(b.option_label)} · ${fmtNum(b.amount)} pts · ${formatRelative(b.settled_at)}</span>
            </div>
            <div class="tx-amt ${b.won ? "pos" : "neg"}">${
              b.won ? "+" + fmtNum(b.payout - b.amount) : "−" + fmtNum(b.amount - (b.payout || 0))
            } pts</div>
          </div>`
        )
        .join("")
    : `<p class="hint">${t("profile.no_recent")}</p>`;

  return `<div class="wrap page">
    <div style="margin-bottom:10px"><a class="link-btn" href="#/leaderboard">${t("common.back")}</a></div>
    <section class="profile-hero">
      <div class="profile-avatar ${u.role === "admin" ? "is-admin" : ""}">${esc(initials(u.display_name))}</div>
      <div class="profile-head">
        <span class="eyebrow">${t("profile.eyebrow")}</span>
        <h1 class="page-title">${esc(u.display_name)}${isMe ? ` <span class="badge badge-accent">${t("board.you")}</span>` : ""}</h1>
        <p class="page-sub">@${esc(u.username)}${u.role === "admin" ? " · " + t("board.house") : ""}</p>
        <div class="profile-meta">
          <span>${t("profile.member_since")} ${formatDateTime(u.created_at)}</span>
          ${isMe ? `<a class="link-btn" href="#/wallet">${t("nav.wallet")}</a>` : ""}
        </div>
      </div>
    </section>

    <div class="stat-grid" style="margin:22px 0">${statCards}</div>

    <div class="admin-grid" style="margin-top:18px">
      <section class="panel">
        <div class="panel-head">
          <h2 class="panel-title">${t("profile.achievements")}<span class="count">${profile.achievements.length}</span></h2>
          <span class="muted" style="font-size:12px">${t("profile.achievements_sub")}</span>
        </div>
        <div class="panel-pad">
          <div class="ach-grid">${achHtml}</div>
        </div>
      </section>
      <section class="panel">
        <div class="panel-head">
          <h2 class="panel-title">${t("profile.rivals")}</h2>
          <span class="muted" style="font-size:12px">${t("profile.rivals_sub")}</span>
        </div>
        <div class="panel-pad">
          <div class="rival-list">${rivalsHtml}</div>
        </div>
      </section>
    </div>

    <div class="section-head">
      <h2 class="section-title">${t("profile.recent")}<span class="count">${(profile.recent || []).length}</span></h2>
      <span class="muted" style="font-size:12.5px">${t("profile.recent_sub")}</span>
    </div>
    <section class="panel">
      <div class="panel-pad">
        ${(profile.recent || []).length ? `<div class="tx-list">${recentHtml}</div>` : `<p class="hint">${t("profile.no_recent")}</p>`}
      </div>
    </section>
  </div>`;
}

function hallView() {
  const h = state.hall;
  if (!h) return loadingView();
  const cur = h.current || {};
  const standings = cur.standings || [];
  const archive = h.archive || [];

  const standingsHtml = standings.length
    ? `<div class="panel table-wrap">
        <table class="table">
          <thead><tr>
            <th>#</th>
            <th>${t("board.player")}</th>
            <th>${t("board.net")}</th>
            <th>${t("board.wins")}</th>
            <th>${t("board.bets")}</th>
          </tr></thead>
          <tbody>
            ${standings
              .map(
                (r) => `<tr class="${r.id === state.user.id ? "is-me" : ""}">
                  <td class="rank-cell ${r.rank <= 3 ? "top" + r.rank : ""}">${r.rank}</td>
                  <td>
                    <div class="player-cell">
                      <span class="avatar ${r.role === "admin" ? "is-admin" : ""}">${esc(initials(r.display_name))}</span>
                      <div style="min-width:0">
                        <div class="pname"><a href="#/player/${r.id}">${esc(r.display_name)}</a>${r.id === state.user.id ? ` <span class="badge badge-accent">${t("board.you")}</span>` : ""}</div>
                        <div class="puser">@${esc(r.username)}${r.role === "admin" ? " · " + t("board.house") : ""}</div>
                      </div>
                    </div>
                  </td>
                  <td class="tnum ${r.points > 0 ? "pos" : r.points < 0 ? "neg" : ""}">${fmtSigned(r.points)}</td>
                  <td class="tnum">${fmtNum(r.wins)}</td>
                  <td class="tnum">${fmtNum(r.bets)}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`
    : `<div class="empty"><div class="empty-ico">🏆</div><b>${t("hall.no_standings")}</b><span>${t("hall.no_standings_sub")}</span></div>`;

  const archiveHtml = archive.length
    ? archive
        .map(
          (season) => `<section class="panel" style="margin-top:14px">
            <div class="panel-head">
              <div>
                <h2 class="panel-title">${esc(season.name)}</h2>
                <p class="hint" style="margin-top:2px">${formatDateTime(season.starts_at)} → ${formatDateTime(season.ends_at)}</p>
              </div>
              <span class="badge badge-gold">${t("hall.archive_badge")}</span>
            </div>
            <div class="panel-pad">
              ${
                season.top && season.top.length
                  ? `<div class="podium-grid" style="margin-bottom:0">
                      ${season.top
                        .map(
                          (r, i) => `<div class="stat podium-card ${["is-first", "is-second", "is-third"][i]}">
                            <div class="stat-label"><span class="medal">${["🥇", "🥈", "🥉"][i]}</span><a href="#/player/${r.id}">${esc(r.display_name)}</a></div>
                            <div class="stat-value">${fmtSigned(r.points)}</div>
                            <div class="stat-sub">${fmtNum(r.wins)} ${t("board.wins").toLowerCase()}</div>
                          </div>`
                        )
                        .join("")}
                    </div>`
                  : `<p class="hint">${t("hall.no_top")}</p>`
              }
            </div>
          </section>`
        )
        .join("")
    : `<p class="hint">${t("hall.no_archive")}</p>`;

  return `<div class="wrap page">
    <header class="page-head">
      <span class="eyebrow">${t("hall.eyebrow")}</span>
      <h1 class="page-title">${t("hall.title")}</h1>
      <p class="page-sub">${t("hall.sub")}</p>
    </header>

    <section class="panel" style="margin-bottom:18px">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${t("hall.current")}<span class="count">${standings.length}</span></h2>
          <p class="hint" style="margin-top:2px">${cur.starts_at ? formatDateTime(cur.starts_at) + " → " + formatDateTime(cur.ends_at) : ""}</p>
        </div>
        ${cur.ends_at ? `<span class="status is-open"><i class="dot"></i><span data-countdown data-deadline="${cur.ends_at}">${formatRemaining(new Date(cur.ends_at).getTime() - Date.now())}</span></span>` : ""}
      </div>
      <div class="panel-pad">
        ${standingsHtml}
      </div>
    </section>

    <div class="section-head">
      <h2 class="section-title">${t("hall.archive")}<span class="count">${archive.length}</span></h2>
      <span class="muted" style="font-size:12.5px">${t("hall.archive_sub")}</span>
    </div>
    ${archiveHtml}
  </div>`;
}
