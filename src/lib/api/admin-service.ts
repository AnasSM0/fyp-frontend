import { apiGet, apiPatch } from "./client";
import { ApiError } from "./errors";
import { BackendUserRole } from "./types";

export interface AdminOverview {
  users: Record<string, number>;
  active_users: number;
  disabled_users: number;
  assessments: Record<string, number>;
  reports_total: number;
  reports_published: number;
  average_verified_score: number | null;
  searches_total: number;
  invites: Record<string, number>;
  ai_calls_total: number;
  ai_calls_failed: number;
}

export interface AdminUserRow {
  id: string;
  email: string;
  role: BackendUserRole;
  is_active: boolean;
  is_booth_guest: boolean;
  display_name: string | null;
  created_at: string;
}

export interface AdminAssessmentRow {
  id: string;
  candidate_name: string | null;
  candidate_email: string | null;
  target_role: string | null;
  status: string;
  total_questions: number;
  started_at: string | null;
  finished_at: string | null;
  verified_score: number | null;
  published: boolean;
}

export interface AdminRankingRow {
  rank: number;
  report_id: string;
  candidate_name: string | null;
  candidate_email: string | null;
  target_role: string | null;
  ai_test_score: number;
  academic_score: number;
  integrity_score: number;
  verified_score: number;
  published: boolean;
  created_at: string;
}

export interface AdminSearchRow {
  id: string;
  recruiter_email: string | null;
  query: string;
  filters: Record<string, unknown>;
  result_count: number;
  fallback_mode_used: boolean;
  model: string;
  created_at: string;
}

export interface AdminActivityRow {
  id: string;
  event_type: string;
  title: string;
  description: string;
  user_email: string | null;
  actor_email: string | null;
  entity_type: string;
  entity_id: string;
  created_at: string;
}

interface Items<T> {
  items: T[];
}

const BASE = "/api/v1/admin";

export function getAdminOverview(): Promise<AdminOverview> {
  return apiGet<AdminOverview>(`${BASE}/overview`);
}

export function listAdminUsers(params: { role?: BackendUserRole | ""; q?: string } = {}) {
  const query = new URLSearchParams();
  if (params.role) query.set("role", params.role);
  if (params.q?.trim()) query.set("q", params.q.trim());
  query.set("limit", "200");
  return apiGet<Items<AdminUserRow> & { total: number }>(`${BASE}/users?${query.toString()}`);
}

export function setAdminUserStatus(userId: string, isActive: boolean, reason?: string) {
  return apiPatch<AdminUserRow>(`${BASE}/users/${encodeURIComponent(userId)}/status`, {
    is_active: isActive,
    reason: reason?.trim() || null,
  });
}

export function listAdminAssessments() {
  return apiGet<Items<AdminAssessmentRow>>(`${BASE}/assessments`);
}

export function listAdminRankings() {
  return apiGet<Items<AdminRankingRow>>(`${BASE}/rankings`);
}

export function listAdminSearches() {
  return apiGet<Items<AdminSearchRow>>(`${BASE}/searches`);
}

export function listAdminActivity(adminOnly = false) {
  return apiGet<Items<AdminActivityRow>>(`${BASE}/activity?admin_only=${adminOnly ? "true" : "false"}`);
}

export function adminErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in again as an administrator.";
    if (error.status === 403) return "Administrator access is required.";
    if (error.status === 409) return error.message || "That change is not allowed.";
    if (error.status === 404) return "Record not found.";
    if (error.status && error.status >= 500) return "Admin service is temporarily unavailable.";
    return error.message || "Admin request failed.";
  }
  return "Admin request failed.";
}

export function formatDateTime(value: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "-"
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
