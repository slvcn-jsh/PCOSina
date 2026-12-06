import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(resolve(process.cwd(), "public/service-worker.js"), "utf8");

function worker(scope = "https://preview.example/demos/pcosina/") {
  const handlers: Record<string, (event: any) => void> = {};
  const cached = new Map<unknown, unknown>();
  const cache = {
    addAll: vi.fn(async (_assets: string[]) => undefined),
    put: vi.fn(async () => undefined),
    match: vi.fn(async (request: unknown) => cached.get(request))
  };
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => ["portfolio-shell-v1", "other-app", "pcosina-web-shell:%2Fdemos%2Fpcosina%2F:v2", "pcosina-web-shell:%2Fanother-app%2F:v2"]),
    delete: vi.fn(async () => true)
  };
  const fetch = vi.fn(async (_request: unknown): Promise<any> => ({
    ok: true, type: "basic", headers: { get: () => null }, clone: () => ({ copy: true })
  }));
  const clients = { claim: vi.fn(async () => undefined), get: vi.fn(async (_id: string): Promise<any> => ({ url: scope })) };
  const offlineError = { type: "error" };
  runInNewContext(source, {
    URL, caches, fetch, Response: { error: () => offlineError },
    self: { registration: { scope }, location: { origin: new URL(scope).origin },
      skipWaiting: vi.fn(), clients,
      addEventListener: (name: string, handler: (event: any) => void) => { handlers[name] = handler; } }
  });
  async function event(name: string) {
    let work: Promise<unknown> | undefined;
    handlers[name]({ waitUntil: (promise: Promise<unknown>) => { work = promise; } });
    await work;
  }
  function request(url: string, mode = "navigate", method = "GET", clientId = "") {
    let response: Promise<unknown> | undefined;
    const request = { url, method, mode };
    handlers.fetch({ request, clientId, respondWith: (promise: Promise<unknown>) => { response = promise; } });
    return { response, request };
  }
  return { handlers, cached, cache, caches, clients, fetch, event, request, offlineError };
}

describe("PCOSina offline worker isolation", () => {
  it("precaches assets within its own registration scope", async () => {
    const subject = worker();
    await subject.event("install");
    const assets = subject.cache.addAll.mock.calls[0][0];
    expect(assets.length).toBeGreaterThan(0);
    expect(assets.every((url) => url.startsWith("https://preview.example/demos/pcosina/"))).toBe(true);
  });

  it("deletes only obsolete PCOSina caches for the exact app scope", async () => {
    const subject = worker();
    await subject.event("activate");
    expect(subject.caches.delete.mock.calls).toEqual([["pcosina-web-shell:%2Fdemos%2Fpcosina%2F:v2"]]);
  });

  it.each([
    ["https://preview.example/portfolio/", "navigate", "GET"],
    ["https://preview.example/demos/another-app/", "navigate", "GET"],
    ["https://preview.example/demos/pcosina-other/", "navigate", "GET"],
    ["https://api.example/generate-plan", "cors", "POST"],
    ["https://preview.example/demos/pcosina/api/profile", "cors", "GET"],
    ["https://preview.example/demos/pcosina/generate-plan", "cors", "POST"]
  ])("leaves unrelated routes and API requests to the network: %s", (url, mode, method) => {
    const subject = worker();
    expect(subject.request(url, mode, method).response).toBeUndefined();
    expect(subject.caches.open).not.toHaveBeenCalled();
  });

  it("does not answer portfolio navigation even when hosted at the origin root", () => {
    const subject = worker("https://preview.example/");
    expect(subject.request("https://preview.example/projects/pcosina/").response).toBeUndefined();
  });

  it("never caches another page's assets through a controlled client", async () => {
    const subject = worker("https://preview.example/");
    subject.clients.get.mockResolvedValueOnce({ url: "https://preview.example/portfolio/" });
    await subject.request("https://preview.example/assets/portfolio.js", "cors", "GET", "portfolio-client").response;
    expect(subject.fetch).toHaveBeenCalledOnce();
    expect(subject.caches.open).not.toHaveBeenCalled();
  });

  it("uses only its own cached app document for offline app navigation", async () => {
    const subject = worker();
    subject.fetch.mockRejectedValueOnce(new Error("offline"));
    subject.cached.set("https://preview.example/demos/pcosina/", { html: "PCOSina" });
    const response = await subject.request("https://preview.example/demos/pcosina/?demo=1&embed=1").response;
    expect(response).toEqual({ html: "PCOSina" });
    expect(subject.caches.open).toHaveBeenCalledWith("pcosina-web-shell:%2Fdemos%2Fpcosina%2F:v3");
  });

  it("never returns the app HTML for a missing image or script", async () => {
    const subject = worker();
    subject.fetch.mockRejectedValueOnce(new Error("offline"));
    subject.cached.set("https://preview.example/demos/pcosina/", { html: "PCOSina" });
    expect(await subject.request("https://preview.example/demos/pcosina/assets/missing.js", "cors").response).toBe(subject.offlineError);
  });

  it("does not cache unsuccessful or explicitly private responses", async () => {
    const subject = worker();
    subject.fetch.mockResolvedValueOnce({ ok: false, type: "basic" });
    await subject.request("https://preview.example/demos/pcosina/?demo=1").response;
    subject.fetch.mockResolvedValueOnce({ ok: true, type: "basic", headers: { get: () => "no-store" } });
    await subject.request("https://preview.example/demos/pcosina/?demo=1").response;
    expect(subject.cache.put).not.toHaveBeenCalled();
  });

  it("keeps network navigation usable if an embedded browser refuses cache storage", async () => {
    const subject = worker();
    subject.caches.open.mockRejectedValueOnce(new Error("Storage blocked"));
    const response = await subject.request("https://preview.example/demos/pcosina/?demo=1&embed=1").response;
    expect(response).toMatchObject({ ok: true });
    expect(subject.fetch).toHaveBeenCalledOnce();
  });
});
