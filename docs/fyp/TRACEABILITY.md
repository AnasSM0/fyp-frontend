# Proposal Traceability Matrix

Maps every commitment in the March 2026 written proposal ("An AI-Driven Reverse Talent Marketplace") to the implementation, its tests and the evidence. Paths are relative to the repository root the repository. Backend tests are in `backend/tests`, browser tests in `e2e`.

Status values:

- **Implemented**: delivered as the proposal describes.
- **Changed (approved)**: delivered differently, and the change is on the approved scope list below.
- **Out of scope**: not delivered, and removal is on the approved scope list.
- **Implemented (differs, needs approval)**: delivered, but differs from the proposal in a way that is not on the approved list. Marked for supervisor decision.
- **Open**: not delivered and not approved as out of scope.

## Approved scope changes

| Proposal commitment | Approved change |
| --- | --- |
| Verified Score = 50% AI + 30% GitHub + 20% GPA; GitHub scraper | GitHub analysis is out of scope. Verified Score = 0.70 x AI assessment + 0.30 x GPA (normalised to 0-100 using the candidate's 4, 5 or 10 scale) - integrity penalty of 0, 3, 8 or 15. GPA is required. |
| LangChain and the Gemini API (or OpenAI) | DeepSeek is the LLM, orchestrated with LangChain (`langchain-deepseek`) for the adaptive interviewer. |
| Pinecone or pgvector | PostgreSQL with pgvector (HNSW, cosine). Embeddings from BAAI/bge-small-en-v1.5 (384-d BERT encoder) run locally with fastembed. |
| Anonymous profiles hide name, gender and photo | Anonymity covers the name and AI summaries (and the identifying links). Profiles have no gender or photo fields. |
| Messaging and password reset | Out of scope. Bids are the communication channel. |

## 1. Features of the project

### 1.1 AI-driven skill assessment engine

| Proposal item | Status | Where in code | Tests | Evidence and notes |
| --- | --- | --- | --- | --- |
| Dynamic chat-based interviewer using an LLM | Implemented | `backend/app/services/assessment_service.py`, `backend/app/api/routes/assessments.py`, `src/app/dashboard/student/interview/page.tsx`, `src/lib/api/assessment-service.ts` | `backend/tests/test_assessments.py`, `backend/tests/test_rag_assessment_integration.py` | Question-by-question interview with a chat-style UI; questions come from a 534-question bank (48 curated, 486 generated and flagged unreviewed, in `backend/data/question_bank`). The bank is selected, the LLM evaluates and follows up; questions are not free-form LLM generated. No streaming or WebSocket transport. |
| Adaptive questioning logic (follow-ups from the previous answer) | Changed (approved) | `backend/app/services/interviewer_chain.py`, `backend/app/services/assessment_service.py` (`insert_follow_up_question`), `backend/alembic/versions/0010_adaptive_follow_ups.py`, `backend/app/models/assessment.py` | `backend/tests/test_adaptive_interview.py` | LangChain `ChatDeepSeek` with structured output, heuristic fallback without a key, at most 3 follow-ups per session, 8 s timeout, never blocks. Live LangChain calls against DeepSeek were confirmed locally and on the hosted deployment (3 Dec 2026, TEST_REPORT.md); tests use a mocked chain (`test_langchain_decider_uses_structured_output`). |
| Anti-cheat and plagiarism detection (response patterns, time to answer, linguistic consistency, copy-paste) | Implemented | `backend/app/services/integrity_service.py`, `backend/app/services/integrity_analysis_service.py`, `backend/app/api/routes/integrity.py`, `backend/app/models/integrity.py`, `src/lib/use-integrity-events.ts`, `src/lib/api/integrity-service.ts`, `src/components/dashboard/assessment-evidence.tsx`, `src/lib/face-check/face-tracker.ts`, `src/lib/face-check/use-face-check.ts`, `src/components/interview/camera-consent.tsx`, `src/components/dashboard/integrity-flags.tsx` | `backend/tests/test_integrity.py`, `backend/tests/test_assessment_evidence.py`, `backend/tests/test_integrity_camera.py`, `e2e/unit/face-tracker.spec.ts`, `e2e/ui/integrity.spec.ts`, `e2e/ui/integrity-report.spec.ts` | Browser events with server-assigned severity; server checks for answer speed, paste share, cross-candidate similarity and AI-phrase or style shift. Signals are evidence for review, not proof. An on-device camera face check (MediaPipe, no face, more than one face, facing away; consent step; only events stored, no video or images) and blocked paste, drop and copy are built; camera off caps integrity at 80. See `docs/INTEGRITY.md`; known limits there include that the face check was tested only with a fake camera. |
| Automated skill tagging | Implemented | `backend/app/services/skill_tags_service.py`, `backend/alembic/versions/0011_verified_skills.py`, `backend/app/models/profile.py` (`verified_skills`) | `backend/tests/test_assessment_evidence.py` (`test_derive_verified_skills_links_evidence`, `test_report_persists_verified_skills_on_profile_and_search`) | Each tag carries level, average score and evidence question IDs; tags feed search text. |

### 1.2 Professional ranking and scoring algorithm

| Proposal item | Status | Where in code | Tests | Evidence and notes |
| --- | --- | --- | --- | --- |
| Weighted multi-factor Verified Score (AI 50%, GitHub 30%, GPA 20%) | Changed (approved) | `backend/app/services/scoring_service.py`, `backend/app/services/evaluation_service.py`, `backend/alembic/versions/0008_gpa_scale_and_score_version.py`, `backend/app/schemas/profile.py` | `backend/tests/test_verified_score_gpa.py` | 0.70 x AI + 0.30 x GPA - integrity penalty (0/3/8/15); GPA and scale required; `score_version` v2_70ai_30gpa stored on each report; GPA change re-scores reports. |
| GitHub contribution scraper | Out of scope | none (deliberately absent) | none | Approved removal. No GitHub API calls and no GitHub term in the score. |
| Domain-specific and global leaderboards | Implemented | `backend/app/services/leaderboard_service.py`, `backend/app/api/routes/leaderboard.py`, `src/app/dashboard/company/leaderboard/page.tsx`, `src/lib/api/recruiter-marketplace-service.ts` | `backend/tests/test_leaderboard.py` | Domains: Frontend, Backend, Full Stack, AI/ML, Database, General Software. Deterministic tie-breaks. Candidates see their own rank at `/api/v1/candidate/rank`. |
| Dynamic rank recalculation | Implemented | `backend/app/services/leaderboard_service.py`, `backend/app/services/evaluation_service.py` (`rescore_reports_for_profile`) | `backend/tests/test_leaderboard.py` (`test_rank_moves_when_scores_change_and_candidate_sees_it`), `backend/tests/test_verified_score_gpa.py` (`test_gpa_change_rescores_existing_reports`) | Ranks are computed on read from the latest published report, so a retake or GPA change moves the rank immediately. Not a streaming "real-time" push. |

### 1.3 Vector-based matching engine

| Proposal item | Status | Where in code | Tests | Evidence and notes |
| --- | --- | --- | --- | --- |
| Semantic talent search with natural-language queries | Implemented | `backend/app/services/candidate_search_service.py`, `backend/app/services/recruiter_marketplace_service.py`, `backend/app/api/routes/search.py`, `backend/app/api/routes/recruiter_marketplace.py`, `src/app/dashboard/company/search/page.tsx` | `backend/tests/test_semantic.py`, `backend/tests/test_semantic_matching_v2.py`, `backend/tests/test_recruiter_marketplace.py`, `e2e/marketplace.spec.ts` | `test_real_model_ranks_paraphrased_job_description` and the E2E test search with a paraphrased description and find the right candidate. Audit: paraphrased queries rank the correct role first on live data. Keyword mode is labelled as such when vectors are unavailable. |
| Vector embeddings and cosine similarity | Changed (approved) | `backend/app/services/embedding_provider.py`, `backend/app/services/candidate_embedding_service.py`, `backend/app/db/vector_type.py`, `backend/app/models/semantic.py`, `backend/alembic/versions/0009_pgvector_384.py`, `backend/app/api/routes/embeddings.py` | `backend/tests/test_semantic_matching_v2.py` (`test_vector_search_uses_pgvector_on_postgres`, `test_calibrated_semantic_percent_spreads_bge_band`), `backend/tests/test_postgres_lane.py` | pgvector with HNSW cosine, bge-small-en-v1.5 (384-d) through fastembed, no Pinecone. Final match score = 0.55 semantic + 0.30 Verified Score + 0.10 role fit + 0.05 availability - integrity risk. |
| Smart recommendation feed (hiring preferences, saved searches) | Implemented | `backend/app/services/recommendation_service.py`, `backend/app/api/routes/recommendations.py`, `backend/alembic/versions/0012_recommendations.py`, `src/app/dashboard/company/page.tsx`, `src/app/dashboard/company/settings/page.tsx` | `backend/tests/test_recommendations.py` | Signals: saved searches, company hiring preferences, recent searches; contacted candidates are excluded. |

### 1.4 Reverse marketplace and bidding system

| Proposal item | Status | Where in code | Tests | Evidence and notes |
| --- | --- | --- | --- | --- |
| Direct interview bidding with salary range or perks | Implemented | `backend/app/services/bid_service.py`, `backend/app/services/marketplace_service.py`, `backend/app/api/routes/recruiter_marketplace.py`, `backend/alembic/versions/0013_marketplace_bids.py`, `src/components/dashboard/invite-composer.tsx`, `src/app/dashboard/company/candidate/page.tsx` | `backend/tests/test_marketplace_bids.py` (`test_bid_terms_reach_the_candidate`), `backend/tests/test_marketplace.py`, `e2e/marketplace.spec.ts` | Bid carries role, mode, salary range, currency and perks. Two invite APIs coexist (`/invites` legacy and `/api/v1/recruiter/invites`). |
| Anonymous profiles before a bid (name, gender, photo) | Changed (approved) | `backend/app/services/identity_service.py`, `backend/app/models/profile.py` (`anonymous_until_bid`), `src/components/dashboard/anonymity-toggle.tsx`, `src/app/dashboard/student/visibility/page.tsx` | `backend/tests/test_marketplace_bids.py` (`test_anonymous_profile_revealed_only_to_bidding_recruiter`), `backend/tests/test_semantic_matching_v2.py` (`test_embedding_text_excludes_candidate_name`), `e2e/anonymity.spec.ts` | Covers name, AI summary text and identifying links. No gender or photo fields exist. Identity is revealed when the recruiter sends a bid (not when the candidate accepts) and only to that recruiter. |
| Bid management dashboard (track, compare perks, accept or decline) | Implemented | `src/app/dashboard/student/requests/page.tsx` (`CompareTable`), `src/app/dashboard/company/offers/page.tsx`, `backend/app/services/bid_service.py` | `backend/tests/test_marketplace_bids.py` (`test_accept_decline_withdraw_rules_and_notifications`), `backend/tests/test_marketplace.py`, `e2e/marketplace.spec.ts` | Compare view for two or more pending bids; server enforces state transitions (pending only). |
| Company reputation (reviews and response rates) | Implemented | `backend/app/services/bid_service.py` (`company_reputation`, `review_company`), `backend/app/models/marketplace.py` (`CompanyReview`), `backend/app/api/routes/recruiter_marketplace.py` | `backend/tests/test_marketplace_bids.py` (`test_interview_confirmation_reputation_and_reviews`) | Response rate = accepted bids the company followed up, over 90 days; one review per accepted bid. The defense deck had moved reputation to future work; it was delivered anyway. |

### 1.5 Automated evaluation reporting

| Proposal item | Status | Where in code | Tests | Evidence and notes |
| --- | --- | --- | --- | --- |
| AI-generated one-page performance summary (strengths, areas for improvement) | Implemented | `backend/app/services/evaluation_service.py`, `backend/app/api/routes/evaluations.py`, `backend/app/models/evaluation.py`, `src/app/dashboard/company/candidate/report/page.tsx`, `src/app/dashboard/student/results/page.tsx` | `backend/tests/test_evaluations.py`, `backend/tests/test_report_generation_jobs.py`, `backend/tests/test_rag_evaluation_integration.py` | Report generation runs as a background job with status polling and retry. Live DeepSeek reports took 13.2 s locally and 12.8 s hosted (TEST_REPORT.md); the tests use stub or mocked providers. |
| Code snippet verification | Implemented | `backend/app/services/code_execution_service.py`, `backend/app/services/transcript_service.py`, `src/components/dashboard/transcript-view.tsx` | `backend/tests/test_code_execution.py`, `backend/tests/test_recruiter_evidence.py` (`test_only_server_runs_of_the_submitted_code_count`) | Code shown with server-side run results and AI evaluation. Python only. The runner is disabled by default and refused in production because it is not a sandbox; code runs are therefore unavailable in a hosted deployment. |
| Transcripts and sentiment or communication analysis | Implemented | `backend/app/services/transcript_service.py`, `backend/app/services/communication_analysis_service.py`, `backend/app/schemas/transcript.py`, `backend/app/api/routes/recruiter_marketplace.py`, `src/components/dashboard/transcript-view.tsx` | `backend/tests/test_recruiter_evidence.py` (`test_communication_analysis_signals`, `test_recruiter_transcript_and_analytics`) | Full transcript with quoted hedging and decisiveness signals. This is a lexical analysis of text, not a trained sentiment model. |

## 2. Architectural design commitments

| Proposal item | Status | Where in code | Tests | Evidence and notes |
| --- | --- | --- | --- | --- |
| Presentation layer: Next.js student dashboard and company portal | Implemented | `src/app/dashboard/student`, `src/app/dashboard/company`, `src/components/auth/auth-guard.tsx`, `src/app/layout.tsx` | `e2e/marketplace.spec.ts`, `e2e/anonymity.spec.ts` | Two role portals. Route guard is client-side (the token is in local storage); the backend enforces roles. |
| API gateway and load balancer (routing, single entry point, scaling) | Implemented (differs, needs approval) | `vercel.json`, `backend/app/main.py`, `backend/app/core/rate_limit.py`, `backend/app/core/config.py` | `backend/tests/test_rate_limit.py`, `backend/tests/test_security_hardening.py` | Vercel service routing provides one entry point at `/_/backend`, plus CORS and rate limiting. There is no separate gateway and no load balancer, and the backend is one service rather than microservices. Not on the approved list. |
| Authentication service (JWT) | Implemented | `backend/app/api/routes/auth.py`, `backend/app/core/security.py`, `backend/app/api/deps.py`, `src/app/login/page.tsx`, `src/app/signup/page.tsx` | `backend/tests/test_phase1.py`, `backend/tests/test_security_hardening.py` | bcrypt hashes, JWT HS256, role guards, production startup guards. Auth0 not used; JWT was the proposal's first option. |
| Student skill assessment engine with LangChain and an LLM | Changed (approved) | `backend/app/services/interviewer_chain.py`, `backend/app/services/deepseek_provider.py`, `backend/app/services/ai_provider_factory.py` | `backend/tests/test_adaptive_interview.py`, `backend/tests/test_deepseek_provider.py` | LangChain is used for the adaptive interviewer; evaluation uses a direct DeepSeek HTTP provider with optional fallbacks. |
| Ranking algorithm service | Changed (approved) | `backend/app/services/scoring_service.py`, `backend/app/services/leaderboard_service.py` | `backend/tests/test_verified_score_gpa.py`, `backend/tests/test_leaderboard.py` | GitHub scraper removed (see 1.2). |
| Matching and bidding engine (vector search) | Changed (approved) | `backend/app/services/candidate_search_service.py`, `backend/app/services/bid_service.py` | `backend/tests/test_semantic_matching_v2.py`, `backend/tests/test_marketplace_bids.py` | See 1.3 and 1.4. |
| Notification service (alert student on bid, alert company on top-ranked candidate) | Implemented (differs, needs approval) | `backend/app/services/notification_service.py`, `backend/app/api/routes/notifications.py`, `backend/app/models/marketplace.py` (`Notification`), `src/components/dashboard/notification-bell.tsx`, `src/lib/api/notification-service.ts` | `backend/tests/test_marketplace_bids.py` (`test_notifications_read_state_and_ownership`, `test_publishing_alerts_recruiters_with_matching_saved_search`) | In-app notifications with read state, delivered by polling the unread count. The proposal says "real-time alerts"; push (WebSocket, email) is not provided. The company alert fires when a new candidate matches an alert-enabled saved search at 55 percent or more, which interprets "top-ranked candidate". |
| External AI API integration (Gemini or OpenAI) | Changed (approved) | `backend/app/services/deepseek_provider.py`, `backend/app/services/ai_provider_factory.py`, `backend/app/services/ai_call_audit.py` | `backend/tests/test_deepseek_provider.py`, `backend/tests/test_gemini_provider.py`, `backend/tests/test_openrouter_provider.py`, `backend/tests/test_nvidia_provider.py` | DeepSeek is the default; Gemini, OpenRouter and NVIDIA remain optional fallbacks. |
| Relational database (PostgreSQL) | Implemented | `backend/app/models`, `backend/alembic/versions`, `backend/app/db/session.py` | `backend/tests/test_postgres_lane.py` | 18 tables plus `assessment_retrievals`; migration chain 0001 to 0013 (see `ARCHITECTURE.md`). |
| Vector database (Pinecone or pgvector) | Changed (approved) | `backend/alembic/versions/0009_pgvector_384.py`, `backend/app/db/vector_type.py`, `backend/app/models/semantic.py`, `backend/app/models/rag.py` | `backend/tests/test_postgres_lane.py`, `backend/tests/test_semantic_matching_v2.py` | pgvector `vector(384)` with HNSW cosine. |
| Cloud hosting (Google Cloud or AWS), RESTful APIs over HTTPS | Implemented (differs, needs approval) | `vercel.json`, `docs/DEPLOYMENT.md`, `backend/docker-compose.yml` | `backend/scripts/smoke_e2e.py` (post-deploy check, not a unit test) | REST APIs are implemented. Deployed on Vercel with Neon, not Google Cloud or AWS, over HTTPS. The hosted smoke run and 2 Playwright specs passed on 3 Dec 2026 (TEST_REPORT.md, "Hosted run"). |
| Languages and frameworks: Python, TypeScript, FastAPI, React | Implemented | `backend/pyproject.toml`, `backend/app/main.py`, `package.json`, `src/app/layout.tsx` | not applicable | Next.js is built on React. |

## 3. Objectives

| Proposal item | Status | Where in code | Tests | Evidence and notes |
| --- | --- | --- | --- | --- |
| Objective 1: chatbot or interviewer that interviews a student on technical topics such as Python or Web Dev | Implemented | `backend/app/services/assessment_service.py`, `backend/app/services/interviewer_chain.py`, `backend/data/question_bank` | `backend/tests/test_assessments.py`, `backend/tests/test_adaptive_interview.py`, `backend/tests/test_question_bank_v2.py` | Roles: Frontend, Backend, Full Stack, AI/ML, Database, General. |
| Objective 2: ranking system that scores students fairly from test results and code history | Changed (approved) | `backend/app/services/scoring_service.py` | `backend/tests/test_verified_score_gpa.py` | Test results and GPA; "code history" (GitHub) is out of scope. |
| Objective 3: dashboard for companies to search and bid on top-ranked students | Implemented | `src/app/dashboard/company/search/page.tsx`, `src/app/dashboard/company/leaderboard/page.tsx`, `src/app/dashboard/company/offers/page.tsx` | `e2e/marketplace.spec.ts` | Search, leaderboard, recommendations, shortlist and bids. |

## 4. Implementation tools, testing and documentation commitments

| Proposal item | Status | Where in code | Tests | Evidence and notes |
| --- | --- | --- | --- | --- |
| Agile (Scrum) with weekly sprints and milestones | Implemented (process) | `docs/archive/planning/ROADMAP.md`; the stacked pull-request history | not applicable | Process evidence is the phased pull requests recorded in the audit progress log (kept outside the repository). |
| Testing and verification of the system | Implemented | `backend/tests`, `e2e`, `playwright.config.ts`, `backend/scripts/smoke_e2e.py`, `backend/pyproject.toml` | `backend/tests/test_postgres_lane.py`, `e2e/marketplace.spec.ts`, `e2e/anonymity.spec.ts` | Measured on this branch: 316 backend tests passed (5 deselected by marker) on SQLite with stub AI. Two Playwright specs cover the candidate-to-recruiter flow and anonymity, and passed against the hosted deployment with live DeepSeek. Not verified: load. |
| Security of the platform (HTTPS, data privacy, secure access) | Implemented | `backend/app/core/config.py`, `backend/app/core/rate_limit.py`, `backend/app/services/code_execution_service.py`, `backend/app/main.py` | `backend/tests/test_security_hardening.py`, `backend/tests/test_rate_limit.py` | Startup guards, rate limits, runner disabled by default, no client-chosen AI provider in production. HTTPS depends on the hosting platform. Known gap: JWT in local storage. |
| Performance and low latency | Implemented (partly measured) | `backend/scripts/smoke_e2e.py`, `docs/DEPLOYMENT.md` | `backend/tests/test_report_generation_jobs.py` | Measured: 0.1 to 0.2 s per assessment request locally (Docker PostgreSQL, stub AI). October baseline on remote Neon: 4 to 10 s per request and 3 to 5 min per report. Hosted with live DeepSeek (3 Dec 2026): 4.0 s average answer submit including the follow-up decision, 12.8 s per report, 0.41 s recruiter search. |
| Documentation: SRS | Implemented | `docs/fyp/SRS.md` | not applicable | This document set. |
| Documentation: architecture and diagrams | Implemented | `docs/fyp/ARCHITECTURE.md`, `docs/DEPLOYMENT.md`, `backend/README.md` | not applicable | Component, ER and sequence diagrams in Mermaid. |
| Documentation: final thesis | Open | none | none | Not in the repository. |
| Final defense deck and clickable prototypes | Open | none | none | The defense deck and prototypes are outside the repository. |

## 5. Items outside the proposal that were delivered

| Item | Where in code | Tests |
| --- | --- | --- |
| Resume parsing for profile pre-fill | `backend/app/services/resume_onboarding_service.py`, `backend/app/api/routes/onboarding.py`, `src/app/onboarding/page.tsx` | `backend/tests/test_resume_onboarding.py` |
| Onboarding assistant | `backend/app/services/onboarding_ai_service.py`, `backend/app/api/routes/ai.py` | `backend/tests/test_onboarding_ai.py` |
| RAG corpus for question selection and rubrics | `backend/app/services/rag_ingestion_service.py`, `backend/app/services/rag_retrieval_service.py`, `backend/data/rag`, `backend/alembic/versions/0007_rag_documents.py` | `backend/tests/test_rag_dataset.py`, `backend/tests/test_rag_ingestion.py`, `backend/tests/test_rag_retrieval.py` |
| Optional Redis report lock and provider cooldown | `backend/app/services/redis_service.py` | `backend/tests/test_redis_operational_layer.py` |
| Recruiter analytics and dashboard summary | `backend/app/services/recruiter_analytics_service.py`, `src/app/dashboard/company/analytics/page.tsx` | `backend/tests/test_recruiter_evidence.py`, `backend/tests/test_recruiter_marketplace.py` |
| Activity feed | `backend/app/services/activity_service.py`, `src/app/dashboard/student/activity/page.tsx` | `backend/tests/test_marketplace.py` |

## 6. Open items and decisions needed

1. Approval needed for three departures that are not on the approved list: hosting target (Vercel and Neon instead of Google Cloud or AWS), no separate API gateway or load balancer, and notification delivery by polling instead of real-time push.
2. Not yet measured: concurrent load, cold-start latency, and live evaluation consistency over many candidates. The live DeepSeek smoke run, the LangChain interviewer and the hosted deployment were verified on 3 Dec 2026.
3. Not in the repository: final thesis, final defense deck, clickable prototypes.
4. The generated 486 questions in the bank have not been reviewed by a human.
5. The code runner stays disabled in production, so code questions are evaluated by the AI without live test execution on a hosted deployment.
