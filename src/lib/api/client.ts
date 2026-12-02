import { appConfig } from "@/lib/config";
import { clearApiSession, getApiToken } from "./auth";
import { apiErrorFromResponse, apiErrorFromUnknown } from "./errors";
import { clearBackendUnavailable, markBackendUnavailable } from "./fallback";
import { ApiRequestOptions, BackendHealth, BackendHealthResult } from "./types";

const ALLOWED_DEV_AI_PROVIDERS = new Set(["deepseek", "openrouter", "gemini", "nvidia", "stub"]);
const DEV_AI_PROVIDER_KEY = "dev_ai_provider";
const DEV_AI_PROVIDER_EXPLICIT_KEY = "dev_ai_provider_explicit";

function joinUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${appConfig.apiBaseUrl}${normalizedPath}`;
}

function isJsonBody(body: unknown): boolean {
  if (body === null || body === undefined) return false;
  if (typeof FormData !== "undefined" && body instanceof FormData) return false;
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) return false;
  if (typeof Blob !== "undefined" && body instanceof Blob) return false;
  if (typeof ArrayBuffer !== "undefined" && body instanceof ArrayBuffer) return false;
  return typeof body === "object" || Array.isArray(body);
}

function buildHeaders(headers: HeadersInit | undefined, hasJsonBody: boolean, auth: boolean): Headers {
  const nextHeaders = new Headers(headers);
  if (hasJsonBody && !nextHeaders.has("Content-Type")) {
    nextHeaders.set("Content-Type", "application/json");
  }
  if (auth) {
    const token = getApiToken();
    if (token) nextHeaders.set("Authorization", `Bearer ${token}`);
  }
  
  if (typeof window !== "undefined" && appConfig.devToolsEnabled) {
    const devProvider = (window.localStorage.getItem(DEV_AI_PROVIDER_KEY) || "").trim().toLowerCase();
    const explicitlySelected = window.localStorage.getItem(DEV_AI_PROVIDER_EXPLICIT_KEY) === "true";
    let headerSent = false;
    if (devProvider && explicitlySelected) {
      if (ALLOWED_DEV_AI_PROVIDERS.has(devProvider)) {
        nextHeaders.set("X-AI-Provider", devProvider);
        headerSent = true;
      } else {
        window.localStorage.removeItem(DEV_AI_PROVIDER_KEY);
        window.localStorage.removeItem(DEV_AI_PROVIDER_EXPLICIT_KEY);
      }
    } else if (devProvider && !explicitlySelected) {
      window.localStorage.removeItem(DEV_AI_PROVIDER_KEY);
    }
    if (process.env.NODE_ENV === "development") {
      console.debug(
        `[AI_PROVIDER_HEADER] selectedProvider=${headerSent ? devProvider : "backend-default"} headerSent=${headerSent}`
      );
    }
  }
  
  return nextHeaders;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { auth = true, body, headers, timeoutMs, ...requestInit } = options;
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(
    () => controller.abort(),
    timeoutMs ?? appConfig.apiRequestTimeoutMs
  );
  const hasJsonBody = isJsonBody(body);

  try {
    const response = await fetch(joinUrl(path), {
      ...requestInit,
      body: hasJsonBody ? JSON.stringify(body) : (body as BodyInit | null | undefined),
      headers: buildHeaders(headers, hasJsonBody, auth),
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.status === 401 && auth && getApiToken()) {
        // Expired or invalid token: drop the session and send the user to log in.
        clearApiSession();
        if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          window.location.assign(`/login?expired=1&next=${next}`);
        }
      }
      throw await apiErrorFromResponse(response);
    }

    clearBackendUnavailable();

    if (response.status === 204) {
      return undefined as T;
    }

    const contentType = response.headers.get("Content-Type") ?? "";
    if (contentType.includes("application/json")) {
      return (await response.json()) as T;
    }
    return (await response.text()) as T;
  } catch (error) {
    const normalizedError = apiErrorFromUnknown(error);
    if (normalizedError.isNetworkError) markBackendUnavailable();
    throw normalizedError;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

export function apiGet<T>(path: string, options: Omit<ApiRequestOptions, "method" | "body"> = {}) {
  return apiRequest<T>(path, { ...options, method: "GET" });
}

export function apiPost<T>(path: string, body?: unknown, options: Omit<ApiRequestOptions, "method" | "body"> = {}) {
  return apiRequest<T>(path, { ...options, method: "POST", body });
}

export function apiPut<T>(path: string, body?: unknown, options: Omit<ApiRequestOptions, "method" | "body"> = {}) {
  return apiRequest<T>(path, { ...options, method: "PUT", body });
}

export function apiPatch<T>(path: string, body?: unknown, options: Omit<ApiRequestOptions, "method" | "body"> = {}) {
  return apiRequest<T>(path, { ...options, method: "PATCH", body });
}

export function apiDelete<T>(path: string, options: Omit<ApiRequestOptions, "method" | "body"> = {}) {
  return apiRequest<T>(path, { ...options, method: "DELETE" });
}

export async function checkBackendHealth(): Promise<BackendHealthResult> {
  try {
    const health = await apiGet<BackendHealth>("/health", {
      auth: false,
      timeoutMs: appConfig.apiHealthTimeoutMs,
    });
    clearBackendUnavailable();
    return { available: true, health };
  } catch (error) {
    markBackendUnavailable();
    return { available: false, error };
  }
}
