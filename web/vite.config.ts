import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const framingPolicy = "frame-ancestors 'self' https://joshuasalvacion.dev https://www.joshuasalvacion.dev";
const securityHeaders = {
  "Content-Security-Policy": framingPolicy,
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "X-Content-Type-Options": "nosniff"
};

export default defineConfig({
  plugins: [react()],
  server: { headers: { ...securityHeaders, "Content-Security-Policy": `${framingPolicy} http://localhost:* http://127.0.0.1:*` } },
  preview: { headers: securityHeaders },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    globals: true
  }
});
