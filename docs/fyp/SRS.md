# Software Requirements Specification: HirdUp

An AI-Driven Reverse Talent Marketplace (presented in the defense deck as "SkillBid")

Document status: draft for supervisor review. Requirements describe the system as implemented on branch `phase-10-docs`. Where an implementation differs from the March 2026 written proposal, the difference is stated in Section 1.6 and in `TRACEABILITY.md`.

## 1. Introduction

### 1.1 Purpose

This document specifies the functional and non-functional requirements of HirdUp, a web platform in which companies search for and bid on students and fresh graduates whose technical skills have been verified by an AI-conducted assessment. It is written for the project supervisor, the examiners and the development team.

### 1.2 Scope

HirdUp reverses the usual hiring flow. A candidate completes an adaptive AI technical interview. The system produces an evaluation report and a Verified Score. When the score is at least 60, the candidate may publish the report. Recruiters then discover published candidates with natural-language search, rank them on leaderboards, receive recommendations, and send a bid (an interview request with salary range and perks). The candidate accepts or declines.

In scope: authentication and roles, candidate onboarding, adaptive assessment, integrity monitoring, evaluation and scoring, skill tags, leaderboards, semantic search, recommendations, bids, anonymity, notifications, company reputation, and recruiter evidence views.

Out of scope: see Section 1.6.

### 1.3 Definitions, acronyms and abbreviations

| Term | Meaning |
| --- | --- |
| Candidate | A student or fresh graduate who is assessed and may be bid on. |
| Recruiter | A company user who searches for candidates and sends bids. |
| Bid | An interview request from a recruiter to a candidate, with role, mode, optional salary range, currency and perks. Stored in the `invites` table. |
| Verified Score | Score from 0 to 100 computed as 0.70 x AI assessment score + 0.30 x normalised GPA - integrity penalty. |
| AI assessment score | Weighted aggregate of per-answer AI evaluations (technical, problem solving, reasoning, system design, code quality). |
| Integrity penalty | Deduction of 0, 3, 8 or 15 points derived from the integrity score. |
| Follow-up | A question inserted after an answer by the adaptive interviewer. |
| Embedding | A 384-dimensional vector produced by BAAI/bge-small-en-v1.5 (a BERT-family encoder) run locally through fastembed. |
| pgvector | PostgreSQL extension for vector storage and similarity search. HNSW is the index type; cosine distance is the metric. |
| LLM | Large language model. DeepSeek is the provider used by HirdUp. |
| JWT | JSON Web Token used as the bearer credential. |
| SRS | Software Requirements Specification. |

### 1.4 References

1. Final Year Project Proposal, "An AI-Driven Reverse Talent Marketplace", March 2026.
2. Proposal audit report (`docs/AUDIT_REPORT.md`): proposal audit and progress log (December 2026).
3. `docs/DEPLOYMENT.md`: deployment and environment variables.
4. `docs/fyp/ARCHITECTURE.md`: architecture and data model.
5. `docs/fyp/TRACEABILITY.md`: proposal-to-code traceability matrix.
6. IEEE Std 830-1998, Recommended Practice for Software Requirements Specifications (structure followed).

### 1.5 Overview

Section 2 describes the product. Section 3 lists functional requirements by module. Section 4 lists non-functional requirements. Section 5 describes external interfaces. Section 6 states constraints and assumptions.

### 1.6 Approved scope changes

The following changes to the written proposal have been approved by the team and are binding for this specification.

| Proposal commitment | Approved change | Consequence for requirements |
| --- | --- | --- |
| Verified Score = 50% AI + 30% GitHub + 20% GPA, with a GitHub scraper | GitHub analysis is out of scope. Verified Score = 0.70 x AI assessment + 0.30 x GPA (normalised to 0-100 using the candidate's 4, 5 or 10 scale) - integrity penalty of 0, 3, 8 or 15. GPA is required. | FR-EV-01 to FR-EV-05, FR-ON-02 |
| LangChain with the Gemini API (or OpenAI) | DeepSeek is the LLM. LangChain (`langchain-deepseek`) orchestrates the adaptive interviewer. | FR-AA-03 to FR-AA-06 |
| Vector DB: Pinecone or pgvector | PostgreSQL with pgvector (HNSW, cosine). Embeddings from BAAI/bge-small-en-v1.5 (384-d BERT encoder) run locally with fastembed. | FR-SS-01 to FR-SS-05 |
| Anonymous profiles hide name, gender and photo | Anonymity covers the name, identifying links and AI summary text. Profiles have no gender or photo fields. | FR-BA-05 to FR-BA-07 |
| In-product communication | Messaging and password reset are out of scope. Bids are the communication channel. | FR-BA-01 to FR-BA-04 |

Further departures that are not part of the approved list are recorded in `TRACEABILITY.md` for supervisor decision: hosting target (Vercel and Neon instead of Google Cloud or AWS), absence of a separate load balancer, and notification delivery by polling instead of push.

## 2. Overall description

### 2.1 Product perspective

HirdUp is a self-contained web application with a Next.js frontend and a FastAPI backend that share one PostgreSQL database with the pgvector extension. External services are the DeepSeek API (LLM) and a one-time download of the embedding model. See `ARCHITECTURE.md`.

### 2.2 Product functions

1. Register and sign in as a candidate or a recruiter.
2. Capture the candidate profile, including resume pre-fill and required GPA.
3. Run an adaptive technical interview with follow-up questions, code answers and integrity monitoring.
4. Generate an evaluation report with a Verified Score, skill tags, communication analysis and integrity evidence.
5. Publish the report to make the candidate discoverable.
6. Rank candidates on global and domain leaderboards.
7. Let recruiters search by natural language, save searches and receive recommendations.
8. Send, track, accept, decline, withdraw and confirm bids.
9. Hide candidate identity until a recruiter bids, when the candidate opts in.
10. Notify users about bids, responses and new matching candidates.
11. Provide company reputation and candidate reviews of companies.
12. Show recruiters the transcript, code evidence, communication analysis and the technical report.

### 2.3 User classes

| User class | Description | Access |
| --- | --- | --- |
| Candidate | Student or fresh graduate. Technically literate, uses the portal under `/dashboard/student`. | Own profile, assessment, reports, bids addressed to them, notifications, own rank. |
| Recruiter | HR or hiring manager at a company. Uses the portal under `/dashboard/company`. | Published and visible candidates only, own searches, shortlist, bids, reputation, analytics. |
| Operator (not an end user) | Team member who deploys and seeds the system. | Command-line seeds, migrations, environment configuration. |

### 2.4 Operating environment

Backend: Python 3.12 or later, FastAPI, SQLAlchemy, Alembic, PostgreSQL 16 with pgvector. Frontend: Next.js 16, React, TypeScript. Browser: current Chromium-based, Firefox or Safari. Deployment target: one Vercel project with Neon PostgreSQL (`docs/DEPLOYMENT.md`). Local development uses Docker PostgreSQL with pgvector.

### 2.5 Design and implementation constraints

See Section 6.

## 3. Functional requirements

Priority: M = mandatory, S = should have. All requirements listed are implemented unless stated otherwise.

### 3.1 Authentication and roles (AR)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-AR-01 | The system shall let a user sign up with email, password and role (candidate or recruiter). Duplicate emails shall be rejected. | M |
| FR-AR-02 | The system shall authenticate with email and password and return a signed JWT. | M |
| FR-AR-03 | Every protected endpoint shall require a valid bearer token and shall enforce the user's role. A request with the wrong role shall be refused. | M |
| FR-AR-04 | The frontend shall redirect a signed-out user to the login page and a user with the wrong role to their own portal. | M |
| FR-AR-05 | Sign-out shall clear the stored session. | M |
| FR-AR-06 | A passwordless demo login shall exist only when explicitly enabled and shall return 404 otherwise. | S |

### 3.2 Onboarding and GPA (ON)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-ON-01 | A candidate shall create and update a profile (name, university, degree, graduation year, target role, experience level, skills, tech stack, links, availability). | M |
| FR-ON-02 | GPA and GPA scale (4, 5 or 10) shall be required. A GPA above the scale, or an unknown scale, shall be rejected. Starting an assessment, generating a report and publishing shall be refused without a valid GPA. | M |
| FR-ON-03 | A candidate shall upload a resume (PDF or DOCX, size limited) and receive extracted fields as a pre-fill. The extraction shall not be saved until the candidate confirms. | S |
| FR-ON-04 | An AI onboarding chat shall assist profile completion and shall not invent hard facts. | S |
| FR-ON-05 | Saving a profile without a visibility value shall not change visibility. | M |
| FR-ON-06 | A recruiter shall create and update a company profile, including preferred roles, preferred skills and a minimum verified score. | M |

### 3.3 Adaptive assessment (AA)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-AA-01 | The system shall start an assessment session whose questions are selected from the question bank by role, difficulty and experience level. The bank holds 534 questions (48 curated and 486 generated, the generated ones flagged as unreviewed). | M |
| FR-AA-02 | A retake shall avoid questions the candidate has already answered when alternatives exist. | M |
| FR-AA-03 | After each eligible answer (text, scenario, system design, communication), the adaptive interviewer shall decide whether one follow-up question would probe understanding, using the answer text, the expected concepts and the question type. | M |
| FR-AA-04 | When a LangChain and DeepSeek key is configured, the decision shall be made by `ChatDeepSeek` with structured output. Without a key, a heuristic decider based on answer length and expected-concept coverage shall be used. `FOLLOW_UP_MODE` shall allow `auto`, `llm`, `heuristic` and `off`. | M |
| FR-AA-05 | At most three follow-ups shall be asked per session, a follow-up shall not itself receive a follow-up, and a failure or timeout of the decider shall never block the interview. | M |
| FR-AA-06 | A follow-up shall be stored as a session question linked to its parent, inserted directly after it, and its answer shall appear in the report. | M |
| FR-AA-07 | Multiple-choice option order shall be stable within a session and the answer key shall not be sent to the client. | M |
| FR-AA-08 | Coding questions shall allow a Python run against hidden tests. Only server-side runs of the submitted code shall count as evidence. This function shall be disabled unless explicitly enabled (see NFR-SEC-05). | S |
| FR-AA-09 | Submitting a session shall queue report generation as a background job and return immediately. Status shall be pollable, and a failed job shall be retryable on the same questions and answers. | M |
| FR-AA-10 | Late answers after finishing shall be rejected. A candidate shall not read another candidate's session. | M |

### 3.4 Integrity (IN)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-IN-01 | The browser shall report integrity events (tab switch, blur, copy, paste, and similar) for the active session. Duplicate events inside a short window shall be de-duplicated. | M |
| FR-IN-02 | Event severity shall be assigned by the server from the event type. Client-supplied severity shall be ignored. | M |
| FR-IN-03 | The server shall flag an answer produced faster than a person can type (above 15 characters per second for answers of 300 or more characters). | M |
| FR-IN-04 | The server shall flag paste-heavy answers (more than half of the submitted text, at least 200 characters, arrived through paste). | M |
| FR-IN-05 | At report time the server shall compare code and long text with other candidates' answers to the same question using token shingles and Jaccard similarity (threshold 0.85). | M |
| FR-IN-06 | The server shall flag stock AI-assistant phrasing and sharp style shifts between a candidate's own answers. | S |
| FR-IN-07 | All integrity signals shall be stored as events, shall reduce the integrity score, and shall be shown as reviewable evidence. They are evidence for a human reviewer and not proof of misconduct. | M |

### 3.5 Evaluation and scoring (EV)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-EV-01 | The system shall evaluate each answer with the configured AI provider and store the structured evaluation. | M |
| FR-EV-02 | The AI assessment score shall be 0.35 x technical + 0.25 x problem solving + 0.15 x reasoning + 0.15 x system design + 0.10 x code quality, each on 0-100. Communication clarity feeds the evaluation and is shown to recruiters but has no separate weight in the Verified Score. | M |
| FR-EV-03 | Verified Score = 0.70 x AI assessment score + 0.30 x normalised GPA - integrity penalty, clamped to 0-100. The GPA is normalised as GPA divided by scale, times 100. | M |
| FR-EV-04 | The integrity penalty shall be 0 when the integrity score is 90 or higher, 3 below 90, 8 below 75 and 15 below 60. | M |
| FR-EV-05 | Each report shall record its score version (`v2_70ai_30gpa`). A change of GPA shall re-score the candidate's existing reports. | M |
| FR-EV-06 | Each report shall contain strengths, weaknesses, per-question feedback and a recruiter summary (the technical report). | M |
| FR-EV-07 | A candidate shall publish a report only when its Verified Score is at least 60. Publishing shall make the profile visible, rebuild the candidate embedding and alert matching recruiters. | M |
| FR-EV-08 | If the AI provider is unavailable and stub evaluation is disabled, report generation shall fail with a clear status instead of producing a stub report. | M |

### 3.6 Skill tags (ST)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-ST-01 | After evaluation the system shall derive skill tags from the AI skill area and the expected concepts the evaluator found covered. | M |
| FR-ST-02 | Each tag shall carry a level (developing below 60, proficient from 60, advanced from 80), an average score and the IDs of the questions that evidence it. Tags with an average below 40 shall be dropped; at most 15 shall be kept. | M |
| FR-ST-03 | Tags shall be saved on the candidate profile and shall be used in semantic search text and in skill matching. | M |

### 3.7 Leaderboards (LB)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-LB-01 | Recruiters shall see a global leaderboard and domain leaderboards (Frontend, Backend, Full Stack, AI/ML, Database, General Software) built from published, visible reports, with pagination. | M |
| FR-LB-02 | Ranks shall be computed on read, so that a retake, a GPA change or a visibility change moves the rank immediately. | M |
| FR-LB-03 | Ties shall be broken by Verified Score, then AI assessment score, then earlier report, then report ID. | M |
| FR-LB-04 | A candidate shall see their own rank. | M |

### 3.8 Semantic search (SS)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-SS-01 | The system shall store one embedding per published candidate report, built from role, skills, verified skill tags and report content, with the candidate name removed. | M |
| FR-SS-02 | A recruiter shall search with a natural-language query or job description. The query shall be embedded with the same model and compared by cosine distance in pgvector. | M |
| FR-SS-03 | The raw cosine shall be calibrated to a 0-100 semantic percentage (0.35 maps to 0 and 0.85 to 100). | M |
| FR-SS-04 | The final match score shall be 0.55 x semantic + 0.30 x Verified Score + 0.10 x role fit + 0.05 x availability - integrity-risk penalty. | M |
| FR-SS-05 | Only candidates with a published report and visible profile shall be returned. Vectors from a different embedding model shall not be compared. If vectors are unavailable the search shall fall back to keyword scoring and shall label the mode accordingly. | M |
| FR-SS-06 | Searches shall be stored as history. Recruiters shall filter results and open a candidate profile, shortlist or remove a candidate. | M |
| FR-SS-07 | A match explanation shall be generated from score components without an LLM call and without the candidate name. | S |

### 3.9 Recommendations (RC)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-RC-01 | A recruiter shall create, list and delete saved searches (maximum 20), each with optional alerts. | M |
| FR-RC-02 | The recommendation feed shall use three signals in order of weight: saved searches (1.0), company hiring preferences (1.0) and recent searches (0.8). | M |
| FR-RC-03 | A candidate's best signal match shall be blended with their Verified Score. Candidates already shortlisted or bid on shall be excluded. | M |
| FR-RC-04 | Without any signal the feed shall rank by Verified Score. | M |

### 3.10 Bids and anonymity (BA)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-BA-01 | A recruiter shall send a bid to a published, visible candidate with role, interview mode, message, optional salary range, currency and perks. A second active bid from the same recruiter for the same role shall be rejected. | M |
| FR-BA-02 | A candidate shall list bids, compare pending bids (salary, perks, company reputation), and accept or decline with one action. A response is allowed only while the bid is pending. | M |
| FR-BA-03 | A recruiter shall withdraw a pending bid. | M |
| FR-BA-04 | A recruiter shall confirm an interview on an accepted bid. Only accepted bids can be confirmed. | M |
| FR-BA-05 | A candidate may opt in to anonymity until a bid. While opted in, recruiters shall see a neutral label (`Candidate` followed by a short ID) instead of the name, no name in AI summary text, and no LinkedIn, portfolio or resume link. | M |
| FR-BA-06 | Identity shall be revealed to a recruiter as soon as that recruiter has sent a bid to the candidate, and shall remain visible to that recruiter. Other recruiters continue to see the anonymous view. | M |
| FR-BA-07 | Anonymity shall be enforced on the server in every recruiter-facing response (search, profile, leaderboard, recommendations, shortlist, transcript, embedding text). | M |

### 3.11 Notifications (NT)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-NT-01 | The system shall create an in-app notification for the candidate when a bid arrives, for the recruiter when a bid is accepted or declined, and for the candidate when an interview is confirmed. | M |
| FR-NT-02 | When a candidate publishes, every recruiter with an alert-enabled saved search that matches at the calibrated threshold of 55 percent or more shall receive one notification. A failure here shall not block publishing. | M |
| FR-NT-03 | Notifications shall have read state, an unread count, mark-read and mark-all-read. A user shall see only their own notifications. | M |
| FR-NT-04 | The client shall obtain new notifications by polling the unread count. Push delivery is not provided. | M |
| FR-NT-05 | Each user shall have a chronological activity feed of their own events. | S |

### 3.12 Reputation and reviews (RR)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-RR-01 | The system shall compute for each company, over the last 90 days, the response rate (accepted bids the company followed up by confirming the interview), median response time and average rating. | M |
| FR-RR-02 | Reputation shall be visible to candidates beside each bid. | M |
| FR-RR-03 | A candidate may review a company once per accepted bid, with a 1-5 rating and an optional comment. | M |

### 3.13 Recruiter evidence and reports (RE)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-RE-01 | A recruiter shall read the full transcript behind a published, visible report, including questions, answers and submitted code. Name redaction shall follow FR-BA-05. | M |
| FR-RE-02 | Submitted code shall be shown with server-side run results, and only runs executed by the server shall count. | M |
| FR-RE-03 | The system shall show a communication and confidence analysis: hedging versus decisive language, sentence length and structure, with quoted evidence, separate from the AI evaluator's communication score. | M |
| FR-RE-04 | The recruiter shall see the technical report (summary, strengths, areas for improvement, skill tags, integrity evidence) for each candidate. | M |
| FR-RE-05 | The recruiter shall see a dashboard summary and analytics computed from real search, shortlist and bid data. | S |

## 4. Non-functional requirements

### 4.1 Security (SEC)

| ID | Requirement | How it is met |
| --- | --- | --- |
| NFR-SEC-01 | Passwords shall be stored only as bcrypt hashes. | `backend/app/core/security.py` |
| NFR-SEC-02 | Authentication shall use signed JWTs (HS256) with a default lifetime of 120 minutes. | `backend/app/core/security.py`, `backend/app/core/config.py` |
| NFR-SEC-03 | In production the API shall refuse to start when the JWT secret is the default or shorter than 32 characters, when demo login is enabled, or when `CODE_RUNNER_BACKEND` is anything other than `docker` or `off`. A hosted Vercel build counts as production. | `validate_runtime_settings` in `backend/app/core/config.py` |
| NFR-SEC-04 | Rate limits shall apply per client (bearer token, else IP) over a 60-second sliding window: authentication 30, report generation and submit 6, AI chat, resume parse and coaching 20, code run 20, answer submission 60. Excess requests shall receive HTTP 429 with `Retry-After`. | `backend/app/core/rate_limit.py` |
| NFR-SEC-05 | Candidate code shall run only in single-use Docker containers with no network, 256 MB memory, one CPU, 64 processes, a read-only root, a non-root user and no capabilities, removed after every run. `CODE_RUNNER_BACKEND=off` (hosts without Docker) shall turn running off; hidden tests and reference solutions shall never reach the browser. | `code_runner_backend`, `backend/app/services/sandbox/`, `docs/RUNNER.md` |
| NFR-SEC-06 | In production a client shall not be able to choose the AI provider through a request header. | `test_production_ignores_client_selected_ai_provider` |
| NFR-SEC-07 | Role checks shall be enforced by the backend on every route. The frontend route guard is a usability measure, not a security control. | `backend/app/api/deps.py`, `src/components/auth/auth-guard.tsx` |
| NFR-SEC-08 | Developer tools (demo control, provider switcher) shall be hidden unless `devToolsEnabled` is set. | `src/app/layout.tsx` |
| NFR-SEC-09 | The system shall use the ORM for database access and shall not build SQL from user text. The one raw pgvector query binds its parameters. | `candidate_search_service.py` |

Known limitation: the JWT is kept in browser local storage and is therefore readable by a cross-site scripting flaw.

### 4.2 Performance

Only measured figures are stated. Each is given with its conditions.

| ID | Requirement and measurement | Source |
| --- | --- | --- |
| NFR-PERF-01 | Assessment API requests (start session, current question, submit answer) shall complete in well under one second on a local deployment. Measured: 0.1 to 0.2 s per request on Docker PostgreSQL with pgvector and the stub AI provider (smoke script, December 2026). | Proposal audit report (`docs/AUDIT_REPORT.md`), Phase 1 notes; `backend/scripts/smoke_e2e.py` |
| NFR-PERF-02 | Baseline for comparison: in October 2026 the same requests took 4 to 10 s against remote Neon, and report generation took 3 to 5 minutes with a slow provider. The audit attributes the request latency to the remote database and not to the code. | Proposal audit report (`docs/AUDIT_REPORT.md`), Phase 1 notes and section 8 |
| NFR-PERF-03 | Report generation shall run as a background job so that submit returns immediately. The hosting function limit shall be set to 300 s or more. | `docs/DEPLOYMENT.md` section 3 |
| NFR-PERF-04 | The adaptive interviewer shall time out after 8 s by default and then continue without a follow-up. | `follow_up_timeout_seconds` |
| NFR-PERF-05 | The vector index shall be HNSW with cosine operators on `candidate_embeddings` and `rag_documents`. | migration `0009_pgvector_384` |
| NFR-PERF-06 | Installed backend dependencies including fastembed and LangChain shall stay under the 500 MB Vercel bundle limit. Measured: about 353 MB. | `docs/DEPLOYMENT.md` section 3 |

Not measured: latency with a live DeepSeek key, latency of a hosted deployment, and behaviour under concurrent load. These are listed as open items in `TRACEABILITY.md`.

### 4.3 Privacy

| ID | Requirement |
| --- | --- |
| NFR-PRI-01 | Recruiters shall see only candidates whose report is published and whose profile is visible. |
| NFR-PRI-02 | Anonymity shall be enforced server-side as in FR-BA-05 to FR-BA-07. |
| NFR-PRI-03 | Embedding text shall not contain the candidate's name. |
| NFR-PRI-04 | The system shall not store raw video or audio. Browser monitoring sends metadata events only. |
| NFR-PRI-05 | GPA is self-reported and shall be labelled as such. |
| NFR-PRI-06 | AI call audit records shall not expose API keys, and error text shall be sanitised. |
| NFR-PRI-07 | Terms and privacy pages shall be available from the public site. |

### 4.4 Usability

| ID | Requirement |
| --- | --- |
| NFR-USE-01 | Each portal shall present the main task flow as navigation entries: candidates (dashboard, interview, results, visibility, requests, activity), recruiters (dashboard, search, candidate, saved, leaderboard, offers, analytics, settings). |
| NFR-USE-02 | Validation errors from the backend (for example a missing GPA or a score below the publish threshold) shall be shown to the user in plain language. |
| NFR-USE-03 | The interface shall support light and dark themes and a responsive layout including a mobile navigation. |
| NFR-USE-04 | When a result depends on a fallback (keyword search, stub AI), the interface shall say so. Demo data fallback shall be off by default. |

### 4.5 Reliability and maintainability

| ID | Requirement |
| --- | --- |
| NFR-REL-01 | Schema changes shall be applied by Alembic migrations 0001 to 0013, and a PostgreSQL test lane shall check that migrations reach head with pgvector. |
| NFR-REL-02 | A failed AI call, follow-up call, embedding rebuild or alert shall not corrupt or block the main flow. |
| NFR-REL-03 | The backend shall have automated tests and two Playwright end-to-end specs. Measured on this branch with SQLite and stub AI: 316 tests passed and 5 were deselected by the default marker filter (tests marked `postgres` or `slow`) in about 122 s. The audit recorded 272 passing at the end of Phase 0. |

## 5. External interface requirements

### 5.1 User interfaces

Web portals built with Next.js. Public pages: landing, login, signup, onboarding, terms, privacy. Candidate portal: `/dashboard/student`, `/interview`, `/interview/prep`, `/results`, `/results/post-mortem`, `/visibility`, `/requests`, `/activity`, `/projects`, `/settings`. Recruiter portal: `/dashboard/company`, `/search`, `/candidate`, `/candidate/report`, `/saved`, `/leaderboard`, `/offers`, `/analytics`, `/settings`.

### 5.2 Software interfaces

| Interface | Use |
| --- | --- |
| PostgreSQL 16 with pgvector | Relational data and vectors. |
| DeepSeek API (OpenAI-compatible) | Answer evaluation and report generation (direct HTTP provider) and the adaptive interviewer (through LangChain `ChatDeepSeek`). |
| fastembed (ONNX runtime) with BAAI/bge-small-en-v1.5 | Local embeddings. The model downloads on first use (about 67 MB). |
| Gemini, OpenRouter, NVIDIA providers | Optional fallbacks, off or secondary to DeepSeek. |
| Redis (optional) | Report lock and provider cooldown when enabled. Falls back to memory. |

### 5.3 Communication interfaces

REST over HTTPS with JSON bodies and a bearer token. Cross-origin access is restricted by `CORS_ORIGINS`.

### 5.4 REST API summary

Role: A = any signed-in user, C = candidate, R = recruiter, P = public.

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | P | Health and database check |
| POST | `/auth/signup` | P | Register |
| POST | `/auth/login` | P | Sign in |
| POST | `/auth/demo-login` | P | Demo sign in (404 unless enabled) |
| GET | `/auth/me` | A | Current user |
| POST | `/ai/onboarding/chat` | C | Onboarding assistant |
| POST | `/onboarding/resume/parse` | C | Resume extraction |
| GET, PUT | `/profiles/candidate/me` | C | Candidate profile |
| GET, PUT | `/profiles/company/me` | R | Company profile |
| GET | `/assessments/question-bank/summary` | P | Question bank counts |
| POST | `/assessments/sessions` | C | Start session |
| GET | `/assessments/sessions/me/latest` | C | Latest session |
| GET | `/assessments/sessions/{session_id}` | C | Session detail |
| GET | `/assessments/sessions/{session_id}/current-question` | C | Current question |
| POST | `/assessments/sessions/{session_id}/answers` | C | Submit answer (may insert follow-up) |
| POST | `/assessments/sessions/{session_id}/questions/{question_id}/run-code` | C | Run code (disabled in production) |
| POST | `/assessments/sessions/{session_id}/finish` | C | Finish session |
| POST | `/assessments/sessions/{session_id}/submit` and `/api/v1/assessment/sessions/{session_id}/submit` | C | Submit and queue report |
| GET | `/assessments/sessions/{session_id}/report/status` and `/api/v1/assessment/...` | C | Poll report job |
| POST | `/assessments/sessions/{session_id}/report/retry` and `/api/v1/assessment/...` | C | Retry failed job |
| POST | `/evaluations/sessions/{session_id}/generate` | C | Generate report synchronously |
| GET | `/evaluations/reports/me/latest` | C | Latest report |
| GET | `/evaluations/reports/session/{session_id}` | C | Report by session |
| GET | `/evaluations/reports/session/{session_id}/debug` | C | Report diagnostics |
| GET | `/evaluations/reports/{report_id}` | C | Report by ID |
| POST | `/evaluations/reports/{report_id}/coach` | C | Coaching feedback |
| POST | `/evaluations/reports/{report_id}/publish` | C | Publish report |
| POST | `/integrity/events` and `/integrity/events/batch` | C | Submit integrity events |
| GET | `/integrity/sessions/{session_id}` and `/summary` | C | Integrity events and summary |
| POST | `/embeddings/candidates/me/rebuild` | C | Rebuild own embedding |
| GET | `/embeddings/candidates/me/status` | C | Embedding status |
| POST | `/embeddings/candidates/{candidate_id}/rebuild` | R | Rebuild a candidate embedding |
| POST | `/search/candidates` | R | Semantic search |
| GET | `/search/history` | R | Search history |
| POST, DELETE | `/saved-candidates/{candidate_id}` | R | Save or remove candidate |
| GET | `/saved-candidates` and `/saved-candidates/{candidate_id}/status` | R | Saved list and status |
| GET | `/api/v1/recruiter/dashboard/summary` | R | Dashboard summary |
| GET | `/api/v1/recruiter/candidates/search` | R | Marketplace candidate search |
| GET | `/api/v1/recruiter/candidates/{candidate_id}` | R | Candidate profile |
| GET | `/api/v1/recruiter/candidates/{candidate_id}/transcript` | R | Transcript and evidence |
| POST, DELETE, GET | `/api/v1/recruiter/shortlist[/{candidate_id}]` | R | Shortlist |
| POST, GET | `/api/v1/recruiter/invites` | R | Send bid, list bids |
| POST | `/api/v1/recruiter/invites/{invite_id}/withdraw` | R | Withdraw bid |
| POST | `/api/v1/recruiter/invites/{invite_id}/confirm-interview` | R | Confirm interview |
| GET | `/api/v1/recruiter/reputation` | R | Own company reputation |
| GET | `/api/v1/recruiter/analytics` | R | Analytics |
| GET | `/api/v1/recruiter/leaderboard` | R | Global and domain leaderboard |
| GET | `/api/v1/recruiter/recommendations` | R | Recommendation feed |
| GET, POST | `/api/v1/recruiter/saved-searches` | R | List and create saved searches |
| DELETE | `/api/v1/recruiter/saved-searches/{id}` | R | Delete saved search |
| GET | `/api/v1/candidate/requests` | C | Bids received |
| POST | `/api/v1/candidate/requests/{invite_id}/respond` | C | Accept or decline |
| POST | `/api/v1/candidate/requests/{invite_id}/review` | C | Review company |
| GET | `/api/v1/candidate/rank` | C | Own rank |
| POST, GET | `/invites`, `/invites/recruiter`, `/invites/recruiter/{id}` | R | Legacy bid API |
| PATCH | `/invites/{invite_id}/withdraw` | R | Legacy withdraw |
| GET | `/invites/candidate`, `/invites/candidate/{id}` | C | Legacy candidate bids |
| PATCH | `/invites/{invite_id}/respond` | C | Legacy respond |
| GET | `/api/v1/notifications`, `/unread-count` | A | Notifications |
| POST | `/api/v1/notifications/{id}/read`, `/read-all` | A | Mark read |
| GET | `/activity/me` | A | Activity feed |

## 6. Constraints and assumptions

### 6.1 Constraints

1. Time: the project is bounded by the academic calendar of the final year.
2. LLM: DeepSeek is the single required AI key. Stub evaluation exists only for offline rehearsal and must be presented as such (`docs/DEPLOYMENT.md` section 5).
3. The code runner needs Docker on the API host. It runs on the demo laptop; the hosted (Vercel) deployment sets `CODE_RUNNER_BACKEND=off`.
4. Vercel limits: 500 MB Python bundle and a configurable function duration of up to 1800 s.
5. Embeddings: the model must be downloadable on first start, or pre-cached through `EMBEDDING_CACHE_DIR`.
6. Single instance: the rate limiter keeps counters in process memory.
7. The generated part of the question bank has not been reviewed by a human reviewer.

### 6.2 Assumptions

1. Candidates enter their GPA honestly. It is self-reported.
2. Recruiters are verified by the operating team outside the system. The system has no company verification step.
3. Integrity signals are indications for human review and are not treated as proof.
4. Messaging, password reset, social login and GitHub analysis are not provided (Section 1.6).
5. Notifications are delivered by polling, which is sufficient for the expected single-instance load.
