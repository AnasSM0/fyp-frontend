# HirdUp: AI-Driven Reverse Talent Marketplace

Final Year Project, BS Computer Science, Mohammad Ali Jinnah University (MAJU).
Supervisor: Miss Syeda Aimen Naeem.

Students prove their skills once in an adaptive AI technical interview, receive a
Verified Score and evidence-linked skill tags, and publish a profile. Companies
discover them through semantic search, leaderboards and a recommendation feed, then
send interview **bids** with salary and perks. Students compare bids, accept or
decline, and can stay anonymous until a company bids.

## What is implemented

| Area | Highlights | Code |
| --- | --- | --- |
| Adaptive AI interview | 534-question bank by role and difficulty; follow-up questions built on the candidate's own answer (DeepSeek via LangChain, heuristic when keyless) | `backend/app/services/assessment_service.py`, `interviewer_chain.py` |
| Integrity | Browser events, an on-device camera face check (events only, no video stored), blocked copy-paste, plus server-side checks: answer speed, paste share, code similarity across candidates, AI-style writing (`docs/INTEGRITY.md`) | `integrity_service.py`, `integrity_analysis_service.py` |
| Evaluation & scoring | AI report per answer; **Verified Score = 0.70 × AI assessment + 0.30 × GPA − integrity penalty** (GPA required) | `evaluation_service.py`, `scoring_service.py` |
| Skill tags | Skills verified in the assessment, each linked to the questions that showed it | `skill_tags_service.py` |
| Semantic matching | Local BERT embeddings (`BAAI/bge-small-en-v1.5`, 384-d) + pgvector HNSW; recruiters search in plain language | `embedding_provider.py`, `candidate_search_service.py` |
| Leaderboards | Global and per-domain rankings, recalculated on every read | `leaderboard_service.py` |
| Recommendations | Feed from saved searches, hiring preferences and recent searches | `recommendation_service.py` |
| Bids | Salary range, perks, interview window; accept/decline, compare, withdraw, confirm interview | `bid_service.py` |
| Anonymity | Name and summaries hidden from every recruiter until they bid | `identity_service.py` |
| Notifications | Bids, responses, interview confirmations, new candidates matching saved searches | `notification_service.py` |
| Reputation | Company follow-up rate, response time and candidate reviews | `bid_service.py` |
| Recruiter evidence | Full transcript with follow-ups, server-verified code runs, communication and confidence analysis, printable technical report | `transcript_service.py`, `communication_analysis_service.py` |

Scope changes approved for the FYP: GitHub analysis removed; DeepSeek instead of
Gemini/OpenAI; pgvector instead of Pinecone; messaging and password reset out of
scope. See `docs/fyp/TRACEABILITY.md`.

## Stack

Next.js 16 (App Router, TypeScript, Tailwind v4) · FastAPI · SQLAlchemy 2 + Alembic ·
PostgreSQL 16 + pgvector · DeepSeek + LangChain · fastembed (ONNX) · pytest · Playwright.

## Run locally

Requirements: Node.js 22, Python 3.12, Docker Desktop.

```powershell
npm ci
Copy-Item .env.example .env.local
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env        # then set DEEPSEEK_API_KEY
docker compose up -d db
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.seed.demo_accounts
.\.venv\Scripts\python.exe -m app.seed.question_bank
.\.venv\Scripts\python.exe -m app.seed.rag_documents import data/rag/xlr8hire_core_rag_dataset.json --no-embeddings
.\.venv\Scripts\python.exe -m app.seed.search_demo_data
.\.venv\Scripts\python.exe -m app.seed.rebuild_embeddings
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload   # drop --reload for the demo (one worker, see docs/RUNNER.md)
```

In another terminal, from the repository root: `npm run dev`. The app runs on
http://localhost:3000 and the API docs on http://localhost:8000/docs.

Without a DeepSeek key, start the API with `DEFAULT_AI_PROVIDER=stub ALLOW_STUB_EVALUATION=true AI_REQUIRED_FOR_EVALUATION=false`
for a clearly labelled keyless rehearsal.

## Code runner (live demo)

Coding questions run against hidden tests in locked Docker containers (Python,
JavaScript, TypeScript, Java, C++ and SQL). Start Docker Desktop, build the images once
with `.\.venv\Scripts\python.exe scripts\build_sandbox_images.py` (from `backend`), then
start the API (for the demo without `--reload`): it warms the container pool and the
SQL sandbox. `/health` reports
`"code_runner": "ready"` when Docker answers and every image is built. Start order,
timings, demo preparation and troubleshooting: `docs/RUNNER.md`.

## Tests

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q                       # unit + API (SQLite)
.\.venv\Scripts\python.exe -m pytest -q -m "postgres or slow"  # pgvector, migrations, real embedding model
.\.venv\Scripts\python.exe scripts/smoke_e2e.py                # API happy path with latency
cd ..
npm run test:e2e                                               # Playwright, needs both servers running
```

## Documentation

- `docs/DEPLOYMENT.md`: Vercel + Neon deployment runbook
- `docs/GRADING.md`: AI grading accuracy record (gold sets, results, known limits, how to rerun)
- `docs/INTEGRITY.md`: camera face check and copy-paste blocking (what is checked and stored, the score and 80 cap, known limits, demo script)
- `docs/fyp/`: SRS, architecture and ER diagrams, requirements traceability, test report, thesis draft, defense deck outline
- `docs/archive/`: earlier planning notes and handoffs (historical)

## Security notes

Production (`APP_ENV=production` or Vercel) refuses to start with the default JWT
secret or demo login enabled. Candidate code runs only in single-use Docker containers
with no network, capped memory, CPU and processes, a read-only root and a non-root
user. Hosts without Docker (Vercel) set `CODE_RUNNER_BACKEND=off`.
