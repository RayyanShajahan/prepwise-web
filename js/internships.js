/**
 * PrepWise — Internship News Feed Controller (js/internships.js)
 * Handles location filtering (India/Kerala/Global), company tier & domain filtering,
 * real-time search, direct official portal redirects, share/copy link, and theme toggle.
 */
(function () {
  'use strict';

  const feedService = window.PrepWiseInternshipFeed;

  // ---------- State ----------
  let allListings = [];
  let filteredListings = [];
  let activeRegion = 'all';
  let activeLocation = '';
  let activeFilters = {
    tier: 'all',
    compensation: 'all',
    workMode: 'all',
    timing: 'all',
    domain: 'all',
    status: 'all',
    year: 'all',
    org: 'all'
  };
  let sortBy = 'newest';
  let savedOnly = false;
  let applyClickCounts = {};
  let applyClickCountsAvailable = false;
  // Display counts from the server: CSV baseline + genuine clicks after it, or the tracked total.
  let applyClickDisplay = {};
  const savedStorageKey = 'prepwise_saved_internships';
  let savedIds = loadSavedIds();
  // After a signed-in student's saved list is merged with their account, reload it.
  window.addEventListener('prepwise:saved-internships-synced', () => {
    savedIds = loadSavedIds();
    if (typeof applyFilters === 'function' && Array.isArray(allListings) && allListings.length) applyFilters();
  });

  // ---------- DOM Elements ----------
  const feedGrid = document.getElementById('internshipFeedGrid');
  const searchInput = document.getElementById('searchInput');
  const locationSearchInput = document.getElementById('locationSearchInput');
  const sortSelect = document.getElementById('sortSelect');
  const filterCount = document.getElementById('filterCount');
  const clearFiltersBtn = document.getElementById('clearFiltersBtn');
  const refreshFeedBtn = document.getElementById('refreshFeedBtn');
  const locationPills = document.querySelectorAll('[data-loc]');
  const regionPills = document.querySelectorAll('#regionFilterBar [data-region]');
  const filterChips = document.querySelectorAll('.filter-chip');
  const quickLocLinks = document.querySelectorAll('[data-quick-loc]');
  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const navMenu = document.getElementById('navMenu');
  const themeToggle = document.getElementById('themeToggle');
  const themeIcon = document.getElementById('themeIcon');
  const copyToast = document.getElementById('copyToast');
  const savedFilterToggle = document.getElementById('savedFilterToggle');
  const savedCount = document.getElementById('savedCount');
  const locationAliases = {
    'Kerala': ['kerala', 'kochi', 'trivandrum', 'thiruvananthapuram', 'kozhikode'],
    'Bangalore': ['bangalore', 'bengaluru'],
    'Delhi NCR': ['delhi', 'ncr', 'noida', 'gurugram', 'gurgaon'],
    'Remote (India)': ['remote'],
    'US': ['united states', 'us', 'usa'],
    'UK / London': ['united kingdom', 'uk', 'london'],
    'United States': ['united states', 'us', 'usa'],
    'United Kingdom': ['united kingdom', 'uk', 'london'],
    'UAE': ['united arab emirates', 'uae', 'dubai']
  };

  // ---------- Helpers ----------
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Student accounts (js/student.js) listen for these events to keep a signed-in
  // student's saved internships, views and apply clicks in their account.
  function emitStudentEvent(name, detail) {
    try { window.dispatchEvent(new CustomEvent(name, { detail })); } catch (error) { /* older browsers: guest mode only */ }
  }

  function loadSavedIds() {
    try {
      const saved = JSON.parse(localStorage.getItem(savedStorageKey) || '[]');
      return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : [];
    } catch (error) {
      console.warn('Unable to read saved internships:', error);
      return [];
    }
  }

  function listingLocationText(listing) {
    return [
      listing.location,
      listing.city,
      listing.state,
      listing.country,
      listing.region,
      ...(listing.additionalCities || [])
    ].filter(Boolean).join(' ').toLowerCase();
  }

  function matchesLocationFilter(listing, selectedLoc) {
    if (!selectedLoc) return true;
    const text = listingLocationText(listing);
    const aliases = locationAliases[selectedLoc] || [selectedLoc.toLowerCase()];
    if (selectedLoc === 'Remote (India)') {
      return listing.region === 'India' && (listing.isRemote || text.includes('remote'));
    }
    return aliases.some(alias => text.includes(alias.toLowerCase()));
  }

  function matchesRegionFilter(listing, selectedRegion) {
    if (!selectedRegion || selectedRegion === 'all') return true;
    const country = String(listing.country || '').toLowerCase();
    switch (selectedRegion) {
      case 'India':
        return listing.region === 'India';
      case 'North America':
        return ['united states', 'canada'].includes(country);
      case 'Europe & UK':
        return ['united kingdom', 'germany', 'france', 'netherlands', 'sweden', 'italy', 'switzerland', 'finland', 'austria'].includes(country)
          || (listing.region === 'Global' && listingLocationText(listing).includes('europe'));
      case 'Asia-Pacific & Middle East':
        return listing.region === 'India'
          || ['australia', 'united arab emirates', 'uae', 'singapore', 'japan', 'israel', 'saudi arabia'].includes(country);
      case 'Remote Worldwide':
        return listing.region === 'Global' && (listing.isRemote || listing.workMode === 'Remote');
      default:
        return true;
    }
  }

  function stipendAmount(listing) {
    const match = String(listing.stipend || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : 0;
  }

  function stipendUsdEstimate(listing) {
    const stipend = String(listing.stipend || '').toUpperCase();
    const amount = stipendAmount(listing);
    const usdRates = [
      [/CAD/, 0.73],
      [/AUD/, 0.66],
      [/SGD/, 0.74],
      [/AED/, 0.272],
      [/JPY|¥/, 0.0067],
      [/EUR|€/, 1.08],
      [/GBP|£/, 1.27],
      [/INR|₹/, 0.012]
    ];
    const rate = usdRates.find(([pattern]) => pattern.test(stipend));
    return amount * (rate ? rate[1] : 1);
  }

  function isHighStipend(listing) {
    if (listing.details) return (listing.details.monthlyUsd || 0) >= 2000;
    const stipend = String(listing.stipend || '').toLowerCase();
    const amount = stipendAmount(listing);
    if (stipend.includes('₹') || stipend.includes('inr')) return amount >= 50000;
    if (/\b(jpy|¥)/.test(stipend)) return amount >= 300000;
    return amount >= 3000;
  }

  function deadlineTimestamp(listing) {
    if (listing.details) return feedService.listingStatus(listing).closesAt || Number.NaN;
    const explicitValue = listing.deadlineAt || listing.deadline_at;
    if (explicitValue) {
      const explicitDate = new Date(explicitValue);
      if (!Number.isNaN(explicitDate.getTime()) && /^\d{4}-\d{2}-\d{2}$/.test(explicitValue)) {
        explicitDate.setHours(23, 59, 59, 999);
      }
      return explicitDate.getTime();
    }
    const match = String(listing.deadline || '').match(/(?:apply by\s+)?([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/i);
    if (!match) return Number.NaN;
    const deadline = new Date(`${match[1]} ${match[2]}, ${match[3]}`);
    if (Number.isNaN(deadline.getTime())) return Number.NaN;
    deadline.setHours(23, 59, 59, 999);
    return deadline.getTime();
  }

  function isClosingSoon(listing) {
    const deadline = deadlineTimestamp(listing);
    const remaining = deadline - Date.now();
    return remaining >= 0 && remaining <= 48 * 60 * 60 * 1000;
  }

  function matchesTimingFilter(listing, filter) {
    const text = `${listing.title} ${listing.duration} ${listing.summary}`.toLowerCase();
    if (filter === 'ppo') return Boolean(listing.ppoAvailable);
    if (filter === 'closing') return isClosingSoon(listing);
    if (filter === 'summer') return /\bsummer\b|6\s*[-–]?\s*months?|six months?/.test(text);
    return true;
  }

  function matchesCompensationFilter(listing, filter) {
    if (filter === 'paid' && listing.details) return listing.details.paid === true;
    if (filter === 'paid') return stipendAmount(listing) > 0 && !/unpaid|volunteer/i.test(listing.stipend || '');
    if (filter === 'high') return isHighStipend(listing);
    return true;
  }

  function durationWeeks(listing) {
    const match = String(listing.duration || '').match(/(\d+)(?:\s*(?:to|-|–)\s*(\d+))?\s*(month|week)/i);
    return match ? Number(match[2] || match[1]) * (match[3].toLowerCase() === 'month' ? 4.3 : 1) : 0;
  }

  function matchesProgrammeFilters(item) {
    const details = item.details;
    if (activeFilters.status !== 'all' && feedService.listingStatus(item).key !== activeFilters.status) return false;
    if (activeFilters.year !== 'all' && !(details && (details.years || []).includes(activeFilters.year))) return false;
    if (activeFilters.org === 'Company') return !details;
    if (activeFilters.org !== 'all') return Boolean(details) && details.orgType === activeFilters.org;
    return true;
  }

  function sortListings(listings) {
    const amount = (l) => (l.details ? l.details.monthlyUsd || 0 : stipendUsdEstimate(l));
    const closed = (l) => (feedService.listingStatus(l).key === 'closed' ? 1 : 0);
    return [...listings].sort((a, b) => {
      // Closed listings always come after the ones a student can still act on.
      if (closed(a) !== closed(b)) return closed(a) - closed(b);
      if (sortBy === 'closing') {
        const aDeadline = deadlineTimestamp(a);
        const bDeadline = deadlineTimestamp(b);
        if (Number.isNaN(aDeadline)) return Number.isNaN(bDeadline) ? 0 : 1;
        if (Number.isNaN(bDeadline)) return -1;
        return aDeadline - bDeadline;
      }
      if (sortBy === 'stipend') return amount(b) - amount(a);
      if (sortBy === 'duration') return durationWeeks(b) - durationWeeks(a);
      if (sortBy === 'verified') return (Date.parse(b.details?.verifiedOn || '') || 0) - (Date.parse(a.details?.verifiedOn || '') || 0);
      return Date.parse(b.postedAt) - Date.parse(a.postedAt);
    });
  }

  function showToast(message) {
    if (!copyToast) return;
    copyToast.textContent = message;
    copyToast.hidden = false;
    copyToast.classList.add('is-visible');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      copyToast.classList.remove('is-visible');
      copyToast.hidden = true;
    }, 2400);
  }

  // ---------- Theme Toggle ----------
  function initThemeToggle() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    if (themeIcon) themeIcon.textContent = current === 'dark' ? '☀️' : '🌙';
    if (!themeToggle) return;

    themeToggle.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      if (themeIcon) themeIcon.textContent = next === 'dark' ? '☀️' : '🌙';
      try {
        localStorage.setItem('prepwise_theme', next);
      } catch (e) {}
    });
  }

  // ---------- Initialize ----------
  async function init() {
    initThemeToggle();
    setupEventListeners();
    readUrlFilters();
    await loadListings(false);
    openListingFromUrl();
  }

  // ?listing=<id> (links from the dashboard and notifications) opens that listing's details once.
  function openListingFromUrl() {
    try {
      const id = new URLSearchParams(window.location.search).get('listing');
      if (id && /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(id) && allListings.some((l) => l.id === id)) openInternshipDetails(id, null);
    } catch (error) { /* ignore malformed URLs */ }
  }

  async function loadListings(forceRefresh) {
    if (!feedService) {
      renderError('Internship feed service is unavailable.');
      return;
    }

    try {
      if (refreshFeedBtn && forceRefresh) {
        refreshFeedBtn.disabled = true;
        refreshFeedBtn.textContent = '🔄 Refreshing...';
      }

      const result = await feedService.fetchInternships({ forceRefresh });
      allListings = result.listings || [];
      // Saved IDs are kept even when a listing is missing from this feed load
      // (temporary outage, fallback feed, or a listing paused for link checks).
      populateLocationSuggestions();

      if (window.PrepWiseTicker && typeof window.PrepWiseTicker.update === 'function') {
        window.PrepWiseTicker.update(allListings);
      }

      applyFilters();
      await loadApplyClickCounts();

      if (refreshFeedBtn && forceRefresh) {
        refreshFeedBtn.textContent = '✓ Updated';
        setTimeout(() => {
          refreshFeedBtn.textContent = '🔄 Refresh';
          refreshFeedBtn.disabled = false;
        }, 1200);
      }
    } catch (error) {
      console.error('Failed to fetch internship listings:', error);
      renderError('Unable to load live internship listings right now. Please try refreshing.');
      if (refreshFeedBtn) {
        refreshFeedBtn.textContent = '🔄 Refresh';
        refreshFeedBtn.disabled = false;
      }
    }
  }

  // ---------- Filtering ----------
  function applyFilters() {
    const query = (searchInput?.value || '').trim().toLowerCase();
    const locationQuery = (locationSearchInput?.value || '').trim().toLowerCase();

    filteredListings = allListings.filter(item => {
      const locationText = listingLocationText(item);
      const matchesLoc = matchesLocationFilter(item, activeLocation);
      const matchesRegion = matchesRegionFilter(item, activeRegion);
      const matchesLocationSearch = !locationQuery || locationText.includes(locationQuery);
      const matchesTier = activeFilters.tier === 'all' || (!item.details && item.companyTier === activeFilters.tier);
      const matchesDomain = activeFilters.domain === 'all' || item.domain === activeFilters.domain;
      const matchesWorkMode = activeFilters.workMode === 'all' || item.workMode === activeFilters.workMode;
      const matchesCompensation = matchesCompensationFilter(item, activeFilters.compensation);
      const matchesTiming = matchesTimingFilter(item, activeFilters.timing);
      const matchesSaved = !savedOnly || savedIds.includes(item.id);

      const searchable = [
        item.company,
        item.title,
        item.location,
        item.city,
        item.state,
        item.country,
        item.domain,
        item.companyTier,
        item.sourceTag,
        item.summary,
        item.perk,
        item.workMode,
        item.details?.orgType,
        item.details?.eligibility?.branch,
        item.details?.eligibility?.degree
      ].join(' ').toLowerCase();

      const matchesSearch = !query || searchable.includes(query);
      return matchesLoc && matchesRegion && matchesLocationSearch && matchesTier
        && matchesDomain && matchesWorkMode && matchesCompensation && matchesTiming
        && matchesSearch && matchesSaved && matchesProgrammeFilters(item);
    });

    renderFeed(sortListings(filteredListings));
    updateFilterUI();
  }

  function updateFilterUI() {
    const hasActiveFilters = activeRegion !== 'all'
      || Boolean(activeLocation)
      || Object.values(activeFilters).some(value => value !== 'all')
      || Boolean(searchInput?.value.trim())
      || Boolean(locationSearchInput?.value.trim())
      || savedOnly;

    if (clearFiltersBtn) {
      clearFiltersBtn.hidden = !hasActiveFilters;
    }

    if (filterCount) {
      const unavailableSaved = unavailableSavedCount();
      filterCount.textContent = `Showing ${filteredListings.length} live ${filteredListings.length === 1 ? 'internship' : 'internships'}`
        + (savedOnly && unavailableSaved
          ? ` · ${unavailableSaved} more saved ${unavailableSaved === 1 ? 'listing is' : 'listings are'} not in the current feed (still saved)`
          : '');
    }

    const badge = document.getElementById('filterActiveBadge');
    if (badge) {
      const count = Object.values(activeFilters).filter(value => value !== 'all').length;
      badge.textContent = String(count);
      badge.hidden = count === 0;
    }

    regionPills.forEach(pill => {
      const selected = pill.dataset.region === activeRegion;
      pill.classList.toggle('active', selected);
      pill.setAttribute('aria-pressed', String(selected));
    });

    locationPills.forEach(pill => {
      const selected = pill.dataset.loc === activeLocation;
      pill.classList.toggle('active', selected);
      pill.setAttribute('aria-pressed', String(selected));
    });

    filterChips.forEach(chip => {
      const selected = chip.dataset.filter === activeFilters[chip.dataset.filterGroup];
      chip.classList.toggle('active', selected);
      chip.setAttribute('aria-pressed', String(selected));
    });

    if (savedFilterToggle) {
      savedFilterToggle.setAttribute('aria-pressed', String(savedOnly));
      savedFilterToggle.classList.toggle('active', savedOnly);
    }

    if (savedCount) savedCount.textContent = String(savedIds.length);
    updateLocationCounts();
  }

  function unavailableSavedCount() {
    return savedIds.filter(id => !allListings.some(item => item.id === id)).length;
  }

  function updateLocationCounts() {
    document.querySelectorAll('[data-count-loc]').forEach(count => {
      const location = count.dataset.countLoc;
      count.textContent = String(allListings.filter(item => matchesLocationFilter(item, location)).length);
    });
  }

  function populateLocationSuggestions() {
    const datalist = document.getElementById('locationSuggestions');
    if (!datalist) return;
    const values = new Set();
    allListings.forEach(item => {
      [item.country, item.city, item.state, item.location, ...(item.additionalCities || [])]
        .filter(value => typeof value === 'string' && value.trim())
        .forEach(value => values.add(value.trim()));
    });
    datalist.innerHTML = [...values].sort((a, b) => a.localeCompare(b))
      .map(value => `<option value="${escapeHtml(value)}"></option>`)
      .join('');
  }

  function persistSavedIds() {
    try {
      localStorage.setItem(savedStorageKey, JSON.stringify(savedIds));
    } catch (error) {
      console.error('Unable to save internships in this browser:', error);
      showToast('Could not save this internship in browser storage.');
      return false;
    }
    return true;
  }

  // ---------- Rendering ----------
  function renderError(message) {
    if (!feedGrid) return;
    feedGrid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <div class="empty-icon">⚠️</div>
        <h3>Unable to load internship wire</h3>
        <p>${escapeHtml(message)}</p>
      </div>
    `;
  }

  function renderFeed(listings) {
    if (!feedGrid) return;

    if (listings.length === 0) {
      const suggestions = sortListings(allListings.filter(item => {
        if (!window.PrepWiseInternshipFeed.isApplyLinkable(item)) return false;
        const sameRegion = activeRegion === 'all' || matchesRegionFilter(item, activeRegion);
        const nearbyOrRemote = !activeLocation
          || matchesLocationFilter(item, activeLocation)
          || item.isRemote;
        return sameRegion && nearbyOrRemote;
      })).slice(0, 3);
      feedGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-icon">🔍</div>
          <h3>${savedOnly ? 'No saved internships match these filters' : 'No internships match those filters yet'}</h3>
          <p>Try broadening your search or reset filters to explore all current listings.</p>
          <button type="button" class="apply-now-btn" id="emptyResetBtn" style="margin-top: var(--space-md);">Reset All Filters</button>
          ${suggestions.length ? `
          <div class="empty-suggestions">
            <strong>Nearby or remote roles to explore</strong>
            ${suggestions.map(item => `
              <a href="${escapeHtml(item.applyUrl)}" target="_blank" rel="noopener noreferrer" class="js-apply-link" data-id="${escapeHtml(item.id)}" data-company="${escapeHtml(item.company)}" data-region="${escapeHtml(item.region)}">
                <span>${escapeHtml(item.company)} · ${escapeHtml(item.title)}</span>
                <small>${escapeHtml(item.location)}</small>
              </a>
            `).join('')}
          </div>` : ''}
        </div>
      `;
      const emptyReset = document.getElementById('emptyResetBtn');
      if (emptyReset) emptyReset.addEventListener('click', resetAllFilters);
      wireApplyLinks(feedGrid);
      return;
    }

    feedGrid.innerHTML = listings.map(createInternshipCard).join('');

    // Wire Share / Copy buttons
    feedGrid.querySelectorAll('.share-copy-btn').forEach(btn => {
      btn.addEventListener('click', () => handleShareCopy(btn));
    });

    feedGrid.querySelectorAll('.save-listing-btn').forEach(btn => {
      btn.addEventListener('click', () => toggleSavedListing(btn.dataset.id));
    });

    feedGrid.querySelectorAll('.details-btn').forEach(btn => {
      btn.addEventListener('click', () => openInternshipDetails(btn.dataset.id, btn));
    });

    wireApplyLinks(feedGrid);
    updateApplyClickCountUI();
  }

  // ---------- Internship details dialog ----------
  // Shows every field the listing data actually contains. Eligibility beyond the
  // recorded batches is set by the employer, so the dialog says so instead of guessing.
  let detailsDialog = null;
  let detailsReturnFocus = null;

  function ensureDetailsDialog() {
    if (detailsDialog) return detailsDialog;
    detailsDialog = document.createElement('dialog');
    detailsDialog.className = 'intern-details-dialog';
    detailsDialog.setAttribute('aria-labelledby', 'internDetailsTitle');
    document.body.appendChild(detailsDialog);
    detailsDialog.addEventListener('click', (event) => {
      if (event.target === detailsDialog) detailsDialog.close(); // backdrop click
      const closeBtn = event.target.closest('[data-details-close]');
      if (closeBtn) detailsDialog.close();
      const saveBtn = event.target.closest('[data-details-save]');
      if (saveBtn) {
        toggleSavedListing(saveBtn.dataset.id);
        renderDetailsSaveButton(saveBtn);
      }
    });
    detailsDialog.addEventListener('close', () => {
      // Saving from the dialog re-renders the feed, so find the card's button again by id.
      const target = detailsReturnFocus && document.contains(detailsReturnFocus)
        ? detailsReturnFocus
        : Array.from(document.querySelectorAll('.details-btn')).find(btn => btn.dataset.id === detailsDialog.dataset.listingId);
      if (target) target.focus();
      detailsReturnFocus = null;
    });
    return detailsDialog;
  }

  function renderDetailsSaveButton(btn) {
    const isSaved = savedIds.includes(btn.dataset.id);
    btn.classList.toggle('is-saved', isSaved);
    btn.setAttribute('aria-pressed', String(isSaved));
    btn.textContent = isSaved ? '🔖 Saved' : '🔖 Save';
  }

  function formatRecordedDate(value) {
    const parsed = Date.parse(value);
    if (Number.isNaN(parsed)) return '';
    return new Date(parsed).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function detailsMarkup(item) {
    const canApply = window.PrepWiseInternshipFeed.isApplyLinkable(item);
    if (item.details && window.PrepWiseProgrammeView) {
      return window.PrepWiseProgrammeView.details(item, { escapeHtml, canApply, place: formatPlace(item) });
    }
    const isStartup = item.companyTier === 'Startup/SME';
    const mode = item.workMode || (item.isRemote ? 'Remote' : 'On-site');
    const linkData = `data-id="${escapeHtml(item.id)}" data-company="${escapeHtml(item.company)}" data-region="${escapeHtml(item.region)}"`;
    const otherCities = (item.additionalCities || []).filter(Boolean);
    const posted = formatRecordedDate(item.postedAt);
    const notStated = 'Not stated — check the employer page';
    const rows = [
      ['📍 Location', `${formatPlace(item)}${otherCities.length ? ` (also: ${otherCities.join(', ')})` : ''}`],
      ['🏢 Work mode', mode],
      ['🧭 Domain', item.domain],
      ['💰 Stipend', item.stipend || notStated],
      ['⏳ Duration', item.duration || notStated],
      ['🎓 Eligible batches', item.eligibleBatches?.length ? item.eligibleBatches.join(', ') : notStated],
      ['🚀 Perk', item.perk || notStated],
      ['🤝 Pre-placement offer', item.ppoAvailable ? 'Mentioned in the listing' : notStated],
      ['📅 Deadline', item.deadline || notStated],
      ['🗓️ Added to PrepWise', posted || notStated],
      ['🔗 Source', item.sourceTag]
    ];
    const portalLink = canApply && /^https:\/\//i.test(String(item.indianPortalUrl || '')) && item.indianPortalUrl !== item.applyUrl
      ? `<a href="${escapeHtml(item.indianPortalUrl)}" target="_blank" rel="noopener noreferrer" class="details-secondary-link js-apply-link" ${linkData}>India careers portal ↗</a>`
      : '';
    const applyMarkup = canApply
      ? `<a href="${escapeHtml(item.applyUrl)}" target="_blank" rel="noopener noreferrer" class="apply-now-btn js-apply-link" ${linkData}>Apply on employer site ↗</a>`
      : '<span class="apply-now-btn apply-now-btn-disabled" role="link" aria-disabled="true">Apply link unavailable</span>';

    return `
      <div class="details-header">
        <div class="intern-logo" style="background:${escapeHtml(item.logoBg)}; color:${escapeHtml(item.logoColor)};">${escapeHtml(item.logo)}</div>
        <div class="details-heading">
          <div class="intern-company-row">
            <span class="intern-company-name">${escapeHtml(item.company)}</span>
            <span class="tier-badge ${isStartup ? 'tier-badge-startup' : 'tier-badge-mnc'}">${isStartup ? 'Indian Startup/SME' : 'MNC'}</span>
          </div>
          <h2 id="internDetailsTitle" class="details-title">${escapeHtml(item.title)}</h2>
        </div>
        <button type="button" class="details-close-btn" data-details-close aria-label="Close details">✕</button>
      </div>
      <section class="details-section" aria-label="About this internship">
        <h3>About this internship</h3>
        <p>${escapeHtml(item.summary)}</p>
      </section>
      <section class="details-section" aria-label="Key details">
        <h3>Key details</h3>
        <dl class="details-list">
          ${rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}
        </dl>
      </section>
      <p class="details-eligibility-note">
        <strong>Not verified:</strong> PrepWise has not checked this listing’s stipend or deadline against an official posting.<br>
        <strong>Eligibility:</strong> degree, year, skills and location requirements are set by the employer.
        PrepWise shows only what the official listing states. Confirm eligibility and availability on the employer page before applying.
        ${canApply ? '' : '<br><strong>This listing’s apply link is still being verified.</strong>'}
      </p>
      <div class="details-actions">
        <button type="button" class="save-listing-btn" data-details-save data-id="${escapeHtml(item.id)}" aria-pressed="false">🔖 Save</button>
        ${portalLink}
        ${applyMarkup}
      </div>
    `;
  }

  function openInternshipDetails(id, trigger) {
    const item = allListings.find(listing => listing.id === id);
    if (!item) return;
    const dialog = ensureDetailsDialog();
    dialog.dataset.listingId = item.id;
    emitStudentEvent('prepwise:opportunity-view', { id: item.id });
    dialog.innerHTML = detailsMarkup(item);
    renderDetailsSaveButton(dialog.querySelector('[data-details-save]'));
    wireApplyLinks(dialog);
    detailsReturnFocus = trigger || null;
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    const closeBtn = dialog.querySelector('[data-details-close]');
    if (closeBtn) closeBtn.focus();
  }

  // ---------- Outbound apply tracking ----------
  const recentApplyClicks = new Map();

  function clickSessionToken() {
    const key = 'prepwise_click_session';
    try {
      const existing = sessionStorage.getItem(key);
      if (existing && /^[A-Za-z0-9_-]{16,64}$/.test(existing)) return existing;
      const token = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)
        .replace(/[^A-Za-z0-9_-]/g, '');
      sessionStorage.setItem(key, token);
      return token;
    } catch (error) {
      if (!clickSessionToken.fallback) {
        clickSessionToken.fallback = `${Date.now()}${Math.random().toString(36).slice(2)}`.slice(0, 32);
      }
      return clickSessionToken.fallback;
    }
  }

  function handleApplyLinkActivation(link) {
    const listingId = link.dataset.id;
    if (!listingId) return;
    // One physical click can bubble through several listeners; count it once.
    const lastClick = recentApplyClicks.get(listingId) || 0;
    if (Date.now() - lastClick < 2000) return;
    recentApplyClicks.set(listingId, Date.now());

    if (typeof window.prepwiseTrack === 'function') {
      window.prepwiseTrack('internship_apply_click', {
        listingId,
        listingCompany: link.dataset.company,
        region: link.dataset.region
      });
    }
    recordApplyClick(listingId);
  }

  /**
   * Tracks every outbound employer link (title, Apply button, suggestions, ticker)
   * without blocking navigation. Browsers dispatch `click` for primary clicks and for
   * keyboard activation (Enter on a focused link), so both are counted here; middle
   * clicks arrive as `auxclick`. Opening a link via the browser's native context menu
   * ("Open in new tab") emits no activation event, so it cannot be counted reliably
   * without intercepting navigation, which we deliberately do not do.
   */
  function wireApplyLinks(container) {
    if (!container) return;
    container.querySelectorAll('a.js-apply-link').forEach(link => {
      if (link.dataset.applyTrackingWired === 'true') return;
      link.dataset.applyTrackingWired = 'true';
      link.addEventListener('click', () => handleApplyLinkActivation(link));
      link.addEventListener('auxclick', (event) => {
        if (event.button === 1) handleApplyLinkActivation(link);
      });
    });
  }
  window.PrepWiseApplyTracking = { wire: wireApplyLinks };

  async function loadApplyClickCounts() {
    const ids = allListings.map(item => item.id);
    try {
      const response = await fetch(`/api/internship-clicks?ids=${encodeURIComponent(ids.join(','))}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });
      if (!response.ok) {
        throw new Error(`Click totals returned ${response.status}`);
      }
      const payload = await response.json();
      applyClickCountsAvailable = payload.available === true
        && payload.counts && typeof payload.counts === 'object';
      applyClickCounts = applyClickCountsAvailable ? payload.counts : {};
      applyClickDisplay = payload.display && typeof payload.display === 'object' ? payload.display : {};
    } catch (error) {
      applyClickCountsAvailable = false;
      applyClickCounts = {};
      applyClickDisplay = {};
      console.warn('Unable to load apply-click totals:', error.message);
    }
    updateApplyClickCountUI();
  }

  async function recordApplyClick(listingId) {
    if (!listingId) return;
    emitStudentEvent('prepwise:application-click', { id: listingId });
    try {
      const response = await fetch('/api/internship-clicks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ listingId, clickSession: clickSessionToken() }),
        keepalive: true
      });
      if (!response.ok) {
        throw new Error(`Click tracking returned ${response.status}`);
      }
      const payload = await response.json();
      if (payload.listingId !== listingId || !Number.isSafeInteger(payload.count) || payload.count < 1) {
        throw new Error('Click tracking returned an invalid total');
      }
      applyClickCounts[listingId] = payload.count;
      if (payload.display && Number.isSafeInteger(payload.display.count)) applyClickDisplay[listingId] = payload.display;
      updateApplyClickCountUI(listingId);
    } catch (error) {
      console.warn('Unable to record apply click:', error.message);
    }
  }

  /**
   * Renders the apply-click count next to Apply Now. The server decides the
   * number (functions/_shared/click-display.js): a manual baseline from
   * data/internship-click-counts.csv plus genuine clicks after it, or the
   * genuine tracked total. Nothing is estimated in the browser.
   */
  function updateApplyClickCountUI(listingId) {
    document.querySelectorAll('.tracked-click-count').forEach(counter => {
      if (listingId && counter.dataset.id !== listingId) return;
      const shown = applyClickDisplay[counter.dataset.id];
      const tracked = Number(applyClickCounts[counter.dataset.id]);
      let count = null;
      if (shown && Number.isSafeInteger(shown.count) && shown.count >= 0) count = shown.count;
      else if (applyClickCountsAvailable) count = Number.isSafeInteger(tracked) && tracked >= 0 ? tracked : 0;
      if (count === null) {
        counter.textContent = 'Tracked apply clicks unavailable';
        counter.setAttribute('aria-label', 'Tracked apply clicks unavailable');
        return;
      }
      // A listing nobody has clicked yet invites the first click instead of showing a zero.
      const label = count === 0 ? 'Be the first to apply' : `Tracked apply clicks: ${count.toLocaleString('en-IN')}`;
      counter.textContent = label;
      counter.setAttribute('aria-label', label);
      counter.title = 'Apply Now clicks for this listing on PrepWise';
    });
  }

  function createInternshipCard(item) {
    const isStartup = item.companyTier === 'Startup/SME';
    const tierBadgeClass = isStartup ? 'tier-badge-startup' : 'tier-badge-mnc';
    const tierLabel = item.details ? item.details.orgType : isStartup ? 'Indian Startup/SME' : 'MNC';
    const programme = window.PrepWiseProgrammeView ? window.PrepWiseProgrammeView.card(item, escapeHtml) : null;
    const postedLabel = feedService.formatPostedTime(item.postedAt);
    const isNew = Date.now() - Date.parse(item.postedAt) < 24 * 60 * 60 * 1000;
    const freshBadge = item.isTrending
      ? '<span class="trending-pill">🔥 Trending</span>'
      : `<span class="freshness-pill">${isNew ? 'New · ' : ''}${escapeHtml(postedLabel)}</span>`;
    const batchLabel = item.eligibleBatches?.length
      ? `${item.eligibleBatches.join(' / ')} Batch`
      : 'Check eligibility';
    const mode = item.workMode || (item.isRemote ? 'Remote' : 'On-site');
    const place = formatPlace(item);
    const isSaved = savedIds.includes(item.id);
    // Shared rule (PrepWiseInternshipFeed.isApplyLinkable) used by cards, ticker and suggestions.
    const canApply = window.PrepWiseInternshipFeed.isApplyLinkable(item);
    const linkData = `data-id="${escapeHtml(item.id)}" data-company="${escapeHtml(item.company)}" data-region="${escapeHtml(item.region)}"`;
    const titleMarkup = canApply
      ? `<a href="${escapeHtml(item.applyUrl)}" target="_blank" rel="noopener noreferrer" class="intern-title-link js-apply-link" ${linkData}>
            ${escapeHtml(item.title)}
          </a>`
      : escapeHtml(item.title);
    const applyMarkup = canApply
      ? `<a href="${escapeHtml(item.applyUrl)}" target="_blank" rel="noopener noreferrer" class="apply-now-btn js-apply-link" ${linkData}>
                Apply Now ↗
              </a>`
      : `<span class="apply-now-btn apply-now-btn-disabled" role="link" aria-disabled="true" title="The official application page for this listing could not be verified. Check the employer's website directly.">
                Apply link unavailable
              </span>`;
    const clickMetrics = canApply
      ? `<span class="tracked-click-count" data-id="${escapeHtml(item.id)}" aria-live="polite">Loading tracked clicks</span>`
      : '<span class="tracked-click-count-paused">Link under verification</span>';

    return `
      <article class="intern-card ${item.isTrending ? 'intern-card-trending' : ''}" id="${escapeHtml(item.id)}">
        <div class="intern-card-top">
          <div class="intern-company-block">
            <div class="intern-logo" style="background:${escapeHtml(item.logoBg)}; color:${escapeHtml(item.logoColor)};">
              ${escapeHtml(item.logo)}
            </div>
            <div>
              <div class="intern-company-row">
                <span class="intern-company-name">${escapeHtml(item.company)}</span>
                <span class="tier-badge ${tierBadgeClass}">${escapeHtml(tierLabel)}</span>
              </div>
              <span class="intern-source-tag">${escapeHtml(item.sourceTag)}</span>
            </div>
          </div>
          ${freshBadge}
        </div>

        <h2 class="intern-title">
          ${titleMarkup}
        </h2>

        <div class="intern-tags-row">
          <span class="location-tag">${countryFlag(item.country)} ${escapeHtml(place)} · ${escapeHtml(mode)}</span>
          <span class="domain-tag">${escapeHtml(item.domain)}</span>
        </div>

        ${programme ? programme.status : ''}

        <div class="student-spec-grid">
          <div class="student-spec"><span>💰 Stipend</span><strong>${escapeHtml(item.stipend || 'See employer listing')}</strong></div>
          <div class="student-spec"><span>⏳ Duration</span><strong>${escapeHtml(item.duration || 'See employer listing')}</strong></div>
          ${programme?.specs || `<div class="student-spec"><span>🎓 Batch</span><strong>${escapeHtml(batchLabel)}</strong></div>
          <div class="student-spec"><span>🚀 Perk</span><strong>${escapeHtml(item.perk || 'Internship experience')}</strong></div>`}
        </div>

        <p class="intern-summary">${escapeHtml(item.summary)}</p>

        <div class="intern-card-footer">
          <div class="intern-dates">
            <span class="deadline-text">📅 ${escapeHtml(item.deadline)}</span>
          </div>
          <div class="intern-actions">
            <button type="button" class="details-btn" data-id="${escapeHtml(item.id)}" aria-haspopup="dialog" aria-label="View details for ${escapeHtml(item.title)} at ${escapeHtml(item.company)}">
              ℹ️ ${item.details ? 'View Full Details' : 'Details'}
            </button>
            <button type="button" class="save-listing-btn ${isSaved ? 'is-saved' : ''}" data-id="${escapeHtml(item.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? 'Remove saved internship' : 'Save internship'}" title="${isSaved ? 'Remove from saved internships' : 'Save internship'}">
              ${isSaved ? '🔖 Saved' : '🔖 Save'}
            </button>
            <button type="button" class="share-copy-btn" data-id="${escapeHtml(item.id)}" data-title="${escapeHtml(item.title)}" data-company="${escapeHtml(item.company)}" data-url="${canApply ? escapeHtml(item.applyUrl) : ''}" title="Copy a share link for WhatsApp">
              📤 Share
            </button>
            <div class="apply-cta-stack">
              ${clickMetrics}
              ${applyMarkup}
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function countryFlag(country) {
    const flags = {
      'India': '🇮🇳',
      'United States': '🇺🇸',
      'United Kingdom': '🇬🇧',
      'Germany': '🇩🇪',
      'Australia': '🇦🇺',
      'Canada': '🇨🇦',
      'United Arab Emirates': '🇦🇪',
      'Singapore': '🇸🇬',
      'Japan': '🇯🇵',
      'Italy': '🇮🇹',
      'Switzerland': '🇨🇭'
    };
    return flags[country] || (country === 'Global' ? '🌐' : '📍');
  }

  function formatPlace(item) {
    if (item.isRemote || item.workMode === 'Remote') {
      return item.region === 'India' ? 'Remote, India' : 'Remote worldwide';
    }

    const city = item.city && !['US', 'UK / London', 'Australia', 'Europe', 'Global Remote'].includes(item.city)
      ? item.city
      : String(item.location || '').split(',')[0].split(' (')[0].trim();
    const country = {
      'United States': 'United States',
      'United Kingdom': 'UK',
      'United Arab Emirates': 'UAE'
    }[item.country] || item.country;
    const parts = [city];
    if (item.state && item.state !== city && item.state !== country && item.region === 'India') parts.push(item.state);
    if (country && country !== 'India' && country !== 'Global' && !city.toLowerCase().includes(country.toLowerCase())) parts.push(country);
    if (country === 'India' && parts.length === 1) parts.push('India');
    return parts.filter(Boolean).join(', ');
  }

  // ---------- Share / Copy Link ----------
  async function handleShareCopy(btn) {
    const { company, title, url } = btn.dataset;
    const listing = allListings.find(item => item.id === btn.dataset.id);
    const linkLine = url
      ? `🔗 Apply directly: ${url}`
      : '🔗 Official application link is being verified — check the employer website';
    const shareText = `${company} — ${title}\n📍 ${listing ? formatPlace(listing) : ''}\n💰 ${listing?.stipend || ''}\n${linkLine}\n\nFound on PrepWise Internships`;

    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(shareText);
        copied = true;
      } catch (e) {
        copied = false;
      }
    }

    if (!copied) {
      const textarea = document.createElement('textarea');
      textarea.value = shareText;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand('copy');
      } catch (e) {
        copied = false;
      }
      document.body.removeChild(textarea);
    }

    if (copied) {
      const originalText = btn.textContent;
      btn.textContent = '✓ Copied';
      btn.classList.add('is-copied');
      showToast('Link copied for WhatsApp!');
      setTimeout(() => {
        btn.textContent = originalText;
        btn.classList.remove('is-copied');
      }, 1800);
    } else {
      showToast('Copy failed — use the Apply Now link directly.');
    }
  }

  function toggleSavedListing(id) {
    const wasSaved = savedIds.includes(id);
    const nextSavedIds = wasSaved
      ? savedIds.filter(savedId => savedId !== id)
      : [...savedIds, id];
    const previousSavedIds = savedIds;
    savedIds = nextSavedIds;
    if (!persistSavedIds()) {
      savedIds = previousSavedIds;
      return;
    }
    emitStudentEvent('prepwise:saved-internships-changed', { id, saved: !wasSaved });
    showToast(wasSaved ? 'Internship removed from Saved.' : 'Internship saved to this browser.');
    applyFilters();
  }

  // ---------- Filter Sync & Reset ----------
  function selectLocation(loc) {
    activeLocation = loc || '';
    activeRegion = 'all';
    applyFilters();
  }

  function selectRegion(region) {
    activeRegion = region || 'all';
    activeLocation = '';
    applyFilters();
  }

  function selectFilter(group, value) {
    if (!Object.prototype.hasOwnProperty.call(activeFilters, group)) return;
    activeFilters[group] = activeFilters[group] === value && value !== 'all' ? 'all' : value;
    applyFilters();
  }

  function resetAllFilters() {
    if (searchInput) searchInput.value = '';
    if (locationSearchInput) locationSearchInput.value = '';
    activeRegion = 'all';
    activeLocation = '';
    Object.keys(activeFilters).forEach(group => {
      activeFilters[group] = 'all';
    });
    savedOnly = false;
    if (sortSelect) {
      sortSelect.value = 'newest';
      sortBy = 'newest';
    }
    applyFilters();
  }

  function readUrlFilters() {
    try {
      const params = new URLSearchParams(window.location.search);
      const loc = params.get('loc');
      const region = params.get('region');
      const tier = params.get('tier');
      const domain = params.get('domain');
      if (loc === 'India (All)') activeRegion = 'India';
      else if (loc) activeLocation = loc === 'All' ? '' : loc;
      if (region) activeRegion = region;
      if (tier) activeFilters.tier = tier;
      if (domain) activeFilters.domain = domain;
      // Saved searches from the student dashboard: ?q=…&location=…&mode=remote|hybrid|onsite
      const q = params.get('q');
      const where = params.get('location');
      const mode = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' }[params.get('mode') || ''];
      if (q && searchInput) searchInput.value = q.slice(0, 80);
      if (where && locationSearchInput) locationSearchInput.value = where.slice(0, 80);
      if (mode) activeFilters.workMode = mode;
    } catch (error) {
      console.warn('Unable to read internship filters from the URL:', error);
    }
  }

  // ---------- Event Listeners ----------
  function setupEventListeners() {
    let searchTimer;
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(applyFilters, 160);
      });
    }
    if (locationSearchInput) {
      locationSearchInput.addEventListener('input', applyFilters);
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        searchInput?.focus();
        searchInput?.select();
      }
    });

    locationPills.forEach(pill => {
      pill.addEventListener('click', () => {
        selectLocation(pill.dataset.loc);
      });
    });

    regionPills.forEach(pill => {
      pill.addEventListener('click', () => selectRegion(pill.dataset.region));
    });

    filterChips.forEach(chip => {
      chip.addEventListener('click', () => {
        selectFilter(chip.dataset.filterGroup, chip.dataset.filter);
      });
    });

    if (sortSelect) {
      sortSelect.addEventListener('change', () => {
        sortBy = sortSelect.value || 'newest';
        applyFilters();
      });
    }

    if (savedFilterToggle) {
      savedFilterToggle.addEventListener('click', () => {
        savedOnly = !savedOnly;
        applyFilters();
      });
    }

    if (clearFiltersBtn) {
      clearFiltersBtn.addEventListener('click', resetAllFilters);
    }

    if (refreshFeedBtn) {
      refreshFeedBtn.addEventListener('click', () => loadListings(true));
    }

    quickLocLinks.forEach(link => {
      link.addEventListener('click', () => {
        const targetLoc = link.dataset.quickLoc;
        if (targetLoc) selectLocation(targetLoc);
        navMenu?.classList.remove('open');
      });
    });

    if (mobileMenuBtn && navMenu) {
      mobileMenuBtn.addEventListener('click', () => {
        navMenu.classList.toggle('open');
      });
      navMenu.querySelectorAll('a').forEach(a => {
        a.addEventListener('click', () => navMenu.classList.remove('open'));
      });
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
