/* PrepWise — "For You" builder (pure, no network).
 *
 * Turns public listings, companies and bulletins plus the signed-in student's
 * own profile, saves and follows into the sections of the personalised
 * dashboard. Every recommendation carries the eligibility explanation; nothing
 * here predicts selection. Exported for Node tests via module.exports.
 */
(function (root) {
  'use strict';

  const E = (typeof module !== 'undefined' && module.exports) ? require('./eligibility.js') : root.PrepWiseEligibility;
  const norm = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const slugify = (v) => norm(v).replace(/ /g, '-').slice(0, 60);

  /** Company page slug for a listing's company name (falls back to a slug of the name). */
  function companySlugFor(name, companies) {
    const n = norm(name);
    if (!n) return '';
    const hit = (companies || []).find((c) => norm(c.shortName) === n || norm(c.name) === n || norm(c.name).startsWith(`${n} `));
    return hit ? hit.id : slugify(name);
  }

  const DAY = 86400000;

  function buildForYou({ profile, listings, saved, follows, companies, news, now } = {}) {
    const today = now ? new Date(now) : new Date();
    const savedIds = new Set(saved || []);
    const followSet = new Set(follows || []);
    const items = (listings || []).filter((l) => l && l.id).map((listing) => ({
      listing,
      slug: companySlugFor(listing.company, companies),
      assessment: E.assessEligibility(profile, listing, today)
    }));
    const open = items.filter((i) => !i.assessment.closed);
    const byScore = (a, b) => b.assessment.score - a.assessment.score || String(b.listing.postedAt || '').localeCompare(String(a.listing.postedAt || ''));

    const recommended = open.filter((i) => ['strong', 'good'].includes(i.assessment.label)).sort(byScore).slice(0, 12);
    const worthChecking = open.filter((i) => ['partial', 'unclear'].includes(i.assessment.label)).sort(byScore).slice(0, 6);
    const followed = open.filter((i) => followSet.has(i.slug)).sort(byScore).slice(0, 12);
    const savedItems = [...savedIds].map((id) => items.find((i) => i.listing.id === id) || { missing: true, id });
    const prepareLater = items.filter((i) => i.assessment.prepareLater).sort(byScore).slice(0, 6);

    const seen = new Set();
    const deadlines = [...savedItems.filter((i) => !i.missing), ...recommended, ...followed]
      .filter((i) => {
        const d = i.assessment.deadline;
        if (!d || i.assessment.closed || seen.has(i.listing.id)) return false;
        seen.add(i.listing.id);
        return d - today <= 21 * DAY;
      })
      .sort((a, b) => a.assessment.deadline - b.assessment.deadline)
      .slice(0, 8);

    // Companies worth preparing for: targets, follows, and companies behind your matches.
    const targets = (profile && profile.target_companies) || [];
    const companyReasons = new Map();
    const addReason = (slug, reason) => {
      if (!(companies || []).some((c) => c.id === slug)) return;
      const r = companyReasons.get(slug) || new Set();
      r.add(reason);
      companyReasons.set(slug, r);
    };
    targets.forEach((t) => addReason(companySlugFor(t, companies), 'One of your target companies'));
    followSet.forEach((slug) => addReason(slug, 'You follow this company'));
    recommended.slice(0, 6).forEach((i) => addReason(i.slug, 'Has an internship that matches your profile'));
    const matchingCompanies = [...companyReasons.entries()].map(([slug, reasons]) => ({
      company: companies.find((c) => c.id === slug),
      reasons: [...reasons],
      openRoles: open.filter((i) => i.slug === slug).length
    })).sort((a, b) => b.reasons.length - a.reasons.length || b.openRoles - a.openRoles).slice(0, 8);

    // Placement bulletins for the student's batch (or with no batch stated).
    const batch = profile && profile.graduation_year ? String(profile.graduation_year) : null;
    const placements = (news || []).filter((n) => {
      const batches = Array.isArray(n.eligibleBatches) ? n.eligibleBatches.map(String) : [];
      return !batches.length || !batch || batches.includes(batch);
    }).slice(0, 6).map((n) => ({
      news: n,
      reason: batch && Array.isArray(n.eligibleBatches) && n.eligibleBatches.map(String).includes(batch)
        ? `Open to the ${batch} batch`
        : 'No batch restriction stated'
    }));

    // Profile gaps that stop listings from being assessed.
    const asks = (factor) => items.filter((i) => i.assessment.factors.some((f) => f.factor === factor && f.status === 'missing_profile')).length;
    const gaps = [
      ['graduation_year', 'graduation year'], ['degree', 'degree'], ['branch', 'branch'],
      ['academic_year', 'current year of study'], ['skills', 'skills']
    ].map(([factor, label]) => ({ factor, label, listings: asks(factor) })).filter((g) => g.listings > 0);

    return { recommended, worthChecking, followed, saved: savedItems, deadlines, prepareLater, matchingCompanies, placements, gaps, total: items.length };
  }

  /** Listings matching a saved search's filters (keywords, location, work mode). */
  function matchSavedSearch(filters, listings) {
    const f = filters || {};
    const q = norm(f.q);
    const loc = norm(f.location);
    const mode = String(f.work_mode || '').toLowerCase().replace(/[^a-z]/g, '');
    return (listings || []).filter((l) => {
      if (q && !norm([l.title, l.company, l.domain, l.summary].join(' ')).includes(q)) return false;
      if (loc && !norm([l.location, l.city, ...(l.additionalCities || [])].join(' ')).includes(loc)) return false;
      if (mode && String(l.workMode || '').toLowerCase().replace(/[^a-z]/g, '') !== mode) return false;
      return true;
    });
  }

  const api = { buildForYou, companySlugFor, matchSavedSearch, slugify };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PrepWiseOpportunities = api;
})(typeof window !== 'undefined' ? window : globalThis);
