/**
 * PrepWise — Homepage statistics (js/home-stats.js)
 * Fills homepage counts from the live data files so they cannot drift out of date.
 * The HTML ships with neutral wording (no hard numbers) that stays accurate if a
 * fetch fails; numbers are only shown once they have been computed from real data.
 */
(function () {
  'use strict';

  function setStat(name, text) {
    document.querySelectorAll(`[data-home-stat="${name}"]`).forEach((element) => {
      element.textContent = text;
    });
  }

  // Fresher hiring targets the current graduating batch and the next one.
  // From July onwards drives move on to the following year's batch.
  function eligibleBatches(now = new Date()) {
    const year = now.getFullYear();
    const first = now.getMonth() >= 6 ? year : year - 1;
    return `${first} / ${first + 1}`;
  }

  function deadlinePassed(listing, now) {
    const match = String(listing.deadline || '').match(/([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/);
    if (!match) return false; // "Rolling" or "See official listing"
    const deadline = new Date(`${match[1]} ${match[2]}, ${match[3]}`);
    if (Number.isNaN(deadline.getTime())) return false;
    deadline.setHours(23, 59, 59, 999);
    return deadline.getTime() < now.getTime();
  }

  function isOpenListing(listing, now) {
    const status = String(listing.applyUrlStatus || '').toLowerCase();
    return listing.isActive !== false
      && status !== 'unverified'
      && status !== 'broken'
      && /^https?:\/\//i.test(String(listing.applyUrl || ''))
      && !deadlinePassed(listing, now);
  }

  async function loadJson(url) {
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    return response.json();
  }

  async function init() {
    setStat('batches', eligibleBatches());

    try {
      const raw = typeof window.prepwiseFetchContent === 'function'
        ? await window.prepwiseFetchContent('/api/companies', 'data/companies.json').then((res) => {
          if (!res.ok) throw new Error(`companies returned ${res.status}`);
          return res.json();
        })
        : await loadJson('data/companies.json');
      const companies = Array.isArray(raw) ? raw : (raw.companies || []);
      if (companies.length > 0) {
        setStat('companies', `${companies.length} MNC profiles, test patterns & salary bands`);
      }
    } catch (error) {
      console.warn('Homepage company count unavailable:', error.message);
    }

    try {
      const raw = await loadJson('data/internships.json');
      const listings = Array.isArray(raw) ? raw : (raw.listings || []);
      const now = new Date();
      const open = listings.filter((listing) => isOpenListing(listing, now)).length;
      if (open > 0) {
        setStat('internships', `${open} open India & global ${open === 1 ? 'listing' : 'listings'} with direct apply links`);
      }
    } catch (error) {
      console.warn('Homepage internship count unavailable:', error.message);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.PrepWiseHomeStats = { eligibleBatches, isOpenListing };
})();
