import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// In development, /api and /uploads are proxied to the backend (default http://localhost:4000).
// Set VITE_BACKEND_URL in the shell or in .env to point somewhere else.
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };
  const backend = env.VITE_BACKEND_URL ?? "http://localhost:4000";
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        "/api": { target: backend, changeOrigin: true },
        "/uploads": { target: backend, changeOrigin: true },
      },
    },
  };
});
