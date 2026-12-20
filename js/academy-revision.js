// Revision Centre ("My Mistakes"): retry wrong answers on a spaced schedule. Signed-in only.
(function (global) {
  'use strict';

  const SESSION = 10;
  const FILTERS = { due: 'Due now', all: 'All mistakes', repeat: 'Missed more than once', saved: 'Saved', mastered: 'Mastered' };

  function select(items, { show = 'due', subject = '', lesson = '', difficulty = '' } = {}) {
    return (items || []).filter((i) => (show === 'due' ? i.due : show === 'repeat' ? i.wrong >= 2 : show === 'saved' ? i.saved : show === 'mastered' ? i.mastered : i.wrong > 0)
      && (!subject || i.subject === subject) && (!lesson || i.lesson === lesson) && (!difficulty || i.difficulty === difficulty));
  }
  // A revision session: what is due, the most often missed first.
  const session = (items) => select(items, { show: 'due' }).sort((a, b) => b.wrong - a.wrong || String(a.next_review).localeCompare(String(b.next_review))).slice(0, SESSION);

  const quizItem = (q) => ({ source: 'quiz', slug: `quiz:${q.company}:${q.id}`, company: q.company, id: q.id, lesson: `quiz:${q.company}:${q.category}`,
    lesson_title: `${q.company_name}: ${q.category}`, subject: 'Company quizzes', kind: 'single', difficulty: q.difficulty, prompt: q.prompt, code: null, options: q.options,
    wrong: q.wrong, attempts: q.attempts, saved: q.saved, understood: q.understood, mastered: q.mastered, next_review: q.next_review, due: q.due });
  // Either source may be switched off; show whatever is available.
  function combine(academy, quiz) {
    if (academy.available === false && quiz.available === false) return { available: false };
    return { items: [...(academy.items || []), ...(quiz.items || []).map(quizItem)], locked: academy.locked || [], weak: academy.weak || [], weeks: academy.weeks || [] };
  }

  async function render({ root, esc, codeBlock, message }) {
    const S = global.PrepWiseStudent;
    if (!S || !(await S.getSession())) {
      root.innerHTML = '<div class="ac-card"><h1>Sign in to see your mistakes</h1><p>My Mistakes keeps the questions you got wrong and brings them back at the right time. Lessons stay open without an account.</p><p><a href="account.html">Sign in</a> · <a href="academy.html">Back to all lessons</a></p></div>';
      return;
    }
    const load = async () => {
      const [academy, quiz] = await Promise.all(['academy-mistakes', 'quiz-mistakes'].map((path) => S.api(path).catch(() => ({ available: false }))));
      return combine(academy, quiz);
    };
    let data = await load();
    if (data.available === false) return message('Coming soon', 'My Mistakes is not switched on yet.');
    let exercises = [];
    try { exercises = (await (await fetch('data/coding/exercises.json')).json()).exercises || []; } catch { /* no coding links */ }
    const view = { show: select(data.items, { show: 'due' }).length ? 'due' : 'all', subject: '', lesson: '', difficulty: '', only: null };
    document.title = 'My Mistakes — PrepWise Academy';

    const codeLinks = (slug) => exercises.filter((e) => e.lesson === slug).map((e) => ` · <a href="code.html?exercise=${esc(e.id)}">Code: ${esc(e.title)}</a>`).join('');
    const lessonLinks = (slug) => `<a href="academy.html?lesson=${esc(slug)}">Lesson</a> · <a href="academy.html?lesson=${esc(slug)}#flashcards">Flashcards</a> · <a href="academy.html?lesson=${esc(slug)}#practise">Practice tasks</a>${codeLinks(slug)}`;
    const links = (i) => (i.source === 'quiz' ? `<a href="company.html?id=${esc(i.company)}">Company guide</a> · <a href="quiz.html?company=${esc(i.company)}">Practise this company</a>` : lessonLinks(i.lesson));
    const card = (i) => `
      <fieldset class="ac-question" data-slug="${esc(i.slug)}">
        <legend>${esc(i.prompt)}</legend>
        <p class="ac-label">${esc(i.subject)}, ${esc(i.lesson_title)} · missed ${Number(i.wrong)} ${Number(i.wrong) === 1 ? 'time' : 'times'} in ${Number(i.attempts)} ${Number(i.attempts) === 1 ? 'answer' : 'answers'}${i.mastered ? ' · mastered' : i.understood ? ' · marked understood' : i.due ? ' · due now' : ` · back on ${esc(i.next_review)}`}</p>
        ${i.code ? codeBlock(i.code) : ''}
        ${i.options.map((o, n) => `<label class="ac-option"><input type="${i.kind === 'multiple' ? 'checkbox' : 'radio'}" name="${esc(i.slug)}" value="${n}"> <span>${esc(o)}</span></label>`).join('')}
        <div class="ac-row ac-start">
          <button type="button" class="ac-btn" data-act="retry">Check my answer</button>
          <button type="button" class="ac-btn ac-btn-quiet" data-act="saved" aria-pressed="${Boolean(i.saved)}">${i.saved ? 'Saved' : 'Save'}</button>
          <button type="button" class="ac-btn ac-btn-quiet" data-act="understood" aria-pressed="${Boolean(i.understood)}">${i.understood ? 'Understood' : 'Mark understood'}</button>
        </div>
        <p class="ac-feedback" role="status"></p>
        <p class="ac-label">Revise: ${links(i)}</p>
      </fieldset>`;

    function draw() {
      const all = data.items || [];
      const list = view.only ? view.only.map((slug) => all.find((i) => i.slug === slug)).filter(Boolean) : select(all, view);
      const uniq = (key) => [...new Set(all.map((i) => i[key]))];
      const due = session(all);
      const option = (value, label, current) => `<option value="${esc(value)}" ${value === current ? 'selected' : ''}>${esc(label)}</option>`;
      root.innerHTML = `
        <nav class="ac-crumbs" aria-label="Breadcrumb"><a href="academy.html">Academy</a> / My Mistakes</nav>
        <header class="ac-hero"><h1>My Mistakes</h1>
          <p>Questions you got wrong come back after 1, 3, 7, 14 and 30 days. A question is mastered after correct answers on 3 different days at least a week apart.</p>
          <p class="ac-progress-text">${select(all, { show: 'due' }).length} due now, ${select(all, { show: 'all' }).length} in your notebook, ${select(all, { show: 'mastered' }).length} mastered</p>
          ${due.length && !view.only ? `<button type="button" class="ac-btn" data-act="session">Start a revision session (${due.length})</button>` : ''}
          ${view.only ? '<button type="button" class="ac-btn ac-btn-quiet" data-act="end">End session</button>' : ''}</header>
        ${(data.weak || []).length ? `<section class="ac-card"><h2>Worth another look</h2><ul>${data.weak.map((w) => `<li>${esc(w.lesson_title)}: ${Number(w.accuracy)}% of your last ${Number(w.answers)} answers. ${lessonLinks(w.lesson)}</li>`).join('')}</ul></section>` : ''}
        ${(data.weeks || []).length ? `<section class="ac-card"><h2>Accuracy by week</h2><ul>${data.weeks.map((w) => `<li>Week of ${esc(w.week)}: ${Math.round((100 * w.correct) / w.answers)}% (${Number(w.correct)} of ${Number(w.answers)})</li>`).join('')}</ul></section>` : ''}
        ${view.only ? '' : `<div class="ac-filters">
          <label>Show <select data-filter="show">${Object.entries(FILTERS).map(([v, l]) => option(v, l, view.show)).join('')}</select></label>
          <label>Subject <select data-filter="subject">${option('', 'All subjects', view.subject)}${uniq('subject').map((v) => option(v, v, view.subject)).join('')}</select></label>
          <label>Topic <select data-filter="lesson">${option('', 'All topics', view.lesson)}${uniq('lesson').map((v) => option(v, all.find((i) => i.lesson === v).lesson_title, view.lesson)).join('')}</select></label>
          <label>Level <select data-filter="difficulty">${option('', 'All levels', view.difficulty)}${uniq('difficulty').map((v) => option(v, v, view.difficulty)).join('')}</select></label>
        </div>`}
        <section class="ac-card" aria-label="Questions">${list.length ? list.map(card).join('') : `<p>${all.length ? 'Nothing here with these filters.' : 'No mistakes recorded yet. Take a company quiz or a lesson quiz while signed in.'}</p>`}</section>
        ${(data.locked || []).length ? `<section class="ac-card"><h2>From checkpoints not yet passed</h2><p>These questions stay hidden until you pass, so revise the lesson first.</p><ul>${data.locked.map((l) => `<li>${esc(l.lesson_title)}: ${Number(l.count)} missed. ${lessonLinks(l.lesson)}</li>`).join('')}</ul></section>` : ''}
        <section class="ac-card"><h2>Your data</h2><p>Clearing removes your saved answers and this notebook. Completed lessons, checkpoints, XP and gems stay.</p>
          <button type="button" class="ac-btn ac-btn-quiet" data-act="clear">Clear my mistake history</button><p class="ac-feedback" id="acClearStatus" role="status"></p></section>`;
    }

    root.addEventListener('change', (e) => {
      const key = e.target.dataset?.filter;
      if (!key) return;
      view[key] = e.target.value;
      draw();
      root.querySelector(`[data-filter="${key}"]`)?.focus();
    });
    root.addEventListener('click', async (e) => {
      const button = e.target.closest('[data-act]');
      if (!button) return;
      const act = button.dataset.act;
      const box = button.closest('.ac-question');
      const item = box && data.items.find((i) => i.slug === box.dataset.slug);
      const say = (target, text, kind = '') => { target.className = `ac-feedback ${kind}`; target.textContent = text; };
      try {
        if (act === 'session') { view.only = session(data.items).map((i) => i.slug); draw(); }
        else if (act === 'end') { view.only = null; data = await load(); draw(); }
        else if (act === 'clear') {
          if (!global.confirm('Clear your saved answers and mistake notebook? This cannot be undone.')) return;
          await Promise.all(['academy-mistakes', 'quiz-mistakes'].map((path) => S.api(path, { method: 'DELETE' })));
          data = await load(); view.only = null; draw();
        } else if (act === 'saved' || act === 'understood') {
          const value = !item[act];
          if (item.source === 'quiz') await S.api('quiz-mistakes', { method: 'PUT', body: { company: item.company, id: item.id, [act]: value } });
          else await S.api('academy-mistakes', { method: 'PUT', body: { question: item.slug, [act]: value } });
          item[act] = value;
          if (act === 'understood' && value) item.due = false;
          button.setAttribute('aria-pressed', String(value));
          button.textContent = act === 'saved' ? (value ? 'Saved' : 'Save') : value ? 'Understood' : 'Mark understood';
        } else if (act === 'retry') {
          const out = box.querySelector('.ac-feedback');
          const chosen = [...box.querySelectorAll('input:checked')].map((el) => Number(el.value));
          if (!chosen.length) return say(out, 'Choose an option first.');
          button.disabled = true;
          const r = item.source === 'quiz'
            ? await S.api('quiz-mistakes', { method: 'PUT', body: { company: item.company, id: item.id, chosen: chosen[0] } })
            : await S.api('academy-mistakes', { method: 'POST', body: { question: item.slug, chosen } });
          say(out, `${r.correct ? 'Correct.' : `Not quite. Answer: ${r.answers.map((a) => item.options[a]).join(', ')}.`} ${r.explanation} ${r.mastered ? 'Mastered.' : `Next review: ${r.next_review}.`}`, r.correct ? 'is-right' : 'is-wrong');
          box.querySelectorAll('input').forEach((el) => { el.disabled = true; });
          button.hidden = true;
        }
      } catch (error) {
        button.disabled = false;
        say(box?.querySelector('.ac-feedback') || root.querySelector('#acClearStatus'), error.message || 'Could not save. Try again.', 'is-wrong');
      }
    });
    draw();
  }

  global.PrepWiseRevision = { render, select, session, combine };
}(typeof window !== 'undefined' ? window : globalThis));
