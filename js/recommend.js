// "What to study next" on the dashboard, built only from the student's own saved activity.
// Nothing is called weak from a single answer, and nothing is stored: it is worked out each visit.
(function (global) {
  'use strict';

  const WEAK_PERCENT = 60;
  const MIN_QUIZ_ANSWERS = 10; // per category, across the latest attempts
  const arr = (v) => (Array.isArray(v) ? v : []);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Per quiz category, from the latest attempts. A full test counts only when nothing was skipped,
  // because its breakdown cannot tell a skipped question from a wrong one.
  function weakCategories(attempts) {
    const totals = new Map();
    const latest = arr(attempts).slice().sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at))).slice(0, 20);
    const add = (category, correct, answered, company) => {
      const t = totals.get(category) || { category, correct: 0, answered: 0, company };
      t.correct += correct; t.answered += answered;
      totals.set(category, t);
    };
    latest.forEach((a) => {
      if (a.category && a.category !== 'all') add(a.category, Number(a.correct_count) || 0, Number(a.answered_count) || 0, a.company_slug);
      else if (a.answered_count === a.question_count) {
        Object.entries(a.category_breakdown || {}).forEach(([c, v]) => add(c, Number(v?.correct) || 0, Number(v?.total) || 0, a.company_slug));
      }
    });
    return [...totals.values()].filter((t) => t.answered >= MIN_QUIZ_ANSWERS && (100 * t.correct) / t.answered < WEAK_PERCENT)
      .map((t) => ({ ...t, percent: Math.round((100 * t.correct) / t.answered) })).sort((a, b) => a.percent - b.percent);
  }

  function recommend(data, limit = 5) {
    const out = [];
    const lessons = arr(data.lessons);
    const exercisesFor = (slug) => arr(data.exercises).filter((e) => e.lesson === slug).map((e) => ({ label: `Code: ${e.title}`, href: `code.html?exercise=${e.id}` }));
    const lessonLinks = (slug) => [{ label: 'Lesson', href: `academy.html?lesson=${slug}` }, { label: 'Flashcards', href: `academy.html?lesson=${slug}#flashcards` }, ...exercisesFor(slug)];

    const due = arr(data.academy?.items).filter((i) => i.due).length + arr(data.quiz?.items).filter((i) => i.due).length;
    if (due) out.push({ title: `Revise ${due} ${due === 1 ? 'question' : 'questions'} due today`, reason: 'You answered them wrong before and the review date has arrived.', links: [{ label: 'My Mistakes', href: 'academy.html?view=mistakes' }] });

    arr(data.academy?.weak).slice(0, 2).forEach((w) => out.push({ title: `Go over ${w.lesson_title}`, reason: `${w.accuracy}% of your last ${w.answers} answers there were correct.`, links: lessonLinks(w.lesson) }));

    weakCategories(data.attempts).slice(0, 2).forEach((c) => out.push({
      title: `Practise ${c.category}`, reason: `${c.percent}% correct across your last ${c.answered} answers.`,
      links: [{ label: 'Take a quiz', href: `quiz.html?${new URLSearchParams({ company: c.company || 'tcs', category: c.category })}` }]
    }));

    arr(data.examRevision).slice(0, 1).forEach((t) => out.push({
      title: `Return to ${t.title}`, reason: `You marked this ${t.exam} topic as needing revision.`,
      links: [...arr(t.lessons).filter((s) => lessons.some((l) => l.slug === s)).slice(0, 1).flatMap(lessonLinks), { label: 'Syllabus map', href: `exams.html?exam=${t.examId}` }]
    }));

    const done = new Set(arr(data.done));
    const next = lessons.find((l) => !done.has(l.slug) && !out.some((r) => r.links.some((x) => x.href === `academy.html?lesson=${l.slug}`)));
    if (next) out.push({ title: `Next lesson: ${next.title}`, reason: done.size ? 'The next one you have not completed.' : 'A good place to start.', links: lessonLinks(next.slug) });

    return out.slice(0, limit);
  }

  /**
   * Stops the same suggestion leading the list day after day: one shown on three earlier
   * days drops below the others. `seen` maps a title to the days it was shown.
   */
  function rotate(items, seen, today) {
    const earlier = (r) => arr(seen[r.title]).filter((d) => d < today).length;
    const list = [...items.filter((r) => earlier(r) < 3), ...items.filter((r) => earlier(r) >= 3)];
    const next = {};
    list.forEach((r) => { next[r.title] = [...new Set([...arr(seen[r.title]), today])].slice(-7); });
    return { list, seen: next };
  }

  global.PrepWiseRecommend = { recommend, weakCategories, rotate };

  if (typeof document === 'undefined' || !document.getElementById('studyNext')) return;

  async function load() {
    const box = document.getElementById('studyNext');
    const S = global.PrepWiseStudent;
    if (!S || !(await S.getSession())) return;
    const soft = (promise, fallback) => promise.catch(() => fallback);
    const json = (url) => soft(fetch(url).then((r) => r.json()), {});
    const [academy, quiz, history, progress, catalogue, coding, index] = await Promise.all([
      soft(S.api('academy-mistakes'), {}), soft(S.api('quiz-mistakes'), {}), soft(S.api('quiz-attempts'), {}), soft(S.api('academy-progress'), {}),
      json('/api/academy'), json('data/coding/exercises.json'), json('data/exams/index.json')
    ]);
    const examRevision = [];
    for (const id of arr(index.exams)) {
      const mine = await soft(S.api(`exam-plan?exam=${id}`), {});
      const marked = new Set(arr(mine.topics).filter((t) => t.status === 'revision').map((t) => t.topic_id));
      if (!marked.size) continue;
      const exam = await json(`data/exams/${id}.json`);
      arr(exam.sections).forEach((s) => arr(s.topics).forEach((t) => { if (marked.has(t.id)) examRevision.push({ ...t, exam: `${exam.exam} ${exam.paper}`, examId: id }); }));
    }
    const all = recommend({
      academy, quiz, attempts: history.attempts, done: arr(progress.lessons).map((l) => l.lesson_slug),
      lessons: arr(catalogue.subjects).flatMap((s) => arr(s.modules).flatMap((m) => arr(m.lessons))),
      exercises: coding.exercises, examRevision
    }, 8);
    // Kept in this browser only, per account.
    const key = `prepwise_study_seen:${(await S.getSession())?.user?.id || ''}`;
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem(key)) || {}; } catch { /* start again */ }
    const turned = rotate(all, seen, new Date().toLocaleDateString('en-CA'));
    try { localStorage.setItem(key, JSON.stringify(turned.seen)); } catch { /* storage full or blocked */ }
    const list = turned.list.slice(0, 5);
    box.querySelector('ol').innerHTML = list.length
      ? list.map((r) => `<li><strong>${esc(r.title)}</strong><span>${esc(r.reason)}</span><span class="sn-links">${r.links.map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join('')}</span></li>`).join('')
      : '<li><span>Take a quiz or a lesson while signed in. Suggestions appear after a few answers.</span><span class="sn-links"><a href="quiz.html">Take a quiz</a><a href="academy.html">Lessons</a></span></li>';
    box.hidden = false;
  }
  load().catch(() => null); // the dashboard works without suggestions
}(typeof window !== 'undefined' ? window : globalThis));
