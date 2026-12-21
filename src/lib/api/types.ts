/** Roles that use the marketplace (sign up, demo login, booth). */
export type MarketplaceRole = "candidate" | "recruiter";
/** Admins are seeded by an operator; they never sign up. */
export type BackendUserRole = MarketplaceRole | "admin";

export interface BackendUser {
  id: string;
  email: string;
  role: BackendUserRole;
  is_active: boolean;
}

export interface AuthSession {
  accessToken: string;
  user: BackendUser;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: string;
  user: BackendUser;
}

export interface SignupRequest {
  email: string;
  password: string;
  role: MarketplaceRole;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface DemoLoginRequest {
  role: MarketplaceRole;
}

export type CandidateAvailabilityStatus = "open" | "interviewing" | "paused" | string;

export interface CandidateProfile {
  id: string;
  user_id: string;
  full_name: string | null;
  university: string | null;
  degree: string | null;
  graduation_year: number | null;
  gpa: number | null;
  gpa_scale: number | null;
  target_role: string | null;
  experience_level: string | null;
  tech_stack: string[];
  skills: string[];
  verified_skills?: VerifiedSkill[];
  portfolio_url: string | null;
  linkedin_url: string | null;
  resume_url: string | null;
  profile_visibility: boolean;
  anonymous_until_bid?: boolean;
  availability_status: CandidateAvailabilityStatus;
  profile_complete: boolean;
}

export interface CandidateProfileUpdate {
  full_name?: string | null;
  university?: string | null;
  degree?: string | null;
  graduation_year?: number | null;
  gpa?: number | null;
  gpa_scale?: number | null;
  target_role?: string | null;
  experience_level?: string | null;
  tech_stack?: string[];
  skills?: string[];
  portfolio_url?: string | null;
  linkedin_url?: string | null;
  resume_url?: string | null;
  profile_visibility?: boolean;
  anonymous_until_bid?: boolean;
  availability_status?: CandidateAvailabilityStatus;
  profile_complete?: boolean;
}

export type AssessmentStatus =
  | "created"
  | "in_progress"
  | "completed"
  | "submitted"
  | "report_queued"
  | "report_generating"
  | "report_ready"
  | "report_failed"
  | "abandoned";

// A session whose answers are all in: completed, or already handed to report generation.
export function isFinishedSessionStatus(status: string | null | undefined): boolean {
  return (
    status === "completed" ||
    status === "submitted" ||
    status === "report_queued" ||
    status === "report_generating" ||
    status === "report_ready" ||
    status === "report_failed"
  );
}

export type AssessmentReportStatus =
  | "submitted"
  | "report_queued"
  | "report_generating"
  | "report_ready"
  | "report_failed";

export interface AssessmentQuestion {
  id: string;
  question_bank_id: string;
  order_index: number;
  question_text: string;
  question_type: string;
  category: string;
  difficulty: string;
  time_limit_seconds: number;
  expected_concepts: string[];
  scoring_rubric: Record<string, unknown>;
  execution_supported?: boolean;
  /** "Graded by the AI against the rubric" when the question is not runnable. */
  execution_reason?: string | null;
  /** "function" | "class" | "sql" on runnable questions; null when graded by the AI. */
  execution_kind?: string | null;
  /** The languages the candidate may pick, in order (sql questions: ["sql"]). */
  languages?: CodeLanguage[];
  starter_by_language?: Partial<Record<CodeLanguage, string>>;
  /** The visible examples Run Code runs; hidden tests never reach the browser. */
  examples?: CodeExample[];
  /** Compatibility: the first language and its starter code. */
  language?: string | null;
  function_name?: string | null;
  starter_code?: string | null;
  objective_question?: boolean;
  objective_options?: Array<{ id: string; text: string }>;
  /** "follow_up" questions are inserted by the adaptive interviewer after an answer. */
  kind?: "planned" | "follow_up";
  parent_question_id?: string | null;
}

export type CodeLanguage = "python" | "javascript" | "typescript" | "java" | "cpp" | "sql";

export interface CodeExample {
  name?: string;
  args?: unknown[];
  expected?: unknown;
  [key: string]: unknown;
}

/** What a submit stores in answer.metadata.hidden_tests: counts and per-test pass/fail only. */
export interface HiddenTestsSummary {
  status: "passed" | "failed" | "compile_error" | "not_run";
  passed: number;
  total: number;
  language: string;
  runtime_ms: number;
  tests: Array<{ index: number; passed: boolean }>;
}

export interface AssessmentAnswer {
  id: string;
  assessment_question_id: string;
  question_bank_id: string;
  order_index: number;
  answer_text: string | null;
  code_text: string | null;
  duration_seconds: number;
  metadata: Record<string, unknown>;
  selected_option_id?: string | null;
}

export interface AssessmentProgress {
  answered: number;
  total: number;
  current_order_index: number;
  is_complete: boolean;
}

export interface AssessmentSession {
  id: string;
  candidate_id: string;
  status: AssessmentStatus;
  target_role: string | null;
  experience_level: string | null;
  selected_difficulty: string;
  current_order_index: number;
  total_questions: number;
  session_plan_metadata: Record<string, unknown>;
}

export interface AssessmentSessionDetail {
  session: AssessmentSession;
  questions: AssessmentQuestion[];
  answers: AssessmentAnswer[];
  current_question: AssessmentQuestion | null;
  progress: AssessmentProgress;
}

export interface CurrentQuestionResponse {
  session_id: string;
  current_question: AssessmentQuestion | null;
  progress: AssessmentProgress;
}

export interface AssessmentSubmitResponse {
  session_id: string;
  status: AssessmentReportStatus;
  message: string;
}

export interface AssessmentReportStatusResponse {
  session_id: string;
  status: AssessmentReportStatus;
  report_id: string | null;
  progress_message: string;
  retryable: boolean;
  error: string | null;
}

export interface StartAssessmentRequest {
  force_new?: boolean;
  /** "short" is accepted only for booth guests (3 questions). */
  length?: "standard" | "short";
}

export interface SubmitAssessmentAnswerRequest {
  assessment_question_id: string;
  answer_text?: string | null;
  code_text?: string | null;
  selected_option_id?: string | null;
  /** The language of code_text; required on runnable coding questions. */
  language?: CodeLanguage | null;
  duration_seconds: number;
  metadata?: Record<string, unknown>;
}

export interface SubmitAssessmentAnswerResponse {
  answer: AssessmentAnswer;
  next_question: AssessmentQuestion | null;
  session: AssessmentSession;
  progress: AssessmentProgress;
}

export interface RunCodeRequest {
  language: CodeLanguage;
  code: string;
}

export interface CodeTestResult {
  name: string;
  passed: boolean;
  expected_output?: string | null;
  actual_output?: string | null;
  error?: string | null;
}

export interface RunCodeResponse {
  status: "passed" | "failed" | "error" | "timeout" | "compile_error" | "busy" | "offline" | "rejected";
  passed_count: number;
  failed_count: number;
  total_count: number;
  runtime_ms: number;
  memory_mb?: number | null;
  test_results: CodeTestResult[];
  stdout: string;
  stderr: string;
  message: string;
}

export interface ProviderMetadata {
  requested_provider?: string | null;
  actual_provider?: string;
  provider: string;
  model: string;
  fallback_used: boolean;
  fallback_chain?: string[];
  warnings: string[];
  generated_at?: string;
  skipped_providers?: string[];
  provider_health?: Record<string, string>;
  cooldown_until?: Record<string, string>;
  latency_ms?: Record<string, number>;
  failure_reason?: Record<string, string>;
  failure_scope?: Record<string, string>;
  status_code?: Record<string, number>;
  retry_after_seconds?: Record<string, number>;
  sanitized_error_body?: Record<string, string>;
  fast_mode_used?: boolean;
  real_provider_attempts?: number;
  model_attempts?: Array<Record<string, unknown>>;
  fallback_skipped?: boolean;
  fallback_skipped_reason?: string | null;
}

export interface EvaluationReportJson {
  provider_metadata?: ProviderMetadata;
  rubric_retrieval_summary?: Record<string, unknown>;
  rubric_document_ids_used?: string[];
  ai_test_score?: number;
  technical_score?: number;
  communication_score?: number;
  problem_solving_score?: number;
  system_design_score?: number;
  code_quality_score?: number;
  project_quality_score?: number;
  project_quality?: Record<string, unknown>;
  project_score_source?: string;
  academic_score?: number;
  academic_score_source?: string;
  score_version?: string;
  verified_skills?: VerifiedSkill[];
  integrity_evidence?: IntegrityEvidence[];
  integrity_score?: number;
  integrity_penalty?: number;
  integrity_summary?: Record<string, unknown>;
  verified_score?: number;
  strengths?: unknown;
  weaknesses?: unknown;
  recommended_improvements?: unknown;
  role_fit?: unknown;
  recruiter_summary?: string;
  transcript_evidence?: unknown;
  question_wise_scores?: unknown;
  embedding_rebuild_warning?: string;
  [key: string]: unknown;
}

export interface EvaluationReportDetail {
  id: string;
  session_id: string;
  candidate_id: string;
  ai_test_score: number;
  technical_score: number;
  communication_score: number;
  problem_solving_score: number;
  system_design_score: number;
  code_quality_score: number;
  project_quality_score: number;
  academic_score: number;
  integrity_score: number;
  verified_score: number;
  recruiter_summary: string;
  published: boolean;
  report_json: EvaluationReportJson;
}

export interface PublishReportResponse {
  report: EvaluationReportDetail;
}

export type CoachPromptType =
  | "explain_weakest_question"
  | "practice_questions"
  | "code_quality_help"
  | "study_plan"
  | "rewrite_weak_answer"
  | "custom";

export interface EvaluationCoachRequest {
  prompt_type: CoachPromptType;
  message?: string | null;
}

export interface EvaluationCoachResponse {
  answer: string;
  provider_metadata: ProviderMetadata;
  cached: boolean;
}

export interface OnboardingConversationMessage {
  role: "assistant" | "user";
  content: string;
}

export interface OnboardingProfileDraft {
  full_name?: string | null;
  university?: string | null;
  degree?: string | null;
  graduation_year?: number | null;
  gpa?: number | null;
  target_role?: string | null;
  experience_level?: string | null;
  tech_stack?: string[];
  skills?: string[];
  portfolio_url?: string | null;
  linkedin_url?: string | null;
  resume_url?: string | null;
  availability_status?: CandidateAvailabilityStatus | null;
  project_summary?: string | null;
  career_goal?: string | null;
}

export type OnboardingExtractedFields = OnboardingProfileDraft;

export interface OnboardingChatRequest {
  current_profile?: OnboardingProfileDraft;
  user_message: string;
  conversation_history?: OnboardingConversationMessage[];
  current_step?: string | null;
}

export interface OnboardingChatResponse {
  assistant_message: string;
  extracted_fields: OnboardingExtractedFields;
  suggested_skills: string[];
  inferred_target_role: string | null;
  inferred_experience_level: string | null;
  missing_fields: string[];
  profile_completion_delta: number;
  next_question: string;
  confidence: number;
  provider_metadata: ProviderMetadata;
  retrieved_context_metadata?: Record<string, unknown>;
}

export interface ExtractedResumeProject {
  title: string | null;
  description: string | null;
  technologies: string[];
  github_url: string | null;
  live_url: string | null;
}

export interface ExtractedResumeWorkExperience {
  company: string | null;
  role: string | null;
  duration: string | null;
  description: string | null;
}

export interface ExtractedResumeProfile {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  university: string | null;
  degree: string | null;
  graduation_year: number | null;
  gpa: number | null;
  target_role: string | null;
  experience_level: "student" | "fresh" | "junior" | "intermediate" | "advanced" | null;
  skills: string[];
  tech_stack: string[];
  projects: ExtractedResumeProject[];
  work_experience: ExtractedResumeWorkExperience[];
  github_url: string | null;
  linkedin_url: string | null;
  portfolio_url: string | null;
}

export type ResumeParseConfidence = Record<
  | "full_name"
  | "email"
  | "phone"
  | "university"
  | "degree"
  | "graduation_year"
  | "gpa"
  | "target_role"
  | "experience_level"
  | "skills"
  | "tech_stack"
  | "projects"
  | "work_experience"
  | "github_url"
  | "linkedin_url"
  | "portfolio_url",
  number
>;

export interface ResumeParseResponse {
  status: "parsed";
  extracted_profile: ExtractedResumeProfile;
  confidence: ResumeParseConfidence;
  warnings: string[];
  raw_text_preview: string;
  provider_metadata?: ProviderMetadata;
}

export interface CandidateEmbeddingRead {
  id: string;
  candidate_id: string;
  report_id: string | null;
  source_type: string;
  embedding_model: string;
  embedding_provider: string;
  embedding_dimensions: number;
  fallback_used: boolean;
  metadata_json: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface EmbeddingProviderMetadata {
  provider: string;
  model: string;
  dimensions: number;
  fallback_used: boolean;
  warnings: string[];
}

export interface CandidateEmbeddingStatus {
  profile_exists: boolean;
  profile_visible: boolean;
  latest_published_report_id: string | null;
  has_embedding: boolean;
  embedding: CandidateEmbeddingRead | null;
}

export interface CandidateEmbeddingRebuildResponse {
  embedding: CandidateEmbeddingRead;
  provider_metadata: EmbeddingProviderMetadata;
}

export type InviteStatus = "pending" | "accepted" | "declined" | "withdrawn";
export type InviteResponseStatus = "accepted" | "declined";

export interface CandidateMarketplaceSummary {
  id: string;
  full_name: string | null;
  university: string | null;
  target_role: string | null;
  skills: string[];
  tech_stack: string[];
  availability_status: string;
  profile_visibility: boolean;
  verified_score: number | null;
  recruiter_summary: string | null;
}

export interface CompanyMarketplaceSummary {
  id: string | null;
  company_name: string | null;
  recruiter_name: string | null;
  industry?: string | null;
  website?: string | null;
}

export interface CandidateInvite {
  id: string;
  candidate_id: string;
  recruiter_id: string;
  company_id: string | null;
  role_title: string;
  message: string;
  salary_range: string | null;
  opportunity_type: string;
  interview_window: string | null;
  note: string | null;
  status: InviteStatus;
  response_message: string | null;
  created_at: string;
  updated_at: string;
  responded_at: string | null;
  company: CompanyMarketplaceSummary;
}

export interface CandidateInviteListResponse {
  items: CandidateInvite[];
}

export interface InviteRespondRequest {
  status: InviteResponseStatus;
  response_message?: string | null;
}

export interface RecruiterActivityItem {
  id: string;
  event_type: string;
  title: string;
  description: string;
  entity_type: string;
  entity_id: string;
  created_at: string;
}

export interface RecruiterDashboardSummary {
  verified_pool_count: number;
  shortlisted_count: number;
  pending_requests_count: number;
  accepted_requests_count: number;
  recent_activity: RecruiterActivityItem[];
}

export interface RecruiterCandidateSearchItem {
  candidate_id: string;
  profile_id: string;
  full_name: string | null;
  target_role: string | null;
  university: string | null;
  degree: string | null;
  location: string | null;
  skills: string[];
  tech_stack: string[];
  verified_score: number | null;
  semantic_match_percent: number;
  match_explanation: string;
  assessment_status: string;
  profile_status: string;
  is_shortlisted: boolean;
  has_active_invite: boolean;
  invite_status: InviteStatus | null;
  latest_report_id: string | null;
  /** Booth only: the guest recruiter's own visit candidate, pinned first. */
  is_you?: boolean;
  /** Booth only, e.g. "Below 60: shown for the booth tour". */
  booth_note?: string | null;
  /** True when the offline stub, not a real AI provider, graded this report. */
  graded_offline?: boolean;
  /** True for the labelled sample candidates seeded for the marketplace. */
  is_sample?: boolean;
}

export interface RecruiterCandidateSearchResponse {
  items: RecruiterCandidateSearchItem[];
  total: number;
  page: number;
  page_size: number;
  matching_mode: "vector" | "keyword_fallback";
}

export interface RecruiterReportPreview {
  report_id: string;
  assessment_session_id: string;
  overall_score: number;
  role_fit: string | null;
  summary: string;
  strengths: string[];
  growth_areas: string[];
  question_feedback_preview: Array<Record<string, unknown>>;
  verified_skills?: VerifiedSkill[];
  integrity_evidence?: IntegrityEvidence[];
  /** Browser and camera event counts by type (server-only types removed). Absent on older reports. */
  integrity_flags?: Record<string, number>;
  /** Which provider graded the report and, for the stub, why. Never raw warnings. Absent on older reports. */
  provider_metadata?: {
    actual_provider: string;
    fallback_used: boolean;
    offline_reason: "budget" | "requested" | "no_connection" | null;
  } | null;
}

export interface RecruiterCandidateProfile {
  identity_hidden?: boolean;
  candidate_id: string;
  profile_id: string;
  full_name: string | null;
  target_role: string | null;
  university: string | null;
  degree: string | null;
  location: string | null;
  skills: string[];
  tech_stack: string[];
  projects: Array<Record<string, unknown>>;
  work_experience: Array<Record<string, unknown>>;
  verified_score: number | null;
  profile_evidence_score: number;
  academic_score: number;
  consistency_score: number;
  integrity_penalty: number;
  latest_report: RecruiterReportPreview | null;
  is_shortlisted: boolean;
  has_active_invite: boolean;
  invite_status: InviteStatus | null;
  graded_offline?: boolean;
  /** True for the labelled sample candidates seeded for the marketplace. */
  is_sample?: boolean;
}

export interface RecruiterInviteCreate {
  candidate_id: string;
  message?: string | null;
  proposed_role?: string | null;
  interview_mode?: "online" | "onsite" | null;
  salary_min?: number | null;
  salary_max?: number | null;
  currency?: string;
  perks?: string[];
  interview_window?: string | null;
}

export interface BidTerms {
  salary_min: number | null;
  salary_max: number | null;
  currency: string | null;
  perks: string[];
  interview_window: string | null;
  response_message: string | null;
  responded_at: string | null;
  interview_confirmed_at: string | null;
}

export interface RecruiterInviteCandidateSummary {
  candidate_id: string;
  full_name: string | null;
  target_role: string | null;
  university: string | null;
  verified_score: number | null;
}

export interface RecruiterInviteItem {
  id: string;
  candidate_id: string;
  role_title: string;
  message: string;
  interview_mode: string | null;
  status: InviteStatus;
  created_at: string;
  updated_at: string;
  candidate: RecruiterInviteCandidateSummary;
  salary_min?: number | null;
  salary_max?: number | null;
  currency?: string | null;
  perks?: string[];
  interview_window?: string | null;
  response_message?: string | null;
  responded_at?: string | null;
  interview_confirmed_at?: string | null;
}

export interface RecruiterInviteListResponse {
  items: RecruiterInviteItem[];
}

export interface CandidateRequestItem {
  id: string;
  recruiter_id: string;
  company: {
    company_name: string | null;
    recruiter_name: string | null;
    industry?: string | null;
  };
  role_title: string;
  message: string;
  interview_mode: string | null;
  status: InviteStatus;
  created_at: string;
  updated_at: string;
  salary_min?: number | null;
  salary_max?: number | null;
  currency?: string | null;
  salary_range?: string | null;
  perks?: string[];
  interview_window?: string | null;
  response_message?: string | null;
  responded_at?: string | null;
  interview_confirmed_at?: string | null;
  company_reputation?: CompanyReputation | null;
  can_review?: boolean;
  my_review?: { id: string; rating: number; comment: string | null; created_at: string } | null;
}

export interface CompanyReputation {
  bids_last_90_days: number;
  accepted_bids: number;
  response_rate: number | null;
  median_response_hours: number | null;
  average_rating: number | null;
  review_count: number;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface CandidateRequestListResponse {
  items: CandidateRequestItem[];
}

export interface ActivityEvent {
  id: string;
  event_type: string;
  title: string;
  description: string;
  entity_type: string;
  entity_id: string;
  metadata_json: Record<string, unknown>;
  actor_user_id: string | null;
  created_at: string;
}

export interface ActivityFeedResponse {
  items: ActivityEvent[];
}

export type IntegrityEventType =
  | "TAB_HIDDEN"
  | "WINDOW_BLUR"
  | "WINDOW_FOCUS_LOST"
  | "PASTE_ATTEMPT"
  | "COPY_ATTEMPT"
  | "RIGHT_CLICK"
  | "FULLSCREEN_EXIT"
  | "CAMERA_DENIED"
  | "NO_FACE_DETECTED"
  | "MULTIPLE_FACES_DETECTED"
  | "FACE_AWAY"
  | "EXCESSIVE_MOVEMENT"
  | "LONG_INACTIVITY"
  | "FAST_RESPONSE_ANOMALY";

export type IntegritySeverity = "low" | "medium" | "high";

export interface IntegrityEventCreate {
  session_id: string;
  event_type: IntegrityEventType;
  severity?: IntegritySeverity | null;
  details_json?: Record<string, unknown>;
  duration_ms?: number;
  occurred_at?: string | null;
}

export interface IntegrityEventRead {
  id: string;
  session_id: string;
  candidate_id: string;
  event_type: IntegrityEventType | string;
  severity: IntegritySeverity | string;
  details_json: Record<string, unknown>;
  duration_ms: number;
  occurred_at: string;
}

export interface IntegrityEventBatchCreate {
  events: IntegrityEventCreate[];
}

export interface IntegrityBatchResponse {
  events: IntegrityEventRead[];
  ignored_duplicates: number;
}

export interface IntegritySummary {
  integrity_score: number;
  risk_level: string;
  summary: string;
  events_by_type: Record<string, number>;
  events_by_severity: Record<string, number>;
  strongest_flags: Array<Record<string, unknown>>;
  recommendation: string;
  total_events: number;
  total_duration_ms: number;
  penalty_breakdown: Record<string, number>;
}

export interface BackendHealth {
  status: string;
  database: string;
  code_runner?: "ready" | "offline";
}

export interface BackendHealthResult {
  available: boolean;
  health?: BackendHealth;
  error?: unknown;
}

export interface ApiRequestOptions extends Omit<RequestInit, "body" | "headers"> {
  auth?: boolean;
  body?: unknown;
  headers?: HeadersInit;
  timeoutMs?: number;
}

export interface ApiFallbackContext {
  error: unknown;
  operation: string;
}

/** Skill demonstrated in the assessment, with the questions that evidence it. */
export interface VerifiedSkill {
  skill: string;
  level: "advanced" | "proficient" | "developing";
  score: number;
  evidence_question_ids: string[];
  source: "assessment";
}

/** Server-side integrity signal, for human review. */
export interface IntegrityEvidence {
  type: "FAST_RESPONSE_ANOMALY" | "PASTE_HEAVY" | "CODE_SIMILARITY" | "AI_TEXT_PATTERN";
  severity: "low" | "medium" | "high";
  explanation: string;
  question_id?: string;
  [key: string]: unknown;
}

export interface LeaderboardEntry {
  rank: number;
  candidate_id: string;
  full_name: string | null;
  target_role: string | null;
  domain: string;
  domain_label: string;
  verified_score: number;
  ai_test_score: number;
  integrity_score: number;
  top_skills: string[];
  summary: string | null;
  is_shortlisted: boolean;
  invite_status: "pending" | "accepted" | "declined" | "withdrawn" | null;
  graded_offline?: boolean;
  /** True for the labelled sample candidates seeded for the marketplace. */
  is_sample?: boolean;
}

export interface LeaderboardResponse {
  domain: string;
  domain_label: string;
  domains: Record<string, string>;
  total: number;
  page: number;
  page_size: number;
  items: LeaderboardEntry[];
}

export interface CandidateRank {
  published: boolean;
  global_rank: number | null;
  global_total: number | null;
  domain: string | null;
  domain_label: string | null;
  domain_rank: number | null;
  domain_total: number | null;
  percentile: number | null;
  verified_score: number | null;
}

export interface SavedSearch {
  id: string;
  name: string;
  query: string;
  filters: Record<string, unknown>;
  alerts_enabled: boolean;
  created_at: string;
}

export interface RecommendationItem {
  reason: string;
  candidate: RecruiterCandidateSearchItem;
}

export interface RecommendationResponse {
  personalized: boolean;
  signals: string[];
  items: RecommendationItem[];
}

export interface CommunicationAnalysis {
  analyzed: boolean;
  reason?: string;
  words?: number;
  confidence_score?: number;
  clarity_score?: number;
  structure_score?: number;
  hedging_quotes?: string[];
  decisive_quotes?: string[];
}

export interface TranscriptItem {
  order: number;
  question_id: string;
  kind: "planned" | "follow_up";
  parent_question_id: string | null;
  question_text: string;
  question_type: string;
  category: string;
  answer_text: string | null;
  code_text: string | null;
  duration_seconds: number | null;
  verified_run_result: { status: string; passed_count: number; total_count: number; runtime_ms: number } | null;
  score: number | null;
  /** A runnable coding question: hidden-test counts (never their contents) and the 70/30 split. */
  code_tests?: { status: string; passed: number | null; total: number | null; ai_only: boolean; note?: string } | null;
  tests_passed?: number | null;
  tests_total?: number | null;
  ai_part?: number | null;
  combined?: number | null;
  feedback: string | null;
  evidence_found: string[];
  missing_concepts: string[];
  ai_communication_score: number | null;
  communication_analysis: CommunicationAnalysis;
}

export interface CandidateTranscript {
  candidate_id: string;
  display_name: string | null;
  report_id: string;
  verified_score: number;
  communication_summary: {
    ai_communication_score: number | null;
    confidence_score: number | null;
    confidence_label: string | null;
    clarity_score: number | null;
    structure_score: number | null;
    answers_analysed: number;
    method: string;
  };
  items: TranscriptItem[];
}

export interface RecruiterAnalytics {
  bids_sent: number;
  bids_by_status: Record<"pending" | "accepted" | "declined" | "withdrawn", number>;
  acceptance_rate: number | null;
  interviews_confirmed: number;
  searches_last_30_days: number;
  saved_searches: number;
  shortlisted: number;
  avg_verified_score_shortlisted: number | null;
  top_search_terms: string[];
  reputation: CompanyReputation;
}

export interface CompanyProfileData {
  company_name: string | null;
  recruiter_name: string | null;
  website: string | null;
  industry: string | null;
  company_size: string | null;
  role_title: string | null;
  preferred_roles: string[];
  preferred_skills: string[];
  min_verified_score: number | null;
}
