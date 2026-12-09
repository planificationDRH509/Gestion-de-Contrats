var _a;
import { defineConfig } from "vite";
import { posix } from "node:path";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { localSqliteApiPlugin } from "./server/localSqliteApi";
var basePath = (_a = process.env.VITE_BASE_PATH) !== null && _a !== void 0 ? _a : "/";
export default defineConfig({
    base: basePath,
    plugins: [
        localSqliteApiPlugin(),
        react(),
        {
            name: "previous-pages-entrypoints",
            apply: "build",
            enforce: "post",
            generateBundle: function (_options, bundle) {
                var _a;
                // HTML cached before startup recovery was added still requests these exact files.
                var previousScripts = ["assets/index-IxqADTfZ.js", "assets/index-DKLBfQbl.js"];
                for (var _i = 0, previousScripts_1 = previousScripts; _i < previousScripts_1.length; _i++) {
                    var fileName = previousScripts_1[_i];
                    if (!bundle[fileName])
                        this.emitFile({
                            type: "asset",
                            fileName: fileName,
                            source: "import { recoverStartup } from '../recover-startup.js';\nrecoverStartup(import.meta.url);\n"
                        });
                }
                var entry = Object.values(bundle).find(function (file) { var _a; return file.type === "chunk" && file.isEntry && ((_a = file.facadeModuleId) === null || _a === void 0 ? void 0 : _a.endsWith("/index.html")); });
                if ((entry === null || entry === void 0 ? void 0 : entry.type) !== "chunk" || !((_a = entry.viteMetadata) === null || _a === void 0 ? void 0 : _a.importedCss.size)) {
                    this.error("Les styles de l’entrée HTML sont introuvables.");
                }
                var previousStyles = ["assets/index-DPzTJSBZ.css", "assets/index-CxsTiebI.css"];
                var _loop_1 = function (fileName) {
                    if (!bundle[fileName])
                        this_1.emitFile({
                            type: "asset",
                            fileName: fileName,
                            source: Array.from(entry.viteMetadata.importedCss, function (css) {
                                return "@import ".concat(JSON.stringify(posix.relative(posix.dirname(fileName), css)), ";\n");
                            }).join("")
                        });
                };
                var this_1 = this;
                for (var _b = 0, previousStyles_1 = previousStyles; _b < previousStyles_1.length; _b++) {
                    var fileName = previousStyles_1[_b];
                    _loop_1(fileName);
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
                        src: "".concat(basePath, "icons/icon-192.png"),
                        sizes: "192x192",
                        type: "image/png"
                    },
                    {
                        src: "".concat(basePath, "icons/icon-512.png"),
                        sizes: "512x512",
                        type: "image/png"
                    }
                ]
            },
            workbox: {
                navigateFallback: "".concat(basePath, "index.html"),
                globPatterns: ["**/*.{js,css,html,ico,png,svg,woff,woff2}"],
                maximumFileSizeToCacheInBytes: 6 * 1024 * 1024, // 6MB to accommodate large fonts
                runtimeCaching: [
                    {
                        urlPattern: function (_a) {
                            var request = _a.request;
                            return request.destination === "document";
                        },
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
                        urlPattern: function (_a) {
                            var request = _a.request;
                            return ["style", "script", "worker"].includes(request.destination);
                        },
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
                        urlPattern: function (_a) {
                            var request = _a.request;
                            return request.destination === "font";
                        },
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
                        urlPattern: function (_a) {
                            var request = _a.request;
                            return request.destination === "image";
                        },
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
