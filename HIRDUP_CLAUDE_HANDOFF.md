# HirdUp Full Proposal Status and Claude Handoff

2 December 2026

## Full project brief

HirdUp, presented as SkillBid in the proposal defense, is an AI-driven reverse talent marketplace for students and fresh graduates. Candidates complete a conversational technical assessment, receive an evidence-backed score and publish a profile. Recruiters discover ranked talent, compare assessment evidence and send bids for interviews. The full proposal also calls for GitHub-based scoring, global and domain leaderboards, personalized matching, pre-bid anonymity, bid comparison, company reputation and notifications.

**The full project is about 43% implemented.** The assessment counts 18 product features from the proposal and five architecture and final-delivery commitments. Three of the 23 checkpoints are implemented, 14 are partial and six are open. Each implemented checkpoint earns one point and each partial checkpoint earns half a point. The resulting 10 of 23 points measure feature coverage. The 15 October progress report records completion of the initial 30% milestone. The earlier 75% estimate measured the narrower demo checklist.

The working foundation includes signup and onboarding, an assessment using preselected questions, AI report generation, database-backed recruiter search, shortlists and interview requests. The largest new work is answer-driven interviewing, GitHub scoring and real leaderboards, followed by richer bids, anonymity, reputation, and recruiter evidence.

## Source of scope and working checkout

- Use the March written proposal, especially **Objectives**, **Features of Project**, **Architectural Design**, and **Project Plan**, for the full scope. Source file `Final Year Project Proposal.docx`.
- Slides 4, 6, 8 and 10 of the defense deck clarify the scoring formula, MVP and later extensions. The written proposal includes basic company reputation. The deck places reputation after the MVP, so it remains in the full-project checklist unless an approved scope revision says otherwise. The deck describes EfficientNet-based proctoring, deep static analysis, a full financial bidding system and native mobile apps as future extensions. The written bid feature is an interview request with a preliminary salary range or perk. Source file `SkillBid_FYP_Proposal_Defense.pptx`.
- The October progress report establishes the milestone status, performance problems, question-bank target and expected submission documents. The November abstract describes the later HirdUp design and use of pgvector and OpenRouter. Source files `HirdUp_Progress_Report.docx` and `HirdUp Abstract.docx`.
- Start from the latest GitHub `master` or a newer verified team checkout. The implementation status and baseline checks below refer to commit `0708987b2149fa22e4be6dc79f218a9aa7bea783`. [HirdUp source at audited commit](https://github.com/AnasSM0/fyp-frontend/tree/0708987b2149fa22e4be6dc79f218a9aa7bea783)

## Proposal requirements and current status

Implemented means the capability exists in the source and its normal path is wired for that checkpoint. Partial means a working part exists and material proposal behavior is pending. Open includes placeholder-only behavior and final artifacts whose completion could not be verified. File references are relative to the source root.

| Area | Proposal commitment | Status | Current implementation and gap |
| --- | --- | --- | --- |
| Assessment | Dynamic natural-language LLM interview | Partial | The interview supports chat-style, written and code responses. The question sequence is assembled at session start and AI is used for evaluation and coaching. The conversational interviewer remains to build. |
| Assessment | Follow-ups based on the previous answer | Partial | `backend/app/services/assessment_service.py` selects questions by role and difficulty. Answer submission advances the frozen plan. Add an answer-specific follow-up path. |
| Assessment | Integrity, plagiarism and response patterns | Partial | Browser events, timing and integrity scoring exist. Add and validate the proposal’s response-pattern and code/text similarity checks, with evidence available for review. |
| Assessment | Automated proficiency tags after the interview | Open | Profile skills and report strengths exist. Persist granular assessment-derived tags backed by question, answer or code evidence. |
| Ranking | Verified Score with 50% assessment, 30% GitHub and 20% GPA | Partial | `backend/app/services/scoring_service.py` uses 60% assessment, 20% profile/project metadata, 10% communication and 10% academics, with an integrity deduction. Implement the proposal weights with real inputs and document the score version. |
| Ranking | GitHub contribution and code quality analysis | Open | Resume parsing can detect GitHub links. The checkpoint requires API-backed evidence for commits, repository complexity and documentation, with a reproducible quality rubric. |
| Ranking | Global and domain-specific leaderboards | Open | `src/app/dashboard/company/leaderboard/page.tsx` uses static candidate lists and local shortlist state. Build rankings from published and eligible reports. |
| Ranking | Dynamic ranking after new project evidence and retakes | Partial | New assessment reports and publication can update scores used in discovery. Add refreshes for new GitHub evidence and a persistent ranking used by both leaderboard views. |
| Matching | Semantic search in the recruiter portal | Partial | `GET /api/v1/recruiter/candidates/search` is database-backed and returns `keyword_fallback`. Wire the portal to vector ranking and label the actual mode in result cards. |
| Matching | Profile and job/query embeddings with cosine similarity | Implemented | `POST /search/candidates` and `backend/app/services/candidate_search_service.py` already compare candidate and query embeddings with cosine similarity. Defaults use stub embeddings. Live embedding and PostgreSQL proof still belong in release testing. |
| Matching | Recommendations based on hiring preferences and saved search criteria | Partial | The recruiter dashboard fetches real candidates for a fixed query. A search history model exists. Add saved preferences and a recruiter-specific recommendation feed. |
| Marketplace | Interview bids with preliminary salary or perks | Partial | Interview requests persist and appear in both accounts. The older invite model supports `salary_range`. The current v1 composer sends role, mode and message, and the v1 service sets salary to null. Add bid terms to the active API and UI. |
| Marketplace | Optional anonymous profiles before a verified bid | Open | Candidates can control publication and visibility. Published profiles expose names, and the response model lacks a bid-dependent identity policy. Add candidate opt-in and server-side identity controls. |
| Marketplace | Track, compare, accept and decline bids | Partial | Candidate Requests and the recruiter tracker list persisted statuses. The candidate dashboard supports Accept and Decline. Add these controls to Requests and let candidates compare bid terms there. |
| Marketplace | Company reviews and response rates | Open | Candidate-facing employer reviews, ratings and computed company response metrics remain to build. |
| Reporting | AI-generated technical performance summary | Implemented | Stored evaluation reports show strengths, growth areas and scores. The recruiter profile renders a compact summary and question feedback. |
| Reporting | Verifiable assessment code snippets | Partial | Code answers are stored and evaluated, with an optional Python-only runner. Add recruiter-facing excerpts with evidence for correctness and efficiency in the authorized report view. |
| Reporting | Recruiter transcript, communication and confidence analysis | Partial | Answers, transcript evidence and communication scores exist. Recruiters have a short feedback preview. Build authorized access to the complete transcript and clearly labeled communication analysis. |
| Foundation | Role-specific portals, JWT and persistent data | Implemented | Next.js candidate and recruiter portals, FastAPI role guards, SQLAlchemy and PostgreSQL/pgvector storage are in place. |
| Delivery | Real-time bid and new-candidate notifications | Partial | Activity events and counts persist. Add role-scoped alerts for incoming bids and suitable newly eligible candidates, with read state. |
| Delivery | Hosted HTTPS application and API routing | Partial | Database Compose, migrations, CORS and a Vercel routing configuration exist. The October report describes Neon connectivity. Validate the deployed HTTPS frontend, API gateway and routing, PostgreSQL/pgvector and any load-balancing topology required for sign-off. |
| Delivery | Integration, regression, performance and final rehearsal | Partial | Automated checks and a keyless smoke test cover the foundation. Full proposal acceptance, live-provider and pgvector runs, performance measurements and final regression coverage remain. |
| Delivery | Final academic submission materials | Open | The proposal, progress report and abstract are available. Verify or complete the final SRS, architecture and testing documents, thesis or final report, project timeline and presentation. |

## Implementation sequence for Claude

### 1. Recover the baseline and settle scoring and scope

Open `CLAUDE.md` and `AGENTS.md`. Review the proposal alongside the current source before relying on older phase notes. Confirm any formally approved deviations in scoring, anonymization or stack. Use the written 50/30/20 formula as the starting requirement. Document where the implemented modular FastAPI, pgvector and provider interface fulfill the proposed design and which choices need supervisor sign-off. Reproduce the working candidate-to-recruiter path on a clean test database. Fix the inconsistent eligibility rule between Results, Profile Visibility and the publish API before adding new discovery paths.

### 2. Complete the assessment and evidence model

Use the existing assessment session, answers, rubrics and provider interface. Persist bounded natural-language turns and answer-driven follow-ups so retry and session resume preserve the same questions. Keep question and answer IDs stable for reports and tagging. Produce evidence-linked skill tags and validate integrity and plagiarism signals on labeled test cases. Surface signals as reviewable evidence. Expand and measure deduplicated role/difficulty coverage. The current bank seeds 48 questions. The RAG dataset has 105 records, including 46 questions and coding tasks. The October plan targets about 500 questions, with randomized selection and reduced repetition. Verify resume corrections before save and measure assessment-start, question-fetch, answer-submit and report-ready times on the chosen deployment.

### 3. Build GitHub scoring and live ranks

Use candidate-provided public repository references. Store when and what was analyzed, a defined quality rubric and the evidence for the three normalized score inputs. Handle unavailable GitHub or GPA evidence according to an explicit, tested policy. Use score versions so older reports remain understandable after a rubric change. Back the global and domain leaderboards with published eligible reports, deterministic ties and pagination. Recalculate after a retake, new repository evidence or a visibility change. Add tests for the exact weights and for rank changes.

### 4. Finish recruiter matching and recommendations

Reuse the vector service in the recruiter portal and keep the shortlist, report and invite metadata that the cards need. Keep query and candidate embeddings on compatible model versions and dimensions, and rebuild stored embeddings when needed. Preserve filters, sort, pagination and publication/privacy checks. Verify a paraphrased job description ranks a relevant candidate. Label both vector and keyword results accurately. Persist saved search criteria and preferences and use them for the recommendation feed, scoped to each recruiter.

### 5. Complete bids, identity and employer reputation

Extend the active invite flow with role, preliminary compensation and perks, secure state transitions, and candidate-side comparison and actions. Add an opt-in pre-bid anonymous view. Enforce identity reveal in the backend under the agreed verified-bid rule across search, detail, recommendations, leaderboards and report views. Redact evidence that identifies the candidate before reveal. Add in-app alerts, candidate reviews tied to real interactions and response rates computed from documented event definitions and date windows. Test two recruiters against one anonymous candidate to prove their permissions and state stay separate.

### 6. Complete reporting, deployment and submission

Add the concise technical report, verified code excerpts, and permission-scoped transcript and communication analysis. Keep private report data behind dedicated role and ownership checks. Align published score, tags, snippet evidence and report view with the same report version. Validate PostgreSQL/pgvector and a real configured model over the hosted path, including report retries, stale jobs, latency and two-account acceptance. Preserve a clearly labeled keyless rehearsal. For public hosting, use a unique JWT secret, restrict demo login and keep the subprocess code runner disabled unless suitable isolation is in place.

Update the README and finalize the SRS, architecture and data diagrams, test evidence, final thesis/report, schedule and defense presentation. Link each proposal requirement to a working feature, an acceptance result or an approved scope update. Use the October report’s observed issues as baseline leads. It recorded roughly 4–10 seconds for assessment requests and 3–5 minutes for reports. Remeasure before reporting current performance.

## Local setup and checks

Clone the source into a new folder. With Node.js 22 and Python 3.12, run these commands from its root and then from `backend/`.

```powershell
git clone https://github.com/AnasSM0/fyp-frontend.git hirdup-final
Set-Location hirdup-final
npm ci
Set-Location backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (-not (Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
docker compose up -d db
```

Set `DATABASE_URL`, `JWT_SECRET_KEY`, `CORS_ORIGINS` and the provider configuration in `backend/.env`. Wait for the database to be healthy. Use the following commands from `backend/` to prepare the demo and start the API.

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.seed.demo_accounts
.\.venv\Scripts\python.exe -m app.seed.question_bank
.\.venv\Scripts\python.exe -m app.seed.rag_documents import data/rag/xlr8hire_core_rag_dataset.json --no-embeddings
.\.venv\Scripts\python.exe -m app.seed.search_demo_data
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Set `NEXT_PUBLIC_API_BASE_URL=http://localhost:8000` and `NEXT_PUBLIC_DEMO_FALLBACK=false` in the frontend `.env.local` for API verification. Start `npm run dev` from the source root. The API exposes `/health` and `/docs` on port 8000. The current backend defaults to DeepSeek and requires a real provider for evaluation. Set and check a supported live provider for final proof. For a separate keyless rehearsal only, set `DEFAULT_AI_PROVIDER=stub` and `ALLOW_STUB_EVALUATION=true`. Recruiter pages still need the backend. Live embedding configuration is separate from evaluation configuration.

| Verification | Result |
| --- | --- |
| GitHub `master` frontend | TypeScript and production build passed. Lint passed with 14 warnings. |
| GitHub `master` backend | 242 pytest tests passed with one dependency deprecation warning. Python compilation passed. |
| GitHub `master` RAG and migrations | 105 RAG records validated and 48 curated questions seeded in disposable SQLite. Alembic generated PostgreSQL SQL through `0007_rag_documents`. |
| Earlier recovered-worktree smoke test | In a disposable SQLite environment with stub AI, a fresh candidate finished an assessment and got a report. A recruiter found and shortlisted a separate seeded candidate, sent a request and saw the acceptance after reloading in a separate session. |
| Remaining release verification | Apply migrations on live PostgreSQL/pgvector and run the full proposal scenario with real AI and embedding providers. |

## Full project acceptance

- A fresh candidate completes onboarding, links a public GitHub project and submits GPA evidence. The interviewer follows up on a specific answer, and the assessment produces evidence-linked tags and a traceable 50/30/20 score.
- Publication makes the eligible candidate appear in the appropriate global and domain views. A retake or new repository assessment changes the ranking according to the documented rubric and retains earlier score evidence.
- A separate recruiter uses a natural-language job description and saved preferences to discover the same candidate through the vector path. Search, recommendations and reports respect the candidate’s visibility and anonymity choices.
- Two companies can submit bids with terms. The candidate receives alerts, compares bids, and accepts or declines from Requests. The correct recruiter sees the status and gains only the authorized identity and report access. Verify reviews and company response metrics against recorded events.
- The authorized recruiter can view the candidate’s technical report, relevant code and communication evidence. The hosted run uses PostgreSQL/pgvector and a real provider. Record authorization, failure/retry, regression, resume parsing and performance results alongside the final FYP documents.

## Prompt to give Claude

```text
Complete the full HirdUp Final Year Project against the March written proposal and the requirements table in this handoff. The October 30% milestone is already recorded as complete. Start from the current GitHub master or a newer verified team checkout, read CLAUDE.md and AGENTS.md, and confirm the baseline before making changes.

Implement the remaining commitments in the order above. Reuse the working portals and services. Track each proposal requirement to source changes and acceptance evidence. Include conversational follow-ups, assessment-derived skill tags, GitHub scoring and real leaderboards, semantic discovery and personalized recommendations, full interview bidding, pre-bid privacy, company reputation, notifications, and recruiter evidence.

Finish with a live PostgreSQL/pgvector and AI-provider rehearsal, a separate labeled keyless rehearsal, updated setup and documentation, the final FYP submission checklist, and a concise record of tests and any supervisor-approved scope changes.
```
