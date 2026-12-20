/* PrepWise — company page: follow button, open listings and hiring news.
 * Guest-first: everyone sees openings; following needs an optional account.
 * All listing and bulletin text is escaped before insertion.
 */
(function () {
  'use strict';

  const box = document.getElementById('companyHiring');
  if (!box) return;
  const slug = new URLSearchParams(window.location.search).get('id') || '';
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return;
  const S = window.PrepWiseStudent;
  const O = window.PrepWiseOpportunities;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const getJson = (url) => fetch(url, { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

  let following = false;
  let followMode = 'hidden'; // hidden | guest | member

  function followButton() {
    if (followMode === 'hidden') return '';
    if (followMode === 'guest') return '<a class="ch-follow" href="account.html">Follow</a>';
    return `<button type="button" class="ch-follow" aria-pressed="${following}" data-follow>${following ? 'Following' : 'Follow'}</button>`;
  }

  function render(company, listings, news) {
    const name = company ? company.shortName || company.name : slug;
    const items = listings.slice(0, 4).map((l) => `<li><a href="internships.html?listing=${encodeURIComponent(l.id)}"><strong>${esc(l.title)}</strong><span>${esc([l.location, l.deadline].filter(Boolean).join(' · '))}</span></a></li>`).join('');
    const bulletins = news.slice(0, 3).map((n) => `<li><strong>${esc(n.title)}</strong><span>${esc([n.category, n.date].filter(Boolean).join(' · '))}</span></li>`).join('');
    box.innerHTML = `
      <div class="ch-head">
        <div><h2>Hiring at ${esc(name)}</h2><p>${listings.length ? `${listings.length} open internship listing${listings.length === 1 ? '' : 's'} on PrepWise.` : 'No open internship listings on PrepWise right now.'}${followMode !== 'hidden' ? ' Follow to see new ones in your dashboard.' : ''}</p></div>
        ${followButton()}
      </div>
      ${items ? `<ul class="ch-list">${items}</ul>` : ''}
      ${bulletins ? `<h3>Hiring news</h3><ul class="ch-list ch-news">${bulletins}</ul>` : ''}
      ${listings.length > 4 ? `<a class="ch-more" href="internships.html?q=${encodeURIComponent(name)}">See all ${listings.length} listings</a>` : ''}`;
    box.hidden = false;
  }

  async function init() {
    const [companiesData, feed, newsData] = await Promise.all([getJson('/api/companies'), getJson('/api/internships'), getJson('/api/news')]);
    const companies = Array.isArray(companiesData) ? companiesData : (companiesData && companiesData.companies) || [];
    const company = companies.find((c) => c.id === slug);
    if (!company || !O) return;
    const listings = ((feed && feed.listings) || []).filter((l) => O.companySlugFor(l.company, companies) === slug);
    const news = (Array.isArray(newsData) ? newsData : (newsData && newsData.news) || [])
      .filter((n) => O.companySlugFor(n.company, companies) === slug);

    if (S) {
      const cfg = await S.authConfig().catch(() => ({ enabled: false }));
      if (cfg.enabled) {
        followMode = S.readSession() ? 'member' : 'guest';
        if (followMode === 'member') {
          const res = await S.api('follows').catch(() => null);
          following = Boolean(res && res.follows.some((f) => f.company_slug === slug));
        }
      }
    }
    render(company, listings, news);

    box.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-follow]');
      if (!btn) return;
      btn.disabled = true;
      try {
        if (following) await S.api(`follows?company_slug=${encodeURIComponent(slug)}`, { method: 'DELETE' });
        else await S.api('follows', { method: 'POST', body: { company_slug: slug } });
        following = !following;
        btn.setAttribute('aria-pressed', String(following));
        btn.textContent = following ? 'Following' : 'Follow';
      } catch (err) {
        btn.textContent = 'Try again';
      } finally { btn.disabled = false; }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
