import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react-swc";
import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 5173,
    // Projects and trials: start the local database service with `npm run dev` in api/.
    proxy: { "/api/v1": { target: "http://127.0.0.1:8090", headers: { origin: "http://127.0.0.1:5173" } } },
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@convex-dev/auth/react": path.resolve(import.meta.dirname, "./src/lib/mock-auth.tsx"),
      "@convex-dev/auth": path.resolve(import.meta.dirname, "./src/lib/mock-auth.tsx"),
      "convex/react": path.resolve(import.meta.dirname, "./src/lib/mock-convex.tsx"),
      "@/convex": path.resolve(import.meta.dirname, "./convex"),
      "@": path.resolve(import.meta.dirname, "./src"),
    },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
  },
  build: {
    chunkSizeWarningLimit: 1000,
  },
});
