import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Dev server proxies /api to the Express backend on :4000 so the frontend
// can be developed with plain relative fetch("/api/...") calls in both dev
// and a production build (where the backend or a reverse proxy serves the
// same origin).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:4571",
        changeOrigin: true,
      },
    },
  },
});
