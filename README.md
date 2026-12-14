<div align="center">

<img src="public/logo.png" alt="Sargamela" width="120" />

# Sargamela

**Results, scoreboards and a big-screen live display for madrasa arts fests.**

[![build](https://github.com/e-labInnovations/sargamela-v2/actions/workflows/build.yml/badge.svg)](https://github.com/e-labInnovations/sargamela-v2/actions/workflows/build.yml)
[![License: PolyForm Noncommercial](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE.md)
![Next.js 16](https://img.shields.io/badge/Next.js-16-black)
![Payload 3](https://img.shields.io/badge/Payload-3-black)
![Postgres](https://img.shields.io/badge/Postgres-18-336791)

[Live site](https://sargamela.elabins.com) · [Deploy guide](docs/ci-cd-setup.md) · [Themes](docs/themes.md) · [License](#license)

</div>

Sargamela runs the results side of a Madrasa Sargamela (madrasa arts fest). Organisers enter
results and grades in an admin panel. Visitors follow the scoreboard on their phones, and a
TV or monitor in the hall shows a rotating live screen that announces each new result.

Each yearly fest is its own **event**. A new year starts as a copy of last year, and old years stay
exactly as they finished.

![Home page, light theme](docs/screenshots/home-light.jpg)

## Features

**Public site**
- Live scoreboard, top-3 leaders, flash news and a ticker, refreshed automatically
- Per-category results table, with first places highlighted
- Malayalam and English labels, built for phones first
- Light and dark mode, with colours from the event's theme

**Live screen (`/live`)** for a big monitor in the hall
- Rotating slides: intro, flash news, leaderboard, results grid, ad
- Full-screen "Result announced" card when an item gets its winner
- Results grid split into pages that can be read from across the room
- Slide order, timing and page size set per event in the admin

**Admin**
- Several events (yearly fests) in one install; old events can be locked
- "New event" copies an event's settings, theme, categories, madrasas and items, with results left empty
- Switch which event the site shows from the dashboard
- Super admins manage everything; event admins manage only the events they're given
- Six ready-made themes, custom colours, or a theme generated with ChatGPT or another AI (paste
  its reply, check the preview, save)
- Grades and points systems, CSV import/export, SEO per event, subdomains per event

## Screenshots

| Live screen: leaderboard | Live screen: result announced |
| --- | --- |
| ![Live leaderboard](docs/screenshots/live-scoreboard.jpg) | ![Result announced](docs/screenshots/live-announcement.jpg) |

| Live screen: results grid | Live screen: intro (royal theme) |
| --- | --- |
| ![Live results grid](docs/screenshots/live-results.png) | ![Live intro](docs/screenshots/live-intro.jpg) |

| Dark mode (emerald theme) | Results table |
| --- | --- |
| ![Home, dark](docs/screenshots/home-dark.png) | ![Results table](docs/screenshots/details-dark.png) |

| Admin dashboard | Theme from an AI reply |
| --- | --- |
| ![Admin dashboard](docs/screenshots/admin-dashboard.png) | ![AI theme preview](docs/screenshots/admin-ai-theme.png) |

<p align="center">
  <img src="docs/screenshots/mobile-scores.png" alt="Scoreboard on a phone" width="300" />
</p>

All screenshots use made-up sample data.

## Tech stack

- [Next.js 16](https://nextjs.org) and React 19
- [Payload CMS 3](https://payloadcms.com) with Postgres and the multi-tenant plugin (one tenant per event)
- Tailwind CSS 4, TanStack Query
- Vitest integration tests, Playwright end-to-end tests
- GitHub Actions builds; a small `deploy.sh` installs builds on a VPS under pm2

## Running it locally

You need Node 24 (see `.nvmrc`), pnpm 10 and a Postgres database.

```bash
git clone https://github.com/e-labInnovations/sargamela-v2.git
cd sargamela-v2
cp .env.example .env          # set DATABASE_URL and PAYLOAD_SECRET
pnpm install
pnpm dev
```

Open http://localhost:3000/admin and create the first user; the first account becomes a super
admin. Then create an event from the dashboard.

To fill a local database with three sample events (madrasas, categories, items and results):

```bash
pnpm payload run scripts/seed-sample-events.ts
```

The script refuses to run against anything but a database on `localhost`.

### Database changes

Development uses Payload's schema push. Anything that reaches production goes through a migration:

```bash
pnpm payload migrate:create <name>   # after changing a collection or field
pnpm payload migrate                 # applies pending migrations
```

Never run `pnpm dev` against a production database: schema push can drop columns.

### Tests

```bash
pnpm test:int    # integration tests
pnpm test:e2e    # Playwright
pnpm lint
```

Integration tests use their own database, `postgresql://postgres:password@127.0.0.1:5432/sargamela_test`
by default (override with `TEST_DATABASE_URL`; create it once with `createdb sargamela_test`).
They refuse to run against the app database.

## Deploying

Every push to `main` runs the checks (type check, lint, integration tests), builds the site on
Linux and attaches the build to the rolling
[`deploy-latest`](https://github.com/e-labInnovations/sargamela-v2/releases/tag/deploy-latest) release.
On the server:

```bash
./deploy.sh              # back up the database, install the newest build, restart
./deploy.sh --rollback   # go back one build
```

New migrations run when the app starts; if the new build doesn't answer, the script switches back by
itself. One-time server setup: [docs/ci-cd-setup.md](docs/ci-cd-setup.md). Subdomains, nginx and
the one-time move to multi-event: [docs/deploy.md](docs/deploy.md).

## Using it for your fest

The code is public so you can read it, learn from it and run it for your own fest. You can use it
free of charge for **non-commercial** purposes: a madrasa, school, community or other non-profit fest,
personal projects, study and research. Changes and forks are fine on the same terms.

Selling it, charging for hosting it, or running it as a paid service needs a separate commercial
licence. Open an issue or contact [e-labInnovations](https://github.com/e-labInnovations) to ask.

Issues and pull requests are welcome. By sending a pull request you agree that your change can be
used under this project's licence, including in commercially licensed copies.

## License

[PolyForm Noncommercial License 1.0.0](LICENSE.md). Copyright (c) 2025-2026 e-labInnovations.

This is a source-available licence, not an OSI open-source licence. Code published here before
the licence change was released under MIT, and copies taken under MIT before that change keep
their MIT terms.

Built on the [Payload website template](https://github.com/payloadcms/payload/tree/main/templates/website) (MIT).
