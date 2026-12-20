/**
 * PrepWise Internship Feed Service (js/services/internshipFeed.js)
 *
 * Modular fetcher & normalizer layer for live internship news.
 * Supports:
 * - Primary API endpoint (/api/internships) or static JSON feed (data/internships.json)
 * - Pluggable external RSS / JSON / job API feed adapters
 * - Automatic Indian portal prioritization for `applyUrl`
 */
(function (global) {
  'use strict';

  const DEFAULT_FEED_SOURCES = [
    { type: 'api', url: '/api/internships' },
    { type: 'json', url: 'data/internships.json' }
  ];

  const VALID_TIERS = new Set(['MNC', 'Startup/SME']);
  const VALID_REGIONS = new Set(['India', 'Global']);
  const WORK_MODES = new Set(['Remote', 'Hybrid', 'On-site', 'Varies']);

  /**
   * Resolves the official direct application URL.
   * Defaults to the Indian career portal whenever one exists for the role.
   */
  /**
   * Usable outbound destination: absolute http(s) URL with a non-empty host. Single-label
   * hosts (http://localhost, intranet names) and IP literals are allowed; credentials,
   * whitespace, fragment-only values and hostless URLs are not.
   * Keep in sync with functions/_shared/apply-url.js (server-side click validation).
   */
  function isUsableApplyUrl(value) {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (!trimmed || trimmed !== value || /\s/.test(trimmed)) return false;
    if (!/^https?:\/\//i.test(trimmed)) return false;
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (error) {
      return false;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  }

  function resolveApplyUrl(raw) {
    if (!raw || typeof raw !== 'object') return '#';
    const indianUrl = raw.indianPortalUrl || raw.indian_portal_url;
    const directUrl = raw.applyUrl || raw.apply_url || raw.applyLink;
    const globalUrl = raw.globalPortalUrl || raw.global_portal_url;

    const isIndiaListing = (raw.region === 'India') || (raw.country === 'India');
    if (isIndiaListing && isUsableApplyUrl(indianUrl)) return indianUrl;
    if (!directUrl && isUsableApplyUrl(indianUrl)) return indianUrl;
    if (isUsableApplyUrl(directUrl)) return directUrl;
    if (isUsableApplyUrl(globalUrl)) return globalUrl;
    return '#';
  }

  /**
   * Single status rule for a listing's apply destination (mirrors isClickableListing in
   * functions/_shared/apply-url.js, which decides whether the click endpoint counts it):
   * - 'broken' / 'unverified': data explicitly flags the destination -> no Apply link
   * - 'missing': no usable http(s) URL after portal resolution (absent or malformed) -> no Apply link
   * - 'verified': usable URL with an explicit verification marker -> Apply link
   * - 'listed': usable URL, not flagged, no verification marker -> Apply link
   */
  function resolveApplyLinkStatus(raw, resolvedUrl) {
    const flag = String((raw && (raw.applyUrlStatus || raw.apply_url_status)) || '').toLowerCase();
    if (flag === 'broken' || flag === 'unverified') return flag;
    if (!isUsableApplyUrl(resolvedUrl)) return 'missing';
    if (raw.applyUrlVerified === true || raw.applyUrlVerifiedAt || raw.apply_url_verified_at) return 'verified';
    return 'listed';
  }

  /** True when a normalized listing may render an outbound Apply link (cards, ticker, suggestions). */
  function isApplyLinkable(item) {
    return Boolean(item)
      && (item.applyLinkStatus === 'verified' || item.applyLinkStatus === 'listed')
      && isUsableApplyUrl(item.applyUrl);
  }

  /**
   * Application status, worked out from dates at view time so nothing stays "open" after its deadline.
   * Listings without verified details are never called open: only "closed" or "unverified".
   */
  function listingStatus(item, now = Date.now()) {
    const app = item && item.details && item.details.application;
    const result = (key, closesAt) => ({
      key,
      label: { open: 'Open', upcoming: 'Upcoming', closed: 'Closed', unannounced: 'Dates not announced', unverified: 'Not verified' }[key],
      closesAt: closesAt || null,
      daysLeft: closesAt && (key === 'open' || key === 'upcoming') ? Math.ceil((closesAt - now) / 86400000) : null
    });
    if (!app) {
      const match = String((item && item.deadline) || '').match(/([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/);
      const end = match ? Date.parse(`${match[1]} ${match[2]}, ${match[3]} 23:59:59`) : NaN;
      return result(end < now ? 'closed' : 'unverified');
    }
    if (app.rolling) return result('open');
    const round = (app.rounds || []).find((r) => Date.parse(r.closes) >= now);
    const closes = Date.parse((round && round.closes) || app.closes || '') || null;
    const opens = Date.parse(app.opens || '') || null;
    if (app.state === 'closed' || (closes && closes < now)) return result('closed', closes);
    if (opens && opens > now) return result('upcoming', closes);
    if (app.state === 'upcoming' && !opens) return result('upcoming', closes);
    if (app.state === 'unannounced') return result('unannounced');
    return result(closes ? 'open' : 'unannounced', closes);
  }

  /**
   * Normalizes a raw internship payload (from JSON, RSS, or external API)
   * into the canonical InternshipListing schema.
   */
  function normalizeListing(raw, index) {
    const company = String(raw.company || 'Hiring Partner').trim();
    const region = VALID_REGIONS.has(raw.region)
      ? raw.region
      : (String(raw.country || '').toLowerCase() === 'india' ? 'India' : 'Global');
    const companyTier = VALID_TIERS.has(raw.companyTier || raw.company_tier)
      ? (raw.companyTier || raw.company_tier)
      : 'Startup/SME';

    const applyUrl = resolveApplyUrl(raw);
    const applyLinkStatus = resolveApplyLinkStatus(raw, applyUrl);
    const indianPortalUrl = raw.indianPortalUrl || raw.indian_portal_url || (region === 'India' ? applyUrl : null);
    const location = String(raw.location || (raw.isRemote ? 'Remote' : 'India')).trim();
    const isRemote = Boolean(raw.isRemote ?? raw.is_remote);
    const workMode = WORK_MODES.has(raw.workMode || raw.work_mode)
      ? (raw.workMode || raw.work_mode)
      : (isRemote ? 'Remote' : (/hybrid/i.test(location) ? 'Hybrid' : 'On-site'));
    const summary = String(raw.summary || '').trim();
    const title = String(raw.title || 'Software Engineering Intern').trim();
    const duration = raw.duration ? String(raw.duration).trim() : '';
    const stipend = raw.stipend ? String(raw.stipend).trim() : 'Competitive Stipend';
    const eligibleBatches = Array.isArray(raw.eligibleBatches || raw.eligible_batches)
      ? (raw.eligibleBatches || raw.eligible_batches)
      : [];

    return {
      id: String(raw.id || `intern-${index + 1}`),
      title: String(raw.title || 'Software Engineering Intern').trim(),
      company,
      companyTier,
      domain: String(raw.domain || 'Software / Web Dev').trim(),
      location,
      region,
      country: String(raw.country || (region === 'India' ? 'India' : 'Global')).trim(),
      city: String(raw.city || '').trim(),
      additionalCities: Array.isArray(raw.additionalCities) ? raw.additionalCities : [],
      state: String(raw.state || '').trim(),
      isRemote,
      workMode,
      stipend,
      duration,
      postedAt: raw.postedAt || raw.posted_at || new Date().toISOString(),
      deadline: raw.deadline ? String(raw.deadline).trim() : 'Rolling Applications',
      applyUrl,
      // See resolveApplyLinkStatus: use isApplyLinkable(listing) to decide whether to link out.
      applyLinkStatus,
      applyLinkable: applyLinkStatus === 'verified' || applyLinkStatus === 'listed',
      // True only for an explicit verification marker; NOT the linkability gate.
      applyUrlVerified: applyLinkStatus === 'verified',
      indianPortalUrl,
      isIndianPortal: Boolean(indianPortalUrl && applyUrl === indianPortalUrl),
      sourceTag: String(raw.sourceTag || raw.source_tag || 'Official Portal').trim(),
      summary,
      eligibleBatches,
      details: raw.details && typeof raw.details === 'object' ? raw.details : null,
      sourceUrl: raw.sourceUrl || raw.source_url || null,
      perk: String(raw.perk || (raw.ppoAvailable || raw.ppo_available ? 'PPO Opportunity' : 'Internship experience')).trim(),
      ppoAvailable: typeof raw.ppoAvailable === 'boolean'
        ? raw.ppoAvailable
        : (typeof raw.ppo_available === 'boolean'
          ? raw.ppo_available
          : /\bppo\b|pre[- ]placement offer/i.test(`${title} ${duration} ${summary}`)),
      logo: raw.logo || company.slice(0, 2).toUpperCase(),
      logoBg: raw.logoBg || raw.logo_bg || '#eff6ff',
      logoColor: raw.logoColor || raw.logo_color || '#1d4ed8',
      isTrending: Boolean(raw.isTrending ?? raw.is_trending)
    };
  }

  /**
   * Formats an ISO timestamp into a crisp relative label (e.g. "Posted 2h ago").
   */
  function formatPostedTime(isoString) {
    const parsed = Date.parse(isoString);
    if (Number.isNaN(parsed)) return String(isoString || 'Recently');

    const diffMs = Date.now() - parsed;
    if (diffMs < 0) return 'Just now';

    const mins = Math.floor(diffMs / 60000);
    if (mins < 2) return 'just now';
    if (mins < 60) return `${mins}m ago`;

    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);
    if (days === 1) return '1d ago';
    if (days < 7) return `${days}d ago`;

    return new Date(parsed).toLocaleDateString('en-IN', {
      month: 'short',
      day: 'numeric'
    });
  }

  /**
   * Fetches internship listings from configured sources with graceful fallback.
   * External API/RSS sources can be passed via options.sources or window.PREPWISE_FEED_SOURCES.
   */
  async function fetchInternships(options = {}) {
    const customSources = Array.isArray(options.sources)
      ? options.sources
      : (Array.isArray(global.PREPWISE_FEED_SOURCES) ? global.PREPWISE_FEED_SOURCES : []);

    const sources = [...customSources, ...DEFAULT_FEED_SOURCES];
    let lastError = null;

    for (const source of sources) {
      try {
        const response = await fetch(source.url, {
          headers: { Accept: 'application/json' },
          cache: options.forceRefresh ? 'no-store' : 'default'
        });
        if (!response.ok) {
          throw new Error(`Feed ${source.url} returned ${response.status}`);
        }
        const payload = await response.json();
        const rawList = Array.isArray(payload)
          ? payload
          : (Array.isArray(payload.listings) ? payload.listings : (payload.internships || []));

        if (!Array.isArray(rawList) || rawList.length === 0) {
          continue;
        }

        const normalized = rawList
          .map((item, idx) => normalizeListing(item, idx))
          .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt));

        return {
          listings: normalized,
          source: source.url,
          fetchedAt: new Date().toISOString()
        };
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError || new Error('Unable to load internship feed from any configured source.');
  }

  global.PrepWiseInternshipFeed = {
    fetchInternships,
    normalizeListing,
    resolveApplyUrl,
    resolveApplyLinkStatus,
    isUsableApplyUrl,
    isApplyLinkable,
    listingStatus,
    formatPostedTime
  };
})(window);
