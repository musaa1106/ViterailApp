# Viterail — Frontend

The mobile-first web app for Viterail, built from the **Mobile** page of the Figma prototype. It talks to the API in [`../backend`](../backend).

Built with React 19, Vite, React Router and Leaflet (maps), with plain CSS using the design's tokens.

## Run it

1. Start the backend (see [backend/README.md](../backend/README.md)). By default it runs on `http://localhost:4000`.
2. In this folder:

   ```bash
   npm install
   npm run dev
   ```

3. Open http://localhost:5173. It's designed for phone widths, so use your browser's device toolbar or open it on your phone.

The dev server forwards `/api` and `/uploads` to the backend. If the backend runs somewhere else, set `VITE_BACKEND_URL` (see `.env.example`).

## Scripts

- `npm run dev`: dev server with hot reload
- `npm run build`: production build into `dist/`
- `npm run preview`: serve the production build locally
- `npm run typecheck`: TypeScript check

## Deploying

Build with `VITE_API_URL` set to the backend's public URL (for example `https://viterail-api.onrender.com`), then host `dist/` on any static host. Configure the host to send unknown paths to `index.html` so links like `/routes/...` work. Also add the frontend's URL to the backend's `CORS_ORIGIN`.

Maps use OpenStreetMap tiles, which are only meant for light use. For a public launch, set `VITE_TILE_URL` to a tile provider you have an account with.

## Screens

| Figma (Mobile) | Route |
| --- | --- |
| 01 Landing / 01b–c Home | `/` |
| 12 Login / 12b Register | `/login`, `/register` |
| 02–03 Explore (map / list) | `/explore`, `/explore?view=list` |
| 04 Route detail | `/routes/:slug` |
| 05 Turn-by-turn preview | `/routes/:slug/directions` |
| 06 Live tracking | `/session` |
| 07 Post-activity summary | `/sessions/:id` |
| 08 Community forums | `/community`, `/community/:channel`, `/threads/:id` |
| 09a–b Messages | `/messages`, `/messages/:id` |
| 10a, 10c, 10d Contribute | `/contribute`, `/contribute/:jobId/confirm`, `/contribute/:jobId/details` |
| 11 Profile | `/profile` |
| 13–14 Moderation | `/mod/queue`, `/mod` |

Live tracking uses the phone's GPS. In development there's also a "Simulate ride" button that moves along the route, so you can test it at a desk.
