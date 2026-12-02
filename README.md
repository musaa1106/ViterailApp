# ViterailApp

Website and Development project

**Viterail** helps runners and cyclists find safe, scenic routes around Yogyakarta: sawah paths, Kaliurang trails and city bike lanes, with elevation, surface and safety info kept fresh by the local community.

## Features

- **Explore routes:** map and list views, filtered by activity, distance, elevation, surface and traffic
- **Route details:** elevation profile, surface breakdown, points of interest, reviews, photos and best time to go
- **Live condition reports:** hazard warnings (flooding, slippery gravel, lights out) confirmed by other riders
- **Navigation:** turn-by-turn directions, off-route alerts and a summary after each session
- **Community:** forums, group rides and meetups, direct and group messages
- **Contribute:** add a route from a GPX file or by drawing it on the map; moderators review every submission
- **Moderation:** review queue, reports, safety map and community health dashboard

## Tech stack

| Part | Tools |
|---|---|
| Backend | Node.js, TypeScript, Express, Prisma |
| Database | PostgreSQL on Supabase |
| Frontend | Not started yet |

## Project structure

```
ViterailApp/
├── backend/    REST API and database (see backend/README.md)
└── frontend/   web app (coming soon)
```

## Getting started

You'll need Node.js 20 or newer and a Supabase project.

```bash
cd backend
npm install
cp .env.example .env    # add your Supabase URLs and a JWT_SECRET
npx prisma db push      # create the tables
npm run db:secure       # turn on Row Level Security
npm run db:seed         # load demo data
npm run dev             # starts at http://localhost:4000
```

On Windows PowerShell, use `npm.cmd` and `npx.cmd` if `npm` is blocked.

### Demo accounts

All use the password `viterail123`.

| Role | Email |
|---|---|
| Member | `rani@example.com` |
| Moderator | `musa@example.com` |
| Admin | `admin@example.com` |

## Documentation

- [Backend setup and API reference](backend/README.md): every endpoint, mapped to the screen that uses it
- [Frontend plan](frontend/README.md)
