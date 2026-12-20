/**
 * PrepWise — content source (js/services/contentSource.js)
 * Loads public content from the Pages Functions API (Admin edits included) and
 * falls back to the static JSON file whenever the API is missing, slow or failing.
 * Returns a standard Response, so callers keep using `response.ok` / `response.json()`.
 */
(function () {
  'use strict';

  const API_TIMEOUT_MS = 4000;

  async function prepwiseFetchContent(apiUrl, fileUrl, init) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), API_TIMEOUT_MS) : null;
    try {
      const response = await fetch(apiUrl, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        ...(controller ? { signal: controller.signal } : {})
      });
      const type = response.headers.get('content-type') || '';
      if (response.ok && type.includes('application/json')) return response;
    } catch (error) {
      // Network error or timeout: use the static file below.
    } finally {
      if (timer) clearTimeout(timer);
    }
    return fetch(fileUrl, init);
  }

  window.prepwiseFetchContent = prepwiseFetchContent;
})();
