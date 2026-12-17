// CF Bench v1.1.0 — Background Service Worker
// Handles rate-limited Codeforces API requests, smart offline skipping,
// incremental delta sync (count=60), lazy rating history, and compact caching.

const CF_API = "https://codeforces.com/api";
const CACHE_PREFIX = "cfb_user_v2_";
const RATING_PREFIX = "cfb_rating_v2_";
const DELTA_COUNT = 60;
const SOFT_TTL_SEC = 1800; // 30 min soft freshness when online timestamp unavailable

// Adaptive start-to-start pacer
let lastRequestStart = 0;
let currentDelayMs = 1150; // Starts snappy; auto-backs off if CF throttles
const MIN_DELAY_MS = 1100;
const MAX_DELAY_MS = 3800;

let syncAbortFlag = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pacedFetchJson(url, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const now = Date.now();
    const wait = Math.max(0, lastRequestStart + currentDelayMs - now);
    if (wait > 0) await sleep(wait);
    lastRequestStart = Date.now();

    let res;
    try {
      res = await fetch(url, { cache: "no-store" });
    } catch (err) {
      if (attempt < maxRetries) {
        currentDelayMs = Math.min(MAX_DELAY_MS, Math.round(currentDelayMs * 1.4));
        await sleep(1200 * (attempt + 1));
        continue;
      }
      throw new Error("Network error reaching Codeforces API");
    }

    if (res.status === 429 || res.status === 503 || res.status === 502) {
      currentDelayMs = Math.min(MAX_DELAY_MS, Math.max(2150, Math.round(currentDelayMs * 1.5)));
      if (attempt < maxRetries) {
        await sleep(currentDelayMs);
        continue;
      }
      throw new Error(`Codeforces API temporarily unavailable (HTTP ${res.status})`);
    }

    let data;
    try {
      data = await res.json();
    } catch (_) {
      if (attempt < maxRetries) {
        await sleep(1500);
        continue;
      }
      throw new Error("Invalid JSON from Codeforces API");
    }

    if (data.status === "OK") {
      // Gradually recover toward faster pacing on sustained success
      currentDelayMs = Math.max(MIN_DELAY_MS, currentDelayMs - 40);
      return data.result;
    }

    const comment = String(data.comment || "Unknown API error");
    if (/call limit exceeded/i.test(comment)) {
      currentDelayMs = Math.min(MAX_DELAY_MS, Math.max(2150, Math.round(currentDelayMs * 1.45)));
      if (attempt < maxRetries) {
        await sleep(currentDelayMs);
        continue;
      }
    }
    throw new Error(comment);
  }
  throw new Error("Codeforces API request failed after retries");
}

function normalizeHandle(h) {
  return String(h || "").trim();
}

function handleKey(h) {
  return normalizeHandle(h).toLowerCase();
}

function isGymProblem(sub) {
  const cid = sub.contestId || (sub.problem && sub.problem.contestId) || 0;
  return cid >= 100000;
}

function problemKey(sub) {
  const p = sub.problem || {};
  const cid = sub.contestId || p.contestId || 0;
  const idx = p.index || "";
  if (cid && idx) return `${cid}-${idx}`;
  return `name:${(p.name || "unknown").toLowerCase()}`;
}

function buildCompactUserRecord(info, rawSubs, existingRecord = null) {
  const solvedMap = existingRecord && existingRecord.solvedMap ? { ...existingRecord.solvedMap } : {};
  const contestSet = new Set(existingRecord && Array.isArray(existingRecord.contestIds) ? existingRecord.contestIds : []);
  const subMap = new Map();

  if (existingRecord && Array.isArray(existingRecord.subLog)) {
    for (const entry of existingRecord.subLog) {
      // entry: [id, ts, ok, gym]
      subMap.set(entry[0], entry);
    }
  }

  let latestSubId = existingRecord ? (existingRecord.latestSubId || 0) : 0;

  for (const s of rawSubs) {
    if (!s || !s.id) continue;
    if (s.id > latestSubId) latestSubId = s.id;

    const ts = Number(s.creationTimeSeconds || 0);
    const ok = s.verdict === "OK" ? 1 : 0;
    const gym = isGymProblem(s) ? 1 : 0;

    subMap.set(s.id, [s.id, ts, ok, gym]);

    if (s.author && s.author.participantType === "CONTESTANT" && s.contestId && !gym) {
      contestSet.add(String(s.contestId));
    }

    if (ok && s.problem) {
      const pKey = problemKey(s);
      const rating = Number(s.problem.rating || 0);
      const name = String(s.problem.name || pKey).slice(0, 80);
      const tags = Array.isArray(s.problem.tags) ? s.problem.tags.slice(0, 6) : [];
      const prev = solvedMap[pKey];
      if (!prev) {
        solvedMap[pKey] = [ts, rating, gym, name, tags];
      } else {
        // Keep earliest AC timestamp (first solve) and freshest rating/tags
        const earliestTs = Math.min(prev[0], ts);
        const bestRating = rating || prev[1] || 0;
        const bestTags = tags.length ? tags : prev[4];
        solvedMap[pKey] = [earliestTs, bestRating, prev[2] && gym ? 1 : 0, name || prev[3], bestTags];
      }
    }
  }

  const subLog = Array.from(subMap.values()).sort((a, b) => b[1] - a[1]);

  return {
    handle: info.handle,
    info: {
      handle: info.handle,
      rating: typeof info.rating === "number" ? info.rating : 0,
      maxRating: typeof info.maxRating === "number" ? info.maxRating : 0,
      rank: info.rank || "unrated",
      maxRank: info.maxRank || "unrated",
      lastOnlineTimeSeconds: Number(info.lastOnlineTimeSeconds || 0)
    },
    syncedAt: Math.floor(Date.now() / 1000),
    latestSubId,
    subLog,
    solvedMap,
    contestIds: Array.from(contestSet)
  };
}

async function fetchBatchedUserInfo(handles) {
  const results = {};
  const chunkSize = 100;
  for (let i = 0; i < handles.length; i += chunkSize) {
    const chunk = handles.slice(i, i + chunkSize);
    const joined = chunk.map(encodeURIComponent).join(";");
    try {
      const list = await pacedFetchJson(`${CF_API}/user.info?handles=${joined}&checkHistoricHandles=false`);
      for (const u of list) {
        results[handleKey(u.handle)] = u;
      }
    } catch (err) {
      // If one bad handle broke the batch, isolate per-handle gracefully
      if (chunk.length > 1) {
        for (const h of chunk) {
          try {
            const single = await pacedFetchJson(`${CF_API}/user.info?handles=${encodeURIComponent(h)}&checkHistoricHandles=false`, 1);
            if (single && single[0]) {
              results[handleKey(single[0].handle)] = single[0];
            }
          } catch (_) {
            // Skip invalid/deleted handle
          }
        }
      } else {
        throw err;
      }
    }
  }
  return results;
}

async function getCachedUsers(handles) {
  const keys = handles.map((h) => CACHE_PREFIX + handleKey(h));
  const raw = await chrome.storage.local.get(keys);
  const out = {};
  for (const h of handles) {
    const k = handleKey(h);
    if (raw[CACHE_PREFIX + k]) {
      out[k] = raw[CACHE_PREFIX + k];
    }
  }
  return out;
}

async function saveCachedUser(record) {
  const key = CACHE_PREFIX + handleKey(record.handle);
  await chrome.storage.local.set({ [key]: record });
}

async function syncSingleUser(info, existing, forceFull) {
  const nowSec = Math.floor(Date.now() / 1000);

  // Smart Skip: already cached AND user hasn't been online since last sync
  if (
    !forceFull &&
    existing &&
    existing.syncedAt &&
    Array.isArray(existing.subLog) &&
    existing.solvedMap
  ) {
    const lastOnline = Number(info.lastOnlineTimeSeconds || 0);
    const offlineUnchanged = lastOnline > 0 && lastOnline <= existing.syncedAt - 30;
    const veryFresh = nowSec - existing.syncedAt < 90;

    if (offlineUnchanged || veryFresh) {
      // Still update latest rating/info from batch call
      const updated = {
        ...existing,
        handle: info.handle,
        info: {
          handle: info.handle,
          rating: typeof info.rating === "number" ? info.rating : 0,
          maxRating: typeof info.maxRating === "number" ? info.maxRating : 0,
          rank: info.rank || "unrated",
          maxRank: info.maxRank || "unrated",
          lastOnlineTimeSeconds: lastOnline
        }
      };
      await saveCachedUser(updated);
      return { record: updated, mode: "skipped" };
    }

    // Incremental Delta Sync: only fetch latest DELTA_COUNT submissions
    if (existing.latestSubId > 0) {
      const deltaSubs = await pacedFetchJson(
        `${CF_API}/user.status?handle=${encodeURIComponent(info.handle)}&from=1&count=${DELTA_COUNT}`
      );
      const reachedCached =
        deltaSubs.length < DELTA_COUNT ||
        deltaSubs.some((s) => s.id <= existing.latestSubId);

      if (reachedCached) {
        const merged = buildCompactUserRecord(info, deltaSubs, existing);
        await saveCachedUser(merged);
        return { record: merged, mode: "delta" };
      }
    }
  }

  // Full fetch (first time, force sync, or >60 new subs since last sync)
  const fullSubs = await pacedFetchJson(
    `${CF_API}/user.status?handle=${encodeURIComponent(info.handle)}&from=1&count=10000`
  );
  const fresh = buildCompactUserRecord(info, fullSubs, null);
  await saveCachedUser(fresh);
  return { record: fresh, mode: "full" };
}

async function fetchRatingHistory(handle, force = false) {
  const key = RATING_PREFIX + handleKey(handle);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!force) {
    const cached = await chrome.storage.local.get(key);
    if (cached[key] && nowSec - cached[key].syncedAt < 21600) {
      return cached[key].history;
    }
  }
  const raw = await pacedFetchJson(`${CF_API}/user.rating?handle=${encodeURIComponent(handle)}`);
  const history = (raw || []).map((r) => ({
    t: r.ratingUpdateTimeSeconds,
    r: r.newRating,
    d: r.newRating - r.oldRating,
    c: r.contestName
  }));
  await chrome.storage.local.set({ [key]: { syncedAt: nowSec, history } });
  return history;
}

function sendTabProgress(tabId, payload) {
  if (!tabId) return;
  chrome.tabs.sendMessage(tabId, { type: "CFB_SYNC_PROGRESS", payload }).catch(() => {});
}

async function runSync(handles, forceFull, tabId) {
  syncAbortFlag = false;
  const uniqueHandles = [];
  const seen = new Set();
  for (const h of handles || []) {
    const clean = normalizeHandle(h);
    const low = clean.toLowerCase();
    if (clean && !seen.has(low)) {
      seen.add(low);
      uniqueHandles.push(clean);
    }
  }

  if (!uniqueHandles.length) {
    return { ok: true, users: {}, stats: { total: 0, skipped: 0, delta: 0, full: 0, failed: 0 } };
  }

  // Step 1: Load existing cache immediately so UI can render right away
  const cachedMap = await getCachedUsers(uniqueHandles);

  // Step 2: Single batched user.info call (~0.4s)
  sendTabProgress(tabId, { phase: "info", completed: 0, total: uniqueHandles.length, message: "Fetching live ratings..." });
  const infoMap = await fetchBatchedUserInfo(uniqueHandles);

  const validHandles = uniqueHandles.filter((h) => Boolean(infoMap[handleKey(h)]));
  const usersOut = {};

  // Send immediate rating hydration to the tab
  const hydratedPreview = {};
  for (const h of validHandles) {
    const k = handleKey(h);
    const info = infoMap[k];
    const ex = cachedMap[k];
    hydratedPreview[k] = ex
      ? {
          ...ex,
          handle: info.handle,
          info: {
            handle: info.handle,
            rating: typeof info.rating === "number" ? info.rating : 0,
            maxRating: typeof info.maxRating === "number" ? info.maxRating : 0,
            rank: info.rank || "unrated",
            maxRank: info.maxRank || "unrated",
            lastOnlineTimeSeconds: Number(info.lastOnlineTimeSeconds || 0)
          }
        }
      : {
          handle: info.handle,
          info: {
            handle: info.handle,
            rating: typeof info.rating === "number" ? info.rating : 0,
            maxRating: typeof info.maxRating === "number" ? info.maxRating : 0,
            rank: info.rank || "unrated",
            maxRank: info.maxRank || "unrated",
            lastOnlineTimeSeconds: Number(info.lastOnlineTimeSeconds || 0)
          },
          syncedAt: 0,
          latestSubId: 0,
          subLog: [],
          solvedMap: {},
          contestIds: [],
          pending: true
        };
  }

  sendTabProgress(tabId, {
    phase: "hydrated",
    completed: 0,
    total: validHandles.length,
    hydrated: hydratedPreview
  });

  // Step 3: Process skipped users instantly first, then delta/full users
  const stats = { total: validHandles.length, skipped: 0, delta: 0, full: 0, failed: 0 };
  let completed = 0;

  for (const h of validHandles) {
    if (syncAbortFlag) break;
    const k = handleKey(h);
    const info = infoMap[k];
    const ex = cachedMap[k];

    try {
      const { record, mode } = await syncSingleUser(info, ex, forceFull);
      usersOut[k] = record;
      stats[mode] = (stats[mode] || 0) + 1;
      completed++;
      sendTabProgress(tabId, {
        phase: "user",
        completed,
        total: validHandles.length,
        mode,
        record
      });
    } catch (err) {
      stats.failed++;
      completed++;
      usersOut[k] = ex || hydratedPreview[k];
      sendTabProgress(tabId, {
        phase: "error",
        completed,
        total: validHandles.length,
        handle: info.handle,
        error: err.message
      });
    }
  }

  sendTabProgress(tabId, { phase: "done", completed, total: validHandles.length, stats, aborted: syncAbortFlag });
  return { ok: true, users: usersOut, stats, aborted: syncAbortFlag };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === "CFB_GET_CACHE") {
    getCachedUsers(msg.handles || [])
      .then((users) => sendResponse({ ok: true, users }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "CFB_SYNC") {
    const tabId = sender && sender.tab ? sender.tab.id : null;
    runSync(msg.handles || [], Boolean(msg.forceFull), tabId)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "CFB_ABORT_SYNC") {
    syncAbortFlag = true;
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "CFB_GET_RATING_HISTORY") {
    fetchRatingHistory(msg.handle, Boolean(msg.force))
      .then((history) => sendResponse({ ok: true, history }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "CFB_CLEAR_CACHE") {
    chrome.storage.local.get(null).then((all) => {
      const toRemove = Object.keys(all).filter(
        (k) => k.startsWith(CACHE_PREFIX) || k.startsWith(RATING_PREFIX)
      );
      return chrome.storage.local.remove(toRemove).then(() => toRemove.length);
    }).then((count) => {
      sendResponse({ ok: true, removed: count });
    }).catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "CFB_GET_STATS") {
    chrome.storage.local.get(null).then((all) => {
      const cachedUsers = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX)).length;
      const customHandles = Array.isArray(all.cfb_custom_handles) ? all.cfb_custom_handles.length : 0;
      const theme = all.cfb_theme || "light";
      sendResponse({ ok: true, cachedUsers, customHandles, theme });
    }).catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});
