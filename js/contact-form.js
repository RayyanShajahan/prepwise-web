/**
 * PrepWise — contact form (contact.html).
 * Sends the message to the existing /api/feedback endpoint, which stores it in the
 * feedback table that Admins review (Admin → Content management → feedback).
 */
(function () {
  'use strict';

  const form = document.getElementById('contactForm');
  if (!form) return;
  const status = document.getElementById('contactStatus');
  const submit = document.getElementById('contactSubmit');
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function say(text, ok) {
    status.textContent = text;
    status.style.color = ok ? 'var(--color-success, #15803d)' : 'var(--color-danger, #b91c1c)';
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const kind = form.elements.kind.value;
    const text = form.elements.message.value.trim();
    const reply = form.elements.reply.value.trim();

    if (text.length < 5) { say('Write a short message first (at least 5 characters).', false); form.elements.message.focus(); return; }
    if (reply && !EMAIL.test(reply)) { say('Check the reply email address, or leave it empty.', false); form.elements.reply.focus(); return; }

    const message = reply ? `${text}\n\nReply to: ${reply}` : text;
    submit.disabled = true;
    say('Sending…', true);
    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ kind, message, pagePath: '/contact' })
      });
      if (!response.ok) throw new Error(String(response.status));
      form.reset();
      say(reply ? 'Message sent. The team will reply to the address you gave.' : 'Message sent. Thank you for helping improve PrepWise.', true);
    } catch (error) {
      say('The message could not be sent. Check your connection and try again.', false);
    } finally {
      submit.disabled = false;
    }
  });
})();
