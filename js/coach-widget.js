/*
 * The floating yellow P: the signed-in student's way into the AI Placement Coach.
 * Loaded by student.js. It is only an interface: /api/me/coach still checks every request,
 * and the chat itself is PrepWiseCoach.mount() from coach.js.
 */
(function (root) {
  'use strict';

  /**
   * Decides when the P exists. It appears only after the server has accepted this session,
   * and is removed at once on sign-out, expiry or a change of account.
   */
  function createGate({ allowed, account, verify, show, hide }) {
    let shown = null; // account the P is on screen for
    let checking = null;
    let ticket = 0;
    return async function sync() {
      const who = allowed() ? account() : null;
      if (who && (shown === who || checking === who)) return;
      const mine = ++ticket;
      checking = who;
      if (shown) { shown = null; hide(); }
      if (!who) return;
      let ok = false;
      try { ok = await verify(); } catch (e) { ok = false; }
      if (mine !== ticket) return;
      checking = null;
      if (!ok || account() !== who) return;
      shown = who;
      show();
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createGate };
    return;
  }

  const S = root.PrepWiseStudent;
  const Coach = root.PrepWiseCoach;
  if (!S || !Coach || root.__pwCoachWidget) return;
  root.__pwCoachWidget = true;

  const still = () => root.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const mascotSvg = (id) => `
<svg viewBox="0 0 64 70" aria-hidden="true" focusable="false">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe14d"/><stop offset="1" stop-color="#ffb81c"/></linearGradient></defs>
  <path d="M9 13Q9 6 16 6H37C51 6 60 15 60 28S51 50 37 50H28V61Q28 67 18.500 67T9 61Z" fill="url(#${id})" stroke="#d68f00" stroke-width="2" stroke-linejoin="round"/>
  <path d="M14 14Q15 11 19 11" fill="none" stroke="#fff6c2" stroke-width="3" stroke-linecap="round"/>
  <g class="eyes" stroke="#2a1d00" stroke-width="1.400">
    <circle cx="25" cy="22" r="9.500" fill="#fff"/><circle cx="45" cy="22" r="9.500" fill="#fff"/>
    <g class="pupils" stroke="none">
      <g class="pupil"><circle cx="26" cy="23" r="4.400" fill="#140f00"/><circle cx="27.600" cy="21.400" r="1.400" fill="#fff"/></g>
      <g class="pupil"><circle cx="44" cy="23" r="4.400" fill="#140f00"/><circle cx="45.600" cy="21.400" r="1.400" fill="#fff"/></g>
    </g>
  </g>
  <g fill="none" stroke="#5a3a00" stroke-width="2.600" stroke-linecap="round">
    <path class="mouth mouth-smile" d="M28 37Q35 43 42 37"/>
    <path class="mouth mouth-happy" d="M27 36Q35 48 43 36Z" fill="#7a3d00"/>
    <path class="mouth mouth-confused" d="M28 41Q32 37 35 40T42 39"/>
    <path class="mouth mouth-thinking" d="M32 40H39"/>
    <path class="brow" d="M38 8Q45 5 52 10"/>
  </g>
</svg>`;

  const SHELL = `
<link rel="stylesheet" href="css/coach.css?v=1.2">
<link rel="stylesheet" href="css/coach-widget.css?v=1.0">
<div class="pwp" data-mood="idle" hidden>
  <section class="panel coach-wrap" id="pwpPanel" role="dialog" aria-label="AI Placement Coach" hidden>
    <header class="head">
      <span class="mini">${mascotSvg('pwpGoldMini')}</span>
      <h2>AI Placement Coach</h2>
      <button type="button" class="icon" data-act="minimise" aria-label="Minimise the coach">&#8211;</button>
      <button type="button" class="icon" data-act="close" aria-label="Close the coach">&#215;</button>
    </header>
    <div class="body"></div>
  </section>
  <div class="bubble" hidden>
    <button type="button" data-act="open"></button>
    <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
  </div>
  <button type="button" class="mascot" data-act="mascot" aria-label="Open the AI Placement Coach" aria-expanded="false" aria-controls="pwpPanel">${mascotSvg('pwpGold')}</button>
</div>`;

  const CHAT = `
<div data-coach="loading"><p>Loading the coach&#8230;</p></div>
<div data-coach="signed-out" hidden><p>Your session has ended. <a href="account.html">Sign in again</a>.</p></div>
<div data-coach="unavailable" hidden><p>The coach is not available right now. Please try again later.</p></div>
<div data-coach="chat" hidden>
  <div class="coach-bar">
    <p class="acct-hint" id="coachRemaining"></p>
    <div><button type="button" class="acct-link" id="coachNew">New conversation</button><button type="button" class="acct-link" id="coachClear">Clear history</button></div>
  </div>
  <p class="greeting">Hi! I&#8217;m P. Ask me about a subject, your code, a study plan or an interview.</p>
  <div class="coach-log" id="coachLog" role="log" aria-live="polite" aria-label="Chat messages"></div>
  <div class="coach-starters" id="coachStarters" aria-label="Suggested questions">
    <button type="button">Explain recursion with a simple example</button>
    <button type="button">Make me a 2-week revision plan for DBMS</button>
    <button type="button">Ask me five SQL interview questions</button>
  </div>
  <p class="coach-status" id="coachStatus" role="status" hidden></p>
  <form class="coach-form" id="coachForm">
    <textarea id="coachInput" rows="2" maxlength="1500" aria-label="Your question" placeholder="Ask a study or career question" required></textarea>
    <button type="submit" class="quiz-btn" id="coachSend">Send</button>
  </form>
  <label class="coach-context"><input type="checkbox" id="coachContext"> Personalise with my PrepWise data (degree, branch, graduation year, skills, target roles and recent quiz scores)</label>
  <p class="acct-fineprint">Questions and answers are processed by Cloudflare Workers AI and saved to your account until you clear them. Do not include passwords or personal details. Answers can be wrong. <a href="privacy.html">Privacy</a></p>
</div>`;

  let host = null;
  let ui = null;

  function build() {
    host = document.createElement('div');
    host.id = 'pwCoach';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = SHELL;
    const q = (selector) => shadow.querySelector(selector);
    const box = q('.pwp');
    const panel = q('.panel');
    const bubble = q('.bubble');
    const speak = q('.bubble button');
    const mascot = q('.mascot');
    let chat = null;
    let bubbleTimer = null;
    let moodTimer = null;
    let frame = 0;

    // Stay hidden until the styles are in, so the page never flashes an unstyled drawing.
    const sheet = shadow.querySelectorAll('link')[1];
    sheet.onload = () => { box.hidden = false; place(); };

    function say(text, { dots = false, ms = 8000 } = {}) {
      clearTimeout(bubbleTimer);
      bubble.classList.toggle('is-dots', dots);
      speak.textContent = text;
      speak.setAttribute('aria-label', dots ? 'The coach is thinking. Open the chat' : `${text} Open the chat`);
      bubble.hidden = false;
      if (ms) bubbleTimer = setTimeout(hush, ms);
    }

    function hush() {
      if (bubble.matches(':focus-within')) return;
      clearTimeout(bubbleTimer);
      bubble.hidden = true;
      if (box.dataset.mood === 'ask') mood('idle');
    }

    function mood(name) {
      clearTimeout(moodTimer);
      box.dataset.mood = name;
      if (name === 'happy' || name === 'error') moodTimer = setTimeout(() => { box.dataset.mood = 'idle'; }, 3000);
    }

    function fromChat(name) {
      mood(name);
      if (name === 'thinking') say('', { dots: true, ms: 0 });
      else if (panel.hidden) say(name === 'happy' ? 'Your answer is ready.' : 'Hmm, that did not work.');
      else { clearTimeout(bubbleTimer); bubble.hidden = true; }
    }

    function open() {
      if (!S.coachAllowed()) return;
      clearTimeout(bubbleTimer);
      bubble.hidden = true;
      if (!chat) {
        q('.body').innerHTML = CHAT;
        chat = Coach.mount(q('.body'), { onMood: fromChat });
      }
      panel.hidden = false;
      mascot.setAttribute('aria-expanded', 'true');
      mascot.setAttribute('aria-label', 'Minimise the AI Placement Coach');
      if (box.dataset.mood === 'ask') mood('idle');
      panel.querySelector('[data-act="minimise"]').focus({ preventScroll: true });
      place();
    }

    function minimise() {
      panel.hidden = true;
      mascot.setAttribute('aria-expanded', 'false');
      mascot.setAttribute('aria-label', 'Open the AI Placement Coach');
      mascot.focus({ preventScroll: true });
      place();
    }

    function close() {
      minimise();
      hush();
      if (chat) { chat.destroy(); chat = null; q('.body').innerHTML = ''; }
      mood('idle');
    }

    shadow.addEventListener('click', (e) => {
      const act = e.target.closest?.('[data-act]')?.dataset.act;
      if (act === 'open') open();
      else if (act === 'minimise') minimise();
      else if (act === 'close') close();
      else if (act === 'mascot') {
        if (!panel.hidden) minimise();
        else if (!bubble.hidden) open();
        else {
          mood('ask');
          say(chat ? 'Shall we carry on?' : 'Need a hand?');
          speak.focus({ preventScroll: true });
        }
      }
    });
    shadow.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!panel.hidden) minimise();
      else if (!bubble.hidden) { mascot.focus({ preventScroll: true }); hush(); }
    });

    // The eyes follow a nearby mouse pointer.
    const pupils = [...shadow.querySelectorAll('.mascot .pupil')];
    function look(e) {
      if (frame || still() || e.pointerType !== 'mouse') return;
      frame = root.requestAnimationFrame(() => {
        frame = 0;
        const r = mascot.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 3);
        const distance = Math.hypot(dx, dy);
        const reach = box.dataset.mood === 'idle' && distance < 320 && distance > 0 ? 2.6 / distance : 0;
        pupils.forEach((p) => { p.style.transform = reach ? `translate(${dx * reach}px, ${dy * reach}px)` : ''; });
      });
    }

    // Sit above bottom bars (consent, save bar, sticky ad), and step aside over an ad.
    let placing = 0;
    function place() {
      if (placing) return;
      placing = setTimeout(() => {
        placing = 0;
        // clientWidth/Height leave out scrollbars, which innerWidth/Height include.
        const page = document.documentElement;
        const [width, height] = [page.clientWidth, page.clientHeight];
        box.style.setProperty('--bar', `${root.innerWidth - width}px`);
        let lift = 0;
        document.querySelectorAll('.prepwise-consent-banner, .profile-savebar, .ad-slot-sticky.is-enabled').forEach((bar) => {
          const r = bar.getBoundingClientRect();
          if (r.height && r.bottom >= height - 4 && r.right > width - 90) lift = Math.max(lift, height - r.top);
        });
        box.style.setProperty('--lift', `${Math.round(lift)}px`);
        // Step aside rather than cover an ad, a footer control or the field being typed in.
        const m = mascot.getBoundingClientRect();
        const over = (el) => {
          const r = el.getBoundingClientRect();
          return r.height > 8 && r.left < m.right && r.right > m.left && r.top < m.bottom && r.bottom > m.top;
        };
        const covered = (selector) => [...document.querySelectorAll(selector)].some(over);
        const typing = document.activeElement?.matches?.('input, select, textarea') && over(document.activeElement);
        const focused = shadow.activeElement === mascot;
        box.classList.toggle('is-tucked', panel.hidden && (covered('.ad-slot') || (!focused && (typing || covered('footer a, footer button')))));
      }, 60);
    }
    const watch = new MutationObserver(place);
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    root.addEventListener('scroll', place, { passive: true });
    root.addEventListener('resize', place);
    document.addEventListener('focusin', place);
    // Bars slide in: measure again once they have arrived.
    const settled = ['animationend', 'transitionend'];
    settled.forEach((type) => document.addEventListener(type, place, true));
    root.addEventListener('pointermove', look, { passive: true });
    document.body.appendChild(host);

    return () => {
      watch.disconnect();
      document.removeEventListener('focusin', place);
      settled.forEach((type) => document.removeEventListener(type, place, true));
      clearTimeout(placing);
      root.removeEventListener('scroll', place);
      root.removeEventListener('resize', place);
      root.removeEventListener('pointermove', look);
      clearTimeout(bubbleTimer);
      clearTimeout(moodTimer);
      if (chat) chat.destroy();
      host.remove();
    };
  }

  const sync = createGate({
    allowed: () => S.coachAllowed(),
    account: () => { const s = S.readSession(); return s ? (s.user && s.user.id) || 'session' : null; },
    verify: async () => (await S.api('coach')).available === true,
    show: () => { ui = build(); },
    hide: () => { if (ui) ui(); ui = null; host = null; }
  });

  // Re-check the session when it runs out, and whenever the student comes back to the tab.
  let expiry = null;
  function check() {
    clearTimeout(expiry);
    const session = S.readSession();
    if (session && session.expires_at) {
      expiry = setTimeout(() => S.getSession().then(check), Math.max(5000, (session.expires_at - 30) * 1000 - Date.now()));
    }
    sync();
  }
  root.addEventListener('prepwise:auth-changed', check);
  root.addEventListener('storage', (e) => { if (e.key === 'prepwise_student_session') check(); });
  root.addEventListener('pageshow', check);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.readSession()) S.getSession().then(check); });
  check();
})(typeof window !== 'undefined' ? window : globalThis);
