/* PrepWise — account, dashboard and profile pages.
 * Uses window.PrepWiseStudent (js/student.js). All user text is inserted with
 * textContent or escaped; nothing from the server is treated as markup.
 */
(function () {
  'use strict';

  const S = window.PrepWiseStudent;
  const page = document.body.dataset.accountPage;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const statusEl = () => $('#accountStatus');

  function setStatus(message, tone = 'info') {
    const el = statusEl();
    if (!el) return;
    el.textContent = message || '';
    el.dataset.tone = tone;
  }

  function show(state) {
    $$('[data-when]').forEach((el) => {
      el.hidden = el.dataset.when !== state;
    });
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function busy(form, on) {
    $$('button, input, select', form).forEach((el) => { if (!el.dataset.keepDisabled) el.disabled = on; });
  }

  const formatDate = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 254;

  // ------------------------------------------------------------------ account
  async function initAccount() {
    const cfg = await S.authConfig();
    if (!cfg.enabled) return show('unavailable');
    show('ready');

    const redirect = await S.consumeRedirect();
    if (redirect?.error) setStatus(redirect.error, 'error');
    if (redirect?.type === 'recovery') return openPanel('newPasswordForm');
    if (S.readSession()) { window.location.replace('dashboard.html'); return; }

    renderGuestSummary();
    const google = await S.googleSignInUrl();
    if (google) {
      $('#googleBtn').href = google; $('#googleBtn').hidden = false; $('#googleDivider').hidden = false;
      $('#googleBtn').addEventListener('click', () => {
        if (!$('#signUpForm').hidden) window.prepwiseTrack?.('signup_start', { method: 'google' });
        S.beginGoogleSignIn();
      });
    }

    $('#tabSignIn').addEventListener('click', () => openPanel('signInForm'));
    $('#tabSignUp').addEventListener('click', () => openPanel('signUpForm'));
    $('#forgotBtn').addEventListener('click', () => openPanel('recoverForm'));
    $('#backToSignIn').addEventListener('click', () => openPanel('signInForm'));

    // "Create a free account" links arrive on the sign-up tab, not the sign-in one.
    if (new URLSearchParams(window.location.search).get('mode') === 'signup') openPanel('signUpForm');

    handle('#signInForm', async (form) => {
      const { email, password } = credentials(form, false);
      await S.signIn(email, password);
      window.location.replace('dashboard.html');
    });
    handle('#signUpForm', async (form) => {
      const { email, password } = credentials(form, true);
      const result = await S.signUp(email, password);
      if (result.signedIn) window.location.replace('profile.html');
      else { form.reset(); setStatus('Check your email and open the confirmation link to finish creating your account.', 'success'); }
    });
    handle('#recoverForm', async (form) => {
      const email = form.email.value.trim();
      if (!validEmail(email)) throw new Error('Enter a valid email address.');
      await S.recover(email);
      setStatus('If an account exists for that email, a reset link is on its way.', 'success');
    });
    handle('#newPasswordForm', async (form) => {
      const password = form.password.value;
      if (password.length < 8) throw new Error('Use at least 8 characters.');
      await S.updatePassword(password);
      setStatus('Password updated. Taking you to your dashboard…', 'success');
      setTimeout(() => window.location.replace('dashboard.html'), 900);
    });
  }

  function credentials(form, isNew) {
    const email = form.email.value.trim();
    const password = form.password.value;
    if (!validEmail(email)) throw new Error('Enter a valid email address.');
    if (password.length < 8) throw new Error(isNew ? 'Use a password of at least 8 characters.' : 'Enter your password.');
    return { email, password };
  }

  function openPanel(id) {
    ['signInForm', 'signUpForm', 'recoverForm', 'newPasswordForm'].forEach((f) => { $('#' + f).hidden = f !== id; });
    $('#tabSignIn').setAttribute('aria-selected', String(id === 'signInForm'));
    $('#tabSignUp').setAttribute('aria-selected', String(id === 'signUpForm'));
    $('.acct-tabs').hidden = id === 'newPasswordForm' || id === 'recoverForm';
    setStatus('');
    const first = $('#' + id + ' input');
    if (first) first.focus();
  }

  function renderGuestSummary() {
    const g = S.guestSummary();
    const parts = [];
    if (g.attempts.length) parts.push(`${g.attempts.length} quiz result${g.attempts.length === 1 ? '' : 's'}`);
    if (g.saved) parts.push(`${g.saved} saved internship${g.saved === 1 ? '' : 's'}`);
    if (g.views) parts.push(`${g.views} viewed internship${g.views === 1 ? '' : 's'}`);
    $('#guestSummary').textContent = parts.length ? `This device has ${parts.join(', ')}.` : 'Nothing saved on this device yet. Take a quiz or save an internship and it will show here.';
  }

  function handle(selector, fn) {
    const form = $(selector);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      setStatus('');
      busy(form, true);
      try { await fn(form); } catch (error) { setStatus(error.message || 'Something went wrong.', 'error'); } finally { busy(form, false); }
    });
  }

  // ---------------------------------------------------------------- dashboard
  const COMPLETION = [
    ['full_name', 'Add your name'],
    ['college', 'Add your college'],
    ['degree', 'Add your degree and branch', (p) => p.degree && p.branch],
    ['graduation_year', 'Add your graduation year'],
    ['academic_year', 'Add your current year of study'],
    ['technical_skills', 'List at least 3 skills', (p) => (p.technical_skills || []).length >= 3],
    ['career_domains', 'Choose your career interests', (p) => (p.career_domains || []).length > 0],
    ['work_mode_preferences', 'Pick remote, hybrid or on-site', (p) => (p.work_mode_preferences || []).length > 0],
    ['target_companies', 'Add target companies', (p) => (p.target_companies || []).length > 0],
    ['resume_path', 'Upload your resume']
  ];

  function completion(profile) {
    const p = profile || {};
    const items = COMPLETION.map(([key, label, test]) => ({ label, done: Boolean(test ? test(p) : p[key]) }));
    return { items, percent: Math.round((items.filter((i) => i.done).length / items.length) * 100) };
  }

  let companies = [];
  async function loadCompanies() {
    if (companies.length) return companies;
    try {
      const r = await fetch('/api/companies', { headers: { Accept: 'application/json' } });
      const data = await r.json();
      companies = (Array.isArray(data) ? data : data.companies || []).filter((c) => c && c.id);
    } catch (e) { companies = []; }
    return companies;
  }
  const companyName = (slug) => (companies.find((c) => c.id === slug) || {}).shortName || (companies.find((c) => c.id === slug) || {}).name || slug.toUpperCase();

  // ------------------------------------------------------------------ For you (Phase 4)
  const O = window.PrepWiseOpportunities;
  const EL = window.PrepWiseEligibility;
  let listingsCache = null;
  async function loadListings() {
    if (listingsCache) return listingsCache;
    try { const r = await fetch('/api/internships', { headers: { Accept: 'application/json' } }); listingsCache = (await r.json()).listings || []; } catch (e) { listingsCache = []; }
    return listingsCache;
  }
  async function loadNews() {
    try { const r = await fetch('/api/news', { headers: { Accept: 'application/json' } }); const d = await r.json(); return Array.isArray(d) ? d : d.news || []; } catch (e) { return []; }
  }
  // Display names for follow slugs that have no company page (e.g. "razorpay").
  const listingCompanyNames = new Map();
  const displayCompany = (slug) => listingCompanyNames.get(slug) || companyName(slug);

  const dash = { profile: null, saved: new Set(), follows: [], forYou: null, tab: 'recommended', expanded: false };
  const FIRST_PAGE = 6;
  const SAFE_COLOR = /^#[0-9a-f]{3,8}$/i;
  const shortDate = (d) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  function oppCard(item, { showReason } = {}) {
    const l = item.listing;
    const a = item.assessment;
    const bg = SAFE_COLOR.test(l.logoBg || '') ? l.logoBg : '#eef0ff';
    const fg = SAFE_COLOR.test(l.logoColor || '') ? l.logoColor : '#3f3aa8';
    const chips = [];
    if (a.deadline && !a.closed) {
      const days = Math.ceil((a.deadline - Date.now()) / 86400000);
      chips.push(`<span class="fy-chip${days <= 7 ? ' is-soon' : ''}">Closes ${escapeHtml(shortDate(a.deadline))}</span>`);
    } else if (a.closed) chips.push('<span class="fy-chip is-closed">Deadline passed</span>');
    if (l.stipend) chips.push(`<span class="fy-chip">${escapeHtml(String(l.stipend).slice(0, 40))}</span>`);
    if (l.workMode) chips.push(`<span class="fy-chip">${escapeHtml(l.workMode)}</span>`);
    if (l.verificationStatus === 'verified') chips.push(`<span class="fy-chip is-verified" title="Checked against ${escapeHtml(l.sourceName || 'the source')}">Verified${l.lastVerifiedAt ? ` ${escapeHtml(shortDate(new Date(l.lastVerifiedAt)))}` : ''}</span>`);
    const reasons = a.factors.filter((f) => f.status !== 'unspecified').map((f) => `<li data-status="${escapeHtml(f.status)}">${escapeHtml(f.detail)}</li>`).join('');
    const notStated = a.factors.filter((f) => f.kind === 'requirement' && f.status === 'unspecified').map((f) => f.factor.replace('_', ' '));
    const saved = dash.saved.has(l.id);
    return `<li class="fy-card">
      <div class="fy-card-top">
        <span class="fy-logo" style="background:${bg};color:${fg}" aria-hidden="true">${escapeHtml(String(l.logo || l.company || '?').slice(0, 2))}</span>
        <span class="fy-card-main"><strong>${escapeHtml(l.title)}</strong><span class="dash-meta">${escapeHtml(l.company)} · ${escapeHtml(l.location || '')}</span></span>
      </div>
      ${showReason ? `<p class="fy-reason">${escapeHtml(showReason)}</p>` : ''}
      <div class="fy-chips"><span class="fy-label" data-label="${escapeHtml(a.label)}">${escapeHtml(a.labelText)}</span>${chips.join('')}</div>
      <details class="fy-why"><summary>Why this label</summary>
        <ul>${reasons || '<li>This listing states no eligibility requirements PrepWise can check.</li>'}</ul>
        ${notStated.length ? `<p class="dash-meta">Not stated by the listing: ${escapeHtml(notStated.join(', '))}.</p>` : ''}
        <p class="fy-disclaimer">${escapeHtml(a.disclaimer)}</p>
      </details>
      <div class="fy-actions">
        <a class="acct-link" href="internships.html?listing=${encodeURIComponent(l.id)}">View details</a>
        <button type="button" class="fy-save" data-save="${escapeHtml(l.id)}" aria-pressed="${saved}">${saved ? 'Saved' : 'Save'}</button>
      </div>
    </li>`;
  }

  const TABS = [
    ['recommended', 'Recommended', 'No listing matches every requirement it states yet. Fill in your profile, or check "Worth checking".'],
    ['deadlines', 'Deadlines', 'No saved, followed or recommended listing closes in the next three weeks.'],
    ['followed', 'Followed companies', 'Follow companies below to see their open listings here.'],
    ['saved', 'Saved', 'Tap Save on any listing to keep it here.'],
    ['prepareLater', 'Prepare for later', 'Nothing here: no listing is limited to a later year or batch than yours.'],
    ['worthChecking', 'Worth checking', 'Nothing to check right now.']
  ];

  function renderForYouPanel() {
    const f = dash.forYou;
    if (!f) return;
    $('#fyTabs').innerHTML = TABS.map(([key, label]) => {
      const count = f[key].length;
      return `<button type="button" role="tab" id="fy-tab-${key}" aria-selected="${dash.tab === key}" data-tab="${key}">${escapeHtml(label)} <span class="fy-count">${count}</span></button>`;
    }).join('');
    const [, , empty] = TABS.find(([key]) => key === dash.tab);
    const source = f[dash.tab];
    const hidden = dash.expanded ? 0 : Math.max(0, source.length - FIRST_PAGE);
    const cards = source.slice(0, hidden ? FIRST_PAGE : source.length).map((i) => {
      if (dash.tab === 'saved' && i.missing) return '<li class="fy-card is-closed"><strong>Listing no longer open</strong><span class="dash-meta">It was removed or closed by the employer.</span></li>';
      return oppCard(i, dash.tab === 'prepareLater' ? { showReason: i.assessment.prepareLater } : {});
    }).join('');
    $('#fyPanel').setAttribute('aria-labelledby', `fy-tab-${dash.tab}`);
    $('#fyPanel').innerHTML = cards
      ? `<ul class="fy-cards">${cards}</ul>${hidden ? `<button type="button" class="fy-more" data-more>Show ${hidden} more</button>` : ''}`
      : `<p class="dash-empty">${escapeHtml(empty)}</p>`;
  }

  function renderForYou(listings, news) {
    if (!O || !EL) return;
    listings.forEach((l) => { const slug = O.companySlugFor(l.company, companies); if (slug && !companies.some((c) => c.id === slug)) listingCompanyNames.set(slug, l.company); });
    dash.forYou = O.buildForYou({
      profile: dash.profile || {}, listings, companies, news,
      saved: [...dash.saved], follows: dash.follows.map((x) => x.company_slug)
    });
    const f = dash.forYou;
    if (!f.recommended.length && f.worthChecking.length && dash.tab === 'recommended') dash.tab = 'worthChecking';
    const gaps = f.gaps.slice(0, 3);
    $('#fyGaps').hidden = !gaps.length;
    $('#fyGaps').innerHTML = gaps.length
      ? `<span>Add your ${escapeHtml(gaps.map((g) => g.label).join(', '))} so PrepWise can check ${Math.max(...gaps.map((g) => g.listings))} more listing${Math.max(...gaps.map((g) => g.listings)) === 1 ? '' : 's'}.</span> <a class="acct-link" href="profile.html">Update profile</a>`
      : '';
    renderForYouPanel();
    $('#fyCompaniesWrap').hidden = !f.matchingCompanies.length;
    $('#fyCompanies').innerHTML = f.matchingCompanies.map((c) => `<li class="fy-company">
        <a href="company.html?id=${encodeURIComponent(c.company.id)}"><strong>${escapeHtml(c.company.shortName || c.company.name)}</strong></a>
        <span class="dash-meta">${escapeHtml(c.reasons.join(' · '))}</span>
        <span class="dash-meta">${c.openRoles ? `${c.openRoles} open listing${c.openRoles === 1 ? '' : 's'}` : 'No open listings right now'}</span>
        <a class="acct-link" href="quiz.html?company=${encodeURIComponent(c.company.id)}">Practise questions</a>
      </li>`).join('');
    $('#fyPlacementsWrap').hidden = !f.placements.length;
    $('#fyPlacements').innerHTML = f.placements.map((p) => `<li class="dash-saved"><span><strong>${escapeHtml(p.news.title)}</strong><span class="dash-meta">${escapeHtml([p.news.company, p.reason].filter(Boolean).join(' · '))}</span></span>${p.news.applyUrl && /^https:\/\//.test(p.news.applyUrl) ? `<a class="acct-link" href="${escapeHtml(p.news.applyUrl)}" target="_blank" rel="noopener noreferrer">Details</a>` : ''}</li>`).join('');
  }

  async function toggleSave(id) {
    const nowSaved = !dash.saved.has(id);
    let local = [];
    try { local = JSON.parse(localStorage.getItem('prepwise_saved_internships') || '[]'); } catch (e) { local = []; }
    local = nowSaved ? [...new Set([...local, id])] : local.filter((x) => x !== id);
    try { localStorage.setItem('prepwise_saved_internships', JSON.stringify(local)); } catch (e) { /* ignore */ }
    if (nowSaved) dash.saved.add(id); else dash.saved.delete(id);
    // Same path as the internships page: student.js records it on the account.
    window.dispatchEvent(new CustomEvent('prepwise:saved-internships-changed', { detail: { id, saved: nowSaved } }));
    renderForYou(listingsCache || [], dash.news || []);
  }

  function wireForYou() {
    $('#fyTabs').addEventListener('click', (e) => {
      const tab = e.target.closest('[data-tab]')?.dataset.tab;
      if (!tab) return;
      dash.tab = tab;
      dash.expanded = false;
      renderForYouPanel();
      $(`#fy-tab-${tab}`)?.focus();
    });
    $('#fyTabs').addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
      const keys = TABS.map(([k]) => k);
      const next = keys[(keys.indexOf(dash.tab) + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length];
      dash.tab = next;
      dash.expanded = false;
      renderForYouPanel();
      $(`#fy-tab-${next}`)?.focus();
    });
    $('#forYou').addEventListener('click', (e) => {
      if (e.target.closest('[data-more]')) {
        dash.expanded = true;
        renderForYouPanel();
        $$('#fyPanel .fy-card')[FIRST_PAGE]?.querySelector('a')?.focus();
        return;
      }
      const id = e.target.closest('[data-save]')?.dataset.save;
      if (id) toggleSave(id);
    });
    $('#notifBell').addEventListener('click', () => $('#notifTitle').scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  /** Asks the database to add in-app notifications for this student (needs migration 0012). */
  async function refreshNotifications() {
    const f = dash.forYou;
    const matches = f ? f.recommended.filter((i) => i.assessment.label === 'strong' || i.assessment.label === 'good').map((i) => i.listing.id).slice(0, 5) : []; // top 5 per visit keeps the centre quiet
    try { await S.api('notifications', { method: 'POST', body: { matches } }); } catch (e) { /* older database: nothing to refresh */ }
    try { renderNotifications((await S.api('notifications')).notifications); } catch (e) { /* keep current list */ }
  }

  async function initDashboard() {
    const cfg = await S.authConfig();
    if (!cfg.enabled) return show('unavailable');
    if (!(await S.getSession())) return show('signed-out');
    show('signed-in');
    $('#signOutBtn').addEventListener('click', async () => { await S.signOut(); window.location.replace('account.html'); });

    await showMergePrompt();
    await S.syncGuestProgress({ onlyIfNeeded: true }).catch(() => null);
    await loadCompanies();
    // Phase 5 progress (XP, streak, achievements). Optional and independent of the rest.
    if (window.PrepWiseProgress) window.PrepWiseProgress.init(S);

    const [profileRes, attemptsRes, progressRes, savedRes, followsRes, searchesRes, notifRes, openedRes, trackingRes, viewsRes] = await Promise.allSettled([
      S.api('profile'), S.api('quiz-attempts'), S.api('progress'), S.api('saved-internships'),
      S.api('follows'), S.api('saved-searches'), S.api('notifications'), S.api('application-clicks'),
      S.api('application-status'), S.api('views')
    ]);
    const value = (r, fallback) => (r.status === 'fulfilled' ? r.value : fallback);
    if ([profileRes, attemptsRes].every((r) => r.status === 'rejected')) setStatus('Could not load your data. Refresh to try again.', 'error');

    const { email, profile } = value(profileRes, {});
    $('#dashEmail').textContent = email || '';
    $('#dashGreeting').textContent = profile?.full_name ? `Hi, ${profile.full_name.split(' ')[0]}` : 'Your dashboard';
    const savedRows = value(savedRes, { saved: [] }).saved;
    dash.profile = profile || {};
    dash.saved = new Set(savedRows.map((r) => r.listing_id));
    dash.follows = value(followsRes, { follows: [] }).follows;
    const [listings, news] = await Promise.all([loadListings(), loadNews()]);
    dash.news = news;
    renderCompletion(profile);
    renderForYou(listings, news);
    renderAttempts(value(attemptsRes, { attempts: [] }).attempts, value(progressRes, { progress: [] }).progress);
    renderSaved(savedRows);
    renderOpened(value(openedRes, null)?.opened, value(trackingRes, null), value(viewsRes, { views: [] }).views);
    renderFollows(dash.follows);
    renderSearches(value(searchesRes, { searches: [] }).searches);
    renderNotifications(value(notifRes, { notifications: [] }).notifications);
    wireDashboardForms();
    wireForYou();
    refreshNotifications();
  }

  /** Asks before adding this device's guest history to the signed-in account. */
  async function showMergePrompt() {
    const box = $('#mergePrompt');
    const pending = await S.pendingMerge().catch(() => null);
    if (!box || !pending) return;
    const parts = [];
    if (pending.attempts) parts.push(`${pending.attempts} quiz result${pending.attempts === 1 ? '' : 's'}`);
    if (pending.saved) parts.push(`${pending.saved} saved internship${pending.saved === 1 ? '' : 's'}`);
    if (pending.lessons) parts.push(`${pending.lessons} academy lesson${pending.lessons === 1 ? '' : 's'}`);
    if (pending.exercises) parts.push(`${pending.exercises} coding exercise${pending.exercises === 1 ? '' : 's'}`);
    $('#mergeText').textContent = `${parts.length ? `This device has ${parts.join(', ')}` : 'This device has activity'} from before you signed in. Add it to ${pending.email || 'this account'}? Discard deletes it from this device.`;
    $('#mergeEmail').textContent = pending.email || 'this account';
    box.hidden = false;
    const done = (message) => { box.hidden = true; if (message) setStatus(message, 'success'); };
    $('#mergeYes').addEventListener('click', async () => {
      $('#mergeYes').disabled = true;
      try { await S.decideMerge(true); done('Added to your account.'); window.location.reload(); }
      catch (e) { $('#mergeYes').disabled = false; setStatus('Could not add it right now. Try again.', 'error'); }
    });
    $('#mergeNo').addEventListener('click', async () => { await S.decideMerge(false).catch(() => null); done('Discarded.'); });
    $('#mergeSignOut').addEventListener('click', async () => { await S.signOut(); window.location.replace('account.html'); });
  }

  function renderCompletion(profile) {
    const { items, percent } = completion(profile);
    $('#completePercent').textContent = percent;
    $('.dash-complete').classList.toggle('is-complete', percent === 100);
    $('#completeBar').style.width = percent + '%';
    $('.dash-meter').setAttribute('aria-valuenow', String(percent));
    $('#completeChecklist').innerHTML = items.map((i) => `<li class="${i.done ? 'is-done' : ''}"><span aria-hidden="true">${i.done ? '✓' : '○'}</span> ${escapeHtml(i.label)}${i.done ? '<span class="sr-only"> (done)</span>' : ''}</li>`).join('');
  }

  function renderAttempts(attempts, progress) {
    const list = $('#attemptList');
    if (!attempts.length) {
      list.innerHTML = '<li class="dash-empty">No quiz results yet. <a href="quiz.html">Take your first quiz</a> and it will appear here.</li>';
    } else {
      list.innerHTML = attempts.slice(0, 10).map((a) => `
        <li class="dash-attempt">
          <span class="dash-score" data-band="${a.score_percent >= 70 ? 'high' : a.score_percent >= 40 ? 'mid' : 'low'}">${Number(a.score_percent)}%</span>
          <span class="dash-attempt-main"><strong>${escapeHtml(companyName(a.company_slug))}</strong>
          <span class="dash-meta">${Number(a.correct_count)}/${Number(a.question_count)} correct · ${escapeHtml(a.level === 'all' ? 'All levels' : a.level)} · ${escapeHtml(formatDate(a.completed_at))}</span></span>
          <a class="acct-link" href="quiz.html?company=${encodeURIComponent(a.company_slug)}">Retake</a>
        </li>`).join('');
    }
    const best = {};
    (progress || []).forEach((p) => {
      const b = best[p.company_slug] || { attempts: 0, best: 0 };
      best[p.company_slug] = { attempts: b.attempts + p.attempts, best: Math.max(b.best, p.best_score_percent) };
    });
    $('#progressList').innerHTML = Object.entries(best).slice(0, 6).map(([slug, b]) => `
      <div class="dash-progress-row"><span>${escapeHtml(companyName(slug))}</span>
      <span class="dash-bar" aria-hidden="true"><span style="width:${Math.min(100, Math.max(0, Number(b.best)))}%"></span></span>
      <span class="dash-meta">Best ${Number(b.best)}% · ${Number(b.attempts)} attempt${b.attempts === 1 ? '' : 's'}</span></div>`).join('');
  }

  async function renderSaved(saved) {
    const list = $('#savedList');
    if (!saved.length) { list.innerHTML = '<li class="dash-empty">No saved internships. Tap <strong>Save</strong> on any listing to keep it here.</li>'; return; }
    const listings = await loadListings();
    list.innerHTML = saved.slice(0, 20).map((s) => {
      const item = listings.find((l) => l.id === s.listing_id);
      return item
        ? `<li class="dash-saved"><span><strong>${escapeHtml(item.title)}</strong><span class="dash-meta">${escapeHtml(item.company)} · ${escapeHtml(item.location || '')}</span></span><a class="acct-link" href="internships.html?listing=${encodeURIComponent(item.id)}">View</a></li>`
        : `<li class="dash-saved is-closed"><span><strong>Listing no longer open</strong><span class="dash-meta">Saved ${escapeHtml(formatDate(s.saved_at))}</span></span></li>`;
    }).join('');
  }

  const APPLICATION_LABELS = [
    ['', 'Apply pressed, not confirmed'], ['submitted', 'I submitted it'], ['interview', 'Interview stage'],
    ['offer', 'Offer received'], ['not_selected', 'Not selected'], ['withdrawn', 'I withdrew']
  ];

  function listingRow(listings, id, meta, extra = '') {
    const item = listings.find((l) => l.id === id);
    return item
      ? `<li class="dash-saved dash-application"><span><strong>${escapeHtml(item.title)}</strong><span class="dash-meta">${escapeHtml(item.company)} · ${escapeHtml(meta)}</span>${extra}</span><a class="acct-link" href="internships.html?listing=${encodeURIComponent(item.id)}">View</a></li>`
      : `<li class="dash-saved is-closed dash-application"><span><strong>Listing no longer open</strong><span class="dash-meta">${escapeHtml(meta)}</span>${extra}</span></li>`;
  }

  // One row per listing: Apply presses, plus whatever the student has marked.
  async function renderOpened(opened, tracking, views) {
    const list = $('#openedList');
    if (!list) return;
    if (!opened) { list.innerHTML = '<li class="dash-empty">Could not load this list. Refresh to try again.</li>'; return; }
    const listings = await loadListings();
    const marked = new Map((tracking?.statuses || []).map((s) => [s.listing_id, s]));
    const clicked = new Map(opened.map((o) => [o.listing_id, o.clicked_at]));
    const ids = [...new Set([...marked.keys(), ...clicked.keys()])];
    const canMark = Boolean(tracking?.available);
    $('#openedHow').hidden = !canMark;
    const row = (id) => {
      const mark = marked.get(id);
      const parts = [];
      if (clicked.has(id)) parts.push(`Apply pressed ${formatDate(clicked.get(id))}`);
      if (mark) parts.push(`you marked it submitted ${formatDate(`${mark.submitted_on}T00:00:00`)}`);
      const name = listings.find((l) => l.id === id)?.title || 'this listing';
      const select = canMark
        ? `<select class="dash-status" data-application="${escapeHtml(id)}" aria-label="Application status for ${escapeHtml(name)}">${APPLICATION_LABELS.map(([value, label]) => `<option value="${value}"${(mark?.status || '') === value ? ' selected' : ''}>${label}</option>`).join('')}</select>`
        : '';
      return listingRow(listings, id, parts.join(' · '), select);
    };
    list.innerHTML = ids.length
      ? ids.map(row).join('')
      : '<li class="dash-empty">Nothing yet. Listings appear here after you press <strong>Apply</strong> while signed in.</li>';
    list.onchange = async (event) => {
      const select = event.target.closest('select[data-application]');
      if (!select) return;
      const id = select.dataset.application;
      select.disabled = true;
      try {
        if (select.value) {
          const saved = await S.api('application-status', { method: 'PUT', body: { listing_id: id, status: select.value, date: new Date().toLocaleDateString('en-CA') } });
          marked.set(id, { listing_id: id, status: saved.status, submitted_on: saved.submitted_on });
        } else {
          await S.api(`application-status?listing_id=${encodeURIComponent(id)}`, { method: 'DELETE' });
          marked.delete(id);
        }
        await renderOpened(opened, { available: true, statuses: [...marked.values()] }, views);
        setStatus('Application status saved.', 'success');
      } catch (e) {
        select.disabled = false;
        select.value = marked.get(id)?.status || '';
        setStatus('Could not save that status. Try again.', 'error');
      }
    };
    const viewedOnly = (views || []).filter((v) => !clicked.has(v.listing_id) && !marked.has(v.listing_id) && listings.some((l) => l.id === v.listing_id));
    $('#viewedBox').hidden = !viewedOnly.length;
    $('#viewedCount').textContent = viewedOnly.length;
    $('#viewedList').innerHTML = viewedOnly.map((v) => listingRow(listings, v.listing_id, `Viewed ${formatDate(v.last_viewed_at)}`)).join('');
  }

  function renderFollows(follows) {
    const select = $('#followSelect');
    const followed = new Set(follows.map((f) => f.company_slug));
    const options = [
      ...companies.map((c) => [c.id, c.shortName || c.name]),
      ...[...listingCompanyNames.entries()]
    ].filter(([slug]) => !followed.has(slug)).sort((a, b) => a[1].localeCompare(b[1]));
    select.innerHTML = '<option value="">Choose a company…</option>' + options.map(([slug, name]) => `<option value="${escapeHtml(slug)}">${escapeHtml(name)}</option>`).join('');
    const link = (slug) => (companies.some((c) => c.id === slug) ? `company.html?id=${encodeURIComponent(slug)}` : `internships.html?q=${encodeURIComponent(displayCompany(slug))}`);
    $('#followList').innerHTML = follows.length
      ? follows.map((f) => `<li><a href="${link(f.company_slug)}">${escapeHtml(displayCompany(f.company_slug))}</a><button type="button" data-unfollow="${escapeHtml(f.company_slug)}" aria-label="Unfollow ${escapeHtml(displayCompany(f.company_slug))}">×</button></li>`).join('')
      : '<li class="dash-empty">Follow companies to see their open listings in For you and get in-app alerts.</li>';
  }

  function renderSearches(searches) {
    $('#searchList').innerHTML = searches.length
      ? searches.map((s) => {
        const f = s.filters || {};
        const params = new URLSearchParams();
        if (f.q) params.set('q', f.q);
        if (f.location) params.set('location', f.location);
        if (f.work_mode) params.set('mode', f.work_mode);
        const open = O && listingsCache ? O.matchSavedSearch(f, listingsCache).length : null;
        const summary = [f.q, f.location, f.work_mode, open === null ? '' : `${open} open now`].filter(Boolean).join(' · ');
        return `<li class="dash-saved"><span><strong>${escapeHtml(s.name)}</strong><span class="dash-meta">${escapeHtml(summary)}</span></span><span class="dash-row-actions"><a class="acct-link" href="internships.html?${params}">Run</a><button type="button" class="acct-link" data-delete-search="${escapeHtml(s.id)}">Delete</button></span></li>`;
      }).join('')
      : '<li class="dash-empty">No saved searches yet.</li>';
  }

  function renderNotifications(items) {
    const unread = items.filter((n) => !n.read_at).length;
    $('#markAllRead').hidden = !unread;
    if ($('#notifCount')) {
      $('#notifCount').hidden = !unread;
      $('#notifCount').textContent = unread > 99 ? '99+' : String(unread);
      $('#notifBell').setAttribute('aria-label', unread ? `Notifications, ${unread} unread` : 'Notifications');
    }
    $('#notifList').innerHTML = items.length
      ? items.map((n) => `<li class="dash-notif ${n.read_at ? '' : 'is-unread'}"><span><strong>${escapeHtml(n.title)}</strong>${n.body ? `<span class="dash-meta">${escapeHtml(n.body)}</span>` : ''}<span class="dash-meta">${escapeHtml(formatDate(n.created_at))}</span></span>${n.link_path && /^\/(?!\/)[A-Za-z0-9/_.?=&%-]*$/.test(n.link_path) ? `<a class="acct-link" href="${escapeHtml(n.link_path)}">Open</a>` : ''}</li>`).join('')
      : '<li class="dash-empty">You are all caught up. New matches, openings at followed companies and deadline reminders appear here.</li>';
  }

  async function refreshFollows() {
    dash.follows = (await S.api('follows')).follows;
    renderFollows(dash.follows);
    renderForYou(listingsCache || [], dash.news || []);
  }

  function wireDashboardForms() {
    $('#followForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const slug = $('#followSelect').value;
      if (!slug) return;
      try { await S.api('follows', { method: 'POST', body: { company_slug: slug } }); await refreshFollows(); setStatus('Company followed.', 'success'); } catch (err) { setStatus(err.message, 'error'); }
    });
    $('#followList').addEventListener('click', async (e) => {
      const slug = e.target.closest('[data-unfollow]')?.dataset.unfollow;
      if (!slug) return;
      try { await S.api(`follows?company_slug=${encodeURIComponent(slug)}`, { method: 'DELETE' }); await refreshFollows(); } catch (err) { setStatus(err.message, 'error'); }
    });
    $('#searchForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await S.api('saved-searches', { method: 'POST', body: { name: f.name.value, filters: { q: f.q.value, location: f.location.value, work_mode: f.work_mode.value } } });
        f.reset();
        renderSearches((await S.api('saved-searches')).searches);
        setStatus('Search saved.', 'success');
      } catch (err) { setStatus(err.message, 'error'); }
    });
    $('#searchList').addEventListener('click', async (e) => {
      const id = e.target.closest('[data-delete-search]')?.dataset.deleteSearch;
      if (!id) return;
      try { await S.api(`saved-searches?id=${encodeURIComponent(id)}`, { method: 'DELETE' }); renderSearches((await S.api('saved-searches')).searches); } catch (err) { setStatus(err.message, 'error'); }
    });
    $('#markAllRead').addEventListener('click', async () => {
      try { await S.api('notifications?all=true', { method: 'PATCH', body: {} }); renderNotifications((await S.api('notifications')).notifications); } catch (err) { setStatus(err.message, 'error'); }
    });
  }

  // ------------------------------------------------------------------ profile
  const LIST_FIELDS = ['preferred_locations', 'technical_skills', 'soft_skills', 'interests', 'career_domains', 'target_companies', 'preferred_roles'];
  const TEXT_FIELDS = ['full_name', 'college', 'degree', 'branch', 'location'];
  const NUM_FIELDS = ['academic_year', 'semester', 'graduation_year', 'graduation_month'];
  const CATS = ['new_matches', 'followed_companies', 'deadline_reminders', 'saved_updates', 'hiring_bulletins'];

  async function initProfile() {
    const cfg = await S.authConfig();
    if (!cfg.enabled) return show('unavailable');
    if (!(await S.getSession())) return show('signed-out');
    show('signed-in');
    const form = $('#profileForm');
    busy(form, true);
    try {
      const [{ profile }, { preferences }] = await Promise.all([S.api('profile'), S.api('notification-preferences')]);
      fillProfile(form, profile || {}, preferences);
    } catch (err) {
      setStatus('Could not load your profile. Refresh to try again.', 'error');
    } finally { busy(form, false); $('[name="push_enabled"]').disabled = true; }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      busy(form, true);
      setStatus('Saving…');
      try {
        const body = readProfile(form);
        await S.api('profile', { method: 'PUT', body: body.profile });
        await S.api('notification-preferences', { method: 'PUT', body: body.preferences });
        setStatus('Profile saved.', 'success');
      } catch (err) {
        setStatus(err.message || 'Could not save. Try again.', 'error');
        if (err.field && form.elements[err.field]) form.elements[err.field].focus?.();
      } finally { busy(form, false); $('[name="push_enabled"]').disabled = true; }
    });

    $('#resumeInput').addEventListener('change', (e) => upload('resume', e.target));
    $('#avatarInput').addEventListener('change', (e) => upload('avatar', e.target));
    $('#deleteDataBtn').addEventListener('click', async () => {
      if (!window.confirm('Delete your profile, quiz history, saved internships, follows, saved searches and notifications from your account? This cannot be undone. Data saved on this device is not affected.')) return;
      try { await S.api('data', { method: 'DELETE' }); setStatus('Your PrepWise account data was deleted.', 'success'); fillProfile(form, {}, null); } catch (err) { setStatus(err.message, 'error'); }
    });
  }

  function fillProfile(form, p, prefs) {
    TEXT_FIELDS.forEach((f) => { form.elements[f].value = p[f] || ''; });
    NUM_FIELDS.forEach((f) => { form.elements[f].value = p[f] ? String(p[f]) : ''; });
    LIST_FIELDS.forEach((f) => { form.elements[f].value = (p[f] || []).join(', '); });
    $$('[name="work_mode_preferences"]', form).forEach((cb) => { cb.checked = (p.work_mode_preferences || []).includes(cb.value); });
    const ip = p.internship_preferences || {};
    form.elements.min_monthly_stipend.value = ip.min_monthly_stipend ?? '';
    form.elements.max_duration_months.value = ip.max_duration_months ?? '';
    form.elements.available_from.value = ip.available_from || '';
    form.elements.paid_only.checked = Boolean(ip.paid_only);
    form.elements.record_activity.checked = p.record_activity !== false;
    const pr = prefs || { in_app_enabled: true, email_enabled: false, push_enabled: false, frequency: 'weekly', categories: {} };
    form.elements.in_app_enabled.checked = pr.in_app_enabled !== false;
    form.elements.email_enabled.checked = Boolean(pr.email_enabled);
    form.elements.push_enabled.checked = Boolean(pr.push_enabled);
    form.elements.frequency.value = pr.frequency || 'weekly';
    CATS.forEach((c) => { form.elements['cat_' + c].checked = pr.categories && c in pr.categories ? Boolean(pr.categories[c]) : c !== 'hiring_bulletins'; });
    showFile('resume', p.resume_path);
    showFile('avatar', p.avatar_path);
  }

  function readProfile(form) {
    const listOf = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
    const num = (v) => (v === '' ? null : Number(v));
    const profile = {};
    TEXT_FIELDS.forEach((f) => { profile[f] = form.elements[f].value.trim() || null; });
    NUM_FIELDS.forEach((f) => { profile[f] = num(form.elements[f].value); });
    LIST_FIELDS.forEach((f) => { profile[f] = listOf(form.elements[f].value); });
    profile.work_mode_preferences = $$('[name="work_mode_preferences"]:checked', form).map((cb) => cb.value);
    profile.internship_preferences = {
      min_monthly_stipend: num(form.elements.min_monthly_stipend.value),
      max_duration_months: num(form.elements.max_duration_months.value),
      available_from: form.elements.available_from.value || null,
      paid_only: form.elements.paid_only.checked
    };
    profile.record_activity = form.elements.record_activity.checked;
    const categories = {};
    CATS.forEach((c) => { categories[c] = form.elements['cat_' + c].checked; });
    return {
      profile,
      preferences: {
        in_app_enabled: form.elements.in_app_enabled.checked,
        email_enabled: form.elements.email_enabled.checked,
        push_enabled: false,
        frequency: form.elements.frequency.value,
        categories
      }
    };
  }

  async function upload(kind, input) {
    const file = input.files && input.files[0];
    if (!file) return;
    setStatus('Uploading…');
    try {
      const { profile } = await S.uploadFile(kind, file);
      showFile(kind, profile && profile[kind === 'resume' ? 'resume_path' : 'avatar_path']);
      setStatus(kind === 'resume' ? 'Resume uploaded.' : 'Photo updated.', 'success');
    } catch (err) { setStatus(err.message, 'error'); } finally { input.value = ''; }
  }

  async function showFile(kind, path) {
    if (kind === 'resume') {
      const link = $('#resumeLink');
      link.hidden = !path;
      if (path) link.onclick = async (e) => { e.preventDefault(); const url = await S.fileUrl('resume', path); if (url) window.open(url, '_blank', 'noopener'); else setStatus('Could not open the resume.', 'error'); };
      return;
    }
    const img = $('#avatarPreview');
    // The site CSP only allows same-site/data: images, so the private photo is
    // fetched (connect-src allows Supabase) and shown as a data: URL.
    let url = null;
    if (path) {
      try {
        const signed = await S.fileUrl('avatar', path);
        const blob = signed ? await (await fetch(signed)).blob() : null;
        if (blob && /^image\/(jpeg|png|webp)$/.test(blob.type)) {
          url = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => resolve(null); r.readAsDataURL(blob); });
        }
      } catch (e) { url = null; }
    }
    img.hidden = !url;
    $('#avatarEmpty').hidden = Boolean(url);
    if (url) img.src = url;
  }

  // Placement Journey page: path, store, achievements and leagues (Phase 5).
  async function initJourney() {
    const cfg = await S.authConfig();
    if (!cfg.enabled) return show('unavailable');
    if (!(await S.getSession())) return show('signed-out');
    show('signed-in');
    await S.syncGuestProgress({ onlyIfNeeded: true }).catch(() => null);
    let follows = [];
    try { follows = ((await S.api('follows')).follows || []).map((f) => f.company_slug || f); } catch (e) { follows = []; }
    if (window.PrepWiseProgress) window.PrepWiseProgress.init(S, { follows });
  }

  const init = { account: initAccount, dashboard: initDashboard, profile: initProfile, journey: initJourney }[page];
  if (S && init) init().catch(() => setStatus('Something went wrong. Refresh to try again.', 'error'));
})();
