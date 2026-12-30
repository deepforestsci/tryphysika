import { defineConfig } from "vite";

const api = { target: "http://127.0.0.1:8000" };

export default defineConfig({
  // The site's security policy does not allow fonts from data: URLs.
  build: { assetsInlineLimit: 0 },
  server: {
    proxy: {
      "/run": api,
      "/samples": api,
      "/symbols": api,
      "/sitemap.xml": api,
    },
  },
});
