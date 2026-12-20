/**
 * PrepWise — landing page (index.html only).
 * Internship-first homepage. Fills it with live data from the public APIs (Supabase with JSON
 * fallback via prepwiseFetchContent), runs the one-question practice demo, and adds
 * pointer/scroll effects that switch off for reduced motion and touch screens.
 * Every number shown is computed from real data; nothing is shown if a load fails.
 */
(function () {
  'use strict';

  const root = document.documentElement;
  root.classList.add('lp-js');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

  // ---------- helpers ----------
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function safeHref(value, { allowRelative = false } = {}) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (allowRelative && /^[a-z0-9][a-z0-9_.\-/]*(\?[a-z0-9_=&%.\-]*)?(#[a-z0-9_\-]*)?$/i.test(raw) && !raw.startsWith('//')) return raw;
    try {
      const url = new URL(raw);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
    } catch (error) {
      return '';
    }
  }

  async function loadContent(apiUrl, fileUrl) {
    const response = typeof window.prepwiseFetchContent === 'function'
      ? await window.prepwiseFetchContent(apiUrl, fileUrl)
      : await fetch(fileUrl, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`${apiUrl} returned ${response.status}`);
    return response.json();
  }

  function setStat(name, value) {
    document.querySelectorAll(`[data-lp-stat="${name}"]`).forEach((node) => {
      node.dataset.target = String(value);
      node.textContent = String(value);
    });
  }

  function failSection(container, message) {
    container.textContent = '';
    container.appendChild(el('p', 'lp-loading', message));
  }

  // Same rules as the internships page: active, verified link, deadline not passed.
  function deadlinePassed(listing, now) {
    if (/applications closed/i.test(String(listing.deadline || ''))) return true;
    const match = String(listing.deadline || '').match(/([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/);
    if (!match) return false;
    const deadline = new Date(`${match[1]} ${match[2]}, ${match[3]}`);
    if (Number.isNaN(deadline.getTime())) return false;
    deadline.setHours(23, 59, 59, 999);
    return deadline.getTime() < now.getTime();
  }
  function isOpenListing(listing, now) {
    const status = String(listing.applyUrlStatus || '').toLowerCase();
    return listing.isActive !== false && status !== 'unverified' && status !== 'broken'
      && /^https?:\/\//i.test(String(listing.applyUrl || '')) && !deadlinePassed(listing, now);
  }

  // ---------- navigation ----------
  function setupNav() {
    const nav = document.getElementById('lpNav');
    const btn = document.getElementById('lpMenuBtn');
    const links = document.getElementById('lpNavLinks');
    if (!nav || !btn || !links) return;
    const close = () => { links.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', () => {
      const open = !links.classList.contains('is-open');
      links.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
      if (open) nav.classList.add('is-scrolled');
      else if (window.scrollY < 24) nav.classList.remove('is-scrolled');
    });
    links.querySelectorAll('a').forEach((a) => a.addEventListener('click', close));
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
    const onScroll = () => {
      if (!links.classList.contains('is-open')) nav.classList.toggle('is-scrolled', window.scrollY > 24);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // ---------- hero pointer effects (mouse only, motion allowed) ----------
  function setupHeroMotion() {
    const hero = document.getElementById('lpHero');
    const stage = document.getElementById('lpStage');
    const inner = document.getElementById('lpStageInner');
    if (!hero || !stage || !inner) return;
    let frame = 0;
    let pending = null;
    let leaveTimer = 0;

    const spot = hero.querySelector('.lp-spot');
    // Pointer events only record coordinates; all reads and writes happen once per frame,
    // and only transforms change (no custom properties, so no style recalculation).
    function apply() {
      frame = 0;
      if (!pending) return;
      const { x, y } = pending;
      const rect = hero.getBoundingClientRect();
      const px = x - rect.left;
      const py = y - rect.top;
      if (spot) spot.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
      const nx = px / rect.width - 0.5;
      const ny = py / rect.height - 0.5;
      inner.style.transform = `rotateX(${(6 - ny * 12).toFixed(2)}deg) rotateY(${(-12 + nx * 18).toFixed(2)}deg)`;
    }
    function onMove(event) {
      if (reduceMotion.matches || !finePointer.matches) return;
      pending = { x: event.clientX, y: event.clientY };
      hero.classList.add('has-pointer');
      stage.classList.add('is-tracking');
      clearTimeout(leaveTimer);
      if (!frame) frame = requestAnimationFrame(apply);
    }
    function onLeave() {
      hero.classList.remove('has-pointer');
      stage.classList.remove('is-tracking');
      inner.style.transform = '';
    }
    hero.addEventListener('pointermove', onMove, { passive: true });
    hero.addEventListener('pointerleave', () => { leaveTimer = setTimeout(onLeave, 60); });
  }

  // Spotlight that follows the pointer inside interactive cards.
  function attachCardGlow(card) {
    card.addEventListener('pointermove', (event) => {
      if (reduceMotion.matches || !finePointer.matches) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--x', `${event.clientX - rect.left}px`);
      card.style.setProperty('--y', `${event.clientY - rect.top}px`);
    }, { passive: true });
  }

  // Pause the hero / final-section decorative loops while they are scrolled out of view.
  function setupOffscreenPause() {
    if (!('IntersectionObserver' in window)) return;
    const targets = document.querySelectorAll('.lp-hero, .lp-final');
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => entry.target.classList.toggle('lp-paused', !entry.isIntersecting));
    }, { rootMargin: '100px 0px' });
    targets.forEach((t) => io.observe(t));
  }

  // ---------- reveal on scroll + stat count-up ----------
  let revealObserver = null;
  function observeReveal(node) {
    if (revealObserver) revealObserver.observe(node);
    else node.classList.add('is-in');
  }
  function setupReveal() {
    const nodes = document.querySelectorAll('.lp-reveal');
    if (reduceMotion.matches || !('IntersectionObserver' in window)) {
      nodes.forEach((node) => node.classList.add('is-in'));
      return;
    }
    revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        revealObserver.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    nodes.forEach((node) => revealObserver.observe(node));
  }

  function countUp(node) {
    const target = Number(node.dataset.target);
    if (!Number.isFinite(target) || reduceMotion.matches) return;
    const start = performance.now();
    const duration = 1100;
    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      node.textContent = String(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // ---------- sections ----------
  function companyLogo(company) {
    const logo = el('span', 'lp-company-logo', company.logo || (company.shortName || company.name || '?').charAt(0));
    if (/^#[0-9a-f]{3,8}$/i.test(company.logoBg || '')) logo.style.background = company.logoBg;
    if (/^#[0-9a-f]{3,8}$/i.test(company.logoColor || '')) { logo.style.color = company.logoColor; logo.style.fontWeight = '800'; }
    return logo;
  }

  // Shared loads so each API is fetched once.
  let companiesPromise = null;
  let listingsPromise = null;
  function loadCompanies() {
    if (!companiesPromise) {
      companiesPromise = loadContent('/api/companies', 'data/companies.json')
        .then((raw) => (Array.isArray(raw) ? raw : (raw.companies || [])).filter((c) => c && c.id && c.name))
        .catch(() => []);
    }
    return companiesPromise;
  }
  function loadOpenListings() {
    if (!listingsPromise) {
      listingsPromise = loadContent('/api/internships', 'data/internships.json').then((raw) => {
        const listings = Array.isArray(raw) ? raw : (raw.listings || []);
        const now = new Date();
        return listings.filter((l) => isOpenListing(l, now)).sort((x, y) => (Number(Boolean(y.isTrending)) - Number(Boolean(x.isTrending)))
          || String(y.postedAt || '').localeCompare(String(x.postedAt || '')));
      });
    }
    return listingsPromise;
  }

  // Effective deadline: the dated field, else "Apply by Mon DD, YYYY". Rolling/blank = none.
  function deadlineOf(l) {
    if (l.applicationDeadline && /^\d{4}-\d{2}-\d{2}$/.test(l.applicationDeadline)) return new Date(`${l.applicationDeadline}T23:59:59`);
    const match = String(l.deadline || '').match(/([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/);
    if (!match) return null;
    const d = new Date(`${match[1]} ${match[2]}, ${match[3]}`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function deadlineLabel(l) {
    const d = deadlineOf(l);
    if (!d) return /rolling/i.test(String(l.deadline || '')) ? 'Rolling applications' : '';
    const days = Math.ceil((d - Date.now()) / 86400000);
    const date = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    return days <= 7 ? `Closes ${date} (${Math.max(days, 0)} day${days === 1 ? '' : 's'})` : `Apply by ${date}`;
  }
  function eligibilityLabel(l) {
    const years = (l.eligibleGraduationYears || l.eligibleBatches || []).filter(Boolean);
    return years.length ? `${years.join(' / ')} batch` : '';
  }

  // Apply clicks from the homepage are counted by the same endpoint as the internships page.
  function clickSession() {
    try {
      const key = 'prepwise_click_session';
      const existing = sessionStorage.getItem(key);
      if (existing && /^[A-Za-z0-9_-]{16,64}$/.test(existing)) return existing;
      const token = String(crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '');
      sessionStorage.setItem(key, token);
      return token;
    } catch (error) { return undefined; }
  }
  const recentApply = new Map();
  function trackApply(listing) {
    const last = recentApply.get(listing.id) || 0;
    if (Date.now() - last < 2000) return;
    recentApply.set(listing.id, Date.now());
    if (typeof window.prepwiseTrack === 'function') window.prepwiseTrack('internship_apply_click', { listingId: listing.id, listingCompany: listing.company, region: listing.region });
    fetch('/api/internship-clicks', {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ listingId: listing.id, clickSession: clickSession() })
    }).catch(() => {});
  }

  function internCard(l, extra) {
    const card = el('article', 'lp-intern lp-reveal');
    const top = el('div', 'lp-intern-top');
    top.appendChild(companyLogo({ logo: l.logo && String(l.logo).length <= 4 ? l.logo : '', name: l.company, logoBg: l.logoBg, logoColor: l.logoColor }));
    const who = el('div', 'lp-intern-who');
    who.appendChild(el('span', 'lp-intern-co', l.company || ''));
    who.appendChild(el('span', 'lp-intern-where', [l.city || l.location, l.workMode].filter(Boolean).join(' · ').slice(0, 60)));
    top.appendChild(who);
    card.appendChild(top);
    card.appendChild(el('h3', null, l.title || 'Internship'));
    if (extra && extra.label) {
      const badge = el('span', 'lp-match', extra.label);
      badge.dataset.label = extra.code || '';
      card.appendChild(badge);
    }
    const facts = el('dl', 'lp-intern-meta');
    [['Stipend', l.stipend], ['Duration', l.duration], ['Deadline', deadlineLabel(l)], ['Eligibility', eligibilityLabel(l)]]
      .filter(([, v]) => v).forEach(([k, v]) => {
        const row = el('div');
        row.appendChild(el('dt', null, k));
        row.appendChild(el('dd', null, String(v).slice(0, 60)));
        facts.appendChild(row);
      });
    card.appendChild(facts);
    if (extra && extra.reason) card.appendChild(el('p', 'lp-intern-reason', extra.reason));
    const actions = el('div', 'lp-intern-actions');
    const more = el('a', 'lp-intern-more', 'Details');
    more.href = `internships.html?listing=${encodeURIComponent(l.id)}`;
    actions.appendChild(more);
    const apply = safeHref(l.applyUrl);
    if (apply) {
      const a = el('a', 'lp-intern-apply', 'Apply');
      a.href = apply; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.setAttribute('aria-label', `Apply for ${l.title || 'this internship'} at ${l.company || 'the employer'} on the official site (opens in a new tab)`);
      a.addEventListener('click', () => trackApply(l));
      a.addEventListener('auxclick', (event) => { if (event.button === 1) trackApply(l); });
      actions.appendChild(a);
    }
    card.appendChild(actions);
    return card;
  }

  async function renderCompanies() {
    const grid = document.getElementById('lpCompanyGrid');
    try {
      const companies = await loadCompanies();
      if (!companies.length) throw new Error('no companies');

      const preferred = ['tcs', 'infosys', 'wipro', 'accenture', 'cognizant', 'google', 'microsoft', 'amazon'];
      const picked = preferred.map((id) => companies.find((c) => c.id === id)).filter(Boolean);
      for (const c of companies) { if (picked.length >= 8) break; if (!picked.includes(c)) picked.push(c); }

      grid.textContent = '';
      picked.slice(0, 8).forEach((c) => {
        const card = el('a', 'lp-company lp-reveal');
        card.href = `company.html?id=${encodeURIComponent(c.id)}`;
        const top = el('div', 'lp-company-top');
        top.appendChild(companyLogo(c));
        const names = el('div');
        names.appendChild(el('div', 'lp-company-name', c.shortName || c.name));
        names.appendChild(el('div', 'lp-company-cat', c.category || c.industry || ''));
        top.appendChild(names);
        card.appendChild(top);
        if (c.description) card.appendChild(el('p', 'lp-company-desc', c.description));
        card.appendChild(el('span', 'lp-company-go', 'Test pattern and quiz'));
        attachCardGlow(card);
        grid.appendChild(card);
        observeReveal(card);
      });
    } catch (error) {
      failSection(grid, 'Companies could not be loaded right now. Browse them on the Companies page.');
    }
  }

  function fillStage(open) {
    const [first, second] = open;
    if (!first) return;
    const set = (id, text) => { const node = document.getElementById(id); if (node && text) node.textContent = text; };
    set('lpStageListingTitle', first.title);
    set('lpStageDeadline', deadlineLabel(first) || 'Open now');
    set('lpStageMode', first.workMode || first.city || 'Internship');
    const facts = document.getElementById('lpStageListingFacts');
    if (facts) {
      facts.textContent = '';
      [first.company, first.stipend, first.duration].filter(Boolean).slice(0, 3).forEach((f) => facts.appendChild(el('span', null, String(f).slice(0, 30))));
    }
    set('lpStageMatchCompany', first.company);
    const list = document.getElementById('lpStageMatchList');
    const stated = [eligibilityLabel(first), first.city || first.location, first.workMode].filter(Boolean);
    if (list && stated.length) {
      list.textContent = '';
      stated.slice(0, 3).forEach((t) => { const li = el('li'); li.appendChild(el('span', 'lp-tick')); li.appendChild(document.createTextNode(String(t).slice(0, 40))); list.appendChild(li); });
    }
    const other = second || first;
    set('lpStageInternTitle', other.title);
    set('lpStageInternMeta', [other.company, other.city || other.location].filter(Boolean).join(', '));
    const logo = document.getElementById('lpStageInternLogo');
    if (logo && other.logo && String(other.logo).length <= 4) {
      logo.textContent = other.logo;
      if (/^#[0-9a-f]{3,8}$/i.test(other.logoColor || '')) { logo.style.color = other.logoColor; logo.style.fontWeight = '800'; }
    }
  }

  async function renderInternships() {
    const grid = document.getElementById('lpInternGrid');
    try {
      const open = await loadOpenListings();
      setStat('internships', open.length);
      setStat('hiring', new Set(open.map((l) => String(l.company || '').toLowerCase())).size);
      const soon = Date.now() + 14 * 86400000;
      setStat('closing', open.filter((l) => { const d = deadlineOf(l); return d && d.getTime() <= soon; }).length);
      if (!open.length) { failSection(grid, 'No open internships right now. Check back soon.'); return; }
      fillStage(open);
      grid.textContent = '';
      open.slice(0, 4).forEach((l) => {
        const card = internCard(l);
        grid.appendChild(card);
        observeReveal(card);
      });
    } catch (error) {
      failSection(grid, 'Internships could not be loaded right now. See them on the Internships page.');
    }
  }

  async function renderHiring() {
    const grid = document.getElementById('lpHiringGrid');
    try {
      const [open, companies] = await Promise.all([loadOpenListings(), loadCompanies()]);
      const groups = new Map();
      open.forEach((l) => {
        const key = String(l.company || '').trim();
        if (!key) return;
        const g = groups.get(key) || { name: key, listings: [], logo: l.logo, logoBg: l.logoBg, logoColor: l.logoColor };
        g.listings.push(l);
        groups.set(key, g);
      });
      const slugFor = (name) => (window.PrepWiseOpportunities ? window.PrepWiseOpportunities.companySlugFor(name, companies) : '');
      const list = [...groups.values()].map((g) => {
        const dates = g.listings.map(deadlineOf).filter(Boolean).sort((x, y) => x - y);
        return { ...g, next: dates[0] || null };
      }).sort((x, y) => y.listings.length - x.listings.length || (x.next ? x.next.getTime() : Infinity) - (y.next ? y.next.getTime() : Infinity));
      if (!list.length) { failSection(grid, 'No companies have open internships right now.'); return; }
      grid.textContent = '';
      list.slice(0, 8).forEach((g) => {
        const slug = slugFor(g.name);
        const hasPage = slug && companies.some((c) => c.id === slug);
        const card = el('a', 'lp-hire lp-reveal');
        card.href = hasPage ? `company.html?id=${encodeURIComponent(slug)}` : `internships.html?q=${encodeURIComponent(g.name)}`;
        const top = el('div', 'lp-company-top');
        top.appendChild(companyLogo({ logo: g.logo && String(g.logo).length <= 4 ? g.logo : '', name: g.name, logoBg: g.logoBg, logoColor: g.logoColor }));
        const names = el('div');
        names.appendChild(el('div', 'lp-company-name', g.name));
        names.appendChild(el('div', 'lp-company-cat', `${g.listings.length} open internship${g.listings.length === 1 ? '' : 's'}`));
        top.appendChild(names);
        card.appendChild(top);
        card.appendChild(el('p', 'lp-hire-role', g.listings[0].title || ''));
        card.appendChild(el('span', 'lp-hire-next', g.next ? `First deadline ${g.next.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'Rolling or not stated'));
        card.appendChild(el('span', 'lp-company-go', hasPage ? 'Hiring info and openings' : 'See openings'));
        attachCardGlow(card);
        grid.appendChild(card);
        observeReveal(card);
      });
    } catch (error) {
      failSection(grid, 'Companies could not be loaded right now.');
    }
  }

  // Signed-in students get matches from the eligibility engine; guests keep browsing freely.
  async function renderForYou() {
    const S = window.PrepWiseStudent;
    const section = document.getElementById('lpForYou');
    if (!section) return;
    try {
      const cfg = S && typeof S.authConfig === 'function' ? await S.authConfig() : { enabled: false };
      if (!cfg.enabled) { section.hidden = true; return; }
      const session = await S.getSession();
      if (!session) return; // guest panel stays visible
      const forMe = document.getElementById('lpForMeCta');
      if (forMe) forMe.href = 'dashboard.html#forYou';
      if (!window.PrepWiseOpportunities) return;
      const [{ profile }, open, companies] = await Promise.all([S.api('profile'), loadOpenListings(), loadCompanies()]);
      if (!profile) return;
      const result = window.PrepWiseOpportunities.buildForYou({ profile, listings: open, companies, now: new Date() });
      const picks = result.recommended.slice(0, 3);
      if (!picks.length) return;
      const grid = document.getElementById('lpForYouGrid');
      grid.textContent = '';
      picks.forEach((item) => grid.appendChild(internCard(item.listing, {
        label: item.assessment.labelText, code: item.assessment.label, reason: (item.assessment.reasons || [])[0] || ''
      })));
      document.getElementById('lpForYouGuest').hidden = true;
      document.getElementById('lpForYouSigned').hidden = false;
    } catch (error) {
      // Personal matches are optional; the guest panel stays.
    }
  }

  function setupSearch() {
    const form = document.getElementById('lpSearch');
    if (!form) return;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const q = form.q.value.trim().slice(0, 80);
      const where = form.location.value.trim().slice(0, 80);
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (where) params.set('location', where);
      if ((q || where) && typeof window.prepwiseTrack === 'function') window.prepwiseTrack('search', { queryLength: [q, where].filter(Boolean).join(' ').length, source: 'homepage_hero' });
      const qs = params.toString();
      window.location.href = `internships.html${qs ? `?${qs}` : ''}`;
    });
  }

  // Primary CTA clicks: GA4 only (Consent Mode decides whether anything is sent).
  function setupCtaTracking() {
    document.querySelectorAll('[data-cta]').forEach((link) => link.addEventListener('click', () => {
      if (typeof window.gtag === 'function') window.gtag('event', 'homepage_cta_click', { cta: link.dataset.cta });
    }));
  }

  async function renderNews() {
    const grid = document.getElementById('lpNewsGrid');
    try {
      const raw = await loadContent('/api/news', 'data/news.json');
      const items = (Array.isArray(raw) ? raw : (raw.news || raw.items || [])).filter((n) => n && n.title);
      setStat('bulletins', items.length);
      if (!items.length) { failSection(grid, 'No hiring announcements right now.'); return; }
      grid.textContent = '';
      items.slice(0, 3).forEach((n) => {
        const card = el('article', 'lp-bulletin lp-reveal');
        const top = el('div', 'lp-bulletin-top');
        top.appendChild(el('span', 'lp-bulletin-badge', `${n.logo ? `${n.logo} ` : ''}${n.company || ''}`.trim()));
        if (n.date) top.appendChild(el('span', null, n.date));
        card.appendChild(top);
        card.appendChild(el('h3', null, n.title));
        if (n.summary) card.appendChild(el('p', null, n.summary));
        const links = el('div', 'lp-bulletin-links');
        const prep = safeHref(n.link, { allowRelative: true });
        if (prep) { const a = el('a', null, 'Prepare'); a.href = prep; links.appendChild(a); }
        const apply = safeHref(n.applyLink);
        if (apply) {
          const a = el('a', null, 'Official careers page');
          a.href = apply; a.target = '_blank'; a.rel = 'noopener noreferrer';
          links.appendChild(a);
        }
        card.appendChild(links);
        grid.appendChild(card);
        observeReveal(card);
      });
    } catch (error) {
      failSection(grid, 'Hiring announcements could not be loaded right now.');
    }
  }

  // ---------- practice demo ----------
  const demo = { questions: [], index: -1 };

  function plainExplanation(text) {
    return String(text || '').replace(/\*\*/g, '').replace(/`/g, '').replace(/\n{3,}/g, '\n\n').trim();
  }

  function showQuestion() {
    const qNode = document.getElementById('lpDemoQuestion');
    const opts = document.getElementById('lpDemoOptions');
    const result = document.getElementById('lpDemoResult');
    const next = document.getElementById('lpDemoNext');
    const cat = document.getElementById('lpDemoCat');
    if (!demo.questions.length) return;
    demo.index = (demo.index + 1) % demo.questions.length;
    const q = demo.questions[demo.index];
    cat.textContent = q.category || 'Practice question';
    qNode.textContent = q.question;
    result.hidden = true; result.textContent = '';
    next.hidden = true;
    opts.textContent = '';
    q.options.forEach((option, i) => {
      const b = el('button', 'lp-demo-opt');
      b.type = 'button';
      b.appendChild(el('span', 'lp-demo-key', String.fromCharCode(65 + i)));
      b.appendChild(el('span', null, option));
      b.addEventListener('click', () => answer(i));
      opts.appendChild(b);
    });
  }

  function answer(choice) {
    const q = demo.questions[demo.index];
    const buttons = document.querySelectorAll('#lpDemoOptions .lp-demo-opt');
    buttons.forEach((b, i) => {
      b.disabled = true;
      if (i === q.correctAnswer) b.classList.add('is-right');
      else if (i === choice) b.classList.add('is-wrong');
    });
    const result = document.getElementById('lpDemoResult');
    result.textContent = '';
    result.appendChild(el('strong', null, choice === q.correctAnswer ? 'Correct.' : `Not quite. The answer is ${String.fromCharCode(65 + q.correctAnswer)}.`));
    result.appendChild(document.createTextNode(plainExplanation(q.explanation)));
    result.hidden = false;
    const next = document.getElementById('lpDemoNext');
    next.hidden = demo.questions.length < 2;
  }

  async function setupDemo() {
    const box = document.getElementById('lpDemo');
    try {
      const raw = await loadContent('/api/questions?company=tcs', 'data/questions/tcs.json');
      const list = (raw.questions || []).filter((q) => q && q.question && Array.isArray(q.options)
        && q.options.length >= 2 && Number.isInteger(q.correctAnswer) && q.correctAnswer >= 0
        && q.correctAnswer < q.options.length && q.question.length <= 260);
      if (!list.length) throw new Error('no questions');
      // Shuffle a small sample so returning visitors see something new.
      for (let i = list.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      demo.questions = list.slice(0, 6);
      document.getElementById('lpDemoNext').addEventListener('click', showQuestion);
      showQuestion();
    } catch (error) {
      box.textContent = '';
      box.appendChild(el('p', 'lp-demo-q', 'The practice question could not be loaded. Start a full quiz instead.'));
      const a = el('a', 'lp-btn lp-btn-primary', 'Open quizzes');
      a.href = 'quiz.html';
      box.appendChild(a);
    }
  }

  // ---------- init ----------
  function init() {
    setupNav();
    setupHeroMotion();
    setupOffscreenPause();
    setupReveal();
    setupSearch();
    setupCtaTracking();
    Promise.allSettled([renderInternships(), renderHiring(), renderCompanies(), renderNews()]).then(() => {
      document.querySelectorAll('[data-lp-stat]').forEach(countUp);
    });
    setupDemo();
    renderForYou();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
