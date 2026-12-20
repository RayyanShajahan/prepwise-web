/* PrepWise — optional student accounts (guest-first).
 *
 * Loaded on public pages. Guests are never blocked: everything below is
 * optional and fails silently back to guest mode.
 *
 *  - Guest progress: quiz results and viewed internships are kept on this
 *    device (localStorage), alongside the existing saved-internships list.
 *  - Accounts: sign-in goes straight to Supabase Auth with the publishable
 *    key; the session is kept under its own key (never the Admin session).
 *  - Merge: after sign-in, and only once the student has agreed for that
 *    account (automatically when they typed their password on this device,
 *    otherwise via a prompt showing the account email), unsynced guest
 *    records are sent once to /api/me/sync.
 *  - Sign-in links (#access_token=... from email or Google) are accepted
 *    only in the browser that started that sign-in, so a link someone else
 *    crafted cannot silently sign a visitor into a different account. Each record carries a stable id, so a repeated or
 *    interrupted sync can never duplicate anything, and local data is only
 *    marked as synced, never deleted.
 *
 * Exposes window.PrepWiseStudent. Pure helpers are exported for tests via
 * module.exports when loaded in Node.
 */
(function (root) {
  'use strict';

  const SESSION_KEY = 'prepwise_student_session';
  const GUEST_KEY = 'prepwise_guest_progress_v1';
  const SAVED_KEY = 'prepwise_saved_internships';
  const PENDING_KEY = 'prepwise_auth_pending';
  const OWNER_KEY = 'prepwise_data_owner';
  const WAITING_KEY = 'prepwise_pending_guest_v1';
  const PARKED_PREFIX = 'prepwise_account_v1:';
  const ACADEMY_KEY = 'prepwise_academy_v1';
  const EXAM_KEY = 'prepwise_exam_map_v1';
  const CODE_KEY = 'prepwise_code_v1';
  const DEVICE_KEYS = [GUEST_KEY, SAVED_KEY, ACADEMY_KEY, EXAM_KEY, CODE_KEY];
  const PENDING_FLOWS = ['signup', 'recovery', 'google'];
  const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000; // email links can take a while to open
  const MAX_ATTEMPTS = 200;
  const MAX_VIEWS = 300;
  const LISTING_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;

  // ---------------- Pure helpers (tested in Node) ----------------

  function newId() {
    const c = root.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID().replace(/-/g, '');
    let out = '';
    for (let i = 0; i < 32; i++) out += Math.floor(Math.random() * 16).toString(16);
    return out;
  }

  function emptyGuest() {
    return { version: 1, attempts: [], views: {} };
  }

  function parseGuest(raw) {
    try {
      const data = JSON.parse(raw || 'null');
      if (!data || data.version !== 1 || !Array.isArray(data.attempts) || typeof data.views !== 'object' || data.views === null) return emptyGuest();
      return data;
    } catch (error) {
      return emptyGuest();
    }
  }

  function addAttempt(guest, detail, id) {
    const attempt = {
      client_attempt_id: id || newId(),
      company_slug: String(detail.company_slug || '').toLowerCase(),
      category: detail.category || 'all',
      level: detail.level || 'all',
      question_count: detail.question_count,
      answered_count: detail.answered_count,
      correct_count: detail.correct_count,
      category_breakdown: detail.category_breakdown || {},
      completed_at: detail.completed_at || new Date().toISOString(),
      synced_to: null
    };
    guest.attempts.push(attempt);
    // Keep the newest records; synced ones are dropped first when trimming.
    while (guest.attempts.length > MAX_ATTEMPTS) {
      const syncedIndex = guest.attempts.findIndex((a) => a.synced_to);
      guest.attempts.splice(syncedIndex >= 0 ? syncedIndex : 0, 1);
    }
    return attempt;
  }

  function addView(guest, id, now) {
    if (!LISTING_ID.test(id || '')) return null;
    const at = now || new Date().toISOString();
    const view = guest.views[id];
    if (view) {
      view.last_viewed_at = at;
      view.view_count = Math.min((view.view_count || 1) + 1, 100000);
    } else {
      guest.views[id] = { first_viewed_at: at, last_viewed_at: at, view_count: 1, synced_to: null };
    }
    const ids = Object.keys(guest.views);
    if (ids.length > MAX_VIEWS) {
      ids.sort((a, b) => String(guest.views[a].last_viewed_at).localeCompare(String(guest.views[b].last_viewed_at)));
      ids.slice(0, ids.length - MAX_VIEWS).forEach((old) => { delete guest.views[old]; });
    }
    return guest.views[id];
  }

  /** Remembers that the student removed an internship on this device, and when. */
  function markRemoved(guest, id, at) {
    if (!LISTING_ID.test(id || '')) return;
    guest.removed_saved = guest.removed_saved || {};
    guest.removed_saved[id] = at || new Date().toISOString();
  }

  function markSaved(guest, id) {
    if (guest.removed_saved) delete guest.removed_saved[id];
  }

  /**
   * What a sign-in should send. Saved internships use a three-way merge against
   * the list last agreed with THIS account (`saved_synced`):
   *   - added on this device since then  -> sent as additions
   *   - removed on this device (tombstone or missing from the agreed list)
   *                                       -> sent as removals with a time
   * Anything the account removed elsewhere is simply not re-sent, so it stays removed.
   */
  function buildSyncPayload(guest, savedIds, userId) {
    const local = (savedIds || []).filter((id) => LISTING_ID.test(id));
    const base = guest.saved_synced && guest.saved_synced.user_id === userId ? guest.saved_synced : null;
    const tombstones = guest.removed_saved || {};
    const removed = Object.entries(tombstones)
      .filter(([id]) => !local.includes(id))
      .map(([listing_id, removed_at]) => ({ listing_id, removed_at }));
    if (base) {
      (base.ids || []).forEach((id) => {
        if (!local.includes(id) && !tombstones[id]) removed.push({ listing_id: id, removed_at: base.at });
      });
    }
    return {
      quiz_attempts: guest.attempts.filter((a) => !a.synced_to).map((a) => {
        const { synced_to, ...rest } = a;
        return rest;
      }),
      saved_internships: base ? local.filter((id) => !(base.ids || []).includes(id)) : local,
      removed_internships: removed,
      opportunity_views: Object.entries(guest.views)
        .filter(([, v]) => !v.synced_to)
        .map(([listing_id, v]) => ({ listing_id, first_viewed_at: v.first_viewed_at, last_viewed_at: v.last_viewed_at, view_count: v.view_count }))
    };
  }

  /**
   * Applies the server's answer. The account's list becomes the device list,
   * plus anything saved on the device while the sync was in flight. Quiz
   * results and views are only marked as synced, never deleted.
   */
  function applySyncResult(guest, currentLocal, result, userId, payload, sentLocal, now) {
    if (!result || !Array.isArray(result.saved_internships)) return (currentLocal || []).slice();
    const merged = new Set((result.merged && result.merged.quiz_attempts) || []);
    guest.attempts.forEach((a) => { if (merged.has(a.client_attempt_id)) a.synced_to = userId; });
    if (result.merged && result.merged.opportunity_views > 0) {
      ((payload && payload.opportunity_views) || []).forEach((v) => { if (guest.views[v.listing_id]) guest.views[v.listing_id].synced_to = userId; });
    }
    const sentRemovals = (payload && payload.removed_internships) || [];
    sentRemovals.forEach((r) => {
      if (guest.removed_saved && guest.removed_saved[r.listing_id] === r.removed_at) delete guest.removed_saved[r.listing_id];
    });
    const final = [];
    const before = new Set(sentLocal || []);
    const removedDuringSync = new Set(Object.keys(guest.removed_saved || {}));
    [...result.saved_internships, ...(currentLocal || []).filter((id) => !before.has(id))].forEach((id) => {
      if (LISTING_ID.test(id) && !final.includes(id) && !removedDuringSync.has(id)) final.push(id);
    });
    guest.saved_synced = { user_id: userId, ids: final.slice(), at: now || new Date().toISOString() };
    return final;
  }

  function parseAuthHash(hash) {
    const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    if (params.get('error_description') || params.get('error')) {
      return { error: params.get('error_description') || params.get('error') };
    }
    const access = params.get('access_token');
    const refresh = params.get('refresh_token');
    if (!access || !refresh) return null;
    const expiresIn = Number(params.get('expires_in') || 3600);
    return {
      session: { access_token: access, refresh_token: refresh, expires_at: Math.floor(Date.now() / 1000) + expiresIn },
      type: params.get('type') || 'signin'
    };
  }

  /** A sign-in link is only honoured if this browser started a matching flow recently. */
  function redirectAllowed(pending, parsedType, nowMs = Date.now()) {
    if (!pending || typeof pending !== 'object' || !PENDING_FLOWS.includes(pending.flow)) return false;
    const age = nowMs - Number(pending.at);
    if (!Number.isFinite(age) || age < 0 || age > PENDING_MAX_AGE_MS) return false;
    // A password-reset link must come from a reset this browser asked for, and vice versa.
    return (parsedType === 'recovery') === (pending.flow === 'recovery');
  }

  // ----- Whose data is in this browser -----
  // The usual keys hold the current owner's data: a signed-in account, or the guest.
  // Other people's data is moved out of them. `store` is { get, set, remove }.

  const object = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  function readJson(text) { try { return JSON.parse(text); } catch (e) { return null; } }
  const listIn = (text) => { const v = readJson(text); return Array.isArray(v) ? v : []; };

  function takeDevice(store) {
    const snapshot = {};
    DEVICE_KEYS.forEach((key) => {
      const value = store.get(key);
      if (value !== null) { snapshot[key] = value; store.remove(key); }
    });
    return snapshot;
  }
  function putDevice(store, snapshot) {
    DEVICE_KEYS.forEach((key) => { if (typeof snapshot[key] === 'string') store.set(key, snapshot[key]); });
  }

  function summarise(snapshot) {
    const guest = parseGuest(snapshot[GUEST_KEY]);
    const academy = object(readJson(snapshot[ACADEMY_KEY]));
    const exams = Object.values(object(readJson(snapshot[EXAM_KEY])))
      .filter((e) => e && typeof e === 'object' && (Object.keys(object(e.marks)).length || e.date));
    const counts = {
      attempts: guest.attempts.length,
      saved: listIn(snapshot[SAVED_KEY]).length,
      lessons: new Set([...Object.keys(object(academy.done)), ...Object.keys(object(academy.cards))]).size,
      exercises: Object.keys(object(readJson(snapshot[CODE_KEY]))).length
    };
    const any = Object.values(counts).some(Boolean) || exams.length > 0 || Object.keys(guest.views).length > 0;
    return { counts, any };
  }

  /** Adds guest data to the account's data. The account's own values always win. */
  function mergeSnapshots(mine, extra) {
    const out = { ...mine };
    const cards = [];
    const both = (key) => [object(readJson(extra[key])), object(readJson(mine[key]))];

    const account = parseGuest(mine[GUEST_KEY]);
    const guest = parseGuest(extra[GUEST_KEY]);
    const known = new Set(account.attempts.map((a) => a.client_attempt_id));
    account.attempts = account.attempts.concat(guest.attempts.filter((a) => !known.has(a.client_attempt_id))).slice(-MAX_ATTEMPTS);
    account.views = { ...guest.views, ...account.views };
    // Guest removals are dropped on purpose: they must not delete the account's saved items.
    out[GUEST_KEY] = JSON.stringify(account);
    out[SAVED_KEY] = JSON.stringify([...new Set([...listIn(mine[SAVED_KEY]), ...listIn(extra[SAVED_KEY])])]);

    if (extra[ACADEMY_KEY]) {
      const [x, y] = both(ACADEMY_KEY);
      const merged = { ...x, ...y, done: { ...object(x.done), ...object(y.done) }, cards: { ...object(y.cards) }, last: y.last || x.last || null };
      Object.entries(object(x.cards)).forEach(([lesson, marks]) => {
        const own = object(merged.cards[lesson]);
        Object.entries(object(marks)).forEach(([card, mark]) => { if (!(card in own)) cards.push({ lesson, card: Number(card), mark }); });
        merged.cards[lesson] = { ...object(marks), ...own };
      });
      out[ACADEMY_KEY] = JSON.stringify(merged);
    }

    if (extra[EXAM_KEY]) {
      const [x, y] = both(EXAM_KEY);
      const merged = { ...x, ...y };
      Object.entries(x).forEach(([id, from]) => {
        const own = y[id];
        if (!from || typeof from !== 'object' || !own) return; // copied as is: the exam map uploads it
        const marks = { ...own.marks };
        const pending = { ...own.pending };
        Object.entries(object(from.marks)).forEach(([topic, status]) => {
          if (!marks[topic]) { marks[topic] = status; pending[topic] = true; }
        });
        merged[id] = { ...own, marks, pending, date: own.date || from.date || '', datePending: Boolean(own.datePending || (!own.date && from.date)) };
      });
      out[EXAM_KEY] = JSON.stringify(merged);
    }

    if (extra[CODE_KEY]) {
      const [x, y] = both(CODE_KEY);
      const merged = { ...x };
      Object.entries(y).forEach(([id, own]) => {
        merged[id] = x[id] ? { ...x[id], ...own, solved: Boolean(x[id].solved || own.solved) } : own;
      });
      out[CODE_KEY] = JSON.stringify(merged);
    }
    return { out, cards };
  }

  /** The account leaves this browser; any guest data still undecided comes back. */
  function releaseDevice(store, sentEverything) {
    const owner = store.get(OWNER_KEY);
    if (!owner) return false;
    const mine = takeDevice(store);
    // Once everything has reached the account, only code drafts (never uploaded) need keeping.
    const keep = sentEverything ? (mine[CODE_KEY] ? { [CODE_KEY]: mine[CODE_KEY] } : {}) : mine;
    if (Object.keys(keep).length) store.set(PARKED_PREFIX + owner, JSON.stringify(keep));
    putDevice(store, object(readJson(store.get(WAITING_KEY))));
    store.remove(WAITING_KEY);
    store.remove(OWNER_KEY);
    return true;
  }

  /** An account arrives: guest data waits for a decision, the account gets back what was kept for it. */
  function claimDevice(store, userId) {
    const owner = store.get(OWNER_KEY);
    if (!userId || owner === userId) return false;
    if (owner) releaseDevice(store, false);
    const guest = takeDevice(store);
    if (summarise(guest).any) store.set(WAITING_KEY, JSON.stringify(guest));
    putDevice(store, object(readJson(store.get(PARKED_PREFIX + userId))));
    store.remove(PARKED_PREFIX + userId);
    store.set(OWNER_KEY, userId);
    return true;
  }

  /** Browsers used before ownership was recorded: find the account that synced the data. */
  function adoptLegacy(store) {
    if (store.get(OWNER_KEY)) return;
    const guest = parseGuest(store.get(GUEST_KEY));
    const owner = (guest.saved_synced && guest.saved_synced.user_id)
      || (guest.attempts.find((a) => a.synced_to) || {}).synced_to
      || (Object.values(guest.views).find((v) => v && v.synced_to) || {}).synced_to
      || (Object.values(object(readJson(store.get(EXAM_KEY)))).find((e) => e && e.owner) || {}).owner;
    if (owner) store.set(OWNER_KEY, owner);
  }

  function guestWaiting(store) {
    const waiting = readJson(store.get(WAITING_KEY));
    return waiting ? summarise(waiting).counts : null;
  }

  function decideGuest(store, add) {
    const waiting = object(readJson(store.get(WAITING_KEY)));
    store.remove(WAITING_KEY);
    if (!add) return { cards: [] };
    const { out, cards } = mergeSnapshots(takeDevice(store), waiting);
    putDevice(store, out);
    return { cards };
  }

  // The floating coach is allowed only on pages listed here, so a new page never gets it by accident.
  // Never add pages where students answer questions (quiz, academy) or sign in (account).
  const COACH_PAGES = ['', 'index', 'companies', 'company', 'internships', 'dashboard', 'profile', 'journey', 'exams', 'code',
    'about', 'contact', 'privacy', 'terms', 'disclaimer'];
  function coachWidgetAllowed(pathname, disabled) {
    return !disabled && COACH_PAGES.includes(String(pathname).toLowerCase().replace(/^\/+|\/+$/g, '').replace(/\.html$/, ''));
  }

  const pure = { coachWidgetAllowed, newId, emptyGuest, parseGuest, addAttempt, addView, markRemoved, markSaved, buildSyncPayload, applySyncResult, parseAuthHash,
    redirectAllowed, adoptLegacy, claimDevice, releaseDevice, guestWaiting, decideGuest };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = pure;
    return;
  }

  // ---------------- Browser runtime ----------------

  const storage = {
    get(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } },
    set(key, value) { try { root.localStorage.setItem(key, value); return true; } catch (e) { return false; } },
    remove(key) { try { root.localStorage.removeItem(key); } catch (e) { /* ignore */ } }
  };

  let configPromise = null;
  function loadConfig() {
    if (!configPromise) {
      configPromise = fetch('/api/config', { headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}));
    }
    return configPromise;
  }

  async function authConfig() {
    const config = await loadConfig();
    const url = (config.studentAuthUrl || config.supabaseUrl || '').replace(/\/$/, '');
    const key = config.studentPublishableKey || config.supabasePublishableKey || config.supabaseAnonKey || '';
    return { enabled: Boolean(config.studentAccountsEnabled && url && key), url, key, google: Boolean(config.studentGoogleEnabled) };
  }

  function readSession() {
    try {
      const s = JSON.parse(storage.get(SESSION_KEY) || 'null');
      return s && s.access_token && s.refresh_token ? s : null;
    } catch (e) { return null; }
  }

  function announceSavedChanged() {
    try { root.dispatchEvent(new CustomEvent('prepwise:saved-internships-synced')); } catch (e) { /* ignore */ }
  }

  // The study pages hold progress in memory and would write it back after the account has left.
  function reloadStudyPage() {
    if (['academy', 'playground', 'examMap'].some((id) => document.getElementById(id))) root.location.reload();
  }

  function writeSession(session) {
    if (session) storage.set(SESSION_KEY, JSON.stringify(session)); else storage.remove(SESSION_KEY);
    if (!session && releaseDevice(storage, false)) { announceSavedChanged(); reloadStudyPage(); }
    if (session && session.user && session.user.id && claimDevice(storage, session.user.id)) announceSavedChanged();
    try { root.dispatchEvent(new CustomEvent('prepwise:auth-changed', { detail: { signedIn: Boolean(session) } })); } catch (e) { /* ignore */ }
  }

  async function authRequest(path, { method = 'POST', body, token } = {}) {
    const cfg = await authConfig();
    if (!cfg.enabled) throw new Error('Student accounts are not available yet.');
    const response = await fetch(`${cfg.url}/auth/v1/${path}`, {
      method,
      headers: { apikey: cfg.key, Authorization: `Bearer ${token || cfg.key}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = payload.error_description || payload.msg || payload.message || 'Request failed';
      throw new Error(friendlyAuthError(message));
    }
    return payload;
  }

  function friendlyAuthError(message) {
    const m = String(message).toLowerCase();
    if (m.includes('invalid login')) return 'Email or password is incorrect.';
    if (m.includes('email not confirmed')) return 'Confirm your email first. Check your inbox for the link.';
    if (m.includes('already registered') || m.includes('already been registered')) return 'An account with this email already exists. Sign in instead.';
    if (m.includes('signups not allowed') || m.includes('signup is disabled')) return 'New accounts are not open yet.';
    if (m.includes('rate limit')) return 'Too many attempts. Wait a minute and try again.';
    if (m.includes('password')) return message;
    return 'Something went wrong. Try again.';
  }

  function toSession(payload) {
    return {
      access_token: payload.access_token,
      refresh_token: payload.refresh_token,
      expires_at: payload.expires_at || Math.floor(Date.now() / 1000) + Number(payload.expires_in || 3600),
      user: payload.user ? { id: payload.user.id, email: payload.user.email, created_at: payload.user.created_at } : null
    };
  }

  let refreshing = null;
  async function getSession() {
    const session = readSession();
    if (!session) return null;
    if (session.expires_at - 60 > Date.now() / 1000) return session;
    if (!refreshing) {
      refreshing = authRequest('token?grant_type=refresh_token', { body: { refresh_token: session.refresh_token } })
        .then((payload) => { const next = { ...toSession(payload), user: toSession(payload).user || session.user }; writeSession(next); return next; })
        .catch(() => { writeSession(null); return null; })
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  async function ensureUser(session) {
    if (session.user && session.user.id) return session;
    const user = await authRequest('user', { method: 'GET', token: session.access_token });
    const next = { ...session, user: { id: user.id, email: user.email } };
    writeSession(next);
    return next;
  }

  async function api(path, { method = 'GET', body } = {}) {
    const session = await getSession();
    if (!session) throw Object.assign(new Error('Sign in required'), { status: 401 });
    const response = await fetch(`/api/me/${path}`, {
      method,
      headers: { Authorization: `Bearer ${session.access_token}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401) writeSession(null);
    if (!response.ok) throw Object.assign(new Error(payload.error || 'Request failed'), { status: response.status, field: payload.field });
    return payload;
  }

  function guest() { return parseGuest(storage.get(GUEST_KEY)); }
  function saveGuest(data) { storage.set(GUEST_KEY, JSON.stringify(data)); }
  function savedIds() {
    try { const ids = JSON.parse(storage.get(SAVED_KEY) || '[]'); return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []; } catch (e) { return []; }
  }

  function startRedirectFlow(flow) {
    storage.set(PENDING_KEY, JSON.stringify({ flow, at: Date.now() }));
  }
  function takePendingFlow() {
    let pending = null;
    try { pending = JSON.parse(storage.get(PENDING_KEY) || 'null'); } catch (e) { pending = null; }
    storage.remove(PENDING_KEY);
    return pending;
  }

  let syncPromise = null;

  async function syncGuestProgress({ onlyIfNeeded = false } = {}) {
    if (syncPromise) return syncPromise;
    syncPromise = (async () => {
      let session = await getSession();
      if (!session) return null;
      session = await ensureUser(session);
      if (storage.get(OWNER_KEY) !== session.user.id) return null; // only the owner's own data is sent
      const data = guest();
      const sentLocal = savedIds();
      const payload = buildSyncPayload(data, sentLocal, session.user.id);
      const nothingNew = !payload.quiz_attempts.length && !payload.opportunity_views.length &&
        !payload.saved_internships.length && !payload.removed_internships.length &&
        data.saved_synced && data.saved_synced.user_id === session.user.id;
      if (onlyIfNeeded && nothingNew) return null;
      const result = await api('sync', { method: 'POST', body: payload });
      if (storage.get(OWNER_KEY) !== session.user.id) return result; // signed out meanwhile
      const fresh = guest(); // re-read: other tabs may have changed things meanwhile
      const finalList = applySyncResult(fresh, savedIds(), result, session.user.id, payload, sentLocal);
      saveGuest(fresh);
      storage.set(SAVED_KEY, JSON.stringify(finalList));
      announceSavedChanged();
      return result;
    })().finally(() => { syncPromise = null; });
    return syncPromise;
  }

  // ----- Event bridge from quiz.js / internships.js -----
  root.addEventListener('prepwise:quiz-complete', async (event) => {
    const data = guest();
    const attempt = addAttempt(data, event.detail || {});
    saveGuest(data);
    const session = readSession();
    if (!session || !(await authConfig()).enabled) return;
    const wrong = event.detail?.wrong;
    if (Array.isArray(wrong) && wrong.length) {
      api('quiz-mistakes', { method: 'POST', body: { company: attempt.company_slug, items: wrong } }).catch(() => null);
    }
    try {
      const { synced_to, ...body } = attempt;
      await api('quiz-attempts', { method: 'POST', body });
      const s = await ensureUser(await getSession());
      const latest = guest();
      latest.attempts.forEach((a) => { if (a.client_attempt_id === attempt.client_attempt_id) a.synced_to = s.user.id; });
      saveGuest(latest);
    } catch (e) { /* stays unsynced; merged at next sign-in */ }
  });

  root.addEventListener('prepwise:opportunity-view', async (event) => {
    const id = event.detail && event.detail.id;
    const data = guest();
    if (!addView(data, id)) return;
    saveGuest(data);
    if (!readSession() || !(await authConfig()).enabled) return;
    try {
      await api('views', { method: 'POST', body: { listing_id: id } });
      const s = await ensureUser(await getSession());
      const latest = guest();
      if (latest.views[id]) { latest.views[id].synced_to = s.user.id; saveGuest(latest); }
    } catch (e) { /* ignore */ }
  });

  root.addEventListener('prepwise:saved-internships-changed', async (event) => {
    const detail = event.detail || {};
    if (!LISTING_ID.test(detail.id || '')) return;
    // Always remember removals on the device, signed in or not.
    const data = guest();
    if (detail.saved) markSaved(data, detail.id); else markRemoved(data, detail.id);
    saveGuest(data);
    if (!readSession() || !(await authConfig()).enabled) return;
    try {
      if (detail.saved) await api('saved-internships', { method: 'POST', body: { listing_id: detail.id } });
      else await api(`saved-internships?listing_id=${encodeURIComponent(detail.id)}`, { method: 'DELETE' });
      // The account now agrees with the device for this listing.
      const s = await ensureUser(await getSession());
      const latest = guest();
      if (latest.saved_synced && latest.saved_synced.user_id === s.user.id) {
        const ids = new Set(latest.saved_synced.ids || []);
        if (detail.saved) ids.add(detail.id); else ids.delete(detail.id);
        latest.saved_synced.ids = [...ids];
      }
      if (!detail.saved && latest.removed_saved) delete latest.removed_saved[detail.id];
      saveGuest(latest);
    } catch (e) { /* kept on the device; the next sync applies it */ }
  });

  root.addEventListener('prepwise:application-click', async (event) => {
    const id = event.detail && event.detail.id;
    if (!LISTING_ID.test(id || '') || !readSession() || !(await authConfig()).enabled) return;
    try { await api('application-clicks', { method: 'POST', body: { listing_id: id } }); } catch (e) { /* ignore */ }
  });

  // ----- Navigation link -----
  async function renderNavLink() {
    const cfg = await authConfig();
    if (!cfg.enabled) return;
    const signedIn = Boolean(readSession());
    const menus = [document.getElementById('navMenu'), document.getElementById('lpNavLinks')].filter(Boolean);
    menus.forEach((menu) => {
      let link = menu.querySelector('[data-student-nav]');
      if (!link) {
        link = document.createElement('a');
        link.setAttribute('data-student-nav', '');
        link.className = 'student-nav-link';
        const cta = menu.querySelector('.lp-nav-cta');
        menu.insertBefore(link, cta || null);
      }
      link.href = signedIn ? 'dashboard.html' : 'account.html';
      link.textContent = signedIn ? 'My PrepWise' : 'Sign in';
      if (/\/(dashboard|profile|account)(\.html)?$/.test(root.location.pathname)) link.classList.add('active');
    });
  }

  async function signIn(email, password) {
    const payload = await authRequest('token?grant_type=password', { body: { email, password } });
    const session = toSession(payload);
    writeSession(session);
    await syncGuestProgress().catch(() => null);
    return true;
  }

  // Sign-up funnel (first-party, only with analytics consent). Never carries an email or id.
  const SOURCE_KEY = 'prepwise_signup_source';
  async function funnel(name, details = {}) {
    try {
      await root.prepwiseAnalyticsReady;
      const source = root.sessionStorage.getItem(SOURCE_KEY) || undefined;
      root.prepwiseTrack?.(name, { source, ...details });
    } catch (e) { /* analytics must never block the account */ }
  }

  /** A visit by a signed-in student on a later day than the account was made. */
  function trackReturn() {
    const created = readSession()?.user?.created_at;
    if (created && new Date(created).toDateString() !== new Date().toDateString()) funnel('student_return');
  }

  async function signUp(email, password) {
    funnel('signup_start', { method: 'email' });
    const redirect = `${root.location.origin}/account.html`;
    startRedirectFlow('signup'); // the confirmation link is only accepted in this browser
    const payload = await authRequest(`signup?redirect_to=${encodeURIComponent(redirect)}`, { body: { email, password } });
    if (payload.access_token) {
      storage.remove(PENDING_KEY);
      const session = toSession(payload);
      writeSession(session);
      funnel('signup_complete', { method: 'email' });
      await syncGuestProgress().catch(() => null);
      return { signedIn: true };
    }
    return { signedIn: false, confirmEmail: true };
  }

  /** Sends what has not reached the account yet. Throws if any of it cannot be sent. */
  async function sendUnsent() {
    await syncGuestProgress();
    for (const [exam, entry] of Object.entries(object(readJson(storage.get(EXAM_KEY))))) {
      if (!entry || typeof entry !== 'object') continue;
      for (const topic of Object.keys(object(entry.pending))) {
        await api('exam-plan', { method: 'PUT', body: { exam, topic, status: (entry.marks && entry.marks[topic]) || 'none' } });
      }
      if (entry.datePending && entry.date) await api('exam-plan', { method: 'PUT', body: { exam, date: entry.date } });
    }
  }

  async function signOut() {
    const session = readSession();
    let sent = false;
    if (session) {
      try { await sendUnsent(); sent = true; } catch (e) { /* kept for this account until it signs in again */ }
    }
    if (releaseDevice(storage, sent)) announceSavedChanged();
    writeSession(null);
    if (session) { try { await authRequest('logout', { token: session.access_token }); } catch (e) { /* ignore */ } }
  }

  async function recover(email) {
    const redirect = `${root.location.origin}/account.html`;
    startRedirectFlow('recovery');
    await authRequest(`recover?redirect_to=${encodeURIComponent(redirect)}`, { body: { email } });
  }

  async function updatePassword(password) {
    const session = await getSession();
    if (!session) throw new Error('Open the reset link from your email again.');
    await authRequest('user', { method: 'PUT', body: { password }, token: session.access_token });
  }

  async function googleSignInUrl() {
    const cfg = await authConfig();
    if (!cfg.enabled || !cfg.google) return null;
    return `${cfg.url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(`${root.location.origin}/account.html`)}`;
  }

  /** Call right before sending the browser to Google sign-in. */
  function beginGoogleSignIn() { startRedirectFlow('google'); }

  /**
   * Handles the #access_token=... redirect from email links and Google sign-in.
   * Refused unless this browser started that sign-in (login-CSRF protection),
   * and never merges guest data by itself: the dashboard asks first.
   */
  async function consumeRedirect() {
    const parsed = parseAuthHash(root.location.hash);
    if (!parsed) return null;
    root.history.replaceState(null, '', root.location.pathname + root.location.search);
    const pending = takePendingFlow();
    if (parsed.error) return { error: parsed.error };
    if (!(await authConfig()).enabled) return null;
    if (!redirectAllowed(pending, parsed.type)) {
      return { error: 'For your safety, sign-in links only work in the browser where you asked for them. Sign in with your email and password here instead.' };
    }
    writeSession(parsed.session);
    try { await ensureUser(parsed.session); } catch (e) { writeSession(null); return { error: 'That link has expired. Sign in or request a new one.' }; }
    await syncGuestProgress().catch(() => null); // brings the account's saved list to this device
    if (parsed.type === 'signup') funnel('signup_complete', { method: 'email' });
    else if (pending.flow === 'google') {
      // Google signs in and signs up through one button; a brand-new account is a sign-up.
      const user = await authRequest('user', { method: 'GET', token: parsed.session.access_token }).catch(() => null);
      if (user && Date.now() - Date.parse(user.created_at) < 10 * 60 * 1000) funnel('signup_complete', { method: 'google' });
    }
    return { type: parsed.type };
  }

  async function uploadFile(kind, file) {
    const cfg = await authConfig();
    const session = await ensureUser(await getSession());
    if (!session) throw new Error('Sign in required');
    const isResume = kind === 'resume';
    const types = isResume ? { 'application/pdf': 'pdf' } : { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    const ext = types[file.type];
    if (!ext) throw new Error(isResume ? 'Upload a PDF file.' : 'Upload a JPG, PNG or WebP image.');
    const limit = isResume ? 5 * 1024 * 1024 : 1024 * 1024;
    if (file.size > limit) throw new Error(isResume ? 'Resume must be 5 MB or smaller.' : 'Photo must be 1 MB or smaller.');
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (isResume && String.fromCharCode(...head) !== '%PDF') throw new Error('That file is not a valid PDF.');
    const bucket = isResume ? 'student-resumes' : 'student-avatars';
    const objectPath = `${session.user.id}/${isResume ? 'resume.pdf' : `avatar.${ext}`}`;
    const response = await fetch(`${cfg.url}/storage/v1/object/${bucket}/${objectPath}`, {
      method: 'POST',
      headers: { apikey: cfg.key, Authorization: `Bearer ${session.access_token}`, 'Content-Type': file.type, 'x-upsert': 'true' },
      body: file
    });
    if (!response.ok) throw new Error('Upload failed. Try again.');
    return api('profile-files', { method: 'PUT', body: { kind, present: true, ext } });
  }

  async function fileUrl(kind, path) {
    if (!path) return null;
    const cfg = await authConfig();
    const session = await getSession();
    const bucket = kind === 'resume' ? 'student-resumes' : 'student-avatars';
    const response = await fetch(`${cfg.url}/storage/v1/object/sign/${bucket}/${path}`, {
      method: 'POST',
      headers: { apikey: cfg.key, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 300 })
    });
    const payload = await response.json().catch(() => ({}));
    return response.ok && payload.signedURL ? `${cfg.url}/storage/v1${payload.signedURL}` : null;
  }

  const coachAllowed = () => coachWidgetAllowed(root.location.pathname, Boolean(document.body && document.body.hasAttribute('data-no-coach')));

  // The floating coach's files are fetched only for a signed-in student on an allowed page.
  let coachLoading = false;
  function loadCoachWidget() {
    if (coachLoading || !readSession() || !coachAllowed()) return;
    coachLoading = true;
    const add = (src) => new Promise((done, fail) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = done;
      script.onerror = fail;
      document.head.appendChild(script);
    });
    (root.PrepWiseCoach ? Promise.resolve() : add('js/coach.js?v=2.0'))
      .then(() => add('js/coach-widget.js?v=1.0'))
      .catch(() => { coachLoading = false; });
  }

  // Quiz guard: while a quiz is on screen (body[data-quiz-active]) this tab holds a
  // shared Web Lock, and the coach in every tab pauses. The browser drops the lock
  // when the tab closes or crashes; an untouched quiz gives it up after a while.
  const QUIZ_LOCK = 'prepwise-quiz-active';
  const QUIZ_IDLE_MS = 20 * 60 * 1000;
  let quizLetGo = null;
  let quizIdle = null;

  function holdQuiz(on) {
    if (on === Boolean(quizLetGo) || !root.navigator.locks) return;
    if (!on) { quizLetGo(); quizLetGo = null; return; }
    const held = new Promise((done) => { quizLetGo = done; });
    root.navigator.locks.request(QUIZ_LOCK, { mode: 'shared' }, () => held).catch(() => {});
  }

  function syncQuiz() {
    clearTimeout(quizIdle);
    const on = Boolean(document.body && document.body.hasAttribute('data-quiz-active'));
    holdQuiz(on);
    if (on) quizIdle = setTimeout(() => holdQuiz(false), QUIZ_IDLE_MS);
  }

  function watchQuiz() {
    if (!document.body || typeof MutationObserver === 'undefined') return;
    new MutationObserver(syncQuiz).observe(document.body, { attributes: true, attributeFilter: ['data-quiz-active'] });
    ['pointerdown', 'keydown'].forEach((type) => document.addEventListener(type, () => { if (document.body.hasAttribute('data-quiz-active')) syncQuiz(); }, true));
    root.addEventListener('pagehide', () => holdQuiz(false));
    root.addEventListener('pageshow', syncQuiz);
    syncQuiz();
  }

  async function quizRunning() {
    if (!root.navigator.locks) return false;
    try { return (await root.navigator.locks.query()).held.some((lock) => lock.name === QUIZ_LOCK); } catch (e) { return false; }
  }

  // A guest's finished quiz is kept on this device; an account keeps it everywhere.
  async function inviteGuest(box) {
    if (!box || !(await authConfig()).enabled || readSession()) return;
    box.innerHTML = '<div class="guest-save"><p><strong>Keep this result.</strong> It is saved on this device only. A free account keeps your quiz history, shows your weaker areas and works on any device.</p><a class="quiz-btn quiz-btn-primary" href="account.html?mode=signup">Create a free account</a></div>';
    box.querySelector('a').addEventListener('click', () => {
      try { root.sessionStorage.setItem(SOURCE_KEY, 'quiz_invite'); } catch (e) { /* ignore */ }
      funnel('quiz_invite_click', { source: 'quiz_invite' });
    });
    funnel('quiz_invite_shown', { source: 'quiz_invite' });
  }

  root.PrepWiseStudent = {
    coachAllowed,
    inviteGuest,
    quizRunning,
    authConfig, getSession, readSession, signIn, signUp, signOut, recover, updatePassword,
    googleSignInUrl, beginGoogleSignIn, consumeRedirect, syncGuestProgress, api, uploadFile, fileUrl,
    /** Guest data waiting for the student's decision, with the account email to show them. */
    async pendingMerge() {
      const session = await getSession();
      if (!session) return null;
      const s = await ensureUser(session);
      const waiting = guestWaiting(storage);
      return waiting ? { email: s.user.email || '', ...waiting } : null;
    },
    /** true adds the guest data to this account, false deletes it. */
    async decideMerge(agree) {
      const s = await ensureUser(await getSession());
      if (storage.get(OWNER_KEY) !== s.user.id) return null;
      const { cards } = decideGuest(storage, agree);
      if (!agree) return null;
      announceSavedChanged();
      for (const card of cards) await api('academy-progress', { method: 'PUT', body: card }).catch(() => null);
      return syncGuestProgress();
    },
    guestSummary() {
      const data = guest();
      return { attempts: data.attempts, unsynced: data.attempts.filter((a) => !a.synced_to).length, views: Object.keys(data.views).length, saved: savedIds().length };
    }
  };

  // Runs before the page scripts that follow, so they only ever read the current owner's data.
  adoptLegacy(storage);
  const current = readSession();
  if (current ? Boolean(current.user && claimDevice(storage, current.user.id)) : releaseDevice(storage, false)) announceSavedChanged();
  // The account changed in another tab: drop what this page still holds.
  root.addEventListener('storage', (e) => { if (e.key === OWNER_KEY && e.oldValue && e.oldValue !== e.newValue) reloadStudyPage(); });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderNavLink); else renderNavLink();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', trackReturn); else trackReturn();
  root.addEventListener('prepwise:auth-changed', renderNavLink);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loadCoachWidget); else loadCoachWidget();
  root.addEventListener('prepwise:auth-changed', loadCoachWidget);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchQuiz); else watchQuiz();
  // A returning signed-in student: merge anything recorded while signed out.
  if (readSession()) authConfig().then((cfg) => { if (cfg.enabled) syncGuestProgress({ onlyIfNeeded: true }).catch(() => null); });
})(typeof window !== 'undefined' ? window : globalThis);
