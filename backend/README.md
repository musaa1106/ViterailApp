# Viterail API

Backend for **Viterail**, a running and cycling route app for Yogyakarta (DIY), built from the Figma prototype *Viterail Final Final Real*.

**Stack:** Node.js 24 · TypeScript · Express · Prisma · PostgreSQL (Supabase) · Zod · JWT · Vitest

## Quick start

```bash
cd backend
npm install
cp .env.example .env          # then fill in the Supabase URLs + JWT_SECRET
npx prisma db push            # create the tables in Supabase
npm run db:secure             # turn on Row Level Security (re-run after any db push that adds tables)
npm run db:seed               # demo data that matches the Figma screens (wipes app tables first!)
npm run dev                   # http://localhost:4000
npm test                      # 25 integration tests — needs TEST_DATABASE_URL (a separate DB)
```

**Demo accounts** (password `viterail123`). These back the "Prototype shortcuts" buttons on the login screen:

| Role      | Email               |
|-----------|---------------------|
| Member    | `rani@example.com`  |
| Moderator | `musa@example.com`  |
| Admin     | `admin@example.com` |

### Environment

| Var | Purpose |
|---|---|
| `DATABASE_URL` | Supabase **transaction pooler** URL (port 6543, `?pgbouncer=true`) used by the running app |
| `DIRECT_URL` | Supabase **session pooler** URL (port 5432) used by `prisma db push` / migrations |
| `TEST_DATABASE_URL` | A separate, throwaway Postgres for `npm test`. The suite erases it and refuses to run against `DATABASE_URL`. Easiest: `docker run -d --name viterail-test -e POSTGRES_PASSWORD=postgres -p 5433:5432 postgres:16`, then `postgresql://postgres:postgres@localhost:5433/postgres` |
| `JWT_SECRET` | Signing secret for auth tokens (required) |
| `CORS_ORIGIN` | Comma-separated allowed origins, or `*` |
| `EXTERNAL_APIS=off` | Disables Open-Meteo weather and elevation lookups (always off in tests) |

## Screen → endpoint map

All endpoints are under `/api`. Send auth as `Authorization: Bearer <token>`.

| Figma screen | Endpoints |
|---|---|
| **01 Landing** | `GET /landing` (stats, popular routes, recent activity, meetups) |
| **01b/01c Home (signed in / moderator)** | `GET /home` returns everything on the page in one call: weather and best time, recently viewed, new near you, trending threads, weekly activity, next group ride, conversations, saved-route alerts, contributions, recommendations. Moderators also get a `moderation` duty banner |
| **02/03 Explore map/list** | `GET /routes?activity=&surface=&traffic=&lighting=&elevation=FLAT,ROLLING&minKm=&maxKm=&regency=&q=&sort=popular\|rating\|distance\|newest\|nearest&lat=&lng=&includePath=true` |
| **04 Route detail** | `GET /routes/:idOrSlug` (elevation profile, surface breakdown, POIs, conditions, reviews, photos, discussion, best time, lighting warning) · `POST/DELETE /routes/:id/save` · `GET/POST /routes/:id/reviews` · `POST /routes/:id/photos` (multipart `photos[]`, optional `reviewId` or `poiId`) · `POST /routes/:id/pois` · `GET/POST /routes/:id/comments` · `GET /events/routes/:id` (public Server-Sent Events: new discussion messages) · `POST /routes/:id/conditions` · `POST /conditions/:id/confirm` · `POST /conditions/:id/resolve` |
| **05 Turn-by-turn preview** | `GET /routes/:id/directions` |
| **06 Live tracking + Session paused** | `POST /sessions` · `POST /sessions/:id/points` returns progress, remaining km, next/then turn and the off-route alert · `POST /sessions/:id/pause`, `/resume`, `/discard` · `GET /sessions/active` |
| **07 Post-activity summary** | `POST /sessions/:id/finish` returns the performance summary, splits, consistency and hardest section · `GET /sessions`, `GET /sessions/:id` |
| **08 Forums** | `GET /channels` · `GET/POST /channels/:slug/threads` · `GET /threads/:id` · `POST /threads/:id/posts` · `GET /threads/trending` · `GET /meetups` · `POST /meetups` · `POST/DELETE /meetups/:id/rsvp` (RSVP joins the group chat) |
| **09 Messages** | `GET /conversations?type=DIRECT\|GROUP` · `POST /conversations` (DM, or group: added members get a notification) · `GET/POST /conversations/:id/messages` · `POST /conversations/:id/read` · `GET /users/search?q=` · `GET /events` (Server-Sent Events: new messages, notifications, hazards. Browsers can pass `?access_token=`) |
| **10a–10d Contribute** | `POST /contributions/imports` (multipart `method=GPX` + `file`, or JSON `{method:"DRAWN", path}`) · `GET /contributions/imports/:id` (the draft on "Confirm route") · `PUT /contributions/imports/:id/path` ("Adjust path") · `POST /contributions/imports/:id/submit` (details, then pending review) · `PUT /contributions/:routeId` (resubmit after a rejection) |
| **11 Profile** | `GET/PATCH /me` · `POST /me/avatar` · `PATCH /me/preferences` (alerts and notifications) · `GET /me/saved` · `GET /me/history` · `GET /me/contributions` · `GET /me/activity/week` · `GET /me/notifications` · `POST /me/notifications/read` · `GET /users/:handle` |
| **12/12b Login/Register** | `POST /auth/register` · `POST /auth/login` · `GET /auth/me` · `POST /auth/forgot-password` · `POST /auth/reset-password` |
| **13 Route review queue** | `GET /mod/queue?kind=ROUTE\|REPORT\|CONDITION\|PHOTO` · `GET /mod/routes/:id` · `POST /mod/routes/:id/approve` · `POST /mod/routes/:id/reject {reason}` · `POST /mod/photos/:id/approve\|reject` |
| **14 Moderator dashboard** | `GET /mod/dashboard` · `POST /mod/reports/:id/resolve {action: DISMISS\|REMOVE_CONTENT\|WARN_USER}` · `POST /mod/conditions/:id/verify` · `PATCH /mod/conditions/:id` · `POST /mod/users/:id/warn` · `POST /mod/escalations` · `GET /mod/log` · `POST /mod/shifts` |
| Admin | `GET /admin/escalations` · `POST /admin/escalations/:id/decide {approve}` (suspends the user) · `PATCH /admin/users/:id {role, status}` |
| Anyone signed in | `POST /reports {targetType, targetId, reason}` flags any content for moderators |
| Utility | `GET /weather?regency=Sleman` · `GET /health` |

Errors always look like `{ "error": { "code", "message", "details?" } }`. Validation errors (400) include field-level `details`.

## How the key features work

- **Off-route alerts.** Each GPS point is projected onto the route polyline. When the rider stays more than the user's threshold away (default 50 m) for at least the threshold time (default 30 s), the alert turns active. It clears as soon as they rejoin. Points can be sent in batches; each one is evaluated.
- **Hazard banners.** Urgent reports go live immediately. Other reports go live once 4 riders confirm them (logged as a system action) or a moderator verifies them. Riders who saved the route get notified. Reports expire automatically; a sweep runs every 10 minutes.
- **Adding routes.** Contributors upload a GPX file (exported from Strava, Garmin Connect or Komoot) or draw the route on the map. Distance and elevation gain are calculated automatically.
- **Performance summary.** When a session finishes, the summary is built from the ride's own data: per-km splits, pace consistency, the steepest 3 km and any active route conditions.
- **Supabase security.** Supabase exposes `public` tables through its auto-generated Data API with the public anon key. `npm run db:secure` enables RLS on every table with no policies, which blocks that API entirely. The backend connects as the table owner, so it's unaffected. Re-run it whenever `prisma db push` creates new tables.
- **Privacy.** GPX timestamps are discarded. `hideEndpoints` (on by default) removes the first and last 200 m from the public path.
- **Moderation queue.** Reports, unverified high-severity hazards, pending routes and photos are merged into one queue, ranked by priority (URGENT → LOW) and then age.

## Project layout

```
prisma/schema.prisma   data model (users, routes, conditions, sessions, forums, chat, moderation)
prisma/seed.ts         demo data from the Figma screens
src/app.ts             Express app and router mounting
src/routes/            one router per feature area
src/services/          route import, performance summary, weather/sun, notifications, SSE events
src/lib/               geometry, GPX parsing, sunrise/sunset, validation and pagination helpers
tests/api.test.ts      end-to-end API tests
```

## Production notes

- The in-memory sorts in `GET /routes` are fine for a few hundred routes; past that, move them into SQL (Supabase supports PostGIS for "nearest").
- Uploads are stored on local disk under `uploads/`. Swap in S3 or GCS in `src/lib/upload.ts`.
- `POST /auth/forgot-password` only logs or returns the token outside production. Wire it to an email provider (see the TODO).
- The SSE event bus is in-process. Use Redis pub/sub if you run more than one instance.
- The seeded route paths are synthetic, interpolated between real Yogyakarta waypoints. Their geometry is approximate and doesn't exactly match each route's listed distance.
