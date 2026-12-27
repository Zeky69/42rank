<img src="app/icon.svg" alt="42 Rank icon" width="96" height="96">

# 42 Rank

[Français](README.md) · **English**

A ranking site for 42 students, by campus and piscine year, with a
**project-by-project duel** that shows exactly what to catch up on to overtake a
rival, and a **progress chart** of your level over time.

One-click sign-in through 42 OAuth (no password, no sign-up). All data comes live
from the 42 API v2. The site is available in English, French, Spanish,
Portuguese, German, Italian and Turkish.

---

## Contents

- [Tech stack](#tech-stack)
- [Local setup](#local-setup)
- [Environment variables](#environment-variables-env)
- [Features](#features)
  - [Landing page](#1-landing-page-)
  - [42 OAuth sign-in](#2-42-oauth-sign-in)
  - [Ranking (campus + global)](#3-ranking-ranking)
  - [World rank](#4-world-rank-globalrank)
  - [Campus picker](#5-campus-picker-campuspicker)
  - [Duel / comparison](#6-duel--comparison-comparelogin)
  - [Progress chart](#7-progress-chart)
  - [Full-screen photo](#8-full-screen-photo-clickableavatar)
  - [Usage statistics](#9-usage-statistics)
  - [Languages](#10-languages)
  - [Student search](#11-student-search-userlogin)
- [What each file does](#what-each-file-does)
- [42 API: fetching, cache and rate limit](#42-api-fetching-cache-and-rate-limit)
- [How level and XP are computed](#how-level-and-xp-are-computed)
- [Production deployment](#production-deployment)
- [Ideas for later](#ideas-for-later)

---

## Tech stack

| Part | Choice |
|---|---|
| Framework | **Next.js 16** (App Router, React Server Components) |
| Language | **TypeScript** (strict mode) |
| Session / Auth | **iron-session** (encrypted cookie) + 42 OAuth `authorization_code` |
| Charts | **Recharts** |
| Styles | **Vanilla CSS** (`app/globals.css`, no UI framework) |
| Font | **Host Grotesk** (through `next/font/google`) |
| Data source | **42 API v2** (`api.intra.42.fr`) |
| Dev/prod port | **4266** |

There is no database: the app is a proxy/cache on top of the 42 API. The only
data kept on disk is a small statistics file and an XP cache (see below).

---

## Local setup

You need **Node ≥ 20.9** (`nvm use default` if needed).

```bash
npm install
# create and fill in the .env file (see below)
npm run dev
```

The app listens on **http://localhost:4266**.

Available scripts (`package.json`):

| Command | Effect |
|---|---|
| `npm run dev` | Next.js dev server on port 4266 |
| `npm run build` | Production build |
| `npm run start` | Starts the production build on port 4266 |

### Environment variables (`.env`)

```env
UID=<client_id of the 42 app>
SECRET=<client_secret of the 42 app>
REDIRECT_URI=http://localhost:4266/auth/callback
SESSION_PASSWORD=<32+ characters, generate with: openssl rand -hex 32>
```

| Variable | Purpose |
|---|---|
| `UID` | Public identifier of the 42 OAuth application |
| `SECRET` | Secret key of the 42 OAuth application |
| `REDIRECT_URI` | Callback URL; its **origin** is also the base for redirects (`lib/base-url.ts`) |
| `SESSION_PASSWORD` | Encryption key of the session cookie (iron-session) |
| `HIDDEN_LOGINS` | Optional: comma-separated logins to show nowhere (ranking, stats, duel) (`lib/hidden-users.ts`) |

The callback URI must be declared at
<https://profile.intra.42.fr/oauth/applications>. To have dev **and** prod, add
both URIs to the same 42 application.

> The requested OAuth scope is `public` (read-only), see
> [app/api/auth/login/route.ts](app/api/auth/login/route.ts).

---

## Features

### 1. Landing page (`/`)

File: [app/page.tsx](app/page.tsx)

Home page for visitors who are **not signed in**. If a session already exists, it
redirects straight to `/ranking`.

It contains:
- **Hero** with a title, a short pitch and a “Sign in with 42” button that points
  to `/api/auth/login`.
- **Example climb** (`RIVALS`): “you” overtakes four people, purely decorative.
- **Duel preview** (`EXAMPLE_PLAN`): three example projects.
- **Live usage**: active now, members, peak, 14-day curve (from `lib/stats.ts`).

### 2. 42 OAuth sign-in

Standard `authorization_code` flow, in three routes:

| Route | File | Purpose |
|---|---|---|
| `GET /api/auth/login` | [route.ts](app/api/auth/login/route.ts) | Redirects to the 42 API's `/oauth/authorize` (`public` scope) |
| `GET /auth/callback` | [route.ts](app/auth/callback/route.ts) | Exchanges the `code` for an `access_token`, calls `/v2/me`, creates the session, redirects to `/ranking` |
| `GET /api/auth/logout` | [route.ts](app/api/auth/logout/route.ts) | Destroys the session, redirects to `/` |

The callback reads and stores in the session: `accessToken`, `login`, `userId`,
`campusId`, `campusName`, `poolYear`, `cursusId` (main cursus = `42cursus`,
fallback id `21`) and `image`. The session is an **encrypted, httpOnly,
sameSite=lax** cookie (`secure` in production) handled by
[lib/session.ts](lib/session.ts).

When the `access_token` expires, the 42 API returns a `401`. The code then throws
a `TokenExpiredError` that redirects to `/api/auth/logout`, and the user signs in
again cleanly.

### 3. Ranking (`/ranking`)

Files: [app/ranking/page.tsx](app/ranking/page.tsx) (shell) +
[RankingData.tsx](app/ranking/RankingData.tsx) (data and rendering).

Protected page (redirects to `/` without a session). It shows the ranking of the
students of a given **campus** and **piscine year**, sorted by **descending
level**.

On the page:
- **Title as filter** ([Filters.tsx](app/ranking/Filters.tsx)): “The *42cursus*
  ranking in *Angoulême*, piscine *2024*”. Each highlighted word opens its
  choices. Changing a filter goes back to page 1.
- **Your position** ([PromoStats.tsx](app/ranking/PromoStats.tsx)): place in your
  year, [world rank](#4-world-rank-globalrank), top %, and the profile of the
  year (one bar per student, yours in blue).
- **Cards**: one per student, the top 3 in colour and slightly larger. Rank,
  photo, progress bar to the next level (`LevelBar`), login, name, seat, eval
  points, wallet. Clicking the photo enlarges it, the login opens the intra
  profile, anywhere else opens the duel. Yours is blue.
- **Reminder of your place** (`MeDock`): a floating pill that takes you back to
  your card, visible only when the card is off screen.
- **Pagination**: “Previous ranks” / “Next ranks”, shown only when they lead
  somewhere.

**Campus mode vs global mode**: the campus filter is either an id or `all`. In
global mode (`all`), no `campus_id` filter is sent to the API and each card gets
a **country + campus badge** fetched from `/v2/campus_users` (the flag comes from
[lib/country-flags.ts](lib/country-flags.ts)).

### 4. World rank (`GlobalRank`)

File: [app/ranking/GlobalRank.tsx](app/ranking/GlobalRank.tsx)

Shown next to your place (hidden in the global view, where it is already
worldwide). It computes the user's **exact world rank** in their year: it walks
the global ranking (all campuses) sorted by level, filtered on the piscine year,
and counts how many people come before them until it finds them (up to 20 pages
of 100). It shares the global ranking's cache. On error, the widget disappears
silently (non-blocking).

### 5. Campus picker (`CampusPicker`)

File: [app/ranking/CampusPicker.tsx](app/ranking/CampusPicker.tsx)

Client component: a custom dropdown with **search** and **keyboard navigation**:
- **“All campuses”** pinned at the top.
- **Your campus** pinned right after, labelled “yours”.
- The other campuses are **grouped by country** (alphabetical order), each group
  preceded by the country's flag.
- A search field that filters by campus name **or** by country, in the page's
  language or in English.
- Up/down arrows to move, Enter to choose, Escape or a click outside to close.

### 6. Duel / comparison (`/compare/[login]`)

Files: [app/compare/[login]/page.tsx](app/compare/[login]/page.tsx) (shell) +
[CompareData.tsx](app/compare/[login]/CompareData.tsx) (logic and rendering).

Compares the signed-in user (“you”) with another student (the rival). It fetches
**all `projects_users`** of both accounts, keeps only the **validated** projects
of the cursus, then sorts them into 4 groups:

| Group | Meaning |
|---|---|
| **To hand in** (`toDo`) | Projects the rival validated and you have not done yet |
| **To redo** (`toRetry`) | Projects both validated, where the rival has a better mark |
| **You lead** (`youAhead`) | Projects both validated, where **you** have the better mark |
| **Only you** (`onlyYou`) | Projects you validated and the rival did not |

Projects are matched through several indexes to handle exam variants (same
project, different `project.id` depending on campus/session): by `project.id`,
by `slug`, and by `parent_id`.

On the page:
- **Title**: the level gap, written out.
- **Two portraits** (`faces`) face to face, with level and bar. Blue = you,
  coral = the rival, including in the chart.
- **The match** (`board`): one square per project, from blue (you) to coral
  (them).
- **Plan** (`prioritized`): *to hand in* + *to redo*, **sorted by descending XP**.
  Each card shows the XP gain and both marks as bars (`Versus`); the more
  colourful the card, the more the project gives.
- **Projects where you're ahead** (`lead`): same bars, blue cards.

### 7. Progress chart

Files:
[ProgressionChartServer.tsx](app/compare/[login]/ProgressionChartServer.tsx)
(server) + [ProgressionChart.tsx](app/compare/[login]/ProgressionChart.tsx)
(client) + the streaming endpoint
[app/api/experiences/[userId]/route.ts](app/api/experiences/[userId]/route.ts).

Shown below the duel: a **level-over-time curve** for both students (Recharts
`LineChart`). The level at each date is rebuilt from the validated projects
(`marked_at`) and each project's XP, summed and converted to a level through
`xpToLevel`.

It is first computed **on the server** (`ProgressionChartServer`) for an
immediate first render. The client component can also refresh through
`/api/experiences/[userId]`, which **streams** its progress as NDJSON
(`{type:"total"|"progress"|"data"|"error"}`) to show a loading bar. The detailed
design is documented (in French) in
[docs/superpowers/specs/2026-05-25-progression-chart-design.md](docs/superpowers/specs/2026-05-25-progression-chart-design.md).

### 8. Full-screen photo (`ClickableAvatar`)

File: [app/ranking/ClickableAvatar.tsx](app/ranking/ClickableAvatar.tsx)

In the duel, each avatar opens the large photo in a **lightbox** (closed by a
click outside, the cross, or Escape). The modal is rendered through
`createPortal` into `document.body` to escape the CSS `transform` of parent
elements (otherwise `position: fixed` would be trapped by the containing block).

### 9. Usage statistics

File: [lib/stats.ts](lib/stats.ts)

A small statistics system without a database, stored in `data/stats.json`:
- `recordActivity(userId)` is called at sign-in and on each visit to `/ranking`.
  It records the user (list of unique members) and their `lastSeen`.
- `getStats()` returns, among others, `total` and `activeNow` (users seen in the
  **last 30 minutes**). These figures feed the landing page.

`ProfileLink` ([app/ProfileLink.tsx](app/ProfileLink.tsx)) is a small component
used everywhere: a link to the intra profile (`profile.intra.42.fr/users/<login>`)
opened in a new tab.

### 10. Languages

Files: [lib/i18n/](lib/i18n/), [app/LangPicker.tsx](app/LangPicker.tsx)

- **Seven languages**: French, English, Spanish, Portuguese, German, Italian,
  Turkish. One file per language; `fr.ts` is the reference and TypeScript reports
  any text missing from the others.
- **Choice**: the browser's language, or English if it is not translated. The
  picker in the top bar stores another choice in the `lang` cookie.
- **In the code**: `await getTexts()` on the server, `useTexts()` on the client.
  Dates, numbers, months and countries go through `Intl`.
- **Adding a language**: copy `en.ts`, translate it, add it to `TEXTS` in
  `lib/i18n/index.ts`.

### 11. Student search (`/user/[login]`)

Files: [app/UserSearch.tsx](app/UserSearch.tsx),
[lib/user-search.ts](lib/user-search.ts), [app/user/[login]/page.tsx](app/user/[login]/page.tsx)

The top bar searches for a student from two letters on. `/` focuses it, the
arrows select, Enter opens, Escape closes.

- **By login**: `GET /v2/users?range[login]=…`, all campuses. A complete answer
  also covers the next letters, with no new call.
- **By name**: in the rankings the server already has in cache. For “first last”,
  the usual login (initial + last name) is also tried in the API.
- **Student page**: photo, campus, piscine, seat, eval points, wallet, level per
  cursus, place in their campus year and worldwide, link to the duel.
- **Details**: grade, title, achievements, completed projects with their mark,
  current projects and skills, all from the same `GET /v2/users/:login` answer.
  The coalition takes two more calls (`/coalitions` and `/coalitions_users`).
- Students in `HIDDEN_LOGINS` appear neither in the list nor on a page.

---

## What each file does

```
app/
  layout.tsx                       Root layout (Host Grotesk font, language, metadata)
  icon.svg                         Site icon (SVG favicon, source of the next two)
  favicon.ico                      16/32/48 px favicon for browsers without SVG support
  apple-icon.png                   180 px icon for the iOS home screen
  globals.css                      The whole stylesheet (vanilla CSS)
  page.tsx                         Landing page (hero, climb, duel, stats)
  Topbar.tsx                       Top bar
  LangProvider.tsx                 Page language for client components (useTexts)
  UserSearch.tsx                   Student search (top bar, “/” key)
  LangPicker.tsx                   Language picker (lang cookie)
  Ordinal.tsx                      A rank and its mark (1er, 2nd, 3º, 4.)
  ThemeToggle.tsx                  Light/dark switch (follows the device, choice kept in localStorage)
  ProfileLink.tsx                  Reusable link to the 42 intra profile

  api/auth/login/route.ts          Redirect to 42 OAuth (public scope)
  api/auth/logout/route.ts         Session removal
  api/search/route.ts              NDJSON search: cache first, then the 42 API
  api/experiences/[userId]/route.ts  NDJSON endpoint streaming the level progress
  auth/callback/route.ts           OAuth callback: code → token exchange, /v2/me, creates the session

  ranking/
    page.tsx                       Shell: session, campus fetch, filters, Suspense
    RankingData.tsx                Fetch + rendering (cards + pagination)
    RankingSkeleton.tsx            Shimmer placeholder while loading
    Filters.tsx                    Title as filter (CampusPicker + selects)
    Sentence.tsx                   Places the filters in the title, depending on the language
    CampusPicker.tsx               Campus dropdown: search, keyboard, grouped by country
    MeDock.tsx                     Floating pill to your card
    GlobalRank.tsx                 Exact “world rank” widget within the year
    ClickableAvatar.tsx            Avatar + photo lightbox (through createPortal)

  user/[login]/
    page.tsx                       Student page: details, level, place in their year
    loading.tsx, UserSkeleton.tsx  Placeholder shown on click

  compare/[login]/
    page.tsx                       Shell: session, self-compare guard, Suspense
    CompareData.tsx                Fetches both users' projects + the 4 groups + action plan
    CompareSkeleton.tsx            Duel placeholder
    ProgressionChartServer.tsx     Server computation of the progress points
    ProgressionChart.tsx           Recharts curve + client streaming + progress bar
    ChartSkeleton.tsx              Chart placeholder

lib/
  session.ts                       iron-session wrapper (SessionData types, cookie options)
  level.ts                         Splits a level into integer + hundredths
  user-search.ts                   Search by login (42 API) and by name (cached rankings)
  search-types.ts                  Types shared by the search and its bar
  hidden-users.ts                  Students hidden everywhere (list in HIDDEN_LOGINS)
  base-url.ts                      Public origin derived from REDIRECT_URI
  ft-api.ts                        42 API client: fetch + memory cache + dedup + rate limit + TTLs + XP helpers
  cursus-xp-disk-cache.ts          Disk cache of a cursus's {projectId → XP} table
  client-secrets.mjs               42 app secret, requested from 42-secrets
  stats.ts                         Usage statistics (unique members + active users)
  country-flags.ts                 Country name (42 API) → emoji flag and name in the page's language
  i18n/                            Texts per language, language choice (index.ts, server.ts)

data/                              (git-ignored) stats.json + XP cache per cursus
docs/superpowers/                  Spec and implementation plan of the progress chart
```

---

## 42 API: fetching, cache and rate limit

Everything goes through `ftFetch()` in [lib/ft-api.ts](lib/ft-api.ts):

- **Cache key = the request path.** The data is the same whatever the token, so
  the cache is shared between all users.
- **Deduplication (`inflight`)**: if two simultaneous requests target the same
  path, only one goes to the API; both wait for the same `Promise`.
- **Rate limiting (`tokenQueues`)**: one queue per token serializes requests with
  a **550 ms** delay (~1.8 req/s), below the 42 API's 2 req/s limit.
- **TTLs**:

  | Name | Duration | Used for |
  |---|---|---|
  | `short` | 30 s | — |
  | `ranking` | 5 min | rankings, profiles |
  | `projects` | 30 min | `projects_users`, experiences |
  | `longLived` | 1 h | campus list, XP of a cursus's projects |

- **Stale on error**: if the API returns an error but an expired version exists in
  the cache, the stale one is served rather than failing.
- **401 handling**: a `401` throws `TokenExpiredError` → logout redirect.
- Helpers: `cacheStats()`, `cacheInvalidate(prefix?)`.

### Ranking strategy (a single call per displayed page)

Rather than pre-filtering with a list of `user_id` (URL too long → 414 error on
large campuses), filtering happens **on the API side**:

```
GET /v2/cursus_users
  ?filter[cursus_id]=21
  &filter[campus_id]=X          (absent in global mode)
  &range[begin_at]=YYYY-06-01,YYYY+1-08-31
  &sort=-level
  &page[size]=100
  &page[number]=N
```

The `begin_at` range targets a year's enrolment window, then
`user.pool_year === year` is checked in our code for the edges. Ranks are
numbered contiguously thanks to `countBefore()`, which recounts the previous
pages (already cached, so not downloaded again).

### Compare strategy

For `/compare/[login]`, **all `projects_users`** of both users are fetched
(paginated, 30 min TTL), then the 4 groups (to hand in / to redo / you lead /
only you) and the XP-sorted action plan are computed in memory.

---

## How level and XP are computed

The 42 API does not always return usable XP, so the app rebuilds it:

- **`xpToLevel(xp)`** (in `ft-api.ts`) converts cumulated XP to a level with the
  official 42 formula: `(√(84·xp + 3025) − 55) / 42`.
- A **project's XP** is derived from `project_sessions[].maximum_xp` (or
  `difficulty` as a fallback), weighted by the mark:
  `maximum_xp × min(mark, 125) / 100`.
- This `{ projectId → maximum_xp }` table is costly to rebuild, so it is **cached
  on disk** per cursus in `data/cursus-<id>-xp.json`
  ([lib/cursus-xp-disk-cache.ts](lib/cursus-xp-disk-cache.ts)) and rebuilt
  automatically when first needed (the `data/` folder is not versioned).

> The `xp` / `experience_points` fields of `projects_users` are often empty, so
> the cursus XP table is the main source; the raw fields are only a fallback.

---

## Production deployment

**Caddy** reverse proxy to `localhost:4266`, Node process managed by **PM2**.

```caddy
42rank.codeky.fr {
    reverse_proxy localhost:4266 {
        header_up X-Real-IP {remote_host}
    }
    log {
        output file /var/log/caddy/rank.codeky.fr.log
        format json
    }
    tls {
        issuer acme
    }
}
```

```bash
npm run build
pm2 start npm --name 42rank -- start
pm2 save
```

Remember to set the right `REDIRECT_URI` in the production `.env` **and** to add
it to the 42 OAuth application.

> ⚠️ The API cache lives in memory: it is **lost when PM2 restarts**. The XP disk
> cache (`data/`) survives redeployments.

### 42 secret

The 42 client secret expires every month. In production, the **42-secrets**
application, on the same server, renews it. 42rank requests it through
[lib/client-secrets.mjs](lib/client-secrets.mjs), with `SECRETS_42_URL` and
`SECRETS_42_KEY` in `.env` (written by 42-secrets' `npm run add` command).

- If 42 rejects the secret, 42-secrets renews it and the request is retried.
- If 42-secrets does not answer, the last secret received
  (`data/42-client-secrets.json`) is used.
- Locally, without these two variables, `SECRET` is used.

---

## Ideas for later

### UX
- **Rival bookmarks**: pin logins, multi-rival dashboard.
- **Multi compare**: you vs 3-5 people side by side, not just 1v1.
- **Public mode**: `/ranking` available without signing in, through a shared app
  token (`client_credentials`).
- **Refresh button**: force a new fetch by passing `{ force: true }` to `ftFetch`.

### Data
- **Cursus picker for the chart**: it is currently fixed to `42cursus` (id 21);
  allow C Piscine, Discovery Piscine, etc.
- **Skills radar**: `/v2/users/:id` returns skills by category.
- **Coalitions**: ranking by coalition, top 3 per team.
- **Live locations**: who is at a seat now (`/v2/locations`).
- **Hall of fame**: all-time campus top, without the pool_year filter.

### Technical
- **Redis cache**: shared between instances and kept across deployments.
- **Mobile PWA**: manifest + service worker, offline mode.
- **Rate limit guard**: read `X-Hourly-RateLimit-Remaining` and slow down before
  reaching 1200/h.
- **OAuth `state`**: add the anti-CSRF parameter before public use.
- **Admin route `/debug/cache`**: expose `cacheStats()` (hit rate, size).

### Gamification
- **Notifications**: email/push when someone overtakes you or a rival validates a
  new project.
- **Achievements**: badges (level 5, campus top 10, 50 projects, first 125).
- **1v1 challenges**: challenge another student on a project.
- **Weekly digest**: email summary of your progress against your pinned rivals.

---

## Dev notes

- `ClickableAvatar` uses `createPortal` into `document.body` so the lightbox
  escapes the parent cards' `transform`.
- The ranking `Suspense` has a `key={campus}-{pool}-{page}` so the skeleton shows
  again when filters change.
- Ranking TTL is 5 min: after you validate a project, your level moves and the
  ranking reflects it at most 5 min later.
- The `data/` folder is git-ignored: `stats.json` and the XP cache per cursus are
  generated at runtime, never versioned.
