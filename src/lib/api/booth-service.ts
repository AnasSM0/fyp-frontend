import { apiGet, apiPost } from "./client";
import { AuthTokenResponse } from "./types";

export type BoothTargetRole = "frontend" | "backend" | "full_stack" | "ai_ml" | "database";

// Mirrors backend BoothGuestRequest (app/schemas/booth.py).
export interface BoothGuestRequest {
  visit_id: string;
  role: "candidate" | "recruiter";
  path: "quick" | "full";
  target_role?: BoothTargetRole;
  gpa?: number;
  gpa_scale?: number;
  first_name?: string;
}

// The board endpoint is built in a later backend task; kept loose until then.
export interface BoothBoardResponse {
  [key: string]: unknown;
}
// Mirrors backend BoothUsageResponse (app/schemas/booth.py).
export interface BoothUsageResponse {
  date: string;
  calls: number;
  failed_calls: number;
  prompt_tokens: number;
  completion_tokens: number;
  estimated_cost_usd: number;
  cap: number;
  cap_reached: boolean;
}

export function createBoothGuest(request: BoothGuestRequest): Promise<AuthTokenResponse> {
  return apiPost<AuthTokenResponse>("/booth/guest", request, { auth: false });
}

export function getBoothBoard(): Promise<BoothBoardResponse> {
  return apiGet<BoothBoardResponse>("/booth/board", { auth: false });
}

export function getBoothUsage(): Promise<BoothUsageResponse> {
  return apiGet<BoothUsageResponse>("/booth/usage", { auth: false });
}
