/*
 * Learning progress and learning paths. Everything is counted from what the student's
 * account has recorded (completed lessons, finished quizzes), never from page visits.
 */
(function (global) {
  'use strict';
  const arr = (v) => (Array.isArray(v) ? v : []);
  const pct = (done, total) => (total ? Math.round((100 * done) / total) : 0);

  /** `catalogue` is /api/academy: published lessons only. */
  function subjects(catalogue, done) {
    return arr(catalogue.subjects).map((s) => {
      const lessons = arr(s.modules).flatMap((m) => arr(m.lessons));
      const completed = lessons.filter((l) => done.has(l.slug)).length;
      return { title: s.title, total: lessons.length, completed, percent: pct(completed, lessons.length) };
    }).filter((s) => s.total);
  }

  /** published: at least one lesson is live · drafted: written but awaiting review · unwritten. */
  function topicState(topic, published) {
    if (topic.lessons.some((slug) => published.has(slug))) return 'published';
    return topic.lessons.length ? 'drafted' : 'unwritten';
  }

  function pathStatus(path, published, done) {
    const slugs = [...new Set(path.stages.flatMap((s) => s.topics.flatMap((t) => t.lessons)))];
    const available = slugs.filter((slug) => published.has(slug));
    const completed = available.filter((slug) => done.has(slug)).length;
    const topics = path.stages.flatMap((s) => s.topics);
    return {
      id: path.id, title: path.title, available: available.length, completed,
      percent: pct(completed, available.length),
      topics: topics.length,
      topicsReady: topics.filter((t) => topicState(t, published) === 'published').length,
      topicsDrafted: topics.filter((t) => topicState(t, published) === 'drafted').length,
      topicsUnwritten: topics.filter((t) => topicState(t, published) === 'unwritten').length
    };
  }

  /** The last seven days, oldest first, in the student's own time zone. */
  function week(timestamps, now = new Date()) {
    const key = (d) => d.toLocaleDateString('en-CA');
    return Array.from({ length: 7 }, (_, i) => {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
      return { day, count: timestamps.filter((t) => t && key(new Date(t)) === key(day)).length };
    });
  }

  global.PrepWiseLearning = { subjects, pathStatus, week };
  if (typeof document === 'undefined') return;

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const json = (url) => fetch(url).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const bar = (label, completed, total) => `<li><span class="lp-label">${esc(label)}</span><span class="lp-count">${completed} of ${total}</span><progress max="${total || 1}" value="${completed}" aria-label="${esc(label)}: ${completed} of ${total} lessons completed"></progress></li>`;

  async function mine() {
    const S = global.PrepWiseStudent;
    if (!S || !(await S.getSession())) return null;
    const soft = (p) => p.catch(() => ({}));
    const [progress, quizzes, clicks] = await Promise.all([
      soft(S.api('academy-progress')), soft(S.api('quiz-attempts')), soft(S.api('application-clicks'))
    ]);
    return { lessons: arr(progress.lessons), attempts: arr(quizzes.attempts), clicks: arr(clicks.opened) };
  }

  async function dashboardCard(box) {
    const data = await mine();
    if (!data) return;
    const [catalogue, paths] = await Promise.all([json('/api/academy'), json('data/academy/paths.json')]);
    const done = new Set(data.lessons.map((l) => l.lesson_slug));
    const bySubject = subjects(catalogue, done);
    const published = new Set(arr(catalogue.subjects).flatMap((s) => arr(s.modules).flatMap((m) => arr(m.lessons).map((l) => l.slug))));
    const total = bySubject.reduce((n, s) => n + s.total, 0);
    const completed = bySubject.reduce((n, s) => n + s.completed, 0);
    const days = week([...data.lessons.map((l) => l.completed_at), ...data.attempts.map((a) => a.completed_at), ...data.clicks.map((c) => c.clicked_at)]);
    const topics = global.PrepWiseRecommend ? global.PrepWiseRecommend.weakCategories(data.attempts) : [];
    const strong = topics.filter((t) => t.percent >= 75).slice(-3).reverse();
    const weak = topics.filter((t) => t.percent < 60).slice(0, 3);
    const names = (list) => list.map((t) => `${esc(t.category)} (${t.percent}%)`).join(', ');
    box.querySelector('[data-lp]').innerHTML = `
      <p>${total ? `<strong>${completed} of ${total}</strong> published lessons completed (${pct(completed, total)}%).` : 'Lessons appear here once they are published.'}</p>
      ${bySubject.length ? `<ul class="lp-bars">${bySubject.map((s) => bar(s.title, s.completed, s.total)).join('')}</ul>` : ''}
      <h3>Learning paths</h3>
      <ul class="lp-bars">${arr(paths.paths).map((p) => pathStatus(p, published, done)).map((p) => bar(p.title, p.completed, p.available)).join('')}</ul>
      <p class="acct-muted">Path totals count only lessons that are published today. <a href="paths.html">See the full paths</a></p>
      <h3>Last 7 days</h3>
      <ol class="lp-week">${days.map((d) => `<li class="${d.count ? 'on' : ''}"><span>${esc(d.day.toLocaleDateString(undefined, { weekday: 'short' }))}</span><strong>${d.count}</strong></li>`).join('')}</ol>
      <p class="acct-muted">Lessons completed, quizzes finished and applications opened.</p>
      ${strong.length ? `<p><strong>Strong:</strong> ${names(strong)}</p>` : ''}
      ${weak.length ? `<p><strong>Needs practice:</strong> ${names(weak)}</p>` : ''}`;
    box.hidden = false;
  }

  async function pathsPage(box) {
    const [catalogue, paths, data] = await Promise.all([json('/api/academy'), json('data/academy/paths.json'), mine()]);
    const lessons = new Map(arr(catalogue.subjects).flatMap((s) => arr(s.modules).flatMap((m) => arr(m.lessons))).map((l) => [l.slug, l]));
    const done = new Set(arr(data && data.lessons).map((l) => l.lesson_slug));
    const topic = (t) => {
      const ready = t.lessons.filter((slug) => lessons.has(slug));
      const links = ready.map((slug) => `<li><a href="academy.html?lesson=${esc(slug)}">${esc(lessons.get(slug).title)}</a>${done.has(slug) ? ' <span class="lp-done">Completed</span>' : ''}</li>`).join('');
      const waiting = t.lessons.length - ready.length;
      const note = !t.lessons.length ? 'Not written yet'
        : waiting ? `${waiting} ${waiting === 1 ? 'lesson' : 'lessons'} written, awaiting review` : '';
      return `<li><strong>${esc(t.title)}</strong>${note ? ` <span class="acct-muted">${note}</span>` : ''}${ready.length ? `<ul>${links}</ul>` : ''}</li>`;
    };
    box.innerHTML = arr(paths.paths).map((p) => {
      const status = pathStatus(p, new Set(lessons.keys()), done);
      return `<section class="acct-card" aria-labelledby="p-${esc(p.id)}">
        <h2 id="p-${esc(p.id)}">${esc(p.title)}</h2><p>${esc(p.summary)}</p>
        <p class="acct-muted">Topics: ${status.topicsReady} published, ${status.topicsDrafted} awaiting review, ${status.topicsUnwritten} not written yet (${status.topics} in all).${data ? ` You have completed ${status.completed} of ${status.available} published lessons.` : ''}</p>
        ${p.stages.map((s) => `<details class="lp-stage"${s.level === 'Beginner' ? ' open' : ''}><summary>${esc(s.level)} <span class="acct-muted">about ${esc(s.hours)} hours</span></summary>
          <h3>You will be able to</h3><ul>${s.objectives.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
          <h3>Topics</h3><ul class="lp-topics">${s.topics.map(topic).join('')}</ul>
          <h3>Project: ${esc(s.project.title)}</h3><p>${esc(s.project.brief)}</p>
          <ol>${s.project.steps.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>
          <p><strong>Finished when:</strong> ${esc(s.project.doneWhen)}</p></details>`).join('')}
      </section>`;
    }).join('') || '<p>The learning paths could not be loaded. Try again shortly.</p>';
  }

  const card = document.getElementById('learningProgress');
  if (card) dashboardCard(card).catch(() => null);
  const page = document.getElementById('pathList');
  if (page) pathsPage(page).catch(() => null);
}(typeof window !== 'undefined' ? window : globalThis));
