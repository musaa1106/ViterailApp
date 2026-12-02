# ViterailApp

Website and Development project

Running and cycling routes for the Special Region of Yogyakarta: safe, scenic routes with elevation, surface and safety info, kept fresh by local runners and cyclists.

## Structure

| Folder | What's in it |
|---|---|
| [`backend/`](backend/) | REST API: Node.js, TypeScript, Express, Prisma, PostgreSQL (Supabase). See [backend/README.md](backend/README.md) for setup and the screen-to-endpoint map. |
| [`frontend/`](frontend/) | Web app built from the Figma screens (not started yet). See [frontend/README.md](frontend/README.md). |

## Quick start

```bash
cd backend
npm install
cp .env.example .env   # fill in Supabase URLs + JWT_SECRET
npx prisma db push
npm run db:secure
npm run db:seed
npm run dev            # http://localhost:4000
```
