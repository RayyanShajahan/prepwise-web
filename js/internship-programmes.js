/**
 * Card extras and the full detail view for listings that carry verified programme details.
 * Anything the checked pages did not state is shown as such, never guessed.
 */
(function (global) {
  'use strict';

  const NOT_STATED = 'Not stated on the pages we checked';
  const INDIAN = { yes: 'Open to Indian students', conditions: 'Indian students: conditions apply', no: 'Not open to Indian students' };

  const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

  function statusLine(item) {
    const status = global.PrepWiseInternshipFeed.listingStatus(item);
    const app = item.details?.application || {};
    let text = app.rolling ? 'Applications accepted all year' : app.deadlineText ? `Deadline ${app.deadlineText}` : item.details ? 'Deadline not announced' : '';
    if (status.key === 'closed') text = app.next || (app.deadlineText ? `Closed ${app.deadlineText}` : 'Applications closed');
    const left = status.daysLeft;
    const countdown = left === null || left < 0 ? '' : left <= 1 ? 'Closes within a day' : `${left} days left`;
    return { status, text, countdown };
  }

  function card(item, escapeHtml) {
    const { status, text, countdown } = statusLine(item);
    const badge = `<span class="status-badge status-${status.key}">${escapeHtml(status.label)}</span>`;
    const parts = [text, status.key === 'open' ? countdown : ''].filter(Boolean).map((t) => `<span>${escapeHtml(t)}</span>`).join('');
    const details = item.details;
    const who = details?.eligibility?.degree || details?.eligibility?.who || NOT_STATED;
    return {
      status: `<div class="programme-status">${badge}${parts}</div>`,
      specs: details ? `<div class="student-spec"><span>🎓 Who can apply</span><strong class="spec-clamp">${escapeHtml(who)}</strong></div>
          <div class="student-spec"><span>🌏 Indian applicants</span><strong>${escapeHtml(INDIAN[details.indian] || NOT_STATED)}</strong></div>` : ''
    };
  }

  function details(item, { escapeHtml, canApply, place }) {
    const d = item.details;
    const app = d.application || {};
    const elig = d.eligibility || {};
    const money = d.benefits || {};
    const { status, text, countdown } = statusLine(item);
    const rows = (pairs) => `<dl class="details-list">${pairs.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || NOT_STATED)}</dd></div>`).join('')}</dl>`;
    const list = (values) => values?.length ? `<ul>${values.map((v) => `<li>${escapeHtml(v)}</li>`).join('')}</ul>` : `<p>${NOT_STATED}.</p>`;
    const section = (title, body) => `<section class="details-section" aria-label="${escapeHtml(title)}"><h3>${escapeHtml(title)}</h3>${body}</section>`;
    const link = (url, label) => /^https:\/\//i.test(url || '') ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="details-secondary-link">${escapeHtml(label)} ↗</a>` : '';
    const linkData = `data-id="${escapeHtml(item.id)}" data-company="${escapeHtml(item.company)}" data-region="${escapeHtml(item.region)}"`;
    const rounds = (app.rounds || []).map((r) => [r.name, `${Date.parse(r.closes) < Date.now() ? 'Closed' : 'Deadline'} ${r.text}`]);

    return `
      <div class="details-header">
        <div class="intern-logo" style="background:${escapeHtml(item.logoBg)}; color:${escapeHtml(item.logoColor)};">${escapeHtml(item.logo)}</div>
        <div class="details-heading">
          <div class="intern-company-row"><span class="intern-company-name">${escapeHtml(item.company)}</span><span class="tier-badge tier-badge-mnc">${escapeHtml(d.orgType)}</span></div>
          <h2 id="internDetailsTitle" class="details-title">${escapeHtml(item.title)}</h2>
          <div class="programme-status"><span class="status-badge status-${status.key}">${escapeHtml(status.label)}</span><span>${escapeHtml(text)}</span>${countdown && status.key === 'open' ? `<span>${escapeHtml(countdown)}</span>` : ''}</div>
        </div>
        <button type="button" class="details-close-btn" data-details-close aria-label="Close details">✕</button>
      </div>
      ${section('About', `<p>${escapeHtml(item.summary)}</p><p>${escapeHtml(d.about || '')}</p>`)}
      ${section('Key details', rows([['Location', place], ['Work mode', item.workMode], ['Duration', item.duration], ['Stipend', item.stipend], ['Positions', d.positions]]))}
      ${section('Eligibility', rows([['Degrees', elig.degree], ['Branches', elig.branch], ['Year of study', elig.year], ['Minimum grades', elig.grades], ['Who can apply', elig.who], ['Indian applicants', INDIAN[d.indian]], ['Other conditions', elig.other]]))}
      ${section('Application', rows([['Opens', app.opens ? day(app.opens.slice(0, 10)) : ''], ['Deadline', app.rolling ? 'Open all year' : app.deadlineText], ['Next cycle', app.next], ['Note', app.note], ...rounds]))}
      ${section('Selection process', `<p>${escapeHtml(d.selection || `${NOT_STATED}.`)}</p>`)}
      ${section('Required documents', `${list(d.documents)}${d.optionalDocuments?.length ? `<p><strong>Optional</strong></p>${list(d.optionalDocuments)}` : ''}`)}
      ${section('Money and benefits', rows([['Stipend', money.stipend], ['Travel', money.travel], ['Accommodation', money.stay], ['Fees', money.fees], ...(money.other ? [['Other', money.other]] : [])]))}
      <p class="details-eligibility-note">
        Checked against the official page on ${escapeHtml(day(d.verifiedOn))}.${d.needsReview ? ' <strong>Some details are still unconfirmed.</strong>' : ''}
        Confirm everything on the official page before applying.
      </p>
      <div class="details-actions">
        <button type="button" class="save-listing-btn" data-details-save data-id="${escapeHtml(item.id)}" aria-pressed="false">🔖 Save</button>
        ${link(d.officialUrl, 'Official page')}
        ${link(d.noticeUrl, 'Notification')}
        ${canApply ? `<a href="${escapeHtml(item.applyUrl)}" target="_blank" rel="noopener noreferrer" class="apply-now-btn js-apply-link" ${linkData}>${status.key === 'open' ? 'Apply Now' : 'Go to application page'} ↗</a>` : ''}
      </div>
    `;
  }

  global.PrepWiseProgrammeView = { card, details };
})(window);
