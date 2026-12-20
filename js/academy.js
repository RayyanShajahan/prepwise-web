// PrepWise Learning Academy: catalogue, lesson pages, knowledge checks and flashcards.
// Content comes from /api/academy. Guests keep progress in this browser; signed-in students also
// save it to their account. Checkpoints need sign-in because the database marks them.
(function (global) {
  'use strict';

  const KEY = 'prepwise_academy_v1';
  const LEVEL = { Beginner: 'Easy', Intermediate: 'Medium', Advanced: 'Challenge' };
  const PASS = 0.75;

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const arr = (v) => (Array.isArray(v) ? v : []);
  const paragraphs = (text) => String(text || '').split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const bullets = (items) => `<ul>${arr(items).map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
  const safeUrl = (u) => (/^https:\/\/[^\s"'<>]+$/.test(String(u || '')) ? u : '');

  // SQL examples carry the statements that create their sample table; show those separately.
  function splitSetup(source) {
    const lines = String(source || '').split('\n');
    const setup = lines.filter((l) => /^(create temp|insert into)/i.test(l));
    return { setup: setup.join('\n'), code: lines.filter((l) => !setup.includes(l)).join('\n').trim() };
  }

  function load() {
    try {
      const s = JSON.parse(global.localStorage.getItem(KEY));
      if (s && typeof s === 'object') return { done: {}, cards: {}, last: null, ...s };
    } catch { /* ignore a damaged or blocked store */ }
    return { done: {}, cards: {}, last: null };
  }
  function save(state) {
    try { global.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: progress is not kept */ }
  }

  function flatten(subjects) {
    return arr(subjects).flatMap((s) => arr(s.modules).flatMap((m) => arr(m.lessons).map((l) => ({ ...l, subject: s.title, subjectSlug: s.slug, module: m.title }))));
  }
  // The lesson to offer next: the unfinished lesson last opened, else the first unfinished one.
  function nextLesson(lessons, state) {
    const last = lessons.find((l) => l.slug === state.last?.lesson && !state.done[l.slug]);
    return last || lessons.find((l) => !state.done[l.slug]) || null;
  }
  const toReview = (state) => Object.entries(state.cards).filter(([, cards]) => Object.values(cards).includes('review')).map(([slug]) => slug);

  // Account progress adds to what this browser already knows; it never removes anything.
  function mergeProgress(local, server) {
    const out = { ...local, done: { ...local.done }, cards: { ...local.cards } };
    arr(server?.lessons).forEach((l) => { out.done[l.lesson_slug] = out.done[l.lesson_slug] || true; });
    arr(server?.cards).forEach((c) => { out.cards[c.lesson_slug] = { ...out.cards[c.lesson_slug], [c.card]: c.mark }; });
    return out;
  }
  const rewardText = (r) => (r && (r.xp || r.gems) ? ` You earned ${Number(r.xp) || 0} XP${r.gems ? ` and ${Number(r.gems)} gems` : ''}.` : '');

  global.PrepWiseAcademy = { splitSetup, flatten, nextLesson, toReview, safeUrl, esc, mergeProgress, rewardText };

  if (typeof document === 'undefined' || !document.getElementById('academy')) return;

  const root = document.getElementById('academy');
  let state = load();
  let student = null; // set when signed in and the account tables exist
  let related = []; // coding exercises for the open lesson
  let passedModules = new Set();

  async function connectAccount() {
    const S = global.PrepWiseStudent;
    try {
      if (!S || !(await S.getSession())) return;
      const server = await S.api('academy-progress');
      if (!server.available) return;
      student = S;
      passedModules = new Set(arr(server.checkpoints).filter((c) => c.passed_at).map((c) => c.module_slug));
      state = mergeProgress(state, server);
      save(state);
    } catch { /* stay in browser-only mode */ }
  }

  const codeBlock = (source, { copy = false } = {}) => {
    const { setup, code } = splitSetup(source);
    return `${setup ? `<details class="ac-reveal"><summary>Sample data used</summary><pre><code>${esc(setup)}</code></pre></details>` : ''}
      <div class="ac-code">${copy ? '<button type="button" class="ac-copy">Copy</button>' : ''}<pre tabindex="0"><code>${esc(code)}</code></pre></div>`;
  };
  const output = (text) => `<p class="ac-label">Result</p><pre class="ac-output" tabindex="0">${esc(text)}</pre>`;
  const message = (title, text) => { root.innerHTML = `<div class="ac-card"><h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="academy.html">Back to all lessons</a></p></div>`; };

  async function api(query) {
    const res = await fetch(`/api/academy${query}`, { headers: { Accept: 'application/json' } });
    if (res.status === 404) return { notFound: true };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // ---------- Catalogue ----------
  function renderCatalogue(subjects) {
    const lessons = flatten(subjects);
    const next = nextLesson(lessons, state);
    const done = lessons.filter((l) => state.done[l.slug]).length;
    const review = toReview(state).map((slug) => lessons.find((l) => l.slug === slug)).filter(Boolean);
    root.innerHTML = `
      <header class="ac-hero">
        <h1>Learning Academy</h1>
        <p>Short lessons with examples, quick checks, practice and flashcards. ${student ? 'Your progress is saved to your account.' : 'No sign-in needed: your progress is kept in this browser.'}</p>
        <p class="ac-progress-text">${done} of ${lessons.length} lessons completed</p>
        <div class="ac-bar" role="progressbar" aria-label="Lessons completed" aria-valuemin="0" aria-valuemax="${lessons.length}" aria-valuenow="${done}"><span style="width:${lessons.length ? (done / lessons.length) * 100 : 0}%"></span></div>
      </header>
      <p class="ac-checkpoint"><a href="code.html">Practise code in the Coding Playground</a></p>
      <p class="ac-checkpoint"><a href="exams.html">Preparing for GATE? Open the Exam Readiness Map</a></p>
      ${student ? '<p class="ac-checkpoint"><a href="academy.html?view=mistakes">My Mistakes: revise what you got wrong</a></p>' : ''}
      ${next ? `<a class="ac-continue" href="academy.html?lesson=${esc(next.slug)}"><span>${state.last ? 'Continue learning' : 'Start here'}</span><strong>${esc(next.title)}</strong><small>${esc(next.subject)}, about ${Number(next.minutes) || 10} minutes</small></a>` : ''}
      ${review.length ? `<section class="ac-card"><h2>To revise</h2><ul>${review.map((l) => `<li><a href="academy.html?lesson=${esc(l.slug)}#flashcards">${esc(l.title)} flashcards</a></li>`).join('')}</ul></section>` : ''}
      <div class="ac-filters">
        <label>Search lessons <input type="search" id="acSearch" placeholder="loops, joins, binary search"></label>
        <label>Level <select id="acLevel"><option value="">All levels</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label>
      </div>
      <p class="ac-empty" id="acEmpty" role="status" hidden>No lesson matches that search.</p>
      ${arr(subjects).map((s) => `<section class="ac-subject"><h2>${esc(s.title)}</h2><p>${esc(s.summary)}</p>
        ${arr(s.modules).map((m) => `<h3>${esc(m.title)}</h3><ol class="ac-lessons">${arr(m.lessons).map((l) => `
          <li data-level="${esc(l.difficulty)}" data-text="${esc(`${s.title} ${m.title} ${l.title} ${l.summary}`.toLowerCase())}">
            <a href="academy.html?lesson=${esc(l.slug)}" class="${state.done[l.slug] ? 'is-done' : ''}">
              <strong>${esc(l.title)}</strong><span>${esc(l.summary)}</span>
              <small>${esc(l.difficulty)}, ${Number(l.minutes) || 10} min${state.done[l.slug] ? ', completed' : ''}</small>
            </a></li>`).join('')}</ol>
          <p class="ac-checkpoint"><a href="academy.html?checkpoint=${esc(m.slug)}">${passedModules.has(m.slug) ? 'Checkpoint passed: take it again' : 'Take the module checkpoint'}</a></p>`).join('')}
      </section>`).join('')}`;

    const filter = () => {
      const q = root.querySelector('#acSearch').value.trim().toLowerCase();
      const level = root.querySelector('#acLevel').value;
      let shown = 0;
      root.querySelectorAll('.ac-subject').forEach((section) => {
        let inSection = 0;
        section.querySelectorAll('li[data-text]').forEach((li) => {
          const match = (!q || li.dataset.text.includes(q)) && (!level || li.dataset.level === level);
          li.hidden = !match;
          if (match) inSection++;
        });
        section.hidden = !inSection;
        shown += inSection;
      });
      root.querySelector('#acEmpty').hidden = shown > 0;
    };
    root.querySelector('#acSearch').addEventListener('input', filter);
    root.querySelector('#acLevel').addEventListener('change', filter);
  }

  // ---------- Lesson ----------
  function renderLesson(data, lessons) {
    const { lesson } = data;
    const c = lesson.content || {};
    const cards = arr(data.flashcards);
    const questions = arr(data.questions);
    const index = lessons.findIndex((l) => l.slug === lesson.slug);
    const here = lessons[index] || {};
    const prev = index > 0 ? lessons[index - 1] : null;
    const next = index >= 0 ? lessons[index + 1] : null;
    const verified = lesson.last_verified_at;
    const toc = [['learn', 'Learn'], ['examples', 'Examples'], ['practise', 'Practise'], ['flashcards', 'Flashcards'], ['quiz', 'Quiz']];
    const checks = [];
    const pick = (name, options, type) => options.map((o, i) => `<label class="ac-option"><input type="${type}" name="${esc(name)}" value="${i}"> <span>${esc(o)}</span></label>`).join('');
    document.title = `${lesson.title} — PrepWise Academy`;

    root.innerHTML = `
      <nav class="ac-crumbs" aria-label="Breadcrumb"><a href="academy.html">Academy</a> / ${esc(here.subject || '')}</nav>
      <header class="ac-hero">
        <h1>${esc(lesson.title)}</h1>
        <p>${esc(lesson.summary)}</p>
        <p class="ac-progress-text">${esc(lesson.difficulty)}, about ${Number(lesson.minutes) || 10} minutes${verified ? `, checked ${esc(verified)}` : ''}</p>
        ${verified ? '' : '<p class="ac-draft">Draft preview: this lesson has not been verified yet.</p>'}
      </header>
      <nav class="ac-tabs" aria-label="Lesson sections">${toc.map(([id, label]) => `<a href="#${id}">${label}</a>`).join('')}</nav>

      <section class="ac-card" id="learn">
        <h2>What you will learn</h2>${bullets(lesson.objectives)}
        ${paragraphs(c.introduction)}
        <div class="ac-simple"><h3>In simple words</h3>${paragraphs(c.simple)}</div>
        ${c.diagram ? `<pre class="ac-diagram" tabindex="0">${esc(c.diagram)}</pre>` : ''}
        ${arr(c.detailed).map((part) => {
          let check = '';
          if (part.check) {
            const n = checks.push(part.check) - 1;
            check = `<fieldset class="ac-check" data-check="${n}"><legend>Quick check: ${esc(part.check.prompt)}</legend>${pick(`check-${n}`, arr(part.check.options), 'radio')}<p class="ac-feedback" role="status"></p></fieldset>`;
          }
          return `<h3>${esc(part.title)}</h3>${paragraphs(part.text)}${part.diagram ? `<pre class="ac-diagram" tabindex="0">${esc(part.diagram)}</pre>` : ''}${check}`;
        }).join('')}
        <h3>Where it is used</h3>${bullets(c.realWorld)}
      </section>

      <section class="ac-card" id="examples">
        <h2>Examples</h2>
        ${arr(c.code).map((x) => `<h3>${esc(x.title)}</h3>${codeBlock(x.source, { copy: true })}${output(x.output)}`).join('')}
        <h3>Common mistakes</h3>${bullets(c.mistakes)}
        <h3>Remember</h3>${bullets(c.takeaways)}
      </section>

      <section class="ac-card" id="practise">
        <h2>Practise</h2>
        <p>Try each task yourself before opening the solution.</p>
        ${related.length ? `<p>In the Coding Playground: ${related.map((e) => `<a href="code.html?exercise=${esc(e.id)}">${esc(e.title)}</a>`).join(', ')}</p>` : ''}
        ${arr(c.exercises).map((x) => `<h3>${esc(x.level)}</h3><p>${esc(x.task)}</p><details class="ac-reveal"><summary>Show solution</summary>${codeBlock(x.solution?.code, { copy: true })}${output(x.solution?.output)}</details>`).join('')}
        ${c.mission ? `<h3>Challenge mission</h3><p>${esc(c.mission.task)}</p><p class="ac-label">It should:</p>${bullets(c.mission.criteria)}
          <details class="ac-reveal"><summary>Show hints</summary>${bullets(c.mission.hints)}</details>
          <details class="ac-reveal"><summary>Show worked solution</summary>${codeBlock(c.mission.solution?.code, { copy: true })}${output(c.mission.solution?.output)}<p>${esc(c.mission.solution?.explanation)}</p></details>` : ''}
      </section>

      <section class="ac-card" id="flashcards">
        <h2>Flashcards</h2>
        ${cards.length ? `<button type="button" class="ac-flip" aria-live="polite"><span class="ac-side"></span><strong></strong><small>Select to turn the card</small></button>
        <div class="ac-row"><button type="button" class="ac-btn" data-mark="known">I know this</button><button type="button" class="ac-btn ac-btn-quiet" data-mark="review">Revise again</button></div>
        <div class="ac-row"><button type="button" class="ac-btn ac-btn-quiet" data-move="-1">Previous card</button><span class="ac-count"></span><button type="button" class="ac-btn ac-btn-quiet" data-move="1">Next card</button></div>
        <p class="ac-card-status" role="status"></p>` : '<p>No flashcards for this lesson yet.</p>'}
      </section>

      <section class="ac-card" id="quiz">
        <h2>Quiz</h2>
        <p>${esc(c.completion || '')}</p>
        ${questions.map((q, i) => `<fieldset class="ac-question" data-q="${i}">
          <legend><span class="ac-level">${esc(LEVEL[q.difficulty] || q.difficulty)}</span> ${i + 1}. ${esc(q.prompt)}</legend>
          ${q.code ? codeBlock(q.code) : ''}
          ${q.kind === 'multiple' ? '<p class="ac-label">Choose all that apply.</p>' : ''}
          ${pick(`q-${i}`, arr(q.options), q.kind === 'multiple' ? 'checkbox' : 'radio')}
          <button type="button" class="ac-btn ac-btn-quiet ac-answer">Check answer</button>
          <p class="ac-feedback" role="status"></p></fieldset>`).join('')}
        <p class="ac-score" role="status"></p>
        <p class="ac-saved" role="status"></p>
      </section>

      <section class="ac-card">
        <h2>Sources</h2>
        <p>The explanations are written by PrepWise. These references support the facts.</p>
        <ul>${arr(lesson.sources).filter((s) => safeUrl(s.url)).map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a></li>`).join('')}</ul>
      </section>

      <nav class="ac-pager" aria-label="More lessons">
        ${prev ? `<a href="academy.html?lesson=${esc(prev.slug)}"><small>Previous</small>${esc(prev.title)}</a>` : '<span></span>'}
        ${next ? `<a href="academy.html?lesson=${esc(next.slug)}"><small>Next</small>${esc(next.title)}</a>` : '<a href="academy.html"><small>Finished</small>All lessons</a>'}
      </nav>`;

    state.last = { lesson: lesson.slug };
    save(state);

    // Quick checks: instant feedback.
    root.querySelectorAll('.ac-check').forEach((box) => box.addEventListener('change', (e) => {
      const check = checks[Number(box.dataset.check)];
      const right = Number(e.target.value) === check.answer;
      const out = box.querySelector('.ac-feedback');
      out.className = `ac-feedback ${right ? 'is-right' : 'is-wrong'}`;
      out.textContent = right ? `Correct. ${check.explanation}` : 'Not quite. Try another option.';
    }));

    // Quiz: the first checked answer counts towards the score.
    const results = new Map();
    root.querySelectorAll('.ac-question').forEach((box) => {
      box.querySelector('.ac-answer').addEventListener('click', () => {
        const i = Number(box.dataset.q);
        const q = questions[i];
        const chosen = [...box.querySelectorAll('input:checked')].map((el) => Number(el.value));
        const out = box.querySelector('.ac-feedback');
        if (!chosen.length) { out.className = 'ac-feedback'; out.textContent = 'Choose an option first.'; return; }
        const right = chosen.length === q.answers.length && chosen.every((v) => q.answers.includes(v));
        out.className = `ac-feedback ${right ? 'is-right' : 'is-wrong'}`;
        out.textContent = `${right ? 'Correct.' : `Not quite. Answer: ${q.answers.map((a) => q.options[a]).join(', ')}.`} ${q.explanation}`;
        box.querySelectorAll('input').forEach((el) => { el.disabled = true; });
        box.querySelector('.ac-answer').hidden = true;
        results.set(i, right);
        student?.api('academy-answer', { method: 'POST', body: { question: q.slug, chosen } })
          .then((r) => { if (rewardText(r.reward)) root.querySelector('.ac-saved').textContent = `Lesson completion saved to your account.${rewardText(r.reward)}`; })
          .catch(() => { out.textContent += ' (Not saved to your account.)'; });
        if (results.size < questions.length) return;
        const score = [...results.values()].filter(Boolean).length;
        const passed = score >= Math.ceil(questions.length * PASS);
        if (passed) { state.done[lesson.slug] = score; save(state); }
        const summary = root.querySelector('.ac-score');
        summary.innerHTML = `You scored ${score} of ${questions.length}. ${passed ? 'Lesson completed.' : `You need ${Math.ceil(questions.length * PASS)}. Revise and try again. <button type="button" class="ac-btn ac-retry">Retry quiz</button>`}`;
        summary.querySelector('.ac-retry')?.addEventListener('click', () => { renderLesson(data, lessons); document.getElementById('quiz').scrollIntoView(); });
      });
    });

    // Flashcards.
    if (cards.length) {
      let at = 0; let back = false;
      const flip = root.querySelector('.ac-flip');
      const draw = () => {
        const card = cards[at];
        const mark = state.cards[lesson.slug]?.[at];
        flip.classList.toggle('is-back', back);
        flip.querySelector('.ac-side').textContent = back ? 'Answer' : 'Question';
        flip.querySelector('strong').textContent = back ? card.back : card.front;
        root.querySelector('.ac-count').textContent = `${at + 1} of ${cards.length}`;
        const marks = Object.values(state.cards[lesson.slug] || {});
        root.querySelector('.ac-card-status').textContent = `${marks.filter((m) => m === 'known').length} known, ${marks.filter((m) => m === 'review').length} to revise${mark ? `. This card: ${mark === 'known' ? 'known' : 'revise again'}` : ''}`;
      };
      const move = (step) => { at = (at + step + cards.length) % cards.length; back = false; draw(); };
      flip.addEventListener('click', () => { back = !back; draw(); });
      root.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => move(Number(b.dataset.move))));
      root.querySelectorAll('[data-mark]').forEach((b) => b.addEventListener('click', () => {
        state.cards[lesson.slug] = { ...state.cards[lesson.slug], [at]: b.dataset.mark };
        save(state);
        student?.api('academy-progress', { method: 'PUT', body: { lesson: lesson.slug, card: at, mark: b.dataset.mark } }).catch(() => null);
        move(1);
      }));
      draw();
    }

    root.querySelectorAll('.ac-copy').forEach((button) => button.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(button.parentElement.querySelector('code').textContent); button.textContent = 'Copied'; }
      catch { button.textContent = 'Select and copy'; }
      setTimeout(() => { button.textContent = 'Copy'; }, 2000);
    }));

    // A link such as ?lesson=x#flashcards arrives before the page is drawn.
    if (/^#[a-z]+$/.test(global.location.hash)) document.querySelector(global.location.hash)?.scrollIntoView();
  }

  // ---------- Module checkpoint ----------
  async function renderCheckpoint(module) {
    const S = global.PrepWiseStudent;
    if (!S || !(await S.getSession())) {
      root.innerHTML = '<div class="ac-card"><h1>Sign in to take the checkpoint</h1><p>Checkpoints are marked on the server and can earn XP and gems. Lessons, quizzes and flashcards stay open without an account.</p><p><a href="account.html">Sign in</a> · <a href="academy.html">Back to all lessons</a></p></div>';
      return;
    }
    const data = await S.api(`academy-checkpoint?module=${module}`);
    if (data.available === false || !arr(data.questions).length) return message('Checkpoint coming soon', 'This checkpoint is not ready yet.');
    const questions = data.questions;
    document.title = `${data.title} checkpoint — PrepWise Academy`;
    root.innerHTML = `
      <nav class="ac-crumbs" aria-label="Breadcrumb"><a href="academy.html">Academy</a> / Checkpoint</nav>
      <header class="ac-hero"><h1>${esc(data.title)} checkpoint</h1>
        <p>${questions.length} questions. You need ${Number(data.pass_percent)}% to pass. Answers are shown after you pass.</p>
        <p class="ac-progress-text">${Number(data.attempts_left)} of 5 tries left today${data.passed_at ? ', already passed' : ''}</p></header>
      <form class="ac-card" id="acCheckpoint" novalidate>
        ${questions.map((q, i) => `<fieldset class="ac-question" data-slug="${esc(q.slug)}"><legend>${i + 1}. ${esc(q.prompt)}</legend>
          ${q.code ? codeBlock(q.code) : ''}
          ${arr(q.options).map((o, n) => `<label class="ac-option"><input type="${q.kind === 'multiple' ? 'checkbox' : 'radio'}" name="${esc(q.slug)}" value="${n}"> <span>${esc(o)}</span></label>`).join('')}
          <p class="ac-feedback"></p></fieldset>`).join('')}
        <button type="submit" class="ac-btn" ${Number(data.attempts_left) > 0 ? '' : 'disabled'}>Submit checkpoint</button>
        <p class="ac-score" role="status"></p>
        <p class="ac-saved" role="status"></p>
      </form>`;
    const form = root.querySelector('#acCheckpoint');
    if (Number(data.attempts_left) > 0) document.body.setAttribute('data-quiz-active', ''); // pauses the AI coach
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const status = form.querySelector('.ac-score');
      const answers = {};
      let missing = 0;
      form.querySelectorAll('.ac-question').forEach((box) => {
        const chosen = [...box.querySelectorAll('input:checked')].map((el) => Number(el.value));
        if (chosen.length) answers[box.dataset.slug] = chosen; else missing++;
      });
      if (missing) { status.textContent = `Answer every question first: ${missing} left.`; return; }
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      status.textContent = 'Marking…';
      try {
        const result = await S.api('academy-checkpoint', { method: 'POST', body: { module, answers } });
        button.hidden = true;
        document.body.removeAttribute('data-quiz-active');
        const revise = new Map();
        arr(result.results).forEach((r) => {
          const box = form.querySelector(`.ac-question[data-slug="${CSS.escape(r.slug)}"]`);
          if (!box) return;
          const out = box.querySelector('.ac-feedback');
          out.className = `ac-feedback ${r.correct ? 'is-right' : 'is-wrong'}`;
          const q = questions.find((x) => x.slug === r.slug);
          out.textContent = `${r.correct ? 'Correct.' : 'Wrong.'}${r.answers ? ` Answer: ${r.answers.map((a) => q.options[a]).join(', ')}. ${r.explanation}` : ''}`;
          if (!r.correct) revise.set(r.lesson, r.lesson_title);
          box.querySelectorAll('input').forEach((el) => { el.disabled = true; });
        });
        status.innerHTML = `You scored ${Number(result.score)} of ${Number(result.total)}. ${result.passed ? `Checkpoint passed.${esc(rewardText(result.reward))}` : 'Not passed yet.'}
          ${revise.size ? `<br>Revise: ${[...revise].map(([slug, title]) => `<a href="academy.html?lesson=${esc(slug)}">${esc(title)}</a>`).join(', ')}` : ''}
          ${!result.passed && result.attempts_left > 0 ? `<br><a href="academy.html?checkpoint=${esc(module)}">Try again (${Number(result.attempts_left)} left today)</a>` : ''}`;
      } catch (error) {
        button.disabled = false;
        status.textContent = error.message || 'Could not mark the checkpoint. Try again.';
      }
    });
  }

  async function init() {
    const slug = new URLSearchParams(global.location.search).get('lesson');
    const checkpoint = new URLSearchParams(global.location.search).get('checkpoint');
    try {
      if (new URLSearchParams(global.location.search).get('view') === 'mistakes') return await global.PrepWiseRevision.render({ root, esc, codeBlock, message });
      if (checkpoint) return /^[a-z0-9-]{2,60}$/.test(checkpoint) ? await renderCheckpoint(checkpoint) : message('Checkpoint not found', 'It may have been moved.');
      await connectAccount();
      const catalogue = await api('');
      if (!catalogue.available || !arr(catalogue.subjects).length) return message('Lessons are coming soon', 'The Learning Academy is being prepared. Quizzes and company preparation are available now.');
      if (!slug) return renderCatalogue(catalogue.subjects);
      const data = /^[a-z0-9-]{2,60}$/.test(slug) ? await api(`?lesson=${slug}`) : { notFound: true };
      if (data.notFound || !data.lesson) return message('Lesson not found', 'It may have been moved or unpublished.');
      try { related = ((await (await fetch('data/coding/exercises.json')).json()).exercises || []).filter((e) => e.lesson === slug); } catch { related = []; }
      return renderLesson(data, flatten(catalogue.subjects));
    } catch {
      return message('Could not load lessons', 'Check your connection and refresh the page.');
    }
  }
  init();
}(typeof window !== 'undefined' ? window : globalThis));
