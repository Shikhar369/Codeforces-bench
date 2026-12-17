// CF Bench v1.1.0 — Content Script for codeforces.com/friends
(() => {
  if (document.getElementById("cfb-root")) return;

  const WINDOWS = [
    { id: "7d", label: "7d", days: 7 },
    { id: "30d", label: "30d", days: 30 },
    { id: "90d", label: "90d", days: 90 },
    { id: "all", label: "All", days: 0 }
  ];

  const BUCKETS = [
    { key: "b0", label: "<1200", min: 1, max: 1199, color: "#94a3b8" },
    { key: "b1", label: "1200–1399", min: 1200, max: 1399, color: "#22c55e" },
    { key: "b2", label: "1400–1599", min: 1400, max: 1599, color: "#06b6d4" },
    { key: "b3", label: "1600–1899", min: 1600, max: 1899, color: "#3b82f6" },
    { key: "b4", label: "1900–2199", min: 1900, max: 2199, color: "#a855f7" },
    { key: "b5", label: "2200+", min: 2200, max: 9999, color: "#ef4444" }
  ];

  const state = {
    myHandle: null,
    pageFriends: [],
    customHandles: [],
    aliases: {},
    users: {},           // handleLower -> compact record
    ratingHistories: {}, // handleLower -> [{t,r,d,c}]
    tab: "leaderboard",  // leaderboard | h2h | buckets
    windowId: "30d",
    includeGym: false,
    search: "",
    sortKey: "score",
    sortDir: "desc",
    theme: "light",
    syncing: false,
    progressText: "",
    progressPct: 0,
    h2hA: "",
    h2hB: "",
    h2hLoadingCharts: false
  };

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function rankClass(rating) {
    const r = Number(rating || 0);
    if (!r) return "cf-unrated";
    if (r < 1200) return "cf-newbie";
    if (r < 1400) return "cf-pupil";
    if (r < 1600) return "cf-specialist";
    if (r < 1900) return "cf-expert";
    if (r < 2100) return "cf-cm";
    if (r < 2400) return "cf-master";
    return "cf-gm";
  }

  function detectHandlesFromDOM() {
    // 1. Detect logged-in handle in header (.lang-chooser)
    let myHandle = null;
    const headerLinks = document.querySelectorAll("#header .lang-chooser a[href^='/profile/']");
    for (const a of headerLinks) {
      const m = (a.getAttribute("href") || "").match(/^\/profile\/([^/?#]+)/);
      if (m && m[1]) {
        myHandle = decodeURIComponent(m[1]).trim();
        break;
      }
    }

    // 2. Detect friends listed in #pageContent .datatable
    const friends = [];
    const seen = new Set();
    const tableLinks = document.querySelectorAll(
      "#pageContent .datatable table a[href^='/profile/'], #pageContent table a.rated-user[href^='/profile/']"
    );
    for (const a of tableLinks) {
      const m = (a.getAttribute("href") || "").match(/^\/profile\/([^/?#]+)/);
      if (m && m[1]) {
        const h = decodeURIComponent(m[1]).trim();
        const low = h.toLowerCase();
        if (h && !seen.has(low)) {
          seen.add(low);
          friends.push(h);
        }
      }
    }
    return { myHandle, friends };
  }

  function getAllTrackedHandles() {
    const list = [];
    const seen = new Set();
    const push = (h) => {
      const clean = String(h || "").trim();
      const low = clean.toLowerCase();
      if (clean && !seen.has(low)) {
        seen.add(low);
        list.push(clean);
      }
    };
    if (state.myHandle) push(state.myHandle);
    for (const h of state.pageFriends) push(h);
    for (const h of state.customHandles) push(h);
    return list;
  }

  function getCutoffSec() {
    const win = WINDOWS.find((w) => w.id === state.windowId) || WINDOWS[1];
    if (!win.days) return 0;
    return Math.floor(Date.now() / 1000) - win.days * 86400;
  }

  function problemWeight(rating) {
    const r = Number(rating || 0);
    if (!r) return 1.0; // Unrated problem baseline
    // Exponential curve favoring stretch problems (800 -> 1.0, 1200 -> 2.1, 1600 -> 4.3, 2000 -> 8.8)
    return Math.pow(1.2, (r - 800) / 100);
  }

  function computeMetrics(record) {
    const info = (record && record.info) || {};
    const rating = Number(info.rating || 0);
    const maxRating = Number(info.maxRating || 0);
    const cutoff = getCutoffSec();
    const incGym = state.includeGym;

    let totalSolved = 0;
    let winSolved = 0;
    let ratedWinSum = 0;
    let ratedWinCount = 0;
    let score = 0;
    const buckets = { b0: 0, b1: 0, b2: 0, b3: 0, b4: 0, b5: 0, unrated: 0 };

    const solvedMap = (record && record.solvedMap) || {};
    for (const key in solvedMap) {
      const entry = solvedMap[key]; // [firstAcTs, rating, gym, name, tags]
      const ts = entry[0];
      const pRating = Number(entry[1] || 0);
      const gym = entry[2];
      if (!incGym && gym) continue;

      totalSolved++;
      if (!cutoff || ts >= cutoff) {
        winSolved++;
        score += problemWeight(pRating);
        if (pRating > 0) {
          ratedWinSum += pRating;
          ratedWinCount++;
          for (const b of BUCKETS) {
            if (pRating >= b.min && pRating <= b.max) {
              buckets[b.key]++;
              break;
            }
          }
        } else {
          buckets.unrated++;
        }
      }
    }

    let winSubs = 0;
    let winAc = 0;
    const subLog = (record && record.subLog) || [];
    for (let i = 0; i < subLog.length; i++) {
      const s = subLog[i]; // [id, ts, ok, gym]
      const ts = s[1];
      if (cutoff && ts < cutoff) break; // subLog is sorted desc by ts
      if (!incGym && s[3]) continue;
      winSubs++;
      if (s[2]) winAc++;
    }

    const avgRating = ratedWinCount ? Math.round(ratedWinSum / ratedWinCount) : 0;
    const acPct = winSubs ? Math.round((winAc / winSubs) * 100) : 0;
    const contests = Array.isArray(record && record.contestIds) ? record.contestIds.length : 0;
    const hard1600 = buckets.b3 + buckets.b4 + buckets.b5;
    const hardShare = ratedWinCount ? Math.round((hard1600 / ratedWinCount) * 100) : 0;

    return {
      handle: record.handle,
      rating,
      maxRating,
      totalSolved,
      winSolved,
      winSubs,
      acPct,
      avgRating,
      score: Math.round(score * 10) / 10,
      contests,
      buckets,
      ratedWinCount,
      hardShare,
      pending: Boolean(record.pending)
    };
  }

  function getSortedRows() {
    const handles = getAllTrackedHandles();
    const q = state.search.trim().toLowerCase();
    const rows = [];

    for (const h of handles) {
      const low = h.toLowerCase();
      const rec = state.users[low] || { handle: h, info: { handle: h }, pending: true };
      const alias = state.aliases[low] || "";
      if (q && !low.includes(q) && !alias.toLowerCase().includes(q)) continue;
      rows.push({ ...computeMetrics(rec), alias, isMe: state.myHandle && low === state.myHandle.toLowerCase(), isCustom: state.customHandles.some((c) => c.toLowerCase() === low) && !state.pageFriends.some((p) => p.toLowerCase() === low) });
    }

    const dir = state.sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (state.sortKey === "handle") {
        return a.handle.toLowerCase().localeCompare(b.handle.toLowerCase()) * dir;
      }
      const va = Number(a[state.sortKey] || 0);
      const vb = Number(b[state.sortKey] || 0);
      if (vb !== va) return (va - vb) * dir;
      return b.rating - a.rating;
    });
    return rows;
  }

  function ensureH2HSelection() {
    const handles = getAllTrackedHandles();
    if (!handles.length) return;
    const lowers = handles.map((h) => h.toLowerCase());
    if (!state.h2hA || !lowers.includes(state.h2hA.toLowerCase())) {
      state.h2hA = state.myHandle || handles[0];
    }
    if (!state.h2hB || !lowers.includes(state.h2hB.toLowerCase()) || state.h2hB.toLowerCase() === state.h2hA.toLowerCase()) {
      const other = handles.find((h) => h.toLowerCase() !== state.h2hA.toLowerCase());
      state.h2hB = other || handles[0];
    }
  }

  async function loadH2HCharts() {
    ensureH2HSelection();
    const targets = [state.h2hA, state.h2hB].filter(Boolean);
    const missing = targets.filter((h) => !state.ratingHistories[h.toLowerCase()]);
    if (!missing.length) return;

    state.h2hLoadingCharts = true;
    render();
    for (const h of missing) {
      try {
        const res = await chrome.runtime.sendMessage({ type: "CFB_GET_RATING_HISTORY", handle: h });
        if (res && res.ok) {
          state.ratingHistories[h.toLowerCase()] = res.history || [];
        }
      } catch (_) {}
    }
    state.h2hLoadingCharts = false;
    render();
  }

  function renderDualRatingSVG(handleA, histA, handleB, histB) {
    const ptsA = Array.isArray(histA) ? histA : [];
    const ptsB = Array.isArray(histB) ? histB : [];
    const all = [...ptsA, ...ptsB];
    if (!all.length) {
      return `<div class="cfb-empty" style="padding:20px;">No rated contest history found for selected handles.</div>`;
    }

    const W = 680, H = 210, padL = 46, padR = 16, padT = 16, padB = 28;
    const minT = Math.min(...all.map((p) => p.t));
    const maxT = Math.max(...all.map((p) => p.t), minT + 1);
    const minR = Math.floor((Math.min(...all.map((p) => p.r)) - 100) / 200) * 200;
    const maxR = Math.ceil((Math.max(...all.map((p) => p.r)) + 100) / 200) * 200;

    const sx = (t) => padL + ((t - minT) / (maxT - minT)) * (W - padL - padR);
    const sy = (r) => padT + (1 - (r - minR) / Math.max(1, maxR - minR)) * (H - padT - padB);

    const gridLines = [];
    const step = maxR - minR > 1200 ? 400 : 200;
    for (let r = minR; r <= maxR; r += step) {
      const y = sy(r).toFixed(1);
      gridLines.push(
        `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="currentColor" stroke-opacity="0.12" stroke-dasharray="3 3"/>` +
        `<text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end" font-size="11" fill="currentColor" fill-opacity="0.6">${r}</text>`
      );
    }

    const pathFor = (pts) =>
      pts.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.t).toFixed(1)},${sy(p.r).toFixed(1)}`).join(" ");

    const startYr = new Date(minT * 1000).toLocaleDateString(undefined, { month: "short", year: "2-digit" });
    const endYr = new Date(maxT * 1000).toLocaleDateString(undefined, { month: "short", year: "2-digit" });

    return `
      <div style="display:flex;gap:16px;font-size:13px;font-weight:600;margin-bottom:8px;">
        <span style="display:inline-flex;align-items:center;gap:6px;"><span class="cfb-dot" style="background:#2563eb;"></span>${esc(handleA)}</span>
        <span style="display:inline-flex;align-items:center;gap:6px;"><span class="cfb-dot" style="background:#f59e0b;"></span>${esc(handleB)}</span>
      </div>
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;color:var(--cfb-text);">
        ${gridLines.join("")}
        ${ptsA.length ? `<path d="${pathFor(ptsA)}" fill="none" stroke="#2563eb" stroke-width="2.4" stroke-linejoin="round"/>` : ""}
        ${ptsB.length ? `<path d="${pathFor(ptsB)}" fill="none" stroke="#f59e0b" stroke-width="2.4" stroke-linejoin="round"/>` : ""}
        <text x="${padL}" y="${H - 6}" font-size="11" fill="currentColor" fill-opacity="0.6">${esc(startYr)}</text>
        <text x="${W - padR}" y="${H - 6}" text-anchor="end" font-size="11" fill="currentColor" fill-opacity="0.6">${esc(endYr)}</text>
      </svg>
    `;
  }

  function renderLeaderboard(rows) {
    if (!rows.length) {
      return `<div class="cfb-empty">No friends match your filter. Add a handle below or click <strong>Smart Sync</strong>.</div>`;
    }

    const winLabel = WINDOWS.find((w) => w.id === state.windowId)?.label || "30d";
    const arrow = (k) => (state.sortKey === k ? (state.sortDir === "desc" ? " ↓" : " ↑") : "");
    const th = (key, label, title, left = false) =>
      `<th data-sort="${key}" title="${esc(title)}" class="${left ? "left " : ""}${state.sortKey === key ? "sorted" : ""}">${esc(label)}${arrow(key)}</th>`;

    const bodyRows = rows.map((r, idx) => {
      const handleUrl = `https://codeforces.com/profile/${encodeURIComponent(r.handle)}`;
      return `
        <tr class="${r.isMe ? "cfb-row-me" : ""}">
          <td class="left cfb-rank-num">${idx + 1}</td>
          <td class="left">
            <div class="cfb-handle-cell">
              <a class="cfb-handle-link ${rankClass(r.rating)}" href="${handleUrl}" target="_blank" rel="noopener">${esc(r.handle)}</a>
              ${r.isMe ? `<span class="cfb-you-pill">You</span>` : ""}
              ${r.alias ? `<span class="cfb-alias-tag">(${esc(r.alias)})</span>` : ""}
              <button class="cfb-icon-btn" data-alias="${esc(r.handle)}" title="Set real-name nickname">✎</button>
              ${r.isCustom ? `<button class="cfb-icon-btn" data-remove="${esc(r.handle)}" title="Remove custom handle">✕</button>` : ""}
            </div>
          </td>
          <td class="cfb-strong ${rankClass(r.rating)}">${r.rating || "—"}</td>
          <td class="${rankClass(r.maxRating)}">${r.maxRating || "—"}</td>
          <td class="cfb-strong">${r.pending ? "…" : r.totalSolved}</td>
          <td class="cfb-strong">${r.pending ? "…" : r.winSolved}</td>
          <td>${r.pending ? "…" : `${r.winSubs}<span class="cfb-sub-meta">${r.winSubs ? r.acPct + "%" : ""}</span>`}</td>
          <td>${r.pending ? "…" : (r.avgRating || "—")}</td>
          <td class="cfb-strong">${r.pending ? "…" : r.score.toFixed(1)}</td>
          <td>${r.pending ? "…" : r.contests}</td>
        </tr>
      `;
    }).join("");

    return `
      <div class="cfb-table-wrap">
        <table class="cfb-table">
          <thead>
            <tr>
              <th class="left" style="width:42px;cursor:default;">#</th>
              ${th("handle", "Handle", "Codeforces handle (click ✎ to add a real-name alias)", true)}
              ${th("rating", "Rating", "Current Codeforces rating")}
              ${th("maxRating", "Peak", "All-time maximum Codeforces rating")}
              ${th("totalSolved", "Total Solved", "All-time unique accepted problems")}
              ${th("winSolved", `Solved (${winLabel})`, `Unique problems solved for the first time in the ${winLabel} window`)}
              ${th("winSubs", `Subs (${winLabel})`, `Total submissions and acceptance rate in the ${winLabel} window`)}
              ${th("avgRating", "Avg Prob", `Average difficulty rating of rated problems solved in ${winLabel}`)}
              ${th("score", "Score", `Difficulty-weighted solve score in ${winLabel} (harder problems weigh exponentially more)`)}
              ${th("contests", "Contests", "Official rated/unrated contests participated in")}
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    `;
  }

  function renderBuckets(rows) {
    if (!rows.length) return `<div class="cfb-empty">No friends to display yet.</div>`;

    const legend = BUCKETS.map(
      (b) => `<span class="cfb-legend-item"><span class="cfb-dot" style="background:${b.color};"></span>${b.label}</span>`
    ).join("");

    const bodyRows = rows.map((r, idx) => {
      const total = Math.max(1, r.ratedWinCount);
      const segs = BUCKETS.map((b) => {
        const pct = (r.buckets[b.key] / total) * 100;
        if (!pct) return "";
        return `<div style="width:${pct.toFixed(1)}%;background:${b.color};" title="${b.label}: ${r.buckets[b.key]}"></div>`;
      }).join("");

      return `
        <tr class="${r.isMe ? "cfb-row-me" : ""}">
          <td class="left cfb-rank-num">${idx + 1}</td>
          <td class="left">
            <a class="cfb-handle-link ${rankClass(r.rating)}" href="https://codeforces.com/profile/${encodeURIComponent(r.handle)}" target="_blank" rel="noopener">${esc(r.handle)}</a>
            ${r.alias ? `<span class="cfb-alias-tag"> (${esc(r.alias)})</span>` : ""}
          </td>
          ${BUCKETS.map((b) => `<td>${r.pending ? "…" : r.buckets[b.key]}</td>`).join("")}
          <td class="cfb-strong">${r.pending ? "…" : r.hardShare + "%"}</td>
          <td><div class="cfb-bucket-bar">${segs}</div></td>
        </tr>
      `;
    }).join("");

    return `
      <div class="cfb-legend">${legend}</div>
      <div class="cfb-table-wrap">
        <table class="cfb-table">
          <thead>
            <tr>
              <th class="left" style="width:42px;">#</th>
              <th class="left">Handle</th>
              ${BUCKETS.map((b) => `<th>${b.label}</th>`).join("")}
              <th title="Share of rated solves at 1600+ difficulty">1600+ %</th>
              <th style="width:200px;">Distribution</th>
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    `;
  }

  function renderH2H() {
    ensureH2HSelection();
    const handles = getAllTrackedHandles();
    if (handles.length < 2) {
      return `<div class="cfb-empty">Add at least two handles to compare Head-to-Head.</div>`;
    }

    const recA = state.users[state.h2hA.toLowerCase()] || { handle: state.h2hA, info: {}, solvedMap: {}, subLog: [] };
    const recB = state.users[state.h2hB.toLowerCase()] || { handle: state.h2hB, info: {}, solvedMap: {}, subLog: [] };
    const mA = computeMetrics(recA);
    const mB = computeMetrics(recB);
    const winLabel = WINDOWS.find((w) => w.id === state.windowId)?.label || "30d";

    const opts = (sel) =>
      handles.map((h) => `<option value="${esc(h)}" ${h.toLowerCase() === sel.toLowerCase() ? "selected" : ""}>${esc(h)}${state.aliases[h.toLowerCase()] ? " (" + esc(state.aliases[h.toLowerCase()]) + ")" : ""}</option>`).join("");

    const statCard = (label, vA, vB, fmt = (v) => v) => `
      <div class="cfb-stat-card">
        <div class="cfb-stat-label">${esc(label)}</div>
        <div class="cfb-stat-vals">
          <span class="${vA > vB ? "cfb-win" : ""}">${esc(fmt(vA))}</span>
          <span style="font-size:12px;color:var(--cfb-text-faint);font-weight:500;">vs</span>
          <span class="${vB > vA ? "cfb-win" : ""}">${esc(fmt(vB))}</span>
        </div>
      </div>
    `;

    // Upsolve gaps: problems B solved (in active window) that A has NEVER solved
    const cutoff = getCutoffSec();
    const solvedA = recA.solvedMap || {};
    const solvedB = recB.solvedMap || {};
    const gaps = [];
    for (const key in solvedB) {
      if (solvedA[key]) continue;
      const entry = solvedB[key]; // [ts, rating, gym, name, tags]
      if (!state.includeGym && entry[2]) continue;
      if (cutoff && entry[0] < cutoff) continue;
      const parts = key.split("-");
      const url = parts.length === 2 && /^\d+$/.test(parts[0])
        ? (entry[2] ? `https://codeforces.com/gym/${parts[0]}/problem/${parts[1]}` : `https://codeforces.com/contest/${parts[0]}/problem/${parts[1]}`)
        : "https://codeforces.com/problemset";
      gaps.push({ key, ts: entry[0], rating: entry[1] || 0, name: entry[3] || key, url });
    }
    gaps.sort((a, b) => (b.rating - a.rating) || (b.ts - a.ts));

    // Top tags comparison (in active window)
    const countTags = (rec) => {
      const map = {};
      const sm = rec.solvedMap || {};
      for (const k in sm) {
        const e = sm[k];
        if (!state.includeGym && e[2]) continue;
        if (cutoff && e[0] < cutoff) continue;
        for (const t of (e[4] || [])) map[t] = (map[t] || 0) + 1;
      }
      return map;
    };
    const tagsA = countTags(recA);
    const tagsB = countTags(recB);
    const topTags = Array.from(new Set([...Object.keys(tagsA), ...Object.keys(tagsB)]))
      .map((t) => ({ tag: t, a: tagsA[t] || 0, b: tagsB[t] || 0 }))
      .sort((x, y) => (y.a + y.b) - (x.a + x.b))
      .slice(0, 8);

    const maxTagVal = Math.max(1, ...topTags.map((x) => Math.max(x.a, x.b)));
    const tagRows = topTags.length
      ? topTags.map((x) => `
          <div style="margin-bottom:10px;">
            <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;">
              <span style="font-weight:600;">${esc(x.tag)}</span>
              <span style="color:var(--cfb-text-muted);font-variant-numeric:tabular-nums;"><strong>${x.a}</strong> vs <strong>${x.b}</strong></span>
            </div>
            <div style="display:flex;gap:4px;height:7px;">
              <div style="flex:1;background:var(--cfb-surface-2);border-radius:4px;overflow:hidden;display:flex;justify-content:flex-end;">
                <div style="width:${((x.a / maxTagVal) * 100).toFixed(1)}%;background:#2563eb;"></div>
              </div>
              <div style="flex:1;background:var(--cfb-surface-2);border-radius:4px;overflow:hidden;">
                <div style="width:${((x.b / maxTagVal) * 100).toFixed(1)}%;background:#f59e0b;"></div>
              </div>
            </div>
          </div>
        `).join("")
      : `<div class="cfb-muted">No tagged solves in the ${winLabel} window.</div>`;

    const histA = state.ratingHistories[state.h2hA.toLowerCase()];
    const histB = state.ratingHistories[state.h2hB.toLowerCase()];

    return `
      <div class="cfb-h2h-wrap">
        <div class="cfb-h2h-selectors">
          <select id="cfb-h2h-a" class="cfb-select">${opts(state.h2hA)}</select>
          <span class="cfb-vs-pill">VS</span>
          <select id="cfb-h2h-b" class="cfb-select">${opts(state.h2hB)}</select>
          <button id="cfb-h2h-swap" class="cfb-btn">⇄ Swap</button>
        </div>

        <div class="cfb-h2h-grid">
          ${statCard("Current Rating", mA.rating, mB.rating, (v) => v || "—")}
          ${statCard(`Solved (${winLabel})`, mA.winSolved, mB.winSolved)}
          ${statCard(`Score (${winLabel})`, mA.score, mB.score, (v) => v.toFixed(1))}
          ${statCard(`Avg Problem (${winLabel})`, mA.avgRating, mB.avgRating, (v) => v || "—")}
          ${statCard("Total Solved", mA.totalSolved, mB.totalSolved)}
          ${statCard(`Subs (${winLabel})`, mA.winSubs, mB.winSubs)}
        </div>

        <div class="cfb-panel">
          <div class="cfb-panel-title">
            <span>Rating History</span>
            ${state.h2hLoadingCharts ? `<span class="cfb-badge">Loading history...</span>` : ""}
          </div>
          ${(histA || histB) ? renderDualRatingSVG(mA.handle, histA, mB.handle, histB) : `<div class="cfb-muted">Fetching contest rating curves on demand...</div>`}
        </div>

        <div class="cfb-two-col">
          <div class="cfb-panel">
            <div class="cfb-panel-title">
              <span>Upsolve Gaps (${esc(mB.handle)} solved, ${esc(mA.handle)} hasn't)</span>
              <span class="cfb-badge">${gaps.length}</span>
            </div>
            <div class="cfb-gap-list">
              ${gaps.length ? gaps.slice(0, 25).map((g) => `
                <div class="cfb-gap-item">
                  <a href="${g.url}" target="_blank" rel="noopener">${esc(g.key)} · ${esc(g.name)}</a>
                  <span class="cfb-rating-pill">${g.rating || "Unrated"}</span>
                </div>
              `).join("") : `<div class="cfb-muted">No unsolved gaps in the ${winLabel} window — nicely matched!</div>`}
            </div>
          </div>

          <div class="cfb-panel">
            <div class="cfb-panel-title"><span>Top Tags (${winLabel})</span></div>
            ${tagRows}
          </div>
        </div>
      </div>
    `;
  }

  let rootEl = null;

  function render() {
    if (!rootEl) return;
    rootEl.className = state.theme === "dark" ? "cfb-dark" : "";

    const rows = getSortedRows();
    const totalTracked = getAllTrackedHandles().length;

    const tabContent =
      state.tab === "leaderboard"
        ? renderLeaderboard(rows)
        : state.tab === "buckets"
          ? renderBuckets(rows)
          : renderH2H();

    rootEl.innerHTML = `
      <div class="cfb-header">
        <div class="cfb-brand">
          <div class="cfb-logo" aria-hidden="true">
            <span style="height:8px;background:#facc15;"></span>
            <span style="height:13px;background:#3b82f6;"></span>
            <span style="height:17px;background:#ef4444;"></span>
          </div>
          <h2 class="cfb-title">CF Bench</h2>
          <span class="cfb-badge">${totalTracked} tracked</span>
        </div>

        <div class="cfb-header-actions">
          <button id="cfb-theme-btn" class="cfb-btn" title="Toggle light/dark theme">${state.theme === "dark" ? "☀ Light" : "☾ Dark"}</button>
          ${state.syncing
            ? `<button id="cfb-stop-btn" class="cfb-btn cfb-btn-danger">Stop</button>`
            : `<button id="cfb-smart-sync" class="cfb-btn">Smart Sync</button>
               <button id="cfb-force-sync" class="cfb-btn cfb-btn-primary">Force Sync</button>`}
        </div>
      </div>

      <div class="cfb-toolbar">
        <div class="cfb-tabs">
          <button class="cfb-tab ${state.tab === "leaderboard" ? "active" : ""}" data-tab="leaderboard">Leaderboard</button>
          <button class="cfb-tab ${state.tab === "h2h" ? "active" : ""}" data-tab="h2h">Head-to-Head</button>
          <button class="cfb-tab ${state.tab === "buckets" ? "active" : ""}" data-tab="buckets">Rating Buckets</button>
        </div>

        <div class="cfb-controls-right">
          <div class="cfb-segmented">
            ${WINDOWS.map((w) => `<button class="cfb-seg ${state.windowId === w.id ? "active" : ""}" data-win="${w.id}">${w.label}</button>`).join("")}
          </div>
          <label class="cfb-toggle" title="Include Gym submissions and problems">
            <input type="checkbox" id="cfb-gym-toggle" ${state.includeGym ? "checked" : ""}/>
            Gym
          </label>
          ${state.tab !== "h2h" ? `<input type="text" id="cfb-search" class="cfb-input" style="width:170px;" placeholder="Filter handle or alias..." value="${esc(state.search)}"/>` : ""}
        </div>
      </div>

      ${state.progressText ? `
        <div class="cfb-status-bar">
          <span>${esc(state.progressText)}</span>
          ${state.syncing ? `<div class="cfb-progress-track"><div class="cfb-progress-fill" style="width:${state.progressPct}%;"></div></div>` : ""}
        </div>
      ` : ""}

      ${tabContent}

      <div class="cfb-add-row">
        <div class="cfb-add-form">
          <input type="text" id="cfb-add-input" class="cfb-input" style="width:190px;" placeholder="Track extra handle..."/>
          <button id="cfb-add-btn" class="cfb-btn">+ Add Handle</button>
        </div>
        <span>Smart Sync batches ratings in 1 call, skips offline unchanged friends, and delta-syncs active ones.</span>
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    rootEl.querySelector("#cfb-theme-btn")?.addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      chrome.storage.local.set({ cfb_theme: state.theme });
      render();
    });

    rootEl.querySelector("#cfb-smart-sync")?.addEventListener("click", () => triggerSync(false));
    rootEl.querySelector("#cfb-force-sync")?.addEventListener("click", () => triggerSync(true));
    rootEl.querySelector("#cfb-stop-btn")?.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "CFB_ABORT_SYNC" });
    });

    rootEl.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tab = btn.getAttribute("data-tab");
        render();
        if (state.tab === "h2h") loadH2HCharts();
      });
    });

    rootEl.querySelectorAll("[data-win]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.windowId = btn.getAttribute("data-win");
        render();
      });
    });

    rootEl.querySelector("#cfb-gym-toggle")?.addEventListener("change", (e) => {
      state.includeGym = Boolean(e.target.checked);
      render();
    });

    const searchInput = rootEl.querySelector("#cfb-search");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        const pos = e.target.selectionStart;
        state.search = e.target.value;
        render();
        const next = rootEl.querySelector("#cfb-search");
        if (next) {
          next.focus();
          next.setSelectionRange(pos, pos);
        }
      });
    }

    rootEl.querySelectorAll("th[data-sort]").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.getAttribute("data-sort");
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
        } else {
          state.sortKey = key;
          state.sortDir = key === "handle" ? "asc" : "desc";
        }
        render();
      });
    });

    rootEl.querySelectorAll("button[data-alias]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const handle = btn.getAttribute("data-alias");
        const low = handle.toLowerCase();
        const val = prompt(`Nickname / real name for ${handle} (leave empty to clear):`, state.aliases[low] || "");
        if (val === null) return;
        const clean = val.trim();
        if (clean) state.aliases[low] = clean;
        else delete state.aliases[low];
        chrome.storage.local.set({ cfb_aliases: state.aliases });
        render();
      });
    });

    rootEl.querySelectorAll("button[data-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const handle = btn.getAttribute("data-remove");
        const low = handle.toLowerCase();
        state.customHandles = state.customHandles.filter((h) => h.toLowerCase() !== low);
        chrome.storage.local.set({ cfb_custom_handles: state.customHandles });
        render();
      });
    });

    const addHandle = () => {
      const inp = rootEl.querySelector("#cfb-add-input");
      if (!inp) return;
      const val = inp.value.trim();
      if (!val) return;
      if (!getAllTrackedHandles().some((h) => h.toLowerCase() === val.toLowerCase())) {
        state.customHandles.push(val);
        chrome.storage.local.set({ cfb_custom_handles: state.customHandles });
      }
      inp.value = "";
      triggerSync(false);
    };

    rootEl.querySelector("#cfb-add-btn")?.addEventListener("click", addHandle);
    rootEl.querySelector("#cfb-add-input")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") addHandle();
    });

    rootEl.querySelector("#cfb-h2h-a")?.addEventListener("change", (e) => {
      state.h2hA = e.target.value;
      render();
      loadH2HCharts();
    });

    rootEl.querySelector("#cfb-h2h-b")?.addEventListener("change", (e) => {
      state.h2hB = e.target.value;
      render();
      loadH2HCharts();
    });

    rootEl.querySelector("#cfb-h2h-swap")?.addEventListener("click", () => {
      const tmp = state.h2hA;
      state.h2hA = state.h2hB;
      state.h2hB = tmp;
      render();
      loadH2HCharts();
    });
  }

  async function triggerSync(forceFull) {
    if (state.syncing) return;
    const handles = getAllTrackedHandles();
    if (!handles.length) {
      state.progressText = "No handles detected on this page yet. Add a handle below.";
      render();
      return;
    }

    state.syncing = true;
    state.progressPct = 4;
    state.progressText = forceFull
      ? `Force syncing ${handles.length} handles...`
      : `Smart syncing ${handles.length} handles...`;
    render();

    try {
      const res = await chrome.runtime.sendMessage({
        type: "CFB_SYNC",
        handles,
        forceFull
      });
      if (res && res.ok) {
        Object.assign(state.users, res.users || {});
        const s = res.stats || {};
        state.progressText = res.aborted
          ? "Sync stopped."
          : `Synced ${s.total || handles.length} handles (${s.skipped || 0} skipped · ${s.delta || 0} delta · ${s.full || 0} full${s.failed ? ` · ${s.failed} failed` : ""}).`;
      } else {
        state.progressText = `Sync issue: ${(res && res.error) || "Unknown error"}`;
      }
    } catch (err) {
      state.progressText = `Extension error: ${err.message}`;
    } finally {
      state.syncing = false;
      state.progressPct = 100;
      render();
    }
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === "CFB_SYNC_PROGRESS" && msg.payload) {
      const p = msg.payload;
      if (p.phase === "hydrated" && p.hydrated) {
        state.users = { ...state.users, ...p.hydrated };
        state.progressPct = 12;
        state.progressText = `Ratings loaded for ${p.total} handles. Syncing submissions...`;
        render();
      } else if (p.phase === "user" && p.record) {
        state.users[p.record.handle.toLowerCase()] = p.record;
        state.progressPct = Math.round((p.completed / Math.max(1, p.total)) * 100);
        const modeTag = p.mode === "skipped" ? "cached" : p.mode === "delta" ? "delta" : "full";
        state.progressText = `Synced ${p.completed}/${p.total} — ${p.record.handle} (${modeTag})`;
        render();
      } else if (p.phase === "error") {
        state.progressPct = Math.round((p.completed / Math.max(1, p.total)) * 100);
        state.progressText = `Skipped ${p.handle} (${p.error})`;
        render();
      }
    } else if (msg.type === "CFB_EXTERNAL_THEME" && msg.theme) {
      state.theme = msg.theme;
      render();
    } else if (msg.type === "CFB_TRIGGER_SYNC") {
      triggerSync(Boolean(msg.forceFull));
    }
  });

  async function init() {
    const pageContent = document.getElementById("pageContent");
    if (!pageContent) return;

    const detected = detectHandlesFromDOM();
    state.myHandle = detected.myHandle;
    state.pageFriends = detected.friends;

    const stored = await chrome.storage.local.get(["cfb_custom_handles", "cfb_aliases", "cfb_theme"]);
    state.customHandles = Array.isArray(stored.cfb_custom_handles) ? stored.cfb_custom_handles : [];
    state.aliases = stored.cfb_aliases && typeof stored.cfb_aliases === "object" ? stored.cfb_aliases : {};
    state.theme = stored.cfb_theme || "light";

    rootEl = document.createElement("div");
    rootEl.id = "cfb-root";
    const datatable = pageContent.querySelector(".datatable");
    if (datatable && datatable.parentNode) {
      datatable.parentNode.insertBefore(rootEl, datatable);
    } else {
      pageContent.prepend(rootEl);
    }

    // Load cached users instantly so table paints on frame 1
    const handles = getAllTrackedHandles();
    if (handles.length) {
      try {
        const cached = await chrome.runtime.sendMessage({ type: "CFB_GET_CACHE", handles });
        if (cached && cached.ok && cached.users) {
          state.users = cached.users;
        }
      } catch (_) {}
    }

    render();
    if (handles.length) {
      triggerSync(false);
    }
  }

  init();
})();
