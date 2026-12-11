// An obsolete entry URL can outlive its deployment in an HTTP or service-worker cache.
let recovering = false;

export async function recoverStartup(missingEntry) {
  if (recovering) return;
  recovering = true;
  try {
    if (document.readyState === "loading") {
      await new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
    }
    if (document.getElementById("root")?.hasChildNodes()) return;
    const missing = new URL(missingEntry);
    const assets = new URL("./", missing);
    const index = new URL("../index.html", missing);
    // A subresource request with a unique query bypasses Workbox's cached index
    // and its navigation fallback while retaining the current page's address.
    index.searchParams.set("__planification_build", String(Date.now()));
    const response = await fetch(index, { cache: "no-store", redirect: "error" });
    if (!response.ok) throw new Error();
    const html = new DOMParser().parseFromString(await response.text(), "text/html");
    const entry = html.querySelector('script[type="module"][src]');
    if (!entry) throw new Error();
    const current = new URL(entry.getAttribute("src"), index);
    if (assets.origin !== location.origin || !current.href.startsWith(assets.href) || current.href === missing.href) throw new Error();

    const oldStyles = [...document.querySelectorAll('link[rel="stylesheet"]')].filter(link => link.href.startsWith(assets.href));
    const currentStyles = new Set();
    const pendingStyles = [];
    for (const link of html.querySelectorAll('link[rel="stylesheet"][href]')) {
      const stylesheet = new URL(link.getAttribute("href"), index);
      if (!stylesheet.href.startsWith(assets.href)) continue;
      currentStyles.add(stylesheet.href);
      if (!oldStyles.some(item => item.href === stylesheet.href)) {
        const fresh = document.createElement("link");
        fresh.rel = "stylesheet";
        fresh.href = stylesheet.href;
        pendingStyles.push(new Promise((resolve, reject) => {
          fresh.onload = resolve;
          fresh.onerror = reject;
        }));
        document.head.appendChild(fresh);
      }
    }
    await Promise.all(pendingStyles);
    for (const link of oldStyles) if (!currentStyles.has(link.href)) link.remove();
    await import(current.href);
  } catch {
    const root = document.getElementById("root");
    if (root && !root.hasChildNodes()) {
      const retry = document.createElement("button");
      retry.textContent = "Réessayer";
      retry.onclick = () => location.reload();
      const printGuard = document.createElement("style");
      printGuard.media = "print";
      printGuard.textContent = "body { display: none !important; }";
      root.append(printGuard, retry);
      window.addEventListener("online", () => {
        if (root.contains(retry)) location.reload();
      }, { once: true });
    }
  } finally {
    recovering = false;
  }
}
