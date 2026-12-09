import { defineConfig } from "vite";
import { posix } from "node:path";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { localSqliteApiPlugin } from "./server/localSqliteApi";

const basePath = process.env.VITE_BASE_PATH ?? "/";

export default defineConfig({
  base: basePath,
  plugins: [
    localSqliteApiPlugin(),
    react(),
    {
      name: "previous-pages-entrypoints",
      apply: "build",
      enforce: "post",
      generateBundle(_options, bundle) {
        // HTML cached before startup recovery was added still requests these exact files.
        const previousScripts = ["assets/index-IxqADTfZ.js", "assets/index-DKLBfQbl.js"];
        for (const fileName of previousScripts) {
          if (!bundle[fileName]) this.emitFile({
            type: "asset",
            fileName,
            source: "import { recoverStartup } from '../recover-startup.js';\nrecoverStartup(import.meta.url);\n"
          });
        }
        const entry = Object.values(bundle).find(file => file.type === "chunk" && file.isEntry && file.facadeModuleId?.endsWith("/index.html"));
        if (entry?.type !== "chunk" || !entry.viteMetadata?.importedCss.size) {
          this.error("Les styles de l’entrée HTML sont introuvables.");
        }
        const previousStyles = ["assets/index-DPzTJSBZ.css", "assets/index-CxsTiebI.css"];
        for (const fileName of previousStyles) {
          if (!bundle[fileName]) this.emitFile({
            type: "asset",
            fileName,
            source: Array.from(entry.viteMetadata.importedCss, css =>
              `@import ${JSON.stringify(posix.relative(posix.dirname(fileName), css))};\n`
            ).join("")
          });
        }
      }
    },
    VitePWA({
      // Let a new version take over when the app is opened again, without
      // interrupting someone who is currently working.
      registerType: "prompt",
      includeAssets: ["icons/icon-192.png", "icons/icon-512.png"],
      manifest: {
        name: "PLANIFICATION",
        short_name: "PLANIFICATION",
        description: "Rédaction, gestion et impression de contrats",
        theme_color: "#f7f5f2",
        background_color: "#f7f5f2",
        display: "standalone",
        scope: basePath,
        start_url: basePath,
        icons: [
          {
            src: `${basePath}icons/icon-192.png`,
            sizes: "192x192",
            type: "image/png"
          },
          {
            src: `${basePath}icons/icon-512.png`,
            sizes: "512x512",
            type: "image/png"
          }
        ]
      },
      workbox: {
        navigateFallback: `${basePath}index.html`,
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff,woff2}"],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024, // 6MB to accommodate large fonts
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.destination === "document",
            handler: "NetworkFirst",
            options: {
              cacheName: "pages",
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days
              }
            }
          },
          {
            urlPattern: ({ request }) =>
              ["style", "script", "worker"].includes(request.destination),
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "assets",
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days
              }
            }
          },
          {
            urlPattern: ({ request }) => request.destination === "font",
            handler: "CacheFirst",
            options: {
              cacheName: "fonts",
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 365 // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          },
          {
            urlPattern: ({ request }) => request.destination === "image",
            handler: "CacheFirst",
            options: {
              cacheName: "images",
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days
              }
            }
          }
        ]
      }
    })
  ],
  server: {
    port: 5173
  }
});
