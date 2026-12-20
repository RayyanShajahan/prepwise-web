/* PrepWise — explainable eligibility assessment.
 *
 * Compares a student profile with an opportunity's EXPLICIT requirements and
 * explains every factor. It never guesses a requirement the employer did not
 * state (null / missing = "not stated") and never predicts hiring outcomes.
 *
 * Labels: strong | good | partial | unclear | not_eligible
 * Accepts listings in database (snake_case) or /api/internships (camelCase) form.
 */
(function (root) {
  'use strict';

  const LABELS = Object.freeze({
    strong: 'Strong eligibility match',
    good: 'Good match',
    partial: 'Partial match',
    unclear: 'Eligibility unclear',
    not_eligible: 'Not currently eligible'
  });
  const LABEL_RANK = Object.freeze({ strong: 4, good: 3, partial: 2, unclear: 1, not_eligible: 0 });

  const DISCLAIMER = 'Based only on the requirements this listing states and your profile. It is not a prediction of selection. Always confirm on the employer page.';

  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

  const norm = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9+#]+/g, ' ').trim();
  const list = (v) => (Array.isArray(v) && v.length ? v : null);
  const pick = (l, snake, camel) => (l[snake] !== undefined ? l[snake] : l[camel]);

  /** Normalises either listing shape into the fields this module uses. */
  function readListing(l) {
    const batches = list(pick(l, 'eligible_batches', 'eligibleBatches'));
    const gradYears = list(pick(l, 'eligible_graduation_years', 'eligibleGraduationYears'));
    const batchYears = batches ? batches.map(Number).filter((n) => Number.isInteger(n) && n > 1999 && n < 2100) : null;
    return {
      id: l.id,
      company: l.company,
      title: l.title,
      degrees: list(pick(l, 'eligible_degrees', 'eligibleDegrees')),
      branches: list(pick(l, 'eligible_branches', 'eligibleBranches')),
      academicYears: list(pick(l, 'eligible_academic_years', 'eligibleAcademicYears')),
      graduationYears: gradYears || (batchYears && batchYears.length ? batchYears : null),
      graduationFromBatches: !gradYears && Boolean(batchYears && batchYears.length),
      requiredSkills: list(pick(l, 'required_skills', 'requiredSkills')),
      preferredSkills: list(pick(l, 'preferred_skills', 'preferredSkills')),
      preferredLocations: list(pick(l, 'preferred_locations', 'preferredLocations')),
      notes: pick(l, 'eligibility_notes', 'eligibilityNotes') || null,
      workMode: pick(l, 'work_mode', 'workMode') || null,
      isRemote: Boolean(pick(l, 'is_remote', 'isRemote')),
      places: [l.city, l.location, ...(pick(l, 'additional_cities', 'additionalCities') || [])].filter(Boolean),
      deadline: effectiveDeadline(l)
    };
  }

  /** Dated deadline if set, else "Apply by Mon DD, YYYY" text; null when rolling or unknown. */
  function effectiveDeadline(l) {
    const dated = pick(l, 'application_deadline', 'applicationDeadline');
    if (dated && /^\d{4}-\d{2}-\d{2}$/.test(dated)) return new Date(`${dated}T23:59:59`);
    const m = /^apply by ([a-z]{3}) (\d{1,2}), (\d{4})$/i.exec(String(l.deadline || '').trim());
    if (!m || !(m[1].toLowerCase() in MONTHS)) return null;
    return new Date(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2]), 23, 59, 59);
  }

  function matchText(requirements, value) {
    const wanted = norm(value);
    if (!wanted) return false;
    return requirements.some((r) => {
      const req = norm(r);
      return req === 'any' || req === wanted || (req.length > 1 && (req.includes(wanted) || wanted.includes(req)));
    });
  }

  const joinList = (items) => items.map(String).join(', ');

  function hardFactor(name, requirement, profileValue, matcher, describe, requirementText) {
    if (!requirement) return { factor: name, kind: 'requirement', status: 'unspecified', detail: `The listing does not state a ${describe} requirement.` };
    if (profileValue === null || profileValue === undefined || profileValue === '') {
      return { factor: name, kind: 'requirement', status: 'missing_profile', detail: `The listing asks for ${requirementText || joinList(requirement)}. Add your ${describe} to your profile to check this.` };
    }
    const ok = matcher(requirement, profileValue);
    return {
      factor: name,
      kind: 'requirement',
      status: ok ? 'meets' : 'does_not_meet',
      detail: ok
        ? `Your ${describe} (${profileValue}) matches ${requirementText || joinList(requirement)}.`
        : `The listing asks for ${requirementText || joinList(requirement)}; your profile says ${profileValue}.`
    };
  }

  function assessEligibility(profile, listing, now) {
    const p = profile || {};
    const l = readListing(listing || {});
    const today = now ? new Date(now) : new Date();
    const years = (r, v) => r.map(Number).includes(Number(v));

    const factors = [
      hardFactor('degree', l.degrees, p.degree, matchText, 'degree'),
      hardFactor('branch', l.branches, p.branch, matchText, 'branch'),
      hardFactor('academic_year', l.academicYears, p.academic_year, years, 'current year of study',
        l.academicYears && `year ${joinList(l.academicYears)} students`),
      hardFactor('graduation_year', l.graduationYears, p.graduation_year, years, 'graduation year',
        l.graduationYears && `the ${joinList(l.graduationYears)} graduating batch${l.graduationYears.length > 1 ? 'es' : ''}`)
    ];

    // Skills: informative, never disqualifying on their own.
    const mine = [...(p.technical_skills || []), ...(p.soft_skills || [])];
    let skillCoverage = null;
    if (!l.requiredSkills) {
      factors.push({ factor: 'skills', kind: 'preference', status: 'unspecified', detail: 'The listing does not list required skills.' });
    } else {
      const have = l.requiredSkills.filter((s) => matchText(mine, s));
      skillCoverage = have.length / l.requiredSkills.length;
      factors.push({
        factor: 'skills', kind: 'preference',
        status: !mine.length ? 'missing_profile' : have.length === l.requiredSkills.length ? 'meets' : have.length ? 'partly_meets' : 'does_not_meet',
        detail: !mine.length
          ? `The listing asks for ${joinList(l.requiredSkills)}. Add your skills to your profile to compare.`
          : `You list ${have.length} of ${l.requiredSkills.length} required skills${have.length ? ` (${have.join(', ')})` : ''}.${have.length < l.requiredSkills.length ? ` Missing: ${l.requiredSkills.filter((s) => !have.includes(s)).join(', ')}.` : ''}`
      });
    }
    if (l.preferredSkills && mine.length) {
      const bonus = l.preferredSkills.filter((s) => matchText(mine, s));
      if (bonus.length) factors.push({ factor: 'preferred_skills', kind: 'preference', status: 'meets', detail: `You also have preferred skills: ${bonus.join(', ')}.` });
    }

    // Work mode and location: the student's preferences, shown for context only.
    const modes = p.work_mode_preferences || [];
    if (l.workMode && modes.length) {
      const mode = String(l.workMode).toLowerCase().replace(/[^a-z]/g, '');
      if (mode === 'varies') {
        factors.push({ factor: 'work_mode', kind: 'preference', status: 'unspecified', detail: 'Work mode varies; check the listing.' });
      } else {
        const ok = modes.includes(mode);
        factors.push({ factor: 'work_mode', kind: 'preference', status: ok ? 'meets' : 'differs', detail: ok ? `${l.workMode} matches your work-mode preference.` : `This role is ${l.workMode}; you prefer ${modes.join(' or ')}.` });
      }
    }
    const wantPlaces = [p.location, ...(p.preferred_locations || [])].filter(Boolean);
    if (wantPlaces.length && (l.places.length || l.isRemote)) {
      const remoteOk = l.isRemote && (modes.includes('remote') || wantPlaces.some((w) => norm(w) === 'remote'));
      const near = wantPlaces.find((w) => l.places.some((place) => matchText([place], w) || matchText([w], place)));
      factors.push(near || remoteOk
        ? { factor: 'location', kind: 'preference', status: 'meets', detail: near ? `Located in ${near}, one of your locations.` : 'Remote, which suits your preferences.' }
        : { factor: 'location', kind: 'preference', status: 'differs', detail: `Based in ${l.places[0] || 'another location'}; not one of your preferred locations.` });
    }
    if (p.target_companies && p.target_companies.length && l.company && matchText(p.target_companies, l.company)) {
      factors.push({ factor: 'target_company', kind: 'preference', status: 'meets', detail: `${l.company} is one of your target companies.` });
    }
    if (l.notes) {
      factors.push({ factor: 'notes', kind: 'note', status: 'check', detail: `The listing also states: ${String(l.notes).slice(0, 300)}. Check this yourself.` });
    }

    const closed = Boolean(l.deadline && l.deadline < today);
    if (l.deadline) {
      const days = Math.ceil((l.deadline - today) / 86400000);
      factors.push({ factor: 'deadline', kind: 'timing', status: closed ? 'closed' : days <= 7 ? 'soon' : 'open', detail: closed ? 'The stated deadline has passed.' : `Applications close in ${days} day${days === 1 ? '' : 's'}.` });
    }

    const hard = factors.filter((f) => f.kind === 'requirement');
    const failing = hard.filter((f) => f.status === 'does_not_meet');
    const meets = hard.filter((f) => f.status === 'meets').length;
    const missing = hard.filter((f) => f.status === 'missing_profile').length;
    const specified = hard.filter((f) => f.status !== 'unspecified').length;

    let label;
    if (failing.length) label = 'not_eligible';
    else if (!specified) label = 'unclear';
    else if (missing) label = 'partial';
    else if (skillCoverage !== null && skillCoverage < 0.5) label = 'partial';
    else if (meets >= 2 && !l.notes && (skillCoverage === null || skillCoverage >= 0.5)) label = 'strong';
    else label = 'good';

    // Not eligible now, but only because of timing (year of study / batch): worth preparing for.
    let prepareLater = null;
    if (failing.length && failing.every((f) => f.factor === 'academic_year' || f.factor === 'graduation_year')) {
      const laterYear = !l.academicYears || !p.academic_year || l.academicYears.every((y) => Number(y) > Number(p.academic_year));
      const laterBatch = !l.graduationYears || !p.graduation_year || l.graduationYears.every((y) => Number(y) < Number(p.graduation_year));
      const academicFails = failing.some((f) => f.factor === 'academic_year');
      const gradFails = failing.some((f) => f.factor === 'graduation_year');
      if ((!academicFails || laterYear) && (!gradFails || laterBatch)) {
        prepareLater = gradFails
          ? `This cycle is for the ${joinList(l.graduationYears)} batch. Companies usually repeat these programmes, so use this to prepare for your batch's turn.`
          : `This is for year ${joinList(l.academicYears)} students. Prepare now for when you reach that year.`;
      }
    }

    // Ranking only (the label never changes): preferences that fit move a listing up, ones that don't move it down.
    const preferenceMeets = factors.filter((f) => f.kind === 'preference' && f.status === 'meets').length;
    const preferenceDiffers = factors.filter((f) => f.kind === 'preference' && f.status === 'differs').length;
    const score = LABEL_RANK[label] * 100 + Math.round((skillCoverage || 0) * 20) + preferenceMeets * 5 - preferenceDiffers * 8 - (closed ? 1000 : 0);

    return {
      label, labelText: LABELS[label], factors, disclaimer: DISCLAIMER,
      closed, deadline: l.deadline, prepareLater, score,
      reasons: factors.filter((f) => f.status !== 'unspecified').map((f) => f.detail)
    };
  }

  const api = { assessEligibility, effectiveDeadline, LABELS, LABEL_RANK, DISCLAIMER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PrepWiseEligibility = api;
})(typeof window !== 'undefined' ? window : globalThis);
