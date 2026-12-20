/* AI Placement Coach: the chat used by coach.html and the floating P, plus the dashboard card. History lives on the server. */
(function (root) {
  'use strict';

  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inline = (line) => line.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  /** A small, safe subset of Markdown. Everything is escaped before any tag is added. */
  function render(source) {
    return esc(source).split(/^```[^\n]*$/m).map((part, i) => {
      if (i % 2) return `<pre><code>${part.replace(/^\n|\n$/g, '')}</code></pre>`;
      let html = '';
      let list = '';
      const close = () => { if (list) { html += `</${list}>`; list = ''; } };
      part.split('\n').forEach((line) => {
        const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
        const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
        if (bullet || ordered) {
          const kind = bullet ? 'ul' : 'ol';
          if (list !== kind) { close(); html += `<${kind}>`; list = kind; }
          html += `<li>${inline((bullet || ordered)[1])}</li>`;
          return;
        }
        close();
        if (!line.trim()) return;
        const heading = /^#{1,6}\s+(.*)$/.exec(line);
        html += heading ? `<p><strong>${inline(heading[1])}</strong></p>` : `<p>${inline(line)}</p>`;
      });
      close();
      return html;
    }).join('');
  }

  const resetTime = () => {
    const now = new Date();
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
    return next.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  };

  /** Runs the chat inside box (the coach page, or the floating panel). onMood drives the mascot. */
  function mount(box, { onMood = () => {} } = {}) {
    const $ = (id) => box.querySelector(`#${id}`);
    const log = $('coachLog');
    const input = $('coachInput');
    const owner = () => root.PrepWiseStudent?.readSession()?.user?.id || null;
    let who = null;
    let turn = 0; // bumped on every reload, so a late answer is never shown to another account
    let fresh = false;
    let busy = false;
    let confirmTimer = null;

    let state = 'loading';
    let paused = false; // a quiz is open in this or another tab
    const pause = document.createElement('p');
    pause.className = 'coach-paused';
    pause.setAttribute('role', 'status');
    pause.textContent = 'The coach is paused while you have a quiz open. Finish or close the quiz and it comes back.';
    pause.hidden = true;
    box.appendChild(pause);

    const show = (next) => {
      state = next;
      ['loading', 'signed-out', 'unavailable', 'chat'].forEach((name) => {
        box.querySelector(`[data-coach="${name}"]`).hidden = name !== state || (paused && state === 'chat');
      });
      pause.hidden = !(paused && state === 'chat');
    };

    async function checkQuiz() {
      const running = Boolean(await root.PrepWiseStudent?.quizRunning?.());
      if (running !== paused) { paused = running; show(state); }
      return running;
    }

    function addMessage(role, content, { note, divider } = {}) {
      if (divider && log.childElementCount) log.insertAdjacentHTML('beforeend', '<div class="coach-divider">New conversation</div>');
      const item = document.createElement('div');
      item.className = `coach-msg coach-msg-${role}`;
      const name = role === 'user' ? 'You' : 'Coach';
      item.innerHTML = `<span class="coach-who">${name}</span>${role === 'user' ? `<p class="coach-plain">${esc(content)}</p>` : render(content)}${note ? `<small class="coach-note">${esc(note)}</small>` : ''}`;
      log.appendChild(item);
      item.scrollIntoView({ block: 'nearest' });
      return item;
    }

    function status(message, kind = '') {
      const line = $('coachStatus');
      line.textContent = message;
      line.className = `coach-status ${kind}`;
      line.hidden = !message;
    }

    function setRemaining(remaining, limit) {
      if (limit) $('coachRemaining').dataset.limit = limit;
      $('coachRemaining').textContent = `${remaining} of ${$('coachRemaining').dataset.limit} messages left today`;
      if (remaining <= 0) status(`You have used today's messages. You can try again after ${resetTime()}.`, 'is-limit');
    }

    function toggleStarters() { $('coachStarters').hidden = log.childElementCount > 0; }

    async function send(text) {
      const message = text.trim();
      if (!message || busy) return;
      const mineTurn = turn;
      busy = true;
      $('coachSend').disabled = true;
      status('');
      if (await checkQuiz() || mineTurn !== turn) {
        if (mineTurn === turn) { busy = false; $('coachSend').disabled = false; }
        return;
      }
      const mine = addMessage('user', message, { divider: fresh });
      const waiting = addMessage('assistant', 'Thinking…');
      waiting.classList.add('is-waiting');
      toggleStarters();
      input.value = '';
      onMood('thinking');
      try {
        const result = await root.PrepWiseStudent.api('coach', { method: 'POST', body: { message, useContext: $('coachContext').checked, fresh } });
        if (mineTurn !== turn) return;
        fresh = false;
        waiting.remove();
        addMessage('assistant', result.reply, { note: result.used.length ? `Personalised using your PrepWise ${result.used.join(' and ')}.` : '' });
        setRemaining(result.remaining);
        onMood('happy');
      } catch (error) {
        if (mineTurn !== turn) return;
        waiting.remove();
        mine.remove();
        input.value = message;
        toggleStarters();
        const limit = error.status === 429 && !/few seconds/.test(error.message);
        status(limit ? `${error.message} You can try again after ${resetTime()}.` : error.message || 'Something went wrong. Try again.', limit ? 'is-limit' : 'is-error');
        onMood('error');
      } finally {
        if (mineTurn === turn) {
          busy = false;
          $('coachSend').disabled = false;
        }
      }
    }

    async function clearHistory() {
      const button = $('coachClear');
      if (!confirmTimer) {
        button.textContent = 'Tap again to delete';
        confirmTimer = setTimeout(() => { confirmTimer = null; button.textContent = 'Clear history'; }, 5000);
        return;
      }
      clearTimeout(confirmTimer);
      confirmTimer = null;
      button.textContent = 'Clear history';
      try {
        await root.PrepWiseStudent.api('coach', { method: 'DELETE' });
        log.innerHTML = '';
        fresh = false;
        toggleStarters();
        status('Your chat history was deleted.');
      } catch { status('Could not delete the history. Try again.', 'is-error'); }
    }

    function forget() {
      turn += 1;
      busy = false;
      fresh = false;
      log.innerHTML = '';
      input.value = '';
      $('coachContext').checked = false;
      $('coachSend').disabled = false;
      status('');
    }

    async function start() {
      const S = root.PrepWiseStudent;
      forget();
      const mineTurn = turn;
      try {
        const config = await fetch('/api/config', { headers: { Accept: 'application/json' } }).then((r) => r.json());
        if (!S || !config.coachEnabled || !(await S.authConfig()).enabled) return show('unavailable');
        if (!(await S.getSession())) return show('signed-out');
        who = owner();
        const data = await S.api('coach');
        if (mineTurn !== turn) return;
        if (!data.available) return show('unavailable');
        data.messages.forEach((m) => addMessage(m.role, m.content, { divider: m.starts_new }));
        input.maxLength = data.maxInput;
        show('chat');
        setRemaining(data.remaining, data.limit);
        toggleStarters();
      } catch (error) {
        if (mineTurn === turn) show(error.status === 401 ? 'signed-out' : 'unavailable');
      }
    }

    const onAuth = () => {
      const now = root.PrepWiseStudent.readSession();
      if (!now) { forget(); who = null; show('signed-out'); } else if (who && owner() !== who) start();
    };
    const onStorage = (e) => { if (e.key === 'prepwise_student_session') onAuth(); };

    $('coachForm').addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && root.matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(input.value); }
    });
    $('coachStarters').addEventListener('click', (e) => { if (e.target.tagName === 'BUTTON') send(e.target.textContent); });
    $('coachNew').addEventListener('click', () => {
      fresh = true;
      status('New conversation: your next question starts with a clean slate.');
      input.focus();
    });
    $('coachClear').addEventListener('click', clearHistory);
    root.addEventListener('prepwise:auth-changed', onAuth);
    root.addEventListener('storage', onStorage);
    const quizTimer = setInterval(checkQuiz, 2000);
    checkQuiz();
    start();

    return {
      destroy() {
        clearInterval(quizTimer);
        pause.remove();
        forget();
        root.removeEventListener('prepwise:auth-changed', onAuth);
        root.removeEventListener('storage', onStorage);
      }
    };
  }

  root.PrepWiseCoach = { render, mount };

  // Dashboard card: shown only when the feature is switched on.
  const card = document.getElementById('coachCard');
  if (card) {
    fetch('/api/config', { headers: { Accept: 'application/json' } })
      .then((r) => r.json())
      .then((config) => { card.hidden = !config.coachEnabled; })
      .catch(() => null);
  }

  const page = document.getElementById('coach');
  if (page) mount(page);
})(window);
