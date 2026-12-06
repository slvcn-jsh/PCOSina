import type { BackendUserProfile, DayPlan, GeneratePlanRequest, GeneratePlanResponse, RecipeDetail } from "../types";
import { getDemoFirebaseHeaders, getFirebaseAppCheckHeader, getFirebaseIdTokenHeader } from "./firebase";
import { stableHash, stableStringify } from "../storage/db";
import { localDemoApiUrl } from "./demoConnection";

const SCHEMA_VERSION = "1.5.0";
const DEFAULT_API_PORT = "8000";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly detail?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiBaseUrl(): string {
  const configured = import.meta.env.VITE_PCOSINA_API_BASE_URL?.trim() || inferLocalApiBaseUrl();
  return configured.replace(/\/+$/, "");
}

export async function healthCheck(): Promise<boolean> {
  try {
    await requestJson("GET", "/health");
    return true;
  } catch {
    return false;
  }
}

export async function fetchRecipeCatalog(limit = 2000): Promise<RecipeDetail[]> {
  return requestJson<RecipeDetail[]>("GET", `/recipes/catalog?limit=${encodeURIComponent(String(limit))}`);
}

export async function fetchRecipe(recipeId: string): Promise<RecipeDetail> {
  return requestJson<RecipeDetail>("GET", `/recipe/${encodeURIComponent(recipeId)}`);
}

export async function generatePlan(request: GeneratePlanRequest): Promise<GeneratePlanResponse> {
  const idempotency = `web-${stableHash(stableStringify(request))}`;
  return requestJson<GeneratePlanResponse>("POST", "/generate-plan", request, {
    "Idempotency-Key": idempotency
  });
}

export async function generateDemoPlan(request: GeneratePlanRequest): Promise<GeneratePlanResponse> {
  const localUrl = localDemoApiUrl();
  const headers = localUrl ? {} : await getDemoFirebaseHeaders();
  return requestJson<GeneratePlanResponse>("POST", "/generate-plan", request, {
    "Idempotency-Key": `web-demo-${stableHash(stableStringify(request))}`
  }, headers, 60_000, localUrl ?? apiBaseUrl());
}

export async function fetchDemoRecipeCatalog(limit = 2000): Promise<RecipeDetail[]> {
  const localUrl = localDemoApiUrl();
  const headers = localUrl ? {} : await getDemoFirebaseHeaders();
  return requestJson<RecipeDetail[]>("GET", `/recipes/catalog?limit=${encodeURIComponent(String(limit))}`, undefined, {}, headers, 20_000, localUrl ?? apiBaseUrl());
}

export async function fetchDemoRecipe(recipeId: string): Promise<RecipeDetail> {
  const localUrl = localDemoApiUrl();
  const headers = localUrl ? {} : await getDemoFirebaseHeaders();
  return requestJson<RecipeDetail>("GET", `/recipe/${encodeURIComponent(recipeId)}`, undefined, {}, headers, 20_000, localUrl ?? apiBaseUrl());
}

export async function demoPlannerHealthy(): Promise<boolean> {
  try {
    const response = await requestJson<{ status: string }>("GET", "/health", undefined, {}, {}, 4000, localDemoApiUrl() ?? apiBaseUrl());
    return response.status === "alive";
  } catch { return false; }
}

async function demoPost<T>(path: string, body: unknown): Promise<T> {
  const localUrl = localDemoApiUrl();
  const headers = localUrl ? {} : await getDemoFirebaseHeaders();
  return requestJson<T>("POST", path, body, {}, headers, 60_000, localUrl ?? apiBaseUrl());
}

export function fetchDemoSwapOptions(profile: BackendUserProfile, mealLabel: string, currentRecipeId: string, activeRecipeIds: string[]) {
  return demoPost<Array<{ id: string; title: string }>>("/recipes/swap-options", { profile, mealLabel, currentRecipeId, activeRecipeIds, limit: 12 });
}

export function swapDemoMeal(profile: BackendUserProfile, currentDays: DayPlan[], dayIndex: number, mealIndex: number, replacementRecipeId: string, startDate: string) {
  return demoPost<GeneratePlanResponse>("/recipes/swap-plan", { profile, currentDays, dayIndex, mealIndex, replacementRecipeId, startDate });
}

async function requestJson<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
  authenticationHeaders?: Record<string, string>,
  timeoutMs?: number,
  baseUrl = apiBaseUrl()
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-PCOSINA-Schema-Version": SCHEMA_VERSION,
    ...extraHeaders,
    ...(authenticationHeaders ?? {
      ...(await getFirebaseIdTokenHeader()),
      ...(await getFirebaseAppCheckHeader())
    })
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const controller = timeoutMs ? new AbortController() : undefined;
  const timeout = timeoutMs ? setTimeout(() => controller?.abort(), timeoutMs) : undefined;
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      ...(controller ? { signal: controller.signal } : {})
    });
    text = await response.text();
  } catch (error) {
    if (controller?.signal.aborted) {
      throw new Error("Live planning took too long. Your sample week is still available; try again later.");
    }
    throw error;
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
  const payload = text ? parseJson(text) : null;
  if (!response.ok) {
    const detail = payload && typeof payload === "object" && "detail" in payload ? (payload as { detail: unknown }).detail : payload;
    const message = typeof detail === "string" ? detail : `Request failed with HTTP ${response.status}`;
    throw new ApiError(message, response.status, detail);
  }
  return payload as T;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function inferLocalApiBaseUrl(): string {
  if (typeof window === "undefined") return `http://localhost:${DEFAULT_API_PORT}`;
  const { protocol, hostname } = window.location;
  if (!hostname || hostname === "localhost" || hostname === "127.0.0.1") {
    return `http://localhost:${DEFAULT_API_PORT}`;
  }
  return `${protocol}//${hostname}:${DEFAULT_API_PORT}`;
}
