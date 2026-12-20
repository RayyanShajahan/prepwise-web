/**
 * PrepWise — Trending Internship Drives Ticker (js/news.js)
 * Rotates through trending MNC off-campus drives and Kerala/India startup cohorts
 * with one-click direct portal links.
 */
(function (global) {
  'use strict';

  let tickerItems = [];
  let tickerIndex = 0;
  let tickerInterval = null;

  const tickerEl = document.getElementById('newsTickerText');

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderTicker() {
    if (!tickerEl || tickerItems.length === 0) return;
    const item = tickerItems[tickerIndex % tickerItems.length];
    const badgeText = item.companyTier === 'Startup/SME' ? '🚀 STARTUP DRIVE' : '🔥 MNC COHORT';

    tickerEl.innerHTML = `
      <span class="ticker-tag">${badgeText}</span>
      <strong>${escapeHtml(item.company)}:</strong>
      <span>${escapeHtml(item.title)}</span>
      <span class="ticker-loc">(${escapeHtml(item.location)})</span>
      <a href="${escapeHtml(item.applyUrl)}" target="_blank" rel="noopener noreferrer" class="ticker-apply-btn js-apply-link" data-id="${escapeHtml(item.id)}" data-company="${escapeHtml(item.company)}" data-region="${escapeHtml(item.region)}">
        Apply Direct ↗
      </a>
    `;
    // Counted through the same tracker as cards/suggestions when the internships page provides it.
    if (global.PrepWiseApplyTracking && typeof global.PrepWiseApplyTracking.wire === 'function') {
      global.PrepWiseApplyTracking.wire(tickerEl);
    }
  }

  function startRotation() {
    if (!tickerEl || tickerItems.length <= 1) return;
    clearInterval(tickerInterval);
    tickerInterval = setInterval(() => {
      tickerIndex = (tickerIndex + 1) % tickerItems.length;
      renderTicker();
    }, 4500);
  }

  function update(listings) {
    if (!Array.isArray(listings) || listings.length === 0) return;
    // Shared rule (PrepWiseInternshipFeed.isApplyLinkable) used by cards and suggestions:
    // flagged unverified/broken or missing/malformed destinations never link out.
    const feed = global.PrepWiseInternshipFeed;
    if (!feed || typeof feed.isApplyLinkable !== 'function') return;
    const linkable = listings.filter(item => feed.isApplyLinkable(item));
    if (linkable.length === 0) return;
    const trending = linkable.filter(item => item.isTrending);
    tickerItems = trending.length > 0 ? trending : linkable.slice(0, 6);
    tickerIndex = 0;
    renderTicker();
    startRotation();
  }

  global.PrepWiseTicker = { update };
})(window);
