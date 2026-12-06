import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    const appBase = new URL(import.meta.env.BASE_URL, window.location.href);
    navigator.serviceWorker.register(new URL("service-worker.js", appBase).href, { scope: appBase.pathname }).catch(() => {
      // Offline asset caching is opportunistic; the app still runs without SW registration.
    });
  });
} else if ("serviceWorker" in navigator) {
  const appBase = new URL(import.meta.env.BASE_URL, window.location.href);
  const ownWorker = new URL("service-worker.js", appBase).href;
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.filter((registration) =>
      registration.scope === appBase.href && [registration.active, registration.waiting, registration.installing]
        .some((worker) => worker?.scriptURL === ownWorker)
    ).forEach((registration) => { void registration.unregister().catch(() => {}); });
  }).catch(() => { /* Storage may be unavailable in an embedded browser. */ });
  if ("caches" in window) {
    caches.keys().then((keys) => {
      const ownPrefix = `pcosina-web-shell:${encodeURIComponent(appBase.pathname)}:`;
      keys.filter((key) => key.startsWith(ownPrefix)
        || (appBase.pathname === "/" && ["pcosina-web-shell-v1", "pcosina-web-shell-v2"].includes(key)))
        .forEach((key) => { void caches.delete(key).catch(() => {}); });
    }).catch(() => { /* Offline caching is optional. */ });
  }
}
