// Exam Readiness Map: official syllabus (data/exams/*.json) with the student's own marks.
// Guests keep marks in this browser; signed-in students also save them to their account.
(function (global) {
  'use strict';

  const KEY = 'prepwise_exam_map_v1';
  const STATUS = { none: 'Not started', learning: 'Learning', revision: 'Needs revision', mastered: 'Mastered' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const arr = (v) => (Array.isArray(v) ? v : []);

  const topicsOf = (exam) => arr(exam.sections).flatMap((s) => arr(s.topics).map((t) => ({ ...t, section: s.title })));

  // Counts from the student's own marks. Not a score and not a prediction.
  function summary(topics, marks = {}) {
    const out = { total: topics.length, learning: 0, revision: 0, mastered: 0 };
    topics.forEach((t) => { if (out[marks[t.id]] !== undefined && marks[t.id] !== 'total') out[marks[t.id]]++; });
    out.started = out.learning + out.revision + out.mastered;
    out.remaining = out.total - out.mastered;
    out.masteredPercent = out.total ? Math.round((100 * out.mastered) / out.total) : 0;
    return out;
  }
  // Revise first, then finish what is being learned, then new topics (ones with PrepWise lessons first).
  function nextTopics(topics, marks = {}, limit = 5) {
    const rank = (t) => (marks[t.id] === 'revision' ? 0 : marks[t.id] === 'learning' ? 1 : t.lessons?.length ? 2 : 3);
    return topics.filter((t) => marks[t.id] !== 'mastered').map((t, i) => ({ t, i }))
      .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).slice(0, limit).map((x) => x.t);
  }
  function plan(remaining, examDate, today = new Date()) {
    const end = Date.parse(`${examDate}T00:00:00Z`);
    if (!Number.isFinite(end)) return null;
    const days = Math.ceil((end - Date.parse(`${today.toISOString().slice(0, 10)}T00:00:00Z`)) / 86400e3);
    if (days <= 0) return { days, perWeek: null };
    return { days, perWeek: Math.ceil(remaining / Math.max(1, days / 7)) };
  }

  // Link only to lessons that are actually published.
  const withLessons = (exam, published) => ({ ...exam, sections: arr(exam.sections).map((s) => ({ ...s, topics: arr(s.topics).map((t) => {
    const lessons = arr(t.lessons).filter((l) => published.has(l));
    const { lessons: all, ...rest } = t;
    return lessons.length ? { ...rest, lessons } : rest;
  }) })) });
  const savedNote = (signedIn, saving) => (saving ? 'Your marks are saved to your account.'
    : signedIn ? 'Your marks are kept in this browser. Saving them to your account is not switched on yet.'
      : 'Your marks are kept in this browser. Sign in to keep them across devices: marks made here are then added to your account.');

  // Combine this browser's marks with the account's. "pending" lists changes the account has not confirmed.
  // Guest marks fill gaps only; this student's own unsent changes win; another student's data is dropped.
  function reconcile(local, server, userId) {
    const other = Boolean(local.owner) && local.owner !== userId;
    const own = local.owner === userId;
    const mine = other ? { marks: {}, date: '' } : local;
    const marks = {};
    arr(server.topics).forEach((t) => { marks[t.topic_id] = t.status; });
    // Browser data saved before "pending" existed, and never tied to an account, counts as unsent.
    const pending = mine.pending || (mine.owner ? {} : Object.fromEntries(Object.keys(mine.marks || {}).map((id) => [id, true])));
    const upload = []; const left = {};
    Object.keys(pending).forEach((id) => {
      const status = mine.marks?.[id] || 'none';
      if (!own && (marks[id] || status === 'none')) return;
      if ((marks[id] || 'none') === status) return;
      if (status === 'none') delete marks[id]; else marks[id] = status;
      left[id] = true;
      upload.push({ topic: id, status });
    });
    const sendDate = Boolean(mine.date) && mine.date !== server.date && (own ? Boolean(mine.datePending) : !server.date);
    return { mine: { marks, pending: left, owner: userId, date: sendDate ? mine.date : server.date || '', datePending: sendDate }, upload, sendDate };
  }

  // Coding exercises listed for a topic in the syllabus data. Say so when one cannot be run yet.
  const codingLinks = (topic, exercises) => {
    const items = arr(topic.exercises).map((id) => arr(exercises).find((e) => e.id === id)).filter(Boolean);
    return items.length ? `<small>Code: ${items.map((e) => `<a href="code.html?exercise=${esc(e.id)}">${esc(e.title)}</a>${e.language === 'javascript' ? ' (JavaScript)' : ' (cannot run yet)'}`).join(', ')}</small>` : '';
  };

  global.PrepWiseExamMap = { topicsOf, summary, nextTopics, plan, esc, withLessons, savedNote, reconcile, codingLinks };

  if (typeof document === 'undefined' || !document.getElementById('examMap')) return;

  const root = document.getElementById('examMap');
  let store;
  try { store = JSON.parse(global.localStorage.getItem(KEY)) || {}; } catch { store = {}; }
  const keep = () => { try { global.localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* private mode */ } };

  async function getJson(url) {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function start() {
    const index = await getJson('data/exams/index.json');
    const exams = await Promise.all(arr(index.exams).filter((id) => /^[a-z0-9-]{3,40}$/.test(id)).map((id) => getJson(`data/exams/${id}.json`)));
    const wanted = new URLSearchParams(global.location.search).get('exam') || store.exam;
    let published = new Set();
    try {
      const catalogue = await getJson('/api/academy');
      published = new Set(arr(catalogue.subjects).flatMap((s) => arr(s.modules).flatMap((m) => arr(m.lessons).map((l) => l.slug))));
    } catch { /* no lesson links */ }
    const exam = withLessons(exams.find((e) => e.id === wanted) || exams[0], published);
    store.exam = exam.id;
    let mine = store[exam.id] = { marks: {}, date: '', ...store[exam.id] };
    keep();

    let student = null; let history = []; let signedIn = false;
    try {
      const S = global.PrepWiseStudent;
      const session = S && (await S.getSession());
      if (session) {
        signedIn = true;
        const server = await S.api(`exam-plan?exam=${exam.id}`);
        if (server.available && session.user?.id) {
          student = S;
          history = arr(server.history);
          const merged = reconcile(mine, server, session.user.id);
          mine = store[exam.id] = merged.mine;
          keep();
          // Send what the account is missing; anything that fails stays pending for next time.
          const send = async (body, done) => {
            try { await S.api('exam-plan', { method: 'PUT', body: { exam: exam.id, ...body } }); done(); keep(); } catch { /* retried next visit */ }
          };
          for (const change of merged.upload) await send(change, () => { delete mine.pending[change.topic]; });
          if (merged.sendDate) await send({ date: mine.date }, () => { mine.datePending = false; });
        }
      }
    } catch { /* browser-only mode */ }

    // Flag topics whose lessons your recent quiz answers suggest revising.
    let coding = [];
    try { coding = arr((await getJson('data/coding/exercises.json')).exercises); } catch { /* no coding links */ }
    let weak = new Set();
    if (student) {
      try { weak = new Set(arr((await student.api('academy-mistakes')).weak).map((w) => w.lesson)); } catch { /* not switched on */ }
    }
    render(exams, exam, mine, student, history, signedIn, weak, coding);
  }

  function render(exams, exam, mine, student, history, signedIn, weak, coding) {
    const topics = topicsOf(exam);
    document.title = `${exam.exam} ${exam.paper} ${exam.year} syllabus map — PrepWise`;
    const save = (body) => student?.api('exam-plan', { method: 'PUT', body: { exam: exam.id, ...body } })
      .then(() => { if (body.topic) delete mine.pending?.[body.topic]; else mine.datePending = false; keep(); })
      .catch(() => { root.querySelector('#exStatus').textContent = 'Saved in this browser only for now: it will be sent to your account next time.'; });

    root.innerHTML = `
      <header class="ac-hero">
        <h1>Exam Readiness Map</h1>
        <p>The official ${esc(exam.exam)} ${Number(exam.year)} syllabus, topic by topic, with your own progress.</p>
        <label class="ex-pick">Exam <select id="exExam">${exams.map((e) => `<option value="${esc(e.id)}" ${e.id === exam.id ? 'selected' : ''}>${esc(`${e.exam} ${e.year}: ${e.paper}, ${e.title}`)}</option>`).join('')}</select></label>
        <p class="ac-label">Source: <a href="${esc(exam.source.url)}" target="_blank" rel="noopener noreferrer">official ${esc(exam.paper)} syllabus (${esc(exam.organiser)})</a>, file dated ${esc(exam.source.fileDate)}, checked ${esc(exam.source.verified)}. General Aptitude is a separate section of the exam and is not listed here.</p>
      </header>
      <section class="ac-card" aria-live="polite" id="exSummary"></section>
      <section class="ac-card">
        <h2>Study plan</h2>
        <label class="ex-pick">Your exam date <input type="date" id="exDate" value="${esc(mine.date)}" min="2026-01-01" max="2040-12-31"></label>
        <p class="ac-label">${esc(exam.year)} exam days: ${arr(exam.examDates).map(esc).join(', ')} (<a href="${esc(exam.examDatesSource)}" target="_blank" rel="noopener noreferrer">official dates</a>). Your paper's session is on your admit card.</p>
        <div id="exPlan"></div>
      </section>
      <p class="ac-card-status" id="exStatus" role="status">${savedNote(signedIn, Boolean(student))}</p>
      <section class="ac-card">
        <h2>Syllabus</h2>
        ${arr(exam.sections).map((s) => `<details class="ex-section"><summary><span>${esc(s.title)}</span><small data-count="${esc(s.id)}"></small></summary>
          <ul class="ex-topics">${s.topics.map((t, i) => `${t.group && t.group !== s.topics[i - 1]?.group ? `<li class="ex-group">${esc(t.group)}</li>` : ''}
            <li><span class="ex-title">${esc(t.title)}${t.lessons?.length ? `<small>Related lessons: ${t.lessons.map((l, n) => `<a href="academy.html?lesson=${esc(l)}">${n + 1}</a>`).join(' ')} · <a href="academy.html?lesson=${esc(t.lessons[0])}#flashcards">Flashcards</a></small>` : ''}${codingLinks(t, coding)}${t.lessons?.some((l) => weak.has(l)) ? '<small class="ex-weak">Your recent answers suggest revising this.</small>' : ''}</span>
              <select data-topic="${esc(t.id)}" aria-label="Progress for ${esc(t.title)}">${Object.entries(STATUS).map(([v, l]) => `<option value="${v}" ${(mine.marks[t.id] || 'none') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></li>`).join('')}</ul></details>`).join('')}
      </section>
      <section class="ac-card">
        <h2>Practice papers and mock tests</h2>
        <p>PrepWise does not host previous-year questions or GATE mock tests yet. Use the official ones: <a href="https://gate2027.iitm.ac.in/download" target="_blank" rel="noopener noreferrer">downloads</a> and <a href="https://gate2027.iitm.ac.in/mock_test_links" target="_blank" rel="noopener noreferrer">mock test links</a>.</p>
        <p class="ac-label">PrepWise is not affiliated with GATE. Progress here is based only on what you mark and practise. It is not a GATE score, a prediction or a guarantee of qualifying.</p>
      </section>`;

    const refresh = () => {
      const s = summary(topics, mine.marks);
      root.querySelector('#exSummary').innerHTML = `<h2>Your progress</h2>
        <p><strong>${s.mastered} of ${s.total}</strong> topics marked mastered (${s.masteredPercent}%). ${s.started} started, ${s.revision} need revision, ${s.remaining} still to master.</p>
        <div class="ac-bar" role="progressbar" aria-label="Topics marked mastered" aria-valuemin="0" aria-valuemax="${s.total}" aria-valuenow="${s.mastered}"><span style="width:${s.masteredPercent}%"></span></div>
        <h3>Study next</h3><ul>${nextTopics(topics, mine.marks).map((t) => `<li>${esc(t.title)} <small>(${esc(t.section)}${mine.marks[t.id] ? `, ${esc(STATUS[mine.marks[t.id]].toLowerCase())}` : ''})</small></li>`).join('') || '<li>Everything is marked mastered. Keep revising.</li>'}</ul>
        ${history.length > 1 ? `<h3>Over time</h3><ul>${history.slice(-8).map((h) => `<li>${esc(h.day)}: ${Number(h.mastered)} mastered, ${Number(h.learning) + Number(h.revision)} in progress</li>`).join('')}</ul>` : ''}`;
      arr(exam.sections).forEach((sec) => {
        const x = summary(sec.topics, mine.marks);
        root.querySelector(`[data-count="${sec.id}"]`).textContent = `${x.mastered}/${x.total} mastered`;
      });
      const p = mine.date ? plan(s.remaining, mine.date) : null;
      root.querySelector('#exPlan').innerHTML = !p ? '<p>Choose your date to see a weekly target.</p>'
        : p.days <= 0 ? '<p>That date has passed. Choose a later one.</p>'
          : `<p><strong>${p.days} days left.</strong> To master the remaining ${s.remaining} topics, aim for about <strong>${p.perWeek} a week</strong>.</p>`;
    };

    root.querySelector('#exExam').addEventListener('change', (e) => { global.location.search = `?exam=${encodeURIComponent(e.target.value)}`; });
    root.querySelector('#exDate').addEventListener('change', (e) => {
      mine.date = e.target.value;
      mine.datePending = true;
      keep(); refresh();
      if (mine.date) save({ date: mine.date });
    });
    root.querySelectorAll('select[data-topic]').forEach((box) => box.addEventListener('change', () => {
      const id = box.dataset.topic;
      if (box.value === 'none') delete mine.marks[id]; else mine.marks[id] = box.value;
      // Remember unsent changes; legacy data without the list is left for reconcile() to treat as unsent.
      if (!mine.pending && !mine.owner) mine.pending = Object.fromEntries(Object.keys(mine.marks).map((key) => [key, true]));
      mine.pending = { ...mine.pending, [id]: true };
      keep(); refresh();
      save({ topic: id, status: box.value });
    }));
    refresh();
  }

  start().catch(() => { root.innerHTML = '<div class="ac-card"><h1>Could not load the syllabus</h1><p>Check your connection and refresh the page.</p></div>'; });
}(typeof window !== 'undefined' ? window : globalThis));
