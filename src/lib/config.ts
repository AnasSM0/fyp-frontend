function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value.toLowerCase() === "true";
}

function parseNumber(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeBaseUrl(value: string | undefined): string {
  const baseUrl = value?.trim() || "http://localhost:8000";
  return baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
}

export const appConfig = {
  apiBaseUrl: normalizeBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL),
  // Off by default: a failing backend must show an error, not quietly swap in
  // demo data. Set NEXT_PUBLIC_DEMO_FALLBACK=true only for an offline rehearsal.
  demoFallbackEnabled: parseBoolean(process.env.NEXT_PUBLIC_DEMO_FALLBACK, false),
  // Demo control panel, AI provider switcher and X-AI-Provider header.
  devToolsEnabled: parseBoolean(
    process.env.NEXT_PUBLIC_ENABLE_DEV_TOOLS,
    process.env.NODE_ENV === "development"
  ),
  // Exhibition booth: start screen at /booth, guest sessions, Next visitor reset.
  boothMode: parseBoolean(process.env.NEXT_PUBLIC_BOOTH_MODE, false),
  apiHealthTimeoutMs: parseNumber(process.env.NEXT_PUBLIC_API_HEALTH_TIMEOUT_MS, 2500),
  apiRequestTimeoutMs: parseNumber(process.env.NEXT_PUBLIC_API_REQUEST_TIMEOUT_MS, 30000),
  aiRequestTimeoutMs: parseNumber(process.env.NEXT_PUBLIC_AI_REQUEST_TIMEOUT_MS, 90000),
};

// Mirrors backend PUBLISH_MIN_VERIFIED_SCORE (app/services/evaluation_service.py).
export const PUBLISH_MIN_VERIFIED_SCORE = 60;
