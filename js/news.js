/**
 * PrepWise — Curated MNC Hiring & Student Internship News (js/news.js)
 * Renders curated campus drive and internship bulletins from the same-origin
 * data/news.json file. Items show only their recorded date; no simulated
 * alerts are inserted and no relative "minutes ago" freshness is shown.
 */

(function () {
  'use strict';

  const NEWS_SOURCE = 'data/news.json';
  const CONFIRM_AVAILABILITY_TEXT = 'Confirm availability on employer site';

  let allNews = [];
  let activeNewsCategory = 'all';
  let tickerIndex = 0;
  let tickerInterval = null;

  const newsTickerText = document.getElementById('newsTickerText');
  const mncNewsGrid = document.getElementById('mncNewsGrid');
  const newsCategoryPills = document.querySelectorAll('[data-news-cat]');
  const refreshNewsBtn = document.getElementById('refreshNewsBtn');
  const newsRefreshStatus = document.getElementById('newsRefreshStatus');
  const REFRESH_LABEL = refreshNewsBtn ? refreshNewsBtn.textContent.trim() : '';

  async function loadNewsSource() {
    // Admin-managed bulletins via /api/news, with the static file as fallback.
    const init = { cache: 'no-store', credentials: 'same-origin' };
    const res = typeof window.prepwiseFetchContent === 'function'
      ? await window.prepwiseFetchContent('/api/news', NEWS_SOURCE, init)
      : await fetch(NEWS_SOURCE, init);
    if (!res.ok) throw new Error(`Could not load ${NEWS_SOURCE} (HTTP ${res.status})`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error(`Unexpected format in ${NEWS_SOURCE}`);
    return data;
  }

  async function init() {
    if (refreshNewsBtn) {
      refreshNewsBtn.addEventListener('click', handleManualRefresh);
    }

    try {
      allNews = await loadNewsSource();
    } catch (e) {
      console.warn('News engine error:', e);
      if (newsTickerText) newsTickerText.textContent = 'Hiring bulletins could not be loaded.';
      if (mncNewsGrid) {
        mncNewsGrid.innerHTML = `
          <div style="grid-column: 1/-1; text-align:center; padding:var(--space-xl); color:var(--color-text-muted);">
            Hiring bulletins could not be loaded. Please try again later.
          </div>
        `;
      }
      return;
    }

    renderTicker(allNews);
    startTickerRotation();

    if (mncNewsGrid) {
      renderNewsGrid(allNews);
      setupCategoryFilters();
    }
  }

  // Recorded date only — never a fabricated relative freshness label.
  function recordedDateLabel(item) {
    return item && item.date ? String(item.date) : 'Date not recorded';
  }

  // Internship availability is unverified unless the item explicitly says so.
  function needsAvailabilityConfirmation(item) {
    if (!item || !item.isInternship) return false;
    if (typeof item.availabilityVerified === 'boolean') return !item.availabilityVerified;
    if (typeof item.verified === 'boolean') return !item.verified;
    return true;
  }

  // ---------- Curated Ticker ----------
  function renderTicker(newsList) {
    if (!newsTickerText || newsList.length === 0) return;
    const item = newsList[tickerIndex % newsList.length];

    const applyButton = item.applyLink ? `
      <a href="${item.applyLink}" target="_blank" rel="noopener" style="background:#facc15; color:#000; font-weight:800; font-size:0.7rem; padding:2px 8px; border-radius:4px; margin-left:8px; text-decoration:none;">Apply Direct ↗</a>
    ` : '';

    const confirmNote = needsAvailabilityConfirmation(item)
      ? `<span style="color:#cbd5e1; font-size:0.7rem; margin-left:6px;">· ${CONFIRM_AVAILABILITY_TEXT}</span>`
      : '';

    newsTickerText.innerHTML = `
      <span style="color:#facc15; font-weight:800; margin-right:6px;">${item.badge}</span>
      <strong>${item.company}:</strong> ${item.title}
      <span style="color:#94a3b8; font-size:0.75rem; margin-left:8px;">(${recordedDateLabel(item)})</span>
      ${confirmNote}
      ${applyButton}
      <a href="${item.link}" style="color:#ffffff; font-weight:700; margin-left:8px; text-decoration:underline;">Practice Test →</a>
    `;
  }

  function startTickerRotation() {
    if (!newsTickerText) return;
    clearInterval(tickerInterval);
    tickerInterval = setInterval(() => {
      tickerIndex++;
      renderTicker(allNews);
    }, 4500);
  }

  // ---------- Render MNC News Grid ----------
  function renderNewsGrid(newsList) {
    if (!mncNewsGrid) return;

    let filtered = newsList;
    if (activeNewsCategory !== 'all') {
      filtered = newsList.filter(n => String(n.category || '').toLowerCase() === activeNewsCategory.toLowerCase());
    }

    if (filtered.length === 0) {
      mncNewsGrid.innerHTML = `
        <div style="grid-column: 1/-1; text-align:center; padding:var(--space-xl); color:var(--color-text-muted);">
          No bulletins in this category.
        </div>
      `;
      return;
    }

    mncNewsGrid.innerHTML = filtered.map(item => {
      // Internship stipend badge if applicable
      const stipendHtml = (item.isInternship && item.stipend) ? `
        <div style="background:#ecfdf5; border:1px solid #10b981; border-radius:var(--radius-md); padding:6px 10px; margin-bottom:var(--space-sm); font-size:0.75rem; color:#065f46; display:flex; justify-content:space-between; align-items:center;">
          <span>💰 <strong>Stipend:</strong> ${item.stipend}</span>
          ${item.duration ? `<span>🕒 ${item.duration}</span>` : ''}
        </div>
      ` : '';

      const confirmHtml = needsAvailabilityConfirmation(item) ? `
        <div class="news-availability-note" style="font-size:0.72rem; color:#92400e; background:#fffbeb; border:1px solid #fcd34d; border-radius:var(--radius-md); padding:4px 8px; margin-bottom:var(--space-sm);">
          ⚠️ Availability not verified — ${CONFIRM_AVAILABILITY_TEXT.charAt(0).toLowerCase() + CONFIRM_AVAILABILITY_TEXT.slice(1)}.
        </div>
      ` : '';

      // Direct Apply Link button
      const applyBtnHtml = item.applyLink ? `
        <a href="${item.applyLink}" target="_blank" rel="noopener" class="news-action-btn" style="background:#000000; color:#facc15; border:1px solid #facc15; margin-right:6px;">
          🔗 Apply on Career Portal ↗
        </a>
      ` : '';

      const batches = Array.isArray(item.eligibleBatches) ? item.eligibleBatches.join(', ') : '';

      return `
        <div class="news-card ${item.isInternship ? 'news-card-internship' : ''}">
          <div class="news-card-header">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:1.3rem;">${item.logo}</span>
              <span style="font-weight:800; font-size:0.95rem; color:#0f172a;">${item.company}</span>
            </div>
            <span class="news-badge-live">${item.badge}</span>
          </div>

          <h4 class="news-title">${item.title}</h4>
          <p class="news-summary">${item.summary}</p>

          ${stipendHtml}
          ${confirmHtml}

          <div class="news-meta-box">
            <div style="font-size:0.75rem; color:var(--color-text-secondary); margin-bottom:3px;">
              🎓 <strong>Eligible Batches:</strong> ${batches}
            </div>
            <div style="font-size:0.75rem; color:var(--color-text-secondary);">
              📋 <strong>Eligibility:</strong> ${item.cutoff}
            </div>
          </div>

          <div class="news-card-footer" style="flex-wrap:wrap; gap:8px;">
            <span style="font-size:0.75rem; color:var(--color-text-muted); font-weight:600;">📅 ${recordedDateLabel(item)}</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              ${applyBtnHtml}
              <a href="${item.link}" class="news-action-btn">
                📝 Practice Questions →
              </a>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  function setupCategoryFilters() {
    newsCategoryPills.forEach(pill => {
      pill.addEventListener('click', () => {
        newsCategoryPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        activeNewsCategory = pill.dataset.newsCat || 'all';
        renderNewsGrid(allNews);
      });
    });
  }

  function setRefreshStatus(message) {
    if (newsRefreshStatus) newsRefreshStatus.textContent = message;
  }

  // Reloads same-origin bulletins (/api/news, else data/news.json); reports real failures.
  async function handleManualRefresh() {
    if (refreshNewsBtn) {
      refreshNewsBtn.textContent = '🔄 Reloading...';
      refreshNewsBtn.disabled = true;
    }
    setRefreshStatus('');

    try {
      const data = await loadNewsSource();
      const changed = JSON.stringify(data) !== JSON.stringify(allNews);
      allNews = data;
      if (tickerIndex >= allNews.length) tickerIndex = 0;
      renderTicker(allNews);
      renderNewsGrid(allNews);
      if (!tickerInterval) startTickerRotation();
      setRefreshStatus(changed
        ? 'Bulletins reloaded.'
        : 'Bulletins reloaded; no changes since last load.');
    } catch (e) {
      console.warn('News refresh failed:', e);
      setRefreshStatus(`Reload failed: ${e.message}. Showing previously loaded bulletins.`);
    } finally {
      if (refreshNewsBtn) {
        refreshNewsBtn.textContent = REFRESH_LABEL || '🔄 Reload Bulletins';
        refreshNewsBtn.disabled = false;
      }
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
