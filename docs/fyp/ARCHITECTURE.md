# HirdUp Architecture

Companion to `SRS.md`. It describes the layered architecture, the data model, the main runtime flows, the services and the migration history of the implemented system.

## 1. Layered architecture

The March 2026 proposal defines four layers: Presentation, API Gateway and Load Balancer, Application, and Data. The implementation follows the same layering with the deviations noted below.

| Layer | Proposal | Implementation |
| --- | --- | --- |
| Presentation | React/Next.js student dashboard and company portal | Next.js 16 App Router, TypeScript. Candidate portal under `src/app/dashboard/student`, recruiter portal under `src/app/dashboard/company`. A client-side `AuthGuard` keeps signed-out users and the wrong role out of a portal. API access goes through `src/lib/api`. |
| API | API gateway and load balancer routing to microservices | FastAPI routers under `backend/app/api/routes`, with role dependencies in `backend/app/api/deps.py`, CORS and an in-process rate-limit middleware. On Vercel, `vercel.json` `experimentalServices` serves the backend at `/_/backend`, which acts as the single entry point. There is no separate load balancer and no microservice split; the backend is one deployable service. |
| Application | Five services: authentication, assessment engine, ranking, matching and bidding, notification, plus external AI integration | Python service modules under `backend/app/services` (Section 4). |
| Data | PostgreSQL plus a vector database (Pinecone or pgvector) | One PostgreSQL database with the pgvector extension. Vectors are `vector(384)` columns with HNSW cosine indexes. Pinecone is not used (approved change). |

Hosting differs from the proposal (Google Cloud or AWS): the documented target is one Vercel project plus Neon PostgreSQL (`docs/DEPLOYMENT.md`). Nothing is deployed publicly at the time of writing.

## 2. Component diagram

Two separate AI paths exist. The adaptive interviewer uses LangChain with `ChatDeepSeek` and structured output. Answer evaluation and report generation use a direct OpenAI-compatible HTTP provider for DeepSeek, selected by a provider factory that can fall back to other providers. The live LangChain path has been exercised in tests with a mocked chain; a live run against the DeepSeek API is pending a key (see `docs/AUDIT_REPORT.md`).

```mermaid
flowchart LR
  subgraph PRES["Presentation layer: Next.js 16"]
    CP["Candidate portal<br/>dashboard, interview, results,<br/>visibility, requests"]
    RP["Recruiter portal<br/>search, candidate, saved,<br/>leaderboard, offers, analytics"]
    PUB["Public pages<br/>landing, login, signup, onboarding"]
  end

  subgraph API["API layer: FastAPI"]
    MW["Middleware<br/>CORS, rate limit,<br/>startup guards"]
    DEPS["Role dependencies<br/>JWT bearer"]
    RT["Routers<br/>auth, profiles, assessments,<br/>evaluations, integrity, search,<br/>recruiter marketplace, leaderboard,<br/>recommendations, notifications"]
  end

  subgraph APP["Application layer: services"]
    ASM["assessment_service<br/>interviewer_chain"]
    EVAL["evaluation_service<br/>scoring_service<br/>skill_tags_service"]
    INTEG["integrity_service<br/>integrity_analysis_service"]
    MATCH["candidate_search_service<br/>candidate_embedding_service<br/>embedding_provider"]
    MKT["bid_service, marketplace_service<br/>recruiter_marketplace_service<br/>identity_service"]
    RANK["leaderboard_service<br/>recommendation_service"]
    NOTIF["notification_service<br/>activity_service"]
    EVID["transcript_service<br/>communication_analysis_service"]
  end

  subgraph DATA["Data layer"]
    PG[("PostgreSQL 16<br/>relational tables")]
    VEC[("pgvector<br/>vector 384, HNSW cosine")]
  end

  subgraph EXT["External and local AI"]
    LC["LangChain<br/>ChatDeepSeek"]
    DSP["DeepSeek HTTP provider<br/>ai_provider_factory"]
    DS["DeepSeek API"]
    FE["fastembed<br/>BAAI/bge-small-en-v1.5"]
  end

  CP --> MW
  RP --> MW
  PUB --> MW
  MW --> DEPS --> RT
  RT --> ASM
  RT --> EVAL
  RT --> INTEG
  RT --> MATCH
  RT --> MKT
  RT --> RANK
  RT --> NOTIF
  RT --> EVID

  ASM --> LC --> DS
  EVAL --> DSP --> DS
  MATCH --> FE
  EVAL --> MATCH
  EVAL --> NOTIF
  MKT --> NOTIF
  RANK --> MATCH

  ASM --> PG
  EVAL --> PG
  INTEG --> PG
  MKT --> PG
  RANK --> PG
  NOTIF --> PG
  EVID --> PG
  MATCH --> PG
  MATCH --> VEC
```

## 3. Entity-relationship diagram

Derived from the SQLAlchemy models in `backend/app/models`. Only key fields are shown. `assessment_retrievals` (RAG selection log, migration 0007) is also a model and is included at the end of the diagram because it links to `assessment_sessions`.

```mermaid
erDiagram
  users ||--o| candidate_profiles : has
  users ||--o| company_profiles : has
  users ||--o{ recruiter_searches : runs
  users ||--o{ saved_searches : owns
  users ||--o{ saved_candidates : shortlists
  users ||--o{ invites : sends
  users ||--o{ notifications : receives
  users ||--o{ activity_events : sees
  users ||--o{ company_reviews : targeted_by
  candidate_profiles ||--o{ assessment_sessions : takes
  candidate_profiles ||--o{ evaluation_reports : earns
  candidate_profiles ||--o{ candidate_embeddings : described_by
  candidate_profiles ||--o{ integrity_events : generates
  candidate_profiles ||--o{ invites : receives
  candidate_profiles ||--o{ saved_candidates : saved_as
  candidate_profiles ||--o{ company_reviews : writes
  company_profiles ||--o{ invites : issues
  question_bank ||--o{ assessment_questions : source_of
  assessment_sessions ||--o{ assessment_questions : plans
  assessment_sessions ||--o{ assessment_answers : collects
  assessment_sessions ||--|| evaluation_reports : yields
  assessment_sessions ||--o{ integrity_events : records
  assessment_sessions ||--o{ assessment_retrievals : logs
  assessment_questions ||--o| assessment_answers : answered_by
  assessment_questions ||--o{ assessment_questions : follow_up_of
  evaluation_reports ||--o{ candidate_embeddings : embedded_as
  invites ||--o| company_reviews : reviewed_in

  users {
    string id PK
    string email UK
    string password_hash
    string role
    boolean is_active
  }
  candidate_profiles {
    string id PK
    string user_id FK
    string full_name
    float gpa
    float gpa_scale
    string target_role
    json skills
    json verified_skills
    boolean profile_visibility
    boolean anonymous_until_bid
    string availability_status
    boolean profile_complete
  }
  company_profiles {
    string id PK
    string user_id FK
    string company_name
    json preferred_roles
    json preferred_skills
    float min_verified_score
  }
  question_bank {
    string id PK
    string role
    string category
    string difficulty
    string question_type
    json expected_concepts
    json scoring_rubric
    json follow_up_templates
  }
  assessment_sessions {
    string id PK
    string candidate_id FK
    string status
    string target_role
    int total_questions
    int current_order_index
    json session_plan_metadata
  }
  assessment_questions {
    string id PK
    string session_id FK
    string question_bank_id FK
    int order_index
    string kind
    string parent_question_id FK
    string question_text
  }
  assessment_answers {
    string id PK
    string session_id FK
    string assessment_question_id FK
    string answer_text
    string code_text
    int duration_seconds
    json ai_evaluation
  }
  evaluation_reports {
    string id PK
    string session_id FK
    string candidate_id FK
    float ai_test_score
    float academic_score
    float integrity_score
    float verified_score
    json report_json
    string recruiter_summary
    boolean published
  }
  integrity_events {
    string id PK
    string session_id FK
    string candidate_id FK
    string event_type
    string severity
    int duration_ms
    datetime occurred_at
  }
  candidate_embeddings {
    string id PK
    string candidate_id FK
    string report_id FK
    string embedding_text
    vector embedding
    string embedding_model
    int embedding_dimensions
    boolean fallback_used
  }
  rag_documents {
    string id PK
    string source_type
    string role
    string difficulty
    string embedding_text
    vector embedding
    boolean is_active
  }
  assessment_retrievals {
    string id PK
    string session_id FK
    string candidate_id FK
    json retrieved_document_ids
    json selected_question_ids
  }
  recruiter_searches {
    string id PK
    string recruiter_id FK
    string query
    json filters
    int result_count
    string provider
  }
  saved_searches {
    string id PK
    string recruiter_id FK
    string name
    string query
    boolean alerts_enabled
  }
  saved_candidates {
    string id PK
    string recruiter_id FK
    string candidate_id FK
  }
  invites {
    string id PK
    string candidate_id FK
    string recruiter_id FK
    string company_id FK
    string role_title
    int salary_min
    int salary_max
    string currency
    json perks
    string status
    datetime interview_confirmed_at
  }
  notifications {
    string id PK
    string user_id FK
    string type
    string title
    string entity_type
    string entity_id
    datetime read_at
  }
  company_reviews {
    string id PK
    string invite_id FK
    string recruiter_id FK
    string candidate_id FK
    int rating
    string comment
  }
  activity_events {
    string id PK
    string user_id FK
    string actor_user_id FK
    string event_type
    string entity_type
    string entity_id
  }
```

Notes on the model:

1. `saved_candidates` has a unique key on recruiter and candidate. `candidate_embeddings` has a unique key on candidate, report and source type. `company_reviews` has a unique key on `invite_id`, so one review per bid. `assessment_questions` has a unique key on session and order.
2. A follow-up question is a row in `assessment_questions` with `kind = follow_up` and `parent_question_id` pointing to the planned question. The default `kind` is `planned`.
3. On PostgreSQL the `embedding` columns are `vector(384)`. A `FlexibleVector` type stores the same values as JSON on SQLite, which keeps the unit tests database-independent. A vector of any other width (for example the 64-dimension hash stub) is kept in the JSON column only.
4. `rag_documents` holds the interview question and rubric corpus used for retrieval-assisted question selection and evaluation rubrics. RAG-based question selection is controlled by `ENABLE_RAG_ASSESSMENT`, which is off by default.
5. Candidate-facing statuses of `invites.status` are `pending`, `accepted`, `declined` and `withdrawn`. Interview confirmation is recorded in `interview_confirmed_at`.

## 4. Services

All services are modules in `backend/app/services`. Only the services that carry the proposal's core features are described in detail.

| Service | Responsibility |
| --- | --- |
| `assessment_service` | Builds a session plan from the question bank (optionally RAG-assisted), serves questions, stores answers, inserts follow-up questions and queues the report job. |
| `interviewer_chain` | Adaptive interviewer. A `FollowUpDecider` returns a structured `FollowUpDecision`. `LangChainFollowUpDecider` calls DeepSeek through `langchain-deepseek` with structured output. `HeuristicFollowUpDecider` is the keyless fallback. Any error or timeout returns no follow-up, so the interview never blocks. Maximum three follow-ups per session. |
| `evaluation_service` | Evaluates answers through the AI provider, applies score caps for weak answers, assembles the report, runs integrity analysis, derives skill tags, rescoring on GPA change and publishing (minimum Verified Score 60). |
| `scoring_service` | Pure scoring functions: AI assessment score aggregation, GPA validation and normalisation (4, 5 or 10 scale), integrity penalty (0, 3, 8, 15) and `calculate_verified_score` = 0.70 x AI + 0.30 x GPA - penalty. Defines `SCORE_VERSION = v2_70ai_30gpa`. |
| `skill_tags_service` | Aggregates AI skill areas and covered concepts across answers into tags with level, average score and evidence question IDs. |
| `integrity_service` | Receives browser events, assigns severity on the server and computes the integrity score from severity weights, repetition and duration. |
| `integrity_analysis_service` | Server-side checks: answer speed, paste share, cross-candidate code similarity (token shingles, Jaccard) and AI-phrase or style-shift patterns. Results are stored as events and returned as evidence. |
| `communication_analysis_service` | Hedging and decisiveness counts, sentence structure and quoted evidence for the recruiter. Separate from the evaluator's communication score. |
| `transcript_service` | Full transcript with code and server run results for a published, visible report. |
| `embedding_provider` | Embedding abstraction. `LocalEmbeddingProvider` runs BAAI/bge-small-en-v1.5 in process through fastembed (ONNX). A hash-based stub and an optional Gemini provider exist; a `FallbackEmbeddingProvider` marks results produced by a fallback so they are never ranked as semantic. |
| `candidate_embedding_service` | Builds the embedding text (role, skills, tags, summary, name removed) and stores or rebuilds the candidate's embedding on publish. |
| `candidate_search_service` | Embeds the query, computes cosine through pgvector (Python cosine on SQLite), calibrates it to a percentage and blends it into the final match score (0.55 semantic, 0.30 Verified Score, 0.10 role fit, 0.05 availability, minus integrity risk). |
| `leaderboard_service` | Global and domain ranking computed on read from the latest published, visible report of each candidate, with deterministic tie-breaks. |
| `recommendation_service` | Turns saved searches, hiring preferences and recent searches into queries, ranks candidates with the same semantic path and blends with Verified Score. |
| `bid_service` | Candidate response, withdrawal, interview confirmation, company reviews and company reputation (response rate, response time, rating over 90 days). |
| `marketplace_service`, `recruiter_marketplace_service` | Shortlist, bid creation and listing, recruiter dashboard summary, candidate search and profile views with anonymity applied. |
| `identity_service` | Pre-bid anonymity. Returns the real name only when the candidate has not opted in or the recruiter has bid. Scrubs the name from AI summary text. Enforced in every recruiter-facing serializer. |
| `notification_service` | Creates notifications with read state. On publish it compares the new candidate with alert-enabled saved searches and notifies recruiters at or above a 55 percent calibrated match. |
| `activity_service` | Per-user activity feed. |
| `ai_provider_factory`, `deepseek_provider` and peers | Select the provider for evaluation. DeepSeek is the default; OpenRouter, Gemini and NVIDIA are optional fallbacks. Records AI call audits with sanitised errors. |
| `code_execution_service` | Python code runner against hidden tests. Disabled by default and refused in production. |
| `resume_onboarding_service`, `onboarding_ai_service` | Resume parsing for profile pre-fill and the onboarding assistant. |
| `rag_ingestion_service`, `rag_retrieval_service` | Import and retrieve the RAG corpus (`backend/data/rag`). |
| `redis_service` | Optional report lock and provider cooldown. |

## 5. Sequence diagram: answer, follow-up, report, publish, alert

```mermaid
sequenceDiagram
  autonumber
  actor Cand as Candidate
  participant UI as Student portal
  participant API as FastAPI
  participant ASM as assessment_service
  participant IC as interviewer_chain
  participant LLM as DeepSeek via LangChain
  participant INT as integrity services
  participant EVAL as evaluation_service
  participant DB as PostgreSQL
  participant NOT as notification_service
  actor Rec as Recruiter

  Cand->>UI: Write answer to current question
  UI->>API: POST answers
  API->>ASM: submit_answer
  ASM->>DB: save answer
  ASM->>INT: check answer speed
  ASM->>IC: decide_follow_up with answer and expected concepts
  IC->>LLM: structured prompt, 8 second timeout
  alt follow-up needed and fewer than 3 asked
    LLM-->>IC: ask true with question text
    IC-->>ASM: FollowUpDecision
    ASM->>DB: insert follow-up question after parent
    ASM-->>UI: next question is the follow-up
  else answer is sufficient, error or timeout
    LLM-->>IC: ask false, or failure
    IC-->>ASM: no follow-up
    ASM-->>UI: next planned question
  end
  Cand->>UI: Finish interview
  UI->>API: POST submit session
  API->>EVAL: queue report job
  API-->>UI: status generating
  EVAL->>INT: analyze paste, similarity, AI patterns
  EVAL->>LLM: evaluate answers through provider factory
  LLM-->>EVAL: per-answer evaluations
  EVAL->>EVAL: AI score, GPA 30 percent, integrity penalty, skill tags
  EVAL->>DB: store evaluation report, set verified skills
  UI->>API: poll report status
  API-->>UI: report ready
  Cand->>UI: Publish report
  UI->>API: POST publish
  API->>EVAL: publish_report
  EVAL->>EVAL: reject if Verified Score below 60
  EVAL->>DB: set published and profile visible
  EVAL->>DB: rebuild candidate embedding with fastembed
  EVAL->>NOT: alert_recruiters_for_new_candidate
  NOT->>DB: compare with alert-enabled saved searches via pgvector
  NOT->>DB: insert notification when match is 55 percent or more
  Rec->>API: GET unread-count by polling
  API-->>Rec: new candidate matches your saved search
```

## 6. Sequence diagram: search, bid, accept, confirm

```mermaid
sequenceDiagram
  autonumber
  actor Rec as Recruiter
  participant UI as Company portal
  participant API as FastAPI
  participant SRCH as candidate_search_service
  participant EMB as fastembed bge-small
  participant DB as PostgreSQL with pgvector
  participant ID as identity_service
  participant BID as bid_service
  participant NOT as notification_service
  actor Cand as Candidate

  Rec->>UI: Type natural-language job description
  UI->>API: GET candidates search
  API->>SRCH: semantic_percent_by_candidate
  SRCH->>EMB: embed query
  EMB-->>SRCH: 384-dimension vector
  SRCH->>DB: cosine distance on candidate_embeddings, HNSW index
  DB-->>SRCH: cosine per published candidate
  SRCH->>SRCH: calibrate, blend with Verified Score, role fit, availability
  SRCH->>ID: apply anonymity for this recruiter
  ID-->>SRCH: real name or anonymous label
  SRCH-->>UI: ranked results with match explanation
  Rec->>UI: Open profile and send bid with salary range and perks
  UI->>API: POST invites
  API->>DB: insert invite with status pending
  API->>NOT: notify candidate of new bid
  Note over ID,DB: From this point identity is visible to this recruiter
  Cand->>UI: Open requests, compare bids and reputation
  UI->>API: GET candidate requests
  API-->>UI: bids with terms and company reputation
  Cand->>UI: Accept
  UI->>API: POST respond with accepted
  API->>BID: respond_to_bid, pending only
  BID->>DB: set status accepted, responded_at
  BID->>NOT: notify recruiter of acceptance
  Rec->>UI: Confirm interview
  UI->>API: POST confirm-interview
  API->>BID: confirm_interview, accepted only
  BID->>DB: set interview_confirmed_at
  BID->>NOT: notify candidate, interview confirmed
  Cand->>UI: Review company after accepted bid
  UI->>API: POST review
  API->>DB: insert company review, one per bid
```

## 7. Cross-cutting design decisions

| Topic | Decision |
| --- | --- |
| Authentication | JWT (HS256) bearer tokens, bcrypt password hashes. Role dependencies on each router. |
| Startup guards | `validate_runtime_settings` refuses to start in production with a default or short JWT secret, demo login enabled or the code runner enabled. |
| Rate limiting | In-process sliding window per token or IP for authentication, AI generation, chat, code run and answer submission. |
| Embedding model contract | The `vector(384)` column width equals the bge-small output. Search compares only vectors from the same model and never ranks fallback vectors as semantic. |
| Failure isolation | AI follow-up, embedding rebuild and alert creation are wrapped so that their failure does not block answering or publishing. |
| Score versioning | Each report stores `score_version`. Publishing and GPA changes re-score reports created under an older formula. |
| Frontend demo data | Demo fallback is off by default (`NEXT_PUBLIC_DEMO_FALLBACK`). Developer tools render only when `devToolsEnabled` is set. |

## 8. Migration chain

Alembic revision IDs differ from file names for 0008 and 0010. Both are listed.

| No. | File (`backend/alembic/versions`) | Revision ID | Content |
| --- | --- | --- | --- |
| 0001 | `0001_phase1_foundation.py` | `0001_phase1_foundation` | pgvector extension, `users`, `candidate_profiles`, `company_profiles` |
| 0002 | `0002_assessment_core.py` | `0002_assessment_core` | `question_bank`, `assessment_sessions`, `assessment_questions`, `assessment_answers` |
| 0003 | `0003_evaluation_core.py` | `0003_evaluation_core` | `evaluation_reports`, `ai_evaluation` on answers |
| 0004 | `0004_integrity_monitoring.py` | `0004_integrity_monitoring` | `integrity_events` |
| 0005 | `0005_semantic_matching.py` | `0005_semantic_matching` | `candidate_embeddings`, `recruiter_searches` |
| 0006 | `0006_marketplace_lifecycle.py` | `0006_marketplace_lifecycle` | `saved_candidates`, `invites`, `activity_events` |
| 0007 | `0007_rag_documents.py` | `0007_rag_documents` | `rag_documents`, `assessment_retrievals` |
| 0008 | `0008_gpa_scale_and_score_version.py` | `0008_gpa_scale` | `gpa_scale` on candidate profiles, backfill |
| 0009 | `0009_pgvector_384.py` | `0009_pgvector_384` | `vector(384)` columns and HNSW cosine indexes, stale embeddings cleared |
| 0010 | `0010_adaptive_follow_ups.py` | `0010_follow_ups` | `kind` and `parent_question_id` on assessment questions |
| 0011 | `0011_verified_skills.py` | `0011_verified_skills` | `verified_skills` on candidate profiles |
| 0012 | `0012_recommendations.py` | `0012_recommendations` | `saved_searches`, hiring preferences on company profiles |
| 0013 | `0013_marketplace_bids.py` | `0013_marketplace_bids` | bid terms on `invites`, `anonymous_until_bid`, `notifications`, `company_reviews` |

The chain is linear: each revision names the previous one as its parent. The test `test_migrations_reach_head_with_pgvector` in `backend/tests/test_postgres_lane.py` runs the chain on a real PostgreSQL database with pgvector.

## 9. Deployment view

| Item | Description |
| --- | --- |
| Frontend and backend | One Vercel project, backend served under `/_/backend` through `experimentalServices` in `vercel.json`. |
| Database | Neon PostgreSQL with `CREATE EXTENSION vector`. Local development uses `backend/docker-compose.yml` (image `pgvector/pgvector:pg16`). |
| Seeds | `app.seed.question_bank`, `app.seed.rag_documents`, `app.seed.rebuild_embeddings`. Demo accounts must not be seeded on a public host. |
| Verification | `backend/scripts/smoke_e2e.py` and the Playwright specs in `e2e`. |
| Status | Documented, not deployed. A hosted run and a live DeepSeek run remain open. |
