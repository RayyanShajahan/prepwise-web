// Coding Playground: exercises, a small highlighting editor and an isolated JavaScript runner.
// Code runs only in this browser (see functions/code-runner.js). Tests are visible: a browser cannot hide them.
(function (global) {
  'use strict';

  const KEY = 'prepwise_code_v1';
  const NAMES = { javascript: 'JavaScript', python: 'Python', sql: 'SQL', c: 'C', cpp: 'C++' };
  const RUNNABLE = new Set(['javascript']);
  const KEYWORDS = {
    javascript: 'const let var function return if else for while of in new class break continue true false null undefined typeof throw try catch',
    python: 'def return if elif else for while in not and or True False None import from class break continue pass lambda',
    sql: 'select from where order by group having limit join left on as and or not null is distinct insert update delete create table values',
    c: 'int char float double void return if else for while const struct break continue sizeof include',
    cpp: 'int char float double void return if else for while const struct class break continue auto bool true false include std vector size_t'
  };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const arr = (v) => (Array.isArray(v) ? v : []);

  function highlight(code, language) {
    const words = new Set((KEYWORDS[language] || '').split(' '));
    const comment = language === 'python' ? '#[^\\n]*' : language === 'sql' ? '--[^\\n]*' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/';
    const re = new RegExp(`(${comment})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|\\b(\\d+(?:\\.\\d+)?)\\b|\\b([A-Za-z_]\\w*)\\b`, 'g');
    let out = ''; let last = 0; let m;
    while ((m = re.exec(code))) {
      out += esc(code.slice(last, m.index));
      const kind = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : words.has(language === 'sql' ? m[4].toLowerCase() : m[4]) ? 'k' : '';
      out += kind ? `<i class="tk-${kind}">${esc(m[0])}</i>` : esc(m[0]);
      last = re.lastIndex;
    }
    return out + esc(code.slice(last));
  }

  const summarise = (results, total) => ({ passed: arr(results).filter((r) => r.passed).length, total });
  // Improvement over time: keep the last 20 submissions of each exercise.
  const recordSubmit = (entry, score, at) => ({ ...entry, history: [...arr(entry?.history), { at, passed: score.passed, total: score.total }].slice(-20), solved: Boolean(entry?.solved) || (score.total > 0 && score.passed === score.total) });

  global.PrepWisePlayground = { highlight, summarise, recordSubmit };

  if (typeof document === 'undefined' || !document.getElementById('playground')) return;

  const root = document.getElementById('playground');
  let store;
  try { store = JSON.parse(global.localStorage.getItem(KEY)) || {}; } catch { store = {}; }
  const keep = () => { try { global.localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* private mode */ } };

  // ----- runner -----
  let frame = null; let ready = null; let waiting = null; let jobId = 0;
  global.addEventListener('message', (event) => {
    if (!frame || event.source !== frame.contentWindow || !event.data) return;
    if (event.data.ready) ready?.resolve();
    else if (waiting && event.data.id === waiting.id) { waiting.resolve(event.data); waiting = null; }
  });
  function loadRunner() {
    if (ready) return ready.promise;
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    ready = { promise, resolve };
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('title', 'Code runner');
    frame.hidden = true;
    frame.src = '/code-runner?v=2';
    document.body.appendChild(frame);
    return promise;
  }
  async function run(exercise, code, tests) {
    const timeout = (ms, text) => new Promise((resolve) => setTimeout(() => resolve({ error: text, results: [], logs: [] }), ms));
    const started = await Promise.race([loadRunner().then(() => null), timeout(8000, 'The code runner could not start. Refresh the page.')]);
    if (started) return started;
    const id = ++jobId;
    const answer = new Promise((resolve) => { waiting = { id, resolve }; });
    frame.contentWindow.postMessage({ id, code, entry: exercise.entry, tests }, '*');
    return Promise.race([answer, timeout(6000, 'No answer from the code runner. Check your loops and try again.')]);
  }

  // ----- views -----
  function list(exercises) {
    root.innerHTML = `
      <header class="ac-hero"><h1>Coding Playground</h1>
        <p>Short exercises with instant tests. JavaScript runs in your browser now; running Python, SQL, C and C++ is not available yet.</p>
        <p class="ac-progress-text">${exercises.filter((e) => store[e.id]?.solved).length} solved. Progress is kept in this browser.</p></header>
      <div class="ac-filters">
        <label>Language <select data-filter="language"><option value="">All</option>${Object.entries(NAMES).map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
        <label>Level <select data-filter="difficulty"><option value="">All</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label>
        <label>Collection <select data-filter="tag"><option value="">All</option><option value="interview">Placement interviews</option><option value="gate">GATE topics</option></select></label>
      </div>
      <p class="ac-empty" id="pgEmpty" role="status" hidden>No exercise matches those filters.</p>
      <ol class="ac-lessons">${exercises.map((e) => `<li data-language="${esc(e.language)}" data-difficulty="${esc(e.difficulty)}" data-tag="${esc(arr(e.tags).join(' '))}">
        <a href="code.html?exercise=${esc(e.id)}" class="${store[e.id]?.solved ? 'is-done' : ''}"><strong>${esc(e.title)}</strong>
        <small>${esc(NAMES[e.language] || e.language)}, ${esc(e.difficulty)}${RUNNABLE.has(e.language) ? '' : ', running not available yet'}${store[e.id]?.solved ? ', solved' : ''}</small></a></li>`).join('')}</ol>`;
    root.addEventListener('change', () => {
      const f = Object.fromEntries([...root.querySelectorAll('[data-filter]')].map((s) => [s.dataset.filter, s.value]));
      let shown = 0;
      root.querySelectorAll('li[data-language]').forEach((li) => {
        const ok = (!f.language || li.dataset.language === f.language) && (!f.difficulty || li.dataset.difficulty === f.difficulty) && (!f.tag || li.dataset.tag.split(' ').includes(f.tag));
        li.hidden = !ok;
        if (ok) shown++;
      });
      root.querySelector('#pgEmpty').hidden = shown > 0;
    });
  }

  function show(exercise) {
    const can = RUNNABLE.has(exercise.language);
    const saved = store[exercise.id] || {};
    document.title = `${exercise.title} — PrepWise Coding Playground`;
    const call = (t) => (exercise.entry ? `${exercise.entry}(${t.args.map((a) => JSON.stringify(a)).join(', ')})` : t.args.map((a) => JSON.stringify(a)).join(', ') || 'sample data');
    root.innerHTML = `
      <nav class="ac-crumbs" aria-label="Breadcrumb"><a href="code.html">Playground</a> / ${esc(NAMES[exercise.language])}</nav>
      <header class="ac-hero"><h1>${esc(exercise.title)}</h1><p>${esc(exercise.prompt)}</p>
        <p class="ac-progress-text">${esc(exercise.difficulty)}${exercise.lesson ? ' · <a href="academy.html?lesson=' + esc(exercise.lesson) + '">related lesson</a>' : ''}</p></header>
      <section class="ac-card">
        <h2>Examples</h2>
        <ul class="pg-tests">${exercise.tests.map((t) => `<li><code>${esc(call(t))}</code> should give <code>${esc(JSON.stringify(t.expected))}</code><span></span></li>`).join('')}</ul>
        <label class="ac-label" for="pgCode">Your code (${esc(NAMES[exercise.language])})</label>
        <div class="pg-editor"><pre aria-hidden="true"><code></code></pre><textarea id="pgCode" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off" maxlength="20000"></textarea></div>
        <p class="ac-label">Tab inserts two spaces. Press Escape, then Tab, to leave the editor.</p>
        <div class="ac-row ac-start">
          <button type="button" class="ac-btn" data-act="run" ${can ? '' : 'disabled'}>Run first 2 tests</button>
          <button type="button" class="ac-btn" data-act="submit" ${can ? '' : 'disabled'}>Submit (all tests)</button>
          <button type="button" class="ac-btn ac-btn-quiet" data-act="reset">Reset</button>
        </div>
        ${can ? '' : `<p class="ac-draft">Running ${esc(NAMES[exercise.language])} is not available yet. You can write your answer and compare it with the solution.</p>`}
        <p class="ac-score" role="status" id="pgStatus"></p>
        <div id="pgOutput"></div>
      </section>
      <section class="ac-card">
        <h2>Help</h2>
        <div id="pgHints"></div>
        <button type="button" class="ac-btn ac-btn-quiet" data-act="hint">Show a hint</button>
        <details class="ac-reveal"><summary>Show a solution</summary><pre><code>${highlight(exercise.solution, exercise.language)}</code></pre><p>${esc(exercise.explanation)}</p></details>
      </section>
      <section class="ac-card"><h2>Your submissions</h2><ul id="pgHistory"></ul></section>`;

    const area = root.querySelector('#pgCode');
    const mirror = root.querySelector('.pg-editor pre');
    const paint = () => { mirror.firstElementChild.innerHTML = `${highlight(area.value, exercise.language)}\n`; };
    const sync = () => { mirror.scrollTop = area.scrollTop; mirror.scrollLeft = area.scrollLeft; };
    area.value = typeof saved.code === 'string' ? saved.code : exercise.starter;
    paint();
    const persist = () => { store[exercise.id] = { ...store[exercise.id], code: area.value }; keep(); };
    area.addEventListener('input', () => { paint(); persist(); sync(); });
    area.addEventListener('scroll', sync);
    let escaped = false;
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { escaped = true; return; }
      if (e.key === 'Tab' && !escaped && !e.shiftKey) {
        e.preventDefault();
        area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end');
        paint(); persist();
      }
      if (e.key !== 'Tab') escaped = false;
    });

    const history = () => {
      const rows = arr(store[exercise.id]?.history);
      root.querySelector('#pgHistory').innerHTML = rows.length
        ? rows.slice().reverse().map((r) => `<li>${esc(new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}: ${Number(r.passed)} of ${Number(r.total)} tests passed</li>`).join('')
        : '<li>No submissions yet.</li>';
    };
    history();

    let hints = 0;
    root.querySelector('.ac-card + .ac-card [data-act="hint"]').addEventListener('click', (e) => {
      root.querySelector('#pgHints').insertAdjacentHTML('beforeend', `<p>Hint ${hints + 1}: ${esc(exercise.hints[hints])}</p>`);
      hints++;
      if (hints >= exercise.hints.length) e.target.hidden = true;
    });

    root.querySelector('[data-act="reset"]').addEventListener('click', () => {
      if (area.value !== exercise.starter && !global.confirm('Replace your code with the starting code?')) return;
      area.value = exercise.starter; paint(); persist();
    });

    root.querySelectorAll('[data-act="run"], [data-act="submit"]').forEach((button) => button.addEventListener('click', async () => {
      const submit = button.dataset.act === 'submit';
      const tests = submit ? exercise.tests : exercise.tests.slice(0, 2);
      const status = root.querySelector('#pgStatus');
      const output = root.querySelector('#pgOutput');
      const buttons = root.querySelectorAll('[data-act="run"], [data-act="submit"]');
      buttons.forEach((b) => { b.disabled = true; });
      status.textContent = 'Running…';
      output.innerHTML = '';
      const result = await run(exercise, area.value, tests);
      buttons.forEach((b) => { b.disabled = false; });
      const score = summarise(result.results, tests.length);
      root.querySelectorAll('.pg-tests li').forEach((li, i) => {
        const r = result.results?.[i];
        const mark = li.querySelector('span');
        mark.className = r ? (r.passed ? 'is-right' : 'is-wrong') : '';
        mark.textContent = r ? (r.passed ? ' Passed' : ` Failed: got ${r.got}`) : '';
      });
      status.textContent = result.error ? result.error : `${score.passed} of ${score.total} tests passed.`;
      if (arr(result.logs).length) output.innerHTML = `<p class="ac-label">console.log output</p><pre class="ac-output">${esc(result.logs.join('\n'))}</pre>`;
      if (submit) {
        store[exercise.id] = recordSubmit(store[exercise.id], score, new Date().toISOString());
        keep(); history();
      }
    }));
  }

  // Related lessons are linked only when they are published.
  const published = fetch('/api/academy').then((r) => r.json())
    .then((c) => new Set(arr(c.subjects).flatMap((s) => arr(s.modules).flatMap((m) => arr(m.lessons).map((l) => l.slug)))))
    .catch(() => new Set());

  fetch('data/coding/exercises.json').then((r) => r.json()).then(async (data) => {
    const live = await published;
    const exercises = arr(data.exercises).map((e) => (e.lesson && !live.has(e.lesson) ? { ...e, lesson: null } : e));
    const id = new URLSearchParams(global.location.search).get('exercise');
    const found = exercises.find((e) => e.id === id);
    if (found) show(found); else list(exercises);
  }).catch(() => { root.innerHTML = '<div class="ac-card"><h1>Could not load the exercises</h1><p>Check your connection and refresh the page.</p></div>'; });
}(typeof window !== 'undefined' ? window : globalThis));
