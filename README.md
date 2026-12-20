# PrepWise 🎯 — Front-End Showcase

> **Global MNC interview prep & freshers placement accelerator.** Verified company-specific interview preparation, fresher job descriptions with in-hand CTC breakdowns, practice quizzes, and live MNC hiring news — all zero-login.

🌐 **Live site:** [prepwises.online](https://prepwises.online)

![Cloudflare Pages](https://img.shields.io/badge/Cloudflare-Pages%20%2B%20Functions-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-3ECF8E?style=flat-square&logo=supabase&logoColor=white)
![JavaScript](https://img.shields.io/badge/Vanilla%20JS-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)

> ℹ️ **This is a public front-end showcase of PrepWise.** It contains the site's pages, styles and client-side logic. The production backend (Cloudflare Functions + Supabase) and the full proprietary question bank are intentionally **not** included.

## What it does

- 🏢 **Company hubs** — browse 50+ MNCs with roles, interview patterns and practice sets.
- 💼 **Fresher roles + CTC** — real role descriptions (GET/ASE, SDE-I…) with full in-hand CTC breakdowns, eligibility criteria and month-by-month roadmaps.
- 🧠 **Practice quizzes** — 4 difficulty tiers (Beginner → Legend) by category, level or role, with explanations.
- 📰 **Live MNC hiring news** — rotating recruitment ticker + filterable news grid.
- 🌍 **Country filter** — show only companies hiring in a chosen country.
- 🎓 **Academy, coach & exam-map** learning modules.

## Tech & architecture

The live product is a static front-end backed by serverless functions and a Postgres database:

```
Browser (HTML / CSS / vanilla JS)
        │
        ▼
Cloudflare Pages  ──►  Cloudflare Functions (serverless API)
        │                        │
        │                        ▼
        └──────────────►  Supabase (Postgres + Row-Level Security + Auth)
```

- **No build step** — pages load HTML/CSS/JS/JSON directly. Fast, cache-friendly, zero-login.
- **Modular vanilla JS** — one focused script per feature (`quiz.js`, `company.js`, `news.js`, `academy.js`, service modules under `js/services/`). No framework overhead.
- **Data-driven** — pages render from JSON (`data/`): companies, countries, news, exams, and a sample question set.
- **Consent-gated analytics & ads** — GA4 and ad placements load only after explicit user consent (`js/consent.js`).
- **Production backend (not in this repo):** Cloudflare Functions for the API and admin layer; Supabase with **Row-Level Security** on every table and a service-role-isolated admin path (the secret key lives only in server env vars).

## Project structure

| Path | Purpose |
| --- | --- |
| `*.html` | Pages — home, company, quiz, about, academy, coach, exams, dashboard… |
| `css/` | Styles |
| `js/` | Client-side logic (one module per feature) + `js/services/` |
| `data/` | Company, country, news, exam JSON + one sample question set |

## Running locally

Any static file server works, since the front-end has no build step:

```bash
# Python
python -m http.server 8000

# or Node
npx serve .
```

Then open `http://localhost:8000`. (The live site injects public config via `/api/config`; locally, `js/public-config.js` provides safe empty fallbacks.)

## License

[MIT](LICENSE)

---

Designed & built by [Rayyan Shajahan](https://github.com/RayyanShajahan).
