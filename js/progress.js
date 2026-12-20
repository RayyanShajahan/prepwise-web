/**
 * PrepWise — Phase 5 gamification UI, shared by the dashboard summary and
 * journey.html (path, store, achievements, leagues).
 * Every number comes from the database (0013 student_sync_progress); this file
 * only displays it, sends store/booster requests that the database validates,
 * and saves the student's own goal / leaderboard / cosmetic settings.
 * Renders only the parts whose elements exist on the page.
 * Exposes window.PrepWiseProgress.init(studentApi, { follows }).
 */
(function (global) {
  'use strict';

  const LEVEL_NAMES = ['Getting started', 'Building basics', 'Steady practice', 'Test ready', 'Interview ready', 'Placement pro'];
  const KIND_LABEL = { booster: 'Booster', streak_protector: 'Streak', badge: 'Badge', frame: 'Avatar frame', theme: 'Theme' };

  // Original line icons (24×24, drawn for PrepWise). Chosen by code, so the database's text icons are not shown.
  const PATHS = {
    gem: '<path d="M7 4h10l4 5-9 11L3 9z"/><path d="M3 9h18M9.5 9 12 4l2.5 5L12 20z"/>',
    bolt: '<path d="M13 2 5 13.5h6L10 22l9-12h-6z"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8 7.5 9.5 4.4-1.5 7.5-4.9 7.5-9.5V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    sunrise: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 5v5M9 7.5 12 5l3 2.5M4.5 13l1.8 1M19.5 13l-1.8 1"/>',
    moonstar: '<path d="M14.5 4a8.5 8.5 0 1 0 5.5 13.5A7 7 0 0 1 14.5 4z"/><path d="M18 4v4M16 6h4"/>',
    frame: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="3"/><path d="M6.5 18.5c1.2-2.4 3.2-3.5 5.5-3.5s4.3 1.1 5.5 3.5"/>',
    palette: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M9 9v11"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    flag: '<path d="M6 21V4M6 5h11l-2.5 4L17 13H6"/>',
    stack: '<path d="m12 4 9 4.5-9 4.5-9-4.5zM3 13l9 4.5 9-4.5"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8 7h8M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/>',
    flame: '<path d="M12 3c1 4 6 5.5 6 11a6 6 0 0 1-12 0c0-2.5 1.2-4 2.5-5 0 2 1 3 2 3 1.5-2.5.5-6 1.5-9z"/>',
    medal: '<circle cx="12" cy="15" r="5.5"/><path d="M8.5 11 5 3h5l2 5 2-5h5l-3.5 8"/>',
    building: '<path d="M4 21h16M6 21V4h8v17M14 9h4v12M9 8h2M9 12h2M9 16h2"/>',
    compass: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    idcard: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.6-1.5 1.7-2 3-2s2.4.5 3 2M14.5 10H18M14.5 14H18"/>',
    code: '<path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5"/>',
    database: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5c0 3 1.5 4.5 4 4.5M16 6h3.5c0 3-1.5 4.5-4 4.5M12 13v4M8 21h8M9.5 17h5"/>'
  };
  const ITEM_ICONS = { booster_2x_15: 'bolt', streak_protector: 'shield', badge_early: 'sunrise', badge_owl: 'moonstar', frame_teal: 'frame', frame_amber: 'frame', theme_midnight: 'palette' };
  const KIND_ICONS = { booster: 'bolt', streak_protector: 'shield', badge: 'medal', frame: 'frame', theme: 'palette' };
  const AWARD_ICONS = { first_quiz: 'play', perfect_score: 'target', quizzes_10: 'stack', first_checkpoint: 'flag', aptitude_master: 'calc', streak_7: 'flame', streak_30: 'medal', company_specialist: 'building', internship_explorer: 'compass', profile_ready: 'idcard', python_beginner: 'code', sql_explorer: 'database', journey_complete: 'trophy' };
  // The leaderboard sends the badge's stored text icon, not its code.
  const BOARD_BADGES = { '\u{1F305}': 'sunrise', '\u{1F989}': 'moonstar' };
  const NODE_ICONS = { completed: 'check', current: 'play', available: 'play', locked: 'lock', coming_soon: 'clock' };
  const icon = (name) => `<svg class="gp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[name] || PATHS.medal}</svg>`;

  const $ = (sel) => document.querySelector(sel);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => Number(v) || 0;
  const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const shiftDay = (iso, days) => new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10);
  const shortDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const reduceMotion = () => global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let api = null;
  let period = 'week';
  let state = null;
  let settings = {};
  let follows = [];
  let boosterTimer = null;

  const levelName = (level) => LEVEL_NAMES[Math.min(level, LEVEL_NAMES.length) - 1];
  const requestId = () => (global.crypto && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);

  function renderHero(p) {
    if (!$('#gpLevelNum')) return;
    const span = Math.max(1, p.next_level_xp - p.level_start_xp);
    const into = Math.max(0, p.xp - p.level_start_xp);
    const pct = Math.min(100, Math.round((into / span) * 100));
    $('#gpLevelNum').textContent = p.level;
    $('#gpLevelName').textContent = `Level ${p.level}: ${levelName(p.level)}`;
    $('#gpXpFill').style.width = `${pct}%`;
    $('#gpXpBar').setAttribute('aria-valuenow', String(pct));
    $('#gpXpText').textContent = `${num(p.xp).toLocaleString('en-IN')} XP. ${(p.next_level_xp - p.xp).toLocaleString('en-IN')} XP to level ${p.level + 1}.`;
    const ring = $('#gpRing');
    const length = 2 * Math.PI * 28;
    ring.style.strokeDasharray = `${length}`;
    ring.style.strokeDashoffset = `${length * (1 - pct / 100)}`;
    const level = $('#gpLevel');
    level.dataset.frame = settings.equipped_frame || '';
    const area = $('#progressArea');
    if (area) area.classList.toggle('is-midnight', settings.equipped_theme === 'theme_midnight');
  }

  function renderChips(p) {
    const box = $('#gpChips');
    if (!box) return;
    const protectors = num(p.streak && p.streak.protectors);
    box.innerHTML = `<li class="gp-pill gp-pill-gem">${icon('gem')} ${num(p.gems).toLocaleString('en-IN')} Prep Gems</li>`
      + `<li class="gp-pill gp-pill-league" data-league="${esc(p.league)}">${esc(p.league || 'Bronze')} league</li>`
      + (protectors ? `<li class="gp-pill">${protectors} streak protector${protectors === 1 ? '' : 's'}</li>` : '');
  }

  function renderNext(p) {
    const box = $('#gpNextText');
    if (!box) return;
    const cp = p.next_checkpoint;
    box.innerHTML = cp
      ? `<span class="gp-stat-label">Next checkpoint</span><strong>${esc(cp.title)}</strong><span class="gp-stat-note">${esc(cp.stage)}: ${esc(cp.description)}</span>`
      : '<span class="gp-stat-label">Placement Journey</span><strong>Every open checkpoint is passed</strong><span class="gp-stat-note">New stages open as lessons launch.</span>';
  }

  function renderBooster(p) {
    const box = $('#gpBooster');
    if (!box) return;
    clearInterval(boosterTimer);
    const b = p.booster;
    if (!b) { box.hidden = true; return; }
    const end = Date.parse(b.ends_at);
    const tick = () => {
      const left = Math.max(0, end - Date.now());
      if (!left) { box.hidden = true; clearInterval(boosterTimer); return; }
      const m = Math.floor(left / 60000); const s = Math.floor((left % 60000) / 1000);
      box.textContent = `×${num(b.multiplier)} XP booster active: ${m}:${String(s).padStart(2, '0')} left. Quizzes you finish now earn ${num(b.multiplier)} times the XP.`;
    };
    box.hidden = false;
    tick();
    boosterTimer = setInterval(tick, 1000);
  }

  function renderStats(p) {
    if (!$('#gpStreak')) return;
    const s = p.streak;
    let note;
    if (!s.current) note = s.best ? `Best: ${s.best} days. Finish a quiz today to start again.` : 'Finish a quiz today to start your streak.';
    else if (s.at_risk) note = 'Practise today to keep it going.';
    else note = 'You practised today.';
    $('#gpStreak').innerHTML = `<span class="gp-stat-label">Streak</span><strong>${s.current} ${s.current === 1 ? 'day' : 'days'}</strong><span class="gp-stat-note">${esc(note)}</span>`;

    const t = p.today;
    const done = t.quizzes >= t.goal;
    $('#gpToday').innerHTML = `<span class="gp-stat-label">Daily goal (+${num(t.daily_xp)} XP)</span><strong>${Math.min(t.quizzes, t.goal)} of ${t.goal} ${t.goal === 1 ? 'quiz' : 'quizzes'}</strong>`
      + (done ? '<span class="gp-stat-note is-done">Goal reached. Well done.</span>' : '<a class="gp-stat-note" href="quiz.html">Take a quiz</a>');

    const cal = new Map((p.calendar || []).map((c) => (typeof c === 'string' ? [c, false] : [c.day, !!c.protected])));
    const today = istToday();
    const days = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = shiftDay(today, -i);
      const on = cal.has(d);
      const shield = on && cal.get(d);
      const label = shield ? 'covered by a streak protector' : on ? 'practised' : 'no quiz';
      days.push(`<li class="${on ? 'is-on' : ''}${shield ? ' is-protected' : ''}${d === today ? ' is-today' : ''}" aria-label="${esc(shortDate(d))}: ${label}"><span>${new Date(`${d}T00:00:00Z`).getUTCDate()}</span></li>`);
    }
    $('#gpCalendar').innerHTML = days.join('');
    $('#gpRule').textContent = s.grace_available
      ? 'Grace day available: miss one day and practise the next, and your streak continues.'
      : 'Grace day used this week. It comes back 7 days after you used it.';
  }

  function renderChallenges(p) {
    if (!$('#gpChallenges')) return;
    const dates = $('#jrWeekDates');
    if (dates && p.week) dates.textContent = `${shortDate(p.week.starts)} to ${shortDate(p.week.ends || shiftDay(p.week.starts, 6))}. New challenges every Monday (India time).`;
    $('#gpChallenges').innerHTML = (p.week?.challenges || []).map((raw) => {
      const c = { ...raw, progress: num(raw.progress), target: num(raw.target) || 1, xp: num(raw.xp), gems: num(raw.gems) };
      const pct = Math.round((c.progress / c.target) * 100);
      const reward = `+${c.xp} XP${c.gems ? `, +${c.gems} gems` : ''}`;
      return `<li class="gp-challenge${c.done ? ' is-done' : ''}">
        <div class="gp-challenge-top"><span>${esc(c.title)}</span><span class="gp-chip">${c.done ? 'Done' : esc(reward)}</span></div>
        <div class="gp-bar gp-bar-sm" role="progressbar" aria-label="${esc(c.title)}" aria-valuemin="0" aria-valuemax="${c.target}" aria-valuenow="${c.progress}"><span style="width:${pct}%"></span></div>
        <span class="gp-muted">${c.progress} of ${c.target}</span>
      </li>`;
    }).join('');
  }

  function renderBadges(p) {
    if (!$('#gpBadges')) return;
    const list = p.achievements || [];
    const earned = list.filter((a) => a.earned_at);
    $('#gpBadgeCount').textContent = `${earned.length} of ${list.filter((a) => a.available !== false).length}`;
    const compact = !$('#jrStages');
    const shown = compact ? [...earned.slice(-4).reverse(), ...list.filter((a) => !a.earned_at && a.available !== false)].slice(0, 6) : list;
    $('#gpBadges').innerHTML = shown.map((a) => {
      const reward = [a.xp ? `${num(a.xp)} XP` : '', a.gems ? `${num(a.gems)} gems` : ''].filter(Boolean).join(', ');
      return `<li class="gp-badge${a.earned_at ? ' is-earned' : ''}${a.available === false ? ' is-soon' : ''}">
        <span class="gp-badge-mark" aria-hidden="true">${icon(AWARD_ICONS[a.code])}</span>
        <span class="gp-badge-text"><strong>${esc(a.title)}</strong><span>${a.earned_at ? `Earned ${esc(new Date(a.earned_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))}` : esc(a.description)}${!a.earned_at && a.available !== false && reward ? ` (${esc(reward)})` : ''}</span></span>
      </li>`;
    }).join('');
  }

  function renderRecent(p) {
    if (!$('#gpRecent')) return;
    const rows = (p.recent || []).slice(0, $('#jrStages') ? 10 : 6);
    $('#gpRecent').innerHTML = rows.length
      ? rows.map((r) => `<li class="gp-recent"><span>${esc(r.label)}</span><span class="gp-chip">+${num(r.xp)} XP${num(r.gems) ? `, +${num(r.gems)} ◆` : ''}</span></li>`).join('')
      : '<li class="gp-muted">No XP yet. Finish a quiz with at least 5 questions answered.</li>';
  }

  // ---------- journey path ----------
  function quizHref(node) {
    const q = node.quiz || {};
    const companies = Array.isArray(q.companies) ? q.companies : [];
    const company = companies[0] || follows[0] || 'tcs';
    const params = new URLSearchParams({ company });
    if (q.category && q.category !== 'all') params.set('category', q.category);
    return `quiz.html?${params.toString()}`;
  }

  function nodeAction(node) {
    if (node.code === 'int_profile' && node.state !== 'completed') return '<a class="jr-go" href="profile.html">Complete your profile</a>';
    if (node.state === 'coming_soon' || node.state === 'locked' || !node.quiz) return '';
    const label = node.state === 'completed' ? 'Practise again' : node.kind === 'checkpoint' ? 'Take the checkpoint' : 'Start';
    return `<a class="jr-go${node.state === 'completed' ? ' is-again' : ''}" href="${esc(quizHref(node))}">${label}</a>`;
  }

  const STATE_TEXT = { completed: 'Completed', current: 'Up next', available: 'Open', locked: 'Locked', coming_soon: 'Coming soon' };

  function renderPath(p) {
    const box = $('#jrStages');
    if (!box) return;
    box.innerHTML = (p.journey || []).map((st) => {
      const nodes = st.nodes || [];
      const active = nodes.filter((n) => n.state !== 'coming_soon');
      const done = active.filter((n) => n.state === 'completed').length;
      const status = st.completed ? 'Completed' : st.unlocked ? `${done} of ${active.length} done` : 'Locked';
      return `<li class="jr-stage${st.completed ? ' is-complete' : ''}${st.unlocked ? '' : ' is-locked'}" id="stage-${esc(st.code)}">
        <div class="jr-stage-head">
          <span class="jr-stage-num" aria-hidden="true">${num(st.position)}</span>
          <div><h3>${esc(st.title)}</h3><p>${esc(st.description)}</p></div>
          <span class="jr-stage-status">${esc(status)}</span>
        </div>
        ${st.unlocked ? '' : `<p class="jr-unlock">${esc(st.unlock_hint || 'Pass the checkpoint of the previous stage to unlock.')}</p>`}
        <ol class="jr-nodes">${nodes.map((n) => {
          const pct = n.target ? Math.round((num(n.progress) / num(n.target)) * 100) : 0;
          const reward = n.state === 'coming_soon' ? '' : `+${num(n.xp)} XP${num(n.gems) ? `, +${num(n.gems)} gems` : ''}`;
          return `<li class="jr-node is-${esc(n.state)}${n.kind === 'checkpoint' ? ' is-checkpoint' : ''}">
            <span class="jr-dot" aria-hidden="true">${icon(n.kind === 'checkpoint' && n.state !== 'completed' && n.state !== 'locked' ? 'flag' : NODE_ICONS[n.state])}</span>
            <div class="jr-node-body">
              <div class="jr-node-top"><strong>${esc(n.title)}</strong><span class="jr-state">${STATE_TEXT[n.state] || ''}</span></div>
              <p>${esc(n.description)}</p>
              ${n.state === 'current' || n.state === 'available' ? `<div class="gp-bar gp-bar-sm" role="progressbar" aria-label="${esc(n.title)} progress" aria-valuemin="0" aria-valuemax="${num(n.target)}" aria-valuenow="${num(n.progress)}"><span style="width:${pct}%"></span></div><span class="gp-muted">${num(n.progress)} of ${num(n.target)}${n.kind === 'checkpoint' && num(n.progress) >= num(n.target) ? '. Score reached: finish the lessons above to pass this checkpoint.' : ''}</span>` : ''}
              <div class="jr-node-foot">${reward ? `<span class="gp-chip">${esc(reward)}</span>` : ''}${nodeAction(n)}</div>
            </div>
          </li>`;
        }).join('')}</ol>
      </li>`;
    }).join('');
  }

  // ---------- store ----------
  function renderStore(p) {
    const box = $('#jrStoreList');
    if (!box) return;
    const gems = num(p.gems);
    $('#jrBalance').innerHTML = `${icon('gem')} <strong>${gems.toLocaleString('en-IN')}</strong> Prep Gems to spend`;
    const inv = p.inventory || {};
    const boosterActive = !!p.booster;
    box.innerHTML = (p.store || []).map((item) => {
      const owned = num(inv[item.code]);
      const full = owned >= num(item.max_owned);
      const cosmetic = ['badge', 'frame', 'theme'].includes(item.kind);
      const worn = settings[`equipped_${item.kind}`] === item.code;
      let actions = '';
      if (!full) actions += `<button type="button" class="quiz-btn quiz-btn-primary jr-buy" data-buy="${esc(item.code)}" ${gems < num(item.price) ? 'disabled' : ''}>Buy for ${num(item.price)} ◆</button>`;
      if (item.kind === 'booster' && owned) actions += `<button type="button" class="quiz-btn quiz-btn-secondary" data-use="${esc(item.code)}" ${boosterActive ? 'disabled' : ''}>${boosterActive ? 'A booster is running' : 'Use now'}</button>`;
      if (cosmetic && owned) actions += `<button type="button" class="quiz-btn quiz-btn-secondary" data-wear="${esc(item.code)}" data-slot="${esc(item.kind)}" aria-pressed="${worn}">${worn ? 'Take off' : 'Wear'}</button>`;
      const note = gems < num(item.price) && !full ? `<span class="gp-muted">You need ${num(item.price) - gems} more gems.</span>` : '';
      return `<li class="jr-item">
        <span class="jr-item-icon is-${esc(item.kind)} item-${esc(item.code)}" aria-hidden="true">${icon(ITEM_ICONS[item.code] || KIND_ICONS[item.kind])}</span>
        <div class="jr-item-body">
          <span class="jr-item-kind">${esc(KIND_LABEL[item.kind] || item.kind)}${owned ? `: you have ${owned}${num(item.max_owned) > 1 ? ` of ${num(item.max_owned)}` : ''}` : ''}</span>
          <strong>${esc(item.title)}</strong>
          <p>${esc(item.description)}</p>
          ${note}
          <div class="jr-item-actions">${actions}</div>
        </div>
      </li>`;
    }).join('');
    const hist = $('#jrGemHistory');
    if (hist) {
      const rows = p.gem_history || [];
      hist.innerHTML = rows.length
        ? rows.map((r) => `<li class="gp-recent"><span>${esc(r.reason)}</span><span class="gp-chip${num(r.delta) < 0 ? ' is-spend' : ''}">${num(r.delta) > 0 ? '+' : ''}${num(r.delta)} ◆</span></li>`).join('')
        : '<li class="gp-muted">No gems yet. Pass a checkpoint, finish a weekly challenge or reach a streak milestone.</li>';
    }
  }

  async function storeAction(button) {
    const status = $('#jrStoreStatus');
    document.querySelectorAll('#jrStoreList button').forEach((b) => { b.disabled = true; });
    status.textContent = 'Working…';
    try {
      if (button.dataset.buy) {
        // One id per click: a retry of the same request can never charge twice.
        const r = await api.api('gamification-store', { method: 'POST', body: { item: button.dataset.buy, request_id: requestId() } });
        status.textContent = r.duplicate ? 'Already bought.' : `Bought. You have ${num(r.gems)} gems left.`;
      } else if (button.dataset.use) {
        await api.api('gamification-booster', { method: 'POST', body: { item: button.dataset.use } });
        status.textContent = 'Booster on. Quizzes you finish in the next 15 minutes earn double XP.';
      } else if (button.dataset.wear) {
        const slot = `equipped_${button.dataset.slot}`;
        const next = settings[slot] === button.dataset.wear ? null : button.dataset.wear;
        await api.api('gamification-settings', { method: 'PUT', body: { ...baseSettings(), [slot]: next } });
        settings[slot] = next;
        status.textContent = next ? 'Now wearing it.' : 'Taken off.';
      }
      await refresh();
    } catch (error) {
      status.textContent = error?.message || 'Could not complete that. Try again.';
      if (state) renderStore(state);
    }
  }

  // ---------- leaderboard ----------
  async function renderBoard() {
    const box = $('#gpBoardList');
    if (!box) return;
    document.querySelectorAll('.gp-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.period === period)));
    box.innerHTML = '<p class="gp-muted">Loading…</p>';
    try {
      const board = await api.api(`leaderboard?period=${period}`);
      if (!board.available) { box.innerHTML = '<p class="gp-muted">The leaderboard is not available yet.</p>'; return; }
      const note = $('#jrLeagueNote');
      if (note) {
        note.textContent = period === 'week'
          ? `You are in the ${board.league || 'Bronze'} league, based on last week's XP (Bronze, Silver 150+, Gold 400+, Platinum 800+, Diamond 1,500+). This week's board shows students in your league.`
          : 'This month\'s board shows every student who joined the leaderboard.';
      }
      const rows = board.leaders || [];
      const list = rows.length
        ? `<ol class="gp-board">${rows.map((r) => `<li class="${r.me ? 'is-me' : ''}"><span class="gp-rank">${num(r.rank) || ''}</span><span class="gp-name">${r.badge ? `${icon(BOARD_BADGES[r.badge])} ` : ''}${esc(r.name)}${r.me ? ' (you)' : ''}</span>${r.league ? `<span class="gp-league-tag">${esc(r.league)}</span>` : ''}<span class="gp-chip">${num(r.xp)} XP</span></li>`).join('')}</ol>`
        : `<p class="gp-muted">No one has earned XP this ${period} yet.</p>`;
      const me = board.opted_in
        ? (board.me ? '' : `<p class="gp-muted">Earn XP this ${period} to appear.</p>`)
        : '<p class="gp-muted">You are not on the leaderboard. Join under “Daily goal and leaderboard”. It is optional.</p>';
      box.innerHTML = list + me;
    } catch (error) {
      box.innerHTML = '<p class="gp-muted">Could not load the leaderboard.</p>';
    }
  }

  // ---------- celebrations (respect reduced motion; never nag) ----------
  function celebrate(p) {
    const codes = p.new_achievements || [];
    const toast = $('#gpToast');
    if (codes.length && toast) {
      const names = codes.map((c) => (p.achievements || []).find((a) => a.code === c)?.title).filter(Boolean);
      toast.textContent = names.length === 1 ? `Achievement unlocked: ${names[0]}` : `${names.length} achievements unlocked: ${names.join(', ')}`;
      toast.hidden = false;
      toast.classList.remove('is-shown');
      void toast.offsetWidth;
      toast.classList.add('is-shown');
      setTimeout(() => { toast.hidden = true; toast.classList.remove('is-shown'); }, 6000);
    }
    const dialog = $('#gpLevelUp');
    if (!dialog) return;
    const key = 'prepwise_seen_level';
    let seen = 0;
    try { seen = Number(localStorage.getItem(key)) || 0; localStorage.setItem(key, String(p.level)); } catch (e) { return; }
    if (seen && p.level > seen) {
      $('#gpLevelUpNum').textContent = p.level;
      $('#gpLevelUpText').textContent = `You reached level ${p.level}: ${levelName(p.level)}. ${(p.next_level_xp - p.xp).toLocaleString('en-IN')} XP to the next level.`;
      dialog.hidden = false;
      dialog.classList.toggle('is-animated', !reduceMotion());
      $('#gpLevelUpClose').focus();
    }
  }

  function baseSettings() {
    const form = $('#gpSettingsForm');
    return {
      daily_goal: Number(form?.daily_goal.value || settings.daily_goal || 1),
      display_name: (form?.display_name.value.trim() || settings.display_name || null),
      leaderboard_opt_in: form ? form.leaderboard_opt_in.checked : !!settings.leaderboard_opt_in
    };
  }

  async function loadSettings() {
    try {
      const res = await api.api('gamification-settings');
      if (!res.settings) return;
      settings = res.settings;
      const form = $('#gpSettingsForm');
      if (form) {
        form.daily_goal.value = String(settings.daily_goal || 1);
        form.display_name.value = settings.display_name || '';
        form.leaderboard_opt_in.checked = !!settings.leaderboard_opt_in;
      }
    } catch (error) { /* settings stay at their defaults */ }
  }

  function wire() {
    document.querySelectorAll('.gp-seg button').forEach((b) => b.addEventListener('click', () => {
      period = b.dataset.period;
      renderBoard();
    }));
    const form = $('#gpSettingsForm');
    if (form) {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const status = $('#gpSettingsStatus');
        status.textContent = 'Saving…';
        try {
          await api.api('gamification-settings', { method: 'PUT', body: {
            daily_goal: Number(form.daily_goal.value),
            display_name: form.display_name.value.trim() || null,
            leaderboard_opt_in: form.leaderboard_opt_in.checked
          } });
          status.textContent = 'Saved.';
          await loadSettings();
          await refresh();
        } catch (error) {
          status.textContent = error?.message || 'Could not save. Try again.';
        }
      });
    }
    const store = $('#jrStoreList');
    if (store) store.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-buy], button[data-use], button[data-wear]');
      if (button && !button.disabled) storeAction(button);
    });
    const close = $('#gpLevelUpClose');
    if (close) close.addEventListener('click', () => { $('#gpLevelUp').hidden = true; });
  }

  async function refresh() {
    const p = await api.api('gamification');
    if (!p || !p.available) return false;
    state = p;
    const area = $('#progressArea');
    if (area) area.hidden = false;
    renderHero(p);
    renderChips(p);
    renderNext(p);
    renderBooster(p);
    renderStats(p);
    renderChallenges(p);
    renderBadges(p);
    renderRecent(p);
    renderPath(p);
    renderStore(p);
    renderBoard();
    celebrate(p);
    return true;
  }

  async function init(studentApi, options = {}) {
    api = studentApi;
    follows = (options.follows || []).filter((s) => /^[a-z0-9-]{1,60}$/.test(s));
    try {
      await loadSettings();
      if (!(await refresh())) {
        const path = $('#jrStages');
        if (path) path.innerHTML = '<li class="gp-muted">The Placement Journey is not switched on yet. Your quizzes are still saved to your account.</li>';
        return;
      }
      wire();
      // A link such as journey.html#jrStore arrives before the path has rendered: scroll again now.
      const hash = global.location ? global.location.hash : '';
      if (/^#jr[A-Za-z]+$/.test(hash)) $(hash)?.scrollIntoView();
    } catch (error) {
      // Progress is optional: the rest of the page keeps working.
      const path = $('#jrStages');
      if (path) path.innerHTML = '<li class="gp-muted">Could not load your journey. Refresh to try again.</li>';
    }
  }

  global.PrepWiseProgress = { init, LEVEL_NAMES, quizHref };
}(typeof window !== 'undefined' ? window : globalThis));
