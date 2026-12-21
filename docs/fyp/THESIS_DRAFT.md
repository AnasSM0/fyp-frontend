# HirdUp: An AI-Driven Reverse Talent Marketplace

Final Year Project Thesis (draft)

Mohammad Ali Jinnah University (MAJU), Faculty of Computing, BS Computer Science

Team:
- Anas Shah Muhammad (backend and database)
- Muhammad Basir Aftab (AI logic and assessment)
- Kajal Kelash Parwani (UI/UX and documentation)

Supervisor: Miss Syeda Aimen Naeem

Draft date: 3 December 2026

Conventions used in this draft. `[CITATION NEEDED]` marks a statement that needs a published source; no reference has been invented. `[TEAM INPUT]` marks a place where the team must supply a fact, a figure, a screenshot or a decision. The product was called SkillBid in the March 2026 defense deck and HirdUp in the October progress report; this thesis uses HirdUp. Companion documents: `docs/fyp/SRS.md` (requirements), `docs/fyp/ARCHITECTURE.md` (architecture), `docs/fyp/TEST_REPORT.md` (test evidence), `docs/DEPLOYMENT.md` (deployment runbook). [TEAM INPUT] Confirm that SRS.md and ARCHITECTURE.md are placed in `docs/fyp/` with those names.

---

## Abstract

Early-career hiring depends on resumes that describe what a candidate says, not what the candidate can do. Students receive little feedback and companies spend time screening applicants who lack the claimed skills. HirdUp reverses the direction of the process: students take an AI-conducted technical assessment, receive a Verified Score, and become discoverable to recruiters, who send interview "bids" to the students they select.

The system has four technical parts. An adaptive assessment engine presents role-specific questions and, after each answer, uses a large language model (DeepSeek, orchestrated with LangChain) or a keyless heuristic to decide whether to ask a follow-up. A scoring component computes the Verified Score as 0.70 times the AI assessment score plus 0.30 times the candidate's GPA (normalised to 0 to 100 from a 4, 5 or 10 point scale), minus an integrity penalty of 0, 3, 8 or 15 points. A matching engine embeds candidate profiles and recruiter queries with a local BERT-architecture model (BAAI/bge-small-en-v1.5, 384 dimensions) and searches them with PostgreSQL pgvector and an HNSW index. A marketplace layer provides bids with salary and perk terms, pre-bid anonymity of the candidate's name and AI-written summaries, notifications, leaderboards, a recommendation feed and company reputation metrics.

The backend is written in FastAPI and the frontend in Next.js. The default test suite of 316 tests, a PostgreSQL and real-model lane of 5 tests, and 2 Playwright browser tests pass. On a local Docker PostgreSQL with a stub AI provider, assessment requests complete in 0.09 to 0.21 s and recruiter search in 0.10 to 0.15 s. On the hosted Vercel and Neon deployment with live DeepSeek, an answer submission took 4.0 s on average and a report 12.8 s, against 3 to 5 minutes in October; both browser tests passed there. The system has not been load tested. An on-device camera face check (face present, more than one face, facing away; events only, no video stored) was built. Static analysis of GitHub repositories, financial bidding, fuller visual proctoring such as gaze tracking, messaging and password reset were left out of scope.

[TEAM INPUT] Update the figures if the final test run changes them, and add any live DeepSeek results obtained before submission.

Keywords: reverse recruitment, AI skill assessment, semantic search, vector matching, automated vetting.

---

## 1. Introduction

### 1.1 Background

Hiring platforms such as LinkedIn are built around profiles and applications: the candidate states experience and skills, and the employer reads them. For fresh graduates this model works poorly. Many applicants have similar resumes, little work history and no way to demonstrate ability before an interview. Employers respond by spending recruiter and engineer time on screening interviews, and many candidates are never seen. [CITATION NEEDED: data on application volume per entry-level posting and on screening cost.]

### 1.2 Problem statement

The proposal states the problem as follows. Traditional platforms are flooded with applications, which makes it difficult for students to stand out and for companies to find quality talent. Companies spend months interviewing candidates who look good on paper but lack the skills. There is a need for a system in which verified skills allow companies to find students, rather than students applying to companies.

### 1.3 Motivation

The proposal names three motivations:

- **The junior talent paradox.** Students cannot get jobs without experience and cannot get experience without jobs. [CITATION NEEDED]
- **Merit-based hiring.** A student's rank should depend on demonstrated problem-solving ability rather than the prestige of the university.
- **Efficiency and reduced bias.** If candidates arrive with an evidence-backed assessment, the screening phase can be shortened, and a consistent, data-driven evaluation can reduce some forms of early-stage bias. [CITATION NEEDED: evidence on bias in resume screening and on automated assessment.] This thesis does not claim that the system is free of bias; Section 7.3 discusses limits.

### 1.4 Objectives

From the proposal:

1. Build an AI interviewer that can interview a student on technical topics such as Python or web development.
2. Create a ranking system that scores students fairly using their test results and academic record.
3. Provide a dashboard where companies can search for and "bid" on top-ranked students.

The proposal listed five feature groups: the AI skill assessment engine, ranking and scoring, vector-based matching, the reverse marketplace and bidding system, and automated evaluation reporting. Section 3 maps each to the delivered system.

### 1.5 Scope decisions

The project scope was fixed on 3 December 2026 against the March 2026 proposal. The decisions below were approved by the team; they were not all part of the original proposal.

| Proposal or deck wording | Delivered | Reason |
| --- | --- | --- |
| Verified Score = 50% AI + 30% GitHub + 20% GPA | 70% AI assessment + 30% GPA, minus integrity penalty | GitHub analysis excluded; the 50:20 ratio of the remaining terms becomes 70:30 |
| GitHub contribution scraper | Out of scope | Deferred to future work |
| Gemini API with LangChain | DeepSeek orchestrated with LangChain | DeepSeek was already integrated and has lower cost; LangChain is used for the follow-up chain |
| Pinecone or pgvector | PostgreSQL with pgvector (HNSW) | One database for relational and vector data; no external service |
| BERT or RoBERTa embeddings (deck) | Local BAAI/bge-small-en-v1.5 (BERT architecture, 384-d) via fastembed | No API key, runs on CPU, genuinely semantic unlike the earlier hash stub |
| Anonymous name, gender and photo | Anonymity of name and AI summaries; profiles hold no gender or photo field | The system does not collect gender or photo, so there is nothing further to hide |
| Messaging, password reset | Out of scope | Not part of the verified-talent core |
| EfficientNet-based proctoring (deck "future scope") | Not built. A smaller on-device face check (MediaPipe face detector) was built instead: no face, more than one face, facing away. No gaze tracking or stored images. | Section 4.5, `docs/INTEGRITY.md` |
| Financial bidding, mobile apps (deck "future scope") | Not implemented | Future work, Section 8 |

[TEAM INPUT] Record the date and form of the supervisor's approval of these changes.

### 1.6 Report organisation

Chapter 2 reviews related platforms and techniques. Chapter 3 summarises requirements. Chapter 4 describes the design, Chapter 5 the implementation, Chapter 6 the testing, Chapter 7 the results and limitations, and Chapter 8 concludes with future work.

---

## 2. Literature and competitor review

### 2.1 Competing and related platforms

The proposal and the defense deck compared HirdUp with four platforms. The statements below follow the proposal and deck; each needs a verified source before submission.

| Platform | Position (from proposal and deck) | Gap addressed by HirdUp |
| --- | --- | --- |
| Hired.com | A pioneer of reverse recruitment for tech professionals, in which companies bid on candidates [CITATION NEEDED] | No deep, student-specific AI testing; no verified score derived from a standard interview |
| Turing | Focuses on the top 1 percent of remote developers worldwide [CITATION NEEDED] | Not tailored to the entry-level student ecosystem |
| LinkedIn | The industry standard for networking, with a student-to-company application model [CITATION NEEDED] | Self-reported skills; no integrated, high-stakes skill verification |
| Rozee.pk | A major job portal in Pakistan, used in the deck as the local market reference [CITATION NEEDED] | Conventional job-posting and application model; no verified skill scores |

[TEAM INPUT] Check the current status of each platform (for example whether Hired.com is still operating) and add the sources and access dates. Add a feature comparison table once the sources are confirmed.

### 2.2 LLM-based assessment and interviewing

Large language models can generate and evaluate free-text answers against a rubric, and they have been proposed as automated graders and interviewers. [CITATION NEEDED: surveys and studies on LLM-as-a-judge, agreement with human graders, and known biases such as position and verbosity bias.] Two design consequences are relevant here. First, the evaluator output must be constrained to a structured format and validated, because free-form generation is unreliable. HirdUp requests JSON with fixed fields and repairs or rejects malformed output. Second, the model's grade is a noisy estimate, so HirdUp caps scores for evidently weak answers (for example "I don't know") deterministically instead of relying on the model alone. [CITATION NEEDED: work on prompt-based scoring reliability.]

Adaptive questioning, in which the next question depends on the previous answer, is a long-established idea in computerised adaptive testing. [CITATION NEEDED: adaptive testing and item response theory.] HirdUp uses a lighter form: after an answer, one decision is made on whether a single probing follow-up should be inserted.

LangChain provides abstractions for composing prompts, models and output parsers. [CITATION NEEDED: LangChain documentation.] In this project it is used to build a prompt, DeepSeek model and structured-output chain for the follow-up decision.

### 2.3 Semantic search with sentence embeddings

Keyword search matches tokens, so a query such as "someone who builds accessible user interfaces" does not match a profile that lists "React" and "Accessibility" unless words overlap. Sentence embeddings map text to vectors such that similar meanings are close in cosine distance. [CITATION NEEDED: Sentence-BERT.] The BERT architecture is described in [CITATION NEEDED: Devlin et al.]. The BGE family of embedding models [CITATION NEEDED: BGE paper and model card for BAAI/bge-small-en-v1.5] provides compact models; the small English variant produces 384-dimensional vectors and recommends an instruction prefix for queries, which HirdUp applies.

Approximate nearest-neighbour search over vectors can be done in a dedicated vector database or inside PostgreSQL with the pgvector extension. HNSW (Hierarchical Navigable Small World graphs) is a graph-based index that trades a small loss of recall for fast lookup. [CITATION NEEDED: HNSW paper; pgvector documentation.] For the scale of this project (hundreds to thousands of candidates), keeping vectors beside relational data avoids an additional service.

### 2.4 Reverse recruitment

In reverse recruitment, candidates create profiles and employers approach them with offers. Prior platforms of this kind are discussed in Section 2.1. [CITATION NEEDED: research on two-sided matching markets in hiring and on signalling.] The signalling literature is relevant because a verified score is a credible signal in a market where resumes are cheap to write. [CITATION NEEDED]

### 2.5 Integrity and proctoring

Online assessments face copy-paste, external assistance and answer sharing. Browser-event monitoring (tab visibility, paste) is common; stylometric and similarity analysis are used for plagiarism detection. [CITATION NEEDED: online proctoring and plagiarism detection, including token shingling and Jaccard similarity.] The proposal's deck also mentions an EfficientNet-based visual proctoring component. This project instead runs a small face detector (MediaPipe, BlazeFace) in the candidate's browser, so no video leaves the device; see Section 4.5.

### 2.6 Summary of the gap

Existing platforms either reverse the hiring direction without verifying entry-level skills in depth, or verify skills for experienced developers, or verify nothing. HirdUp combines adaptive AI assessment, a transparent score, semantic discovery and anonymous-until-bid bidding for graduates. [TEAM INPUT] Confirm this gap statement after the source check in Section 2.1.

---

## 3. Requirements

The full requirements are in `docs/fyp/SRS.md`. This chapter summarises them and states how each proposal feature was realised.

### 3.1 Actors

- **Candidate** (student or fresh graduate): registers, completes a profile including GPA and its scale, takes an assessment, reads the report, publishes the profile, receives and answers bids.
- **Recruiter** (company user): searches, reviews evidence, shortlists, sends bids, and confirms interviews.
- **Administrator or operator**: seeds the question bank, runs migrations, configures providers. There is no separate administrative user interface.

### 3.2 Functional requirements (summary)

| Group | Requirement | Status |
| --- | --- | --- |
| Authentication | Role-based signup and login with JWT; frontend route guard; real logout | Implemented |
| Onboarding | Manual profile or resume-assisted prefill with mandatory review; GPA and scale required | Implemented |
| Assessment | Role-specific sessions; question types text, MCQ, scenario, system design, communication, coding; adaptive follow-ups; no repeats on retake | Implemented |
| Evaluation | Structured AI evaluation per answer; report with strengths, weaknesses, question feedback; skill tags with evidence | Implemented; live model unverified |
| Scoring | Verified Score with stored `score_version`; integrity penalty | Implemented |
| Integrity | Browser events, on-device camera face check, blocked copy-paste, plus server-side analysis (speed, paste share, cross-candidate similarity, AI-phrase and style shift) | Implemented |
| Leaderboards | Global and per-domain ranking recomputed on read | Implemented |
| Search | Natural-language semantic search with filters; keyword mode when only the stub embedder is active | Implemented |
| Recommendations | Feed from saved searches, hiring preferences and recent searches | Implemented |
| Marketplace | Bids with salary range and perks, accept/decline/withdraw, interview confirmation, notifications with read state | Implemented |
| Anonymity | Name and AI-written summaries hidden until the viewing recruiter has sent a bid | Implemented |
| Reputation | Response rate, median response time, ratings, per company | Implemented |
| Recruiter evidence | Full transcript, code with test results, communication analysis, technical report | Implemented |

### 3.3 Non-functional requirements

- **Security:** production refuses to start with the default JWT secret, with demo login enabled, or with the code runner enabled; rate limits on authentication and AI endpoints; the client cannot choose the AI provider in production.
- **Performance:** interactive requests below one second on a local setup; report generation dominated by model latency.
- **Reliability:** AI failures must not block an interview; failed reports can be retried; duplicate report jobs are prevented.
- **Privacy:** no phone numbers or e-mail addresses are exposed to recruiters before a bid; embedding text excludes the candidate's name.
- **Maintainability:** database changes through Alembic migrations; automated tests for each module.

### 3.4 Traceability to the proposal

| Proposal feature | Where delivered |
| --- | --- |
| 1. AI skill assessment (chat interviewer, adaptive logic, anti-cheat, skill tagging) | Sections 4.2, 4.5, 5.2, 5.3 |
| 2. Ranking and scoring (weighted score, GitHub scraper, leaderboards, recalculation) | Sections 4.3, 5.4; GitHub scraper out of scope |
| 3. Vector matching (semantic search, embeddings, recommendation feed) | Sections 4.4, 5.5 |
| 4. Reverse marketplace (bids, anonymity, bid management, reputation) | Sections 4.6, 4.7, 5.6 |
| 5. Evaluation reporting (performance summary, code verification, transcript and sentiment) | Section 5.7 |

[TEAM INPUT] Add use-case diagrams and the numbered requirement IDs from `SRS.md`.

---

## 4. System design

The architecture is described in `docs/fyp/ARCHITECTURE.md` (layers, deployment, entity-relationship diagram). This chapter explains the design decisions.

### 4.1 Architecture overview

- **Presentation layer:** Next.js and TypeScript with Tailwind CSS and Zustand. A student portal (`/dashboard/student/...`) and a company portal (`/dashboard/company/...`). A route guard checks token and role.
- **Gateway:** on Vercel, `vercel.json` routes the frontend and serves the backend under `/_/backend`. This plays the role of the proposal's API gateway; it is described in `docs/DEPLOYMENT.md`.
- **Application layer:** FastAPI with routers for authentication, profiles, onboarding, assessments, evaluations, integrity, search, invites and bids, notifications, leaderboard, recommendations.
- **Data layer:** PostgreSQL with the pgvector extension for relational and vector data, managed by Alembic migrations 0001 to 0013.
- **External services:** DeepSeek for evaluation and follow-ups. Embeddings are computed locally, so no external embedding service is used.

[TEAM INPUT] Insert the architecture and ER diagrams from ARCHITECTURE.md.

### 4.2 Adaptive interviewer

A session is created with a plan of questions chosen by role and difficulty from the question bank (486 generated plus 48 curated questions, specified in `backend/data/question_bank/SPEC.md`). Questions do not repeat for a candidate while alternatives exist.

After a text, scenario, system-design or communication answer, a decider returns a decision: ask a follow-up or continue. The decision has four fields: whether to ask, the follow-up text, an internal reason and the concepts targeted. Two deciders implement the same interface:

- **LangChain decider.** A prompt template, the DeepSeek chat model and structured output into the decision schema. It is used when a DeepSeek key is configured. The system prompt asks for a follow-up when an answer is vague, sounds memorised, skips an expected concept or makes a claim worth probing, and forbids revealing the expected answer.
- **Heuristic decider.** Used when no key is configured. It asks the question's own follow-up template, or a generated prompt naming missing concepts, when the answer has fewer than 60 words or covers fewer than half of the expected concepts.

Rules that keep the interview predictable: at most one follow-up per question and at most three per session; a follow-up never has its own follow-up; any error or timeout returns "no follow-up", so the interview never blocks. The mode is set by `FOLLOW_UP_MODE` (`auto`, `llm`, `heuristic`, `off`). Follow-ups are persisted as session questions, so refresh, resume and report generation include them.

### 4.3 Scoring: the Verified Score

```
Verified Score = clamp( 0.70 x AI_assessment + 0.30 x GPA_0_100 - integrity_penalty , 0, 100 )
```

**AI assessment score.** From the per-answer evaluation, five components are averaged over the session and combined:

```
AI_assessment = 0.35 x technical + 0.25 x problem_solving + 0.15 x reasoning
              + 0.15 x system_design + 0.10 x code_quality
```

Communication clarity is measured and shown but is part of the AI-assessed evidence, not a separate term of the Verified Score. Deterministic caps (Section 5.3) limit the score of weak answers regardless of the model's grade.

**GPA term.** The candidate states a GPA and a scale of 4, 5 or 10. The score is `GPA / scale x 100`. GPA and scale are mandatory: assessment start, report generation and publishing are refused without them. There is no neutral fallback value, so omitting the GPA cannot raise a score. The GPA is self-reported and is labelled as such in the recruiter view. [TEAM INPUT] Decide whether to ask for a transcript upload as future work.

**Integrity penalty.** The integrity score (100 minus the summed penalties of recorded events, floored at 0) is mapped to a penalty:

| Integrity score | Penalty |
| --- | --- |
| 90 to 100 | 0 |
| 75 to 89 | 3 |
| 60 to 74 | 8 |
| below 60 | 15 |

**Why 70/30.** The proposal weights were 50% AI, 30% GitHub and 20% GPA. With GitHub analysis removed, the remaining weights keep their ratio (50:20 = 71.4:28.6), rounded to 70:30. This is a pragmatic change, not an empirically derived optimum. [TEAM INPUT] Add a sensitivity discussion if the supervisor requires one.

Every report stores a `score_version` (currently `v2_70ai_30gpa`) so older reports remain explainable. Changing a candidate's GPA re-scores existing reports (`test_gpa_change_rescores_existing_reports`).

### 4.4 Semantic matching: embeddings and pgvector

Each published candidate has an embedding built from the target role, skills, technology stack, assessment-derived skill tags and report strengths, with the candidate's name removed. Scores, GPA, availability and weaknesses are left out on purpose, because they carry no meaning for a sentence encoder and are applied in ranking instead (`test_embedding_text_excludes_candidate_name`). The model is `BAAI/bge-small-en-v1.5`, a 384-dimension BERT-architecture sentence encoder, run locally through fastembed (ONNX, no PyTorch). Queries are embedded with the model's query instruction.

Vectors are stored in a fixed-width `vector(384)` column. Migration `0009_pgvector_384.py` creates an HNSW index with cosine operations, and the search query orders by the pgvector `<=>` cosine distance. Because bge-small cosine similarities fall roughly between 0.35 (unrelated) and 0.85 (strong match), a calibration maps this band to a 0 to 100 "semantic match" percentage.

The ranking combines the semantic percentage with other evidence:

```
Final match = 0.55 x semantic + 0.30 x verified_score + 0.10 x role_fit + 0.05 x availability
              - integrity_risk_penalty        (clean 0, low 2, moderate 6, high 12)
```

If only the stub embedder is active (no model), the API reports `keyword` mode honestly instead of claiming semantic matching. The recommendation feed reuses the same search for each saved search, hiring preference and recent query, weighted 0.75 on the semantic match and 0.25 on the verified score.

### 4.5 Integrity analysis

Two sources are combined.

1. **Browser events** reported by the client: tab visibility, window blur, inactivity, copy and paste. The client no longer chooses severity; the server assigns it by event type. Paste and drop are blocked in the answer fields, and copy and cut are blocked anywhere on the interview page except the candidate's own answer fields and the code runner output, which stay copyable; each blocked attempt is still recorded (with `blocked: true`) and the candidate sees a notice. A blocked paste does not count toward the paste-heavy check.
   - **Camera face check.** After a consent step ("Turn on camera" or "Continue without camera"), a MediaPipe face detector (BlazeFace short-range model) runs in the browser once per second. It raises an event when no face is seen for 3 seconds, more than one face for 2 seconds, or the face is turned away for 3 seconds. The model and runtime are served by the app itself, so no internet is needed. Only the event type, a count and a duration are sent; no video, frame, image or face point leaves the device or is stored. If the camera is declined, refused, unavailable or stops, a "camera off" event is recorded and the integrity score is capped at 80 for the session; the interview continues. Limits: the face check was tested only with a fake camera (a moving test pattern, in which the detector sometimes reports a face) and a plain grey stream used for the "no face" case, never a real face, so face present, two faces and facing away need a hand check on a real camera; the camera cannot see a second screen, a phone below the camera or someone off-camera; detection is weaker in poor light. Details and worked examples are in `docs/INTEGRITY.md`.
2. **Server-side analysis**, which a candidate cannot disable:
   - fast-response anomaly: more than 15 characters per second sustained over at least 300 characters;
   - paste-heavy answers: at least half of the text, and at least 200 characters, arrived by paste;
   - cross-candidate similarity: token 5-shingle Jaccard similarity of 0.85 or more with another candidate's answer to the same bank question;
   - AI-text patterns: stock assistant phrases, or a sharp style shift between the candidate's own answers.

Each signal is stored as an integrity event and returned as reviewable evidence in the report. These are heuristics. They support a human reviewer and are not proof of misconduct.

### 4.6 Anonymity

Candidates can choose to stay anonymous until a bid. Profiles contain no gender or photo, so anonymity covers what exists: the full name, the identifying links (LinkedIn, portfolio, resume) and the AI-written summaries, from which the candidate's name is scrubbed. A recruiter sees an alias of the form "Candidate #A1B2C3" until that recruiter has sent a bid to the candidate. Reveal is per recruiter: another recruiter who has not bid still sees the alias. Redaction is done in the server serialisers used by search, leaderboard, recommendations and candidate pages, not in the browser.

### 4.7 Marketplace and reputation metrics

A bid contains the proposed role, interview mode, a salary range, perks and a message. States: pending, accepted, declined, withdrawn; the recruiter confirms an interview after acceptance. Every transition creates a notification with a read flag.

Company reputation metrics, computed on read over the last 90 days (`bid_service.py`):

| Metric | Definition |
| --- | --- |
| Bids in the last 90 days | Number of bids the company created in the window |
| Accepted bids | Bids in the window with status accepted |
| Response rate | Accepted bids for which the company confirmed the interview, divided by accepted bids, as a percentage; undefined (not zero) when there are no accepted bids |
| Median response time | Median hours from the candidate's acceptance to the company's confirmation |
| Average rating, review count | Mean of ratings that candidates give after an interview, and the number of reviews |

The definition measures whether companies follow through on candidates who say yes. It does not measure how quickly a company sends bids or whether it hires. [TEAM INPUT] Confirm this definition with the supervisor, since the proposal said only "Response Rates".

### 4.8 Leaderboards

The leaderboard is computed on read from each candidate's latest published, visible report, globally or per domain (frontend, backend, full stack, AI/ML, database, general). Ties break by verified score, then AI score, then earlier report, then report ID, so ordering is deterministic. Nothing stores a rank, so a retake, GPA change or visibility change moves the rank immediately.

---

## 5. Implementation

Paths are relative to the repository. The backend is in `backend/app`, the frontend in `src/app`.

### 5.1 Platform and authentication

- FastAPI application and routers: `backend/app/main.py`, `backend/app/api/routes/` (`auth.py`, `profiles.py`, `onboarding.py`, `assessments.py`, `evaluations.py`, `integrity.py`, `search.py`, `invites.py`, `recruiter_marketplace.py`, `notifications.py`, `leaderboard.py`, `recommendations.py`, `embeddings.py`, `saved_candidates.py`, `activity.py`, `health.py`, `ai.py`).
- Settings and production guards: `backend/app/core/config.py` (`validate_runtime_settings`). JWT and password hashing: `backend/app/core/security.py`. Rate limiting middleware: `backend/app/core/rate_limit.py`.
- Models in `backend/app/models/` (user, profile, assessment, evaluation, integrity, marketplace, semantic, rag). Migrations in `backend/alembic/versions/` (0001 to 0013).
- Frontend: Next.js pages under `src/app/` (login, signup, onboarding, student and company dashboards), API clients in `src/lib/api/`, route guard `src/components/auth/auth-guard.tsx`. The demo-data fallback is off by default (`NEXT_PUBLIC_DEMO_FALLBACK=false`).

### 5.2 Assessment module

- Session planning and answer handling: `backend/app/services/assessment_service.py`. Question bank loading: `question_bank_seed.py`, data in `backend/data/question_bank/*.json` (six roles: frontend, backend, full stack, AI/ML, database, general; 81 questions per role per generation run, specified in `SPEC.md`).
- Retrieval-augmented rubric selection: `rag_dataset.py`, `rag_ingestion_service.py`, `rag_retrieval_service.py`.
- Follow-up logic: `interviewer_chain.py` (LangChain `ChatDeepSeek` with structured output, heuristic decider, `build_follow_up_decider`, `decide_follow_up`).
- Coding questions: `code_execution_service.py` (Python only, denylist and empty child environment, disabled by default; not a sandbox).
- Interview user interface: `src/app/dashboard/student/interview/page.tsx` and `prep/page.tsx`.

### 5.3 Evaluation and scoring

- Providers: `ai_provider.py`, `deepseek_provider.py`, `ai_provider_factory.py` (plus OpenRouter, Gemini and NVIDIA providers retained from earlier phases), health and audit helpers `ai_provider_health.py`, `ai_call_audit.py`.
- Report generation in one batch call, caps for weak answers, JSON repair, frozen session questions, and background jobs with a generation lock: `evaluation_service.py`; optional Redis lock and cooldown: `redis_service.py`.
- Verified Score: `scoring_service.py` (`calculate_verified_score`, `normalize_gpa`, `integrity_penalty`, `SCORE_VERSION`).
- Skill tags with evidence question IDs: `skill_tags_service.py`.
- Communication and confidence analysis from text signals (hedging versus decisive language, sentence length, structure): `communication_analysis_service.py`. The evaluator's own `confidence` field is the grader's certainty and is never presented as the candidate's confidence.

### 5.4 Integrity

`integrity_service.py` (browser and camera events, camera-off cap), `integrity_analysis_service.py` (server-side checks), `src/lib/face-check/face-tracker.ts` and `use-face-check.ts` (on-device face check), `src/components/interview/camera-consent.tsx`, `backend/app/api/routes/integrity.py`, `backend/app/models/integrity.py`.

### 5.5 Matching, search and recommendations

- Embedding providers (stub, Gemini, local fastembed, fallback wrapper): `embedding_provider.py`. Candidate embedding build: `candidate_embedding_service.py`.
- Search, calibration, final match score and pgvector query: `candidate_search_service.py`; vector column type: `backend/app/db/vector_type.py`.
- Recruiter-facing search endpoint, dashboard and shortlist: `recruiter_marketplace_service.py`, `routes/recruiter_marketplace.py`. UI: `src/app/dashboard/company/search/page.tsx`.
- Recommendation feed: `recommendation_service.py`, `routes/recommendations.py`.
- Leaderboard: `leaderboard_service.py`, UI `src/app/dashboard/company/leaderboard/page.tsx`.

### 5.6 Marketplace

- Bids, accept/decline/withdraw, confirmation, reviews, reputation: `bid_service.py`, `marketplace_service.py`, `routes/invites.py`. Notifications: `notification_service.py`, `routes/notifications.py`.
- Anonymity: `identity_service.py` (alias, per-recruiter reveal set, name scrubbing of text).
- UI: candidate requests `src/app/dashboard/student/requests/page.tsx`, company offers `src/app/dashboard/company/offers/page.tsx`, candidate view `src/app/dashboard/company/candidate/page.tsx`, visibility settings `src/app/dashboard/student/visibility/page.tsx`.

### 5.7 Reporting and recruiter evidence

The recruiter report page (`src/app/dashboard/company/candidate/report/page.tsx`) shows the AI summary, strengths and weaknesses, per-question feedback, skill tags, integrity evidence, the full transcript (`transcript_service.py`), code answers with the results of server-run tests, and the communication analysis. Only code runs performed by the server count as verified; a candidate's claim of passing tests does not.

### 5.8 Tooling and process

Python 3.x, FastAPI, SQLAlchemy 2, Alembic, pytest; Next.js, TypeScript, Playwright. Development followed weekly sprints (Agile), and the audit-driven phases 0 to 9 were delivered as stacked pull requests. [TEAM INPUT] Add the sprint history, Gantt chart and the division of work with dates.

The 486 generated questions were written with a Gemini-based assistant from `SPEC.md`, then validated for schema and duplicates by script. They have not been reviewed by a human and are marked unreviewed in the data.

---

## 6. Testing and evaluation

Details and per-file coverage are in `docs/fyp/TEST_REPORT.md`. This chapter summarises.

### 6.1 Strategy

Unit and API tests with pytest on SQLite and a stub AI provider; a PostgreSQL lane (`pytest -m postgres`) that applies Alembic migrations to a fresh pgvector database; a `slow` lane that runs the real embedding model; an HTTP smoke script (`backend/scripts/smoke_e2e.py`); and Playwright browser tests (`e2e/`).

### 6.2 Results

| Lane | Result |
| --- | --- |
| Backend default lane | 316 passed |
| PostgreSQL and real-model lanes | 5 passed |
| Playwright | 2 of 2 passed |

### 6.3 Performance

Measured locally on Docker PostgreSQL with a stub AI provider:

| Operation | Local | October (remote Neon, live LLM) |
| --- | --- | --- |
| Assessment start | 0.15 to 0.21 s | 4 to 10 s |
| Answer submit | about 0.09 s | 4 to 10 s |
| Report generation | 0.43 to 0.61 s | 3 to 5 min |
| Recruiter search | 0.10 to 0.15 s | not measured |

The October delays came from remote database round trips and model response time, not from slow application code. The local numbers therefore show small application overhead; they are not a prediction of hosted latency with a live model.

### 6.4 Semantic search evidence

With the local model and live data, paraphrased queries ranked the expected role first: an interface and accessibility query ranked Frontend, a server-side services query ranked Backend or DevOps, and a machine learning and retrieval query ranked AI/ML. A real-model test asserts the backend case. This is a sanity check on a small data set, not a retrieval benchmark.

### 6.5 Security tests

Nine code-runner escape routes are rejected; the child process receives no secrets; production startup fails for the default JWT secret, a short secret, enabled demo login and an enabled code runner; authentication is rate limited (the 31st request in a minute returns 429); and anonymity holds across two recruiters in both a backend test and a browser test.

### 6.6 Not verified

A live DeepSeek run and a hosted Vercel and Neon run were completed on 3 December 2026 (TEST_REPORT.md, "Live AI run" and "Hosted run"). Load testing, cold-start measurement and a study of evaluation consistency across many candidates have not been done (TEST_REPORT.md, Section 9).

---

## 7. Results and discussion

### 7.1 What works

- The complete flow runs end to end: a candidate registers with GPA, takes an adaptive assessment, receives a Verified Score and report, publishes, and is found by a recruiter through a paraphrased natural-language query; the recruiter bids with salary terms; the candidate is notified and accepts; the recruiter confirms and the company's response rate updates.
- The Verified Score formula is explicit, versioned and testable; its inputs are visible in the report.
- Semantic search is genuine: real sentence embeddings are stored in PostgreSQL and searched with an HNSW index, and the API states which mode produced a result.
- Anonymity is enforced on the server, per recruiter, and covers names in free text.
- Security fixes found by the audit (code runner exposure, default secrets, ungated demo login, missing route guard, client-chosen severity, unlimited endpoints) were closed and have tests.

### 7.2 Against the objectives

| Objective | Outcome |
| --- | --- |
| AI interviewer for technical topics | Delivered as an adaptive, form-based interview with LLM or heuristic follow-ups. It is not a streaming chat or voice interview. Live-model quality unverified. |
| Fair ranking from test results and academic record | Delivered; GitHub history excluded by decision. Fairness is not evaluated empirically. |
| Dashboard for companies to search and bid | Delivered, with semantic search, bids with terms, recommendations and leaderboards. |

[TEAM INPUT] Add screenshots of each major page and a user walk-through.

### 7.3 Limitations

1. **Stub versus live AI.** All automated results and latencies use a deterministic stub. Question-following quality, evaluation consistency and follow-up usefulness with DeepSeek have not been measured. LLM graders can be inconsistent and biased toward fluent text. [CITATION NEEDED]
2. **Integrity signals are heuristics.** The camera face check was tested only with a fake camera, so detection of a real face, a second person and a turned head still needs a hand check; it is weaker in poor light, cannot see a second screen or someone off-camera, and a modified client can skip it. Typing speed, paste share, similarity and stock-phrase matching can flag honest candidates (fast typists, people who write notes elsewhere and paste them) and miss careful cheating. They are presented as evidence for a reviewer, not as proof, and the penalty is capped at 15 points. No false-positive study was done.
3. **Unreviewed question bank.** 486 of 534 questions were machine-generated and not reviewed by a person; their difficulty labels and rubric wording may be uneven.
4. **In-process rate limiter.** Counters are held in memory per process; they do not coordinate across several instances.
5. **Code runner is not a sandbox.** It is off by default, Python only and refused in production. A real sandboxed judge is future work.
6. **Self-reported GPA.** GPA contributes 30 percent of the score and is not verified.
7. **Small-scale evidence.** Search quality, ranking fairness and usability were checked on small seeded data without user studies.
8. **Weights are a decision, not a finding.** The 70/30 split follows from removing a term, not from validation against hiring outcomes.
9. **Hosting not exercised.** Dependency size and time limits were checked on paper only.

### 7.4 Threats to validity

Single-team development and testing, seeded rather than real users, and a stub provider mean the results demonstrate functional correctness and low application overhead, not hiring effectiveness. [TEAM INPUT] If a pilot with real students or recruiters is possible, describe it here.

---

## 8. Conclusion and future work

### 8.1 Conclusion

HirdUp implements a reverse talent marketplace in which a candidate's standing comes from an adaptive technical assessment and academic record rather than a self-written profile, and recruiters discover and bid on candidates through semantic search while candidates may stay anonymous until a bid. The proposal's core was delivered with documented scope changes: GitHub analysis was removed and the score reweighted to 70/30; DeepSeek with LangChain replaced Gemini; PostgreSQL with pgvector and a local BERT-architecture embedding model replaced Pinecone and hosted embeddings. The suite of 316 default tests, 5 PostgreSQL and real-model tests and 2 browser tests passes. The full flow was verified with a live model on the hosted deployment; load behaviour and evaluation consistency at scale remain to be studied.

### 8.2 Future work

From the defense deck's future scope and the limitations above:

1. **Deeper visual proctoring** beyond the built face check (for example gaze tracking, or the EfficientNet-based model in the proposal). [CITATION NEEDED: EfficientNet.] Requires privacy and bias review and a false-positive study.
2. **Static code analysis of GitHub repositories**: commit history, repository complexity and documentation quality, restoring the proposal's third score term.
3. **Financial bidding**: bids with escrow or payment features, which need legal and payment-provider work.
4. **Mobile applications** for candidates and recruiters.
5. **Messaging** between candidates and recruiters after a bid is accepted; **password reset** by e-mail.
6. **Sandboxed code judge**: containers or a hosted judge service (for example Judge0 or Piston) with memory, time and network limits, and more languages.
7. **Live evaluation study**: run the full flow with DeepSeek, measure agreement between model grades and human graders, and tune prompts.
8. **Human review of the question bank** and calibration of difficulty from candidate data.
9. **Shared rate-limit storage** (Redis) and a hosted load test.
10. **Transcript or institution verification** of GPA.
11. **Retrieval benchmark** with human relevance judgements, and tuning of the final match weights.

---

## References

[CITATION NEEDED] The reference list is intentionally empty. Add sources for each marked statement: competitor platforms, LLM-as-a-judge and adaptive testing, Sentence-BERT, BERT, BGE, HNSW, pgvector, LangChain, DeepSeek, EfficientNet, online proctoring and plagiarism detection, two-sided matching markets. [TEAM INPUT] Choose the citation style required by the department.

## Appendices (to be added)

- A. Software Requirements Specification (`docs/fyp/SRS.md`) [TEAM INPUT]
- B. Architecture and ER diagrams (`docs/fyp/ARCHITECTURE.md`) [TEAM INPUT]
- C. Test report (`docs/fyp/TEST_REPORT.md`)
- D. Deployment runbook (`docs/DEPLOYMENT.md`)
- E. Screenshots and user walk-through [TEAM INPUT]
- F. Sprint plan and Gantt chart [TEAM INPUT]
