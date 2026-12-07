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

// The board and usage endpoints are built in later backend tasks; kept loose until then.
export interface BoothBoardResponse {
  [key: string]: unknown;
}
export interface BoothUsageResponse {
  [key: string]: unknown;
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
