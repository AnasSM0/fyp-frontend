# HirdUp: Final Defense Deck

An AI-Driven Reverse Talent Marketplace (SkillBid in the March 2026 deck)
Mohammad Ali Jinnah University (MAJU), BS Computer Science
Team: Anas Shah Muhammad (backend and database), Muhammad Basir Aftab (AI logic and assessment), Kajal Kelash Parwani (UI/UX and documentation)
Supervisor: Miss Syeda Aimen Naeem

16 slides. Slides 14 and 15 are the live demo script. Evidence for every number is in `docs/fyp/TEST_REPORT.md`; the written argument is in `docs/fyp/THESIS_DRAFT.md`. Items marked [TEAM INPUT] need a screenshot, a name or a decision before the defense.

Suggested time: 20 minutes of slides plus 10 minutes of demo and questions. Who presents: [TEAM INPUT] assign slides to the three members (suggestion: Kajal slides 1 to 3 and 13; Basir slides 5, 6, 9; Anas slides 4, 7, 8, 10 to 12; all demo).

---

## Slide 1: HirdUp, a reverse talent marketplace

- Companies find verified students; students do not apply to companies.
- Verified Score from an adaptive AI assessment plus GPA.
- Semantic search, anonymous-until-bid profiles, bids with terms.
- Status: full flow works end to end, verified live on the hosted Vercel + Neon deployment with DeepSeek.

Speaker notes: Introduce the team, the supervisor and the project. State up front that the product was called SkillBid in the March deck and HirdUp since October. Say that the demo today runs with the real application and database, and say clearly whether the AI provider is the live DeepSeek model or the offline stub (see slide 14, preparation).

---

## Slide 2: The problem

- Entry-level hiring is flooded with similar resumes; skills are self-reported.
- Companies spend recruiter and engineer time screening candidates who lack the claimed skills.
- Graduates cannot show ability before an interview (the junior talent paradox).
- Gap in existing platforms: Hired.com and Turing do not target entry-level verification; LinkedIn and Rozee.pk use the student-to-company model. [CITATION NEEDED]

Speaker notes: Use the proposal's problem statement. Keep the competitor statements as the proposal made them and do not add claims we cannot source. [TEAM INPUT] Confirm the current status of each competitor before the defense and add one source line to the slide.

---

## Slide 3: The solution

- Student takes a role-specific assessment and receives a Verified Score and report.
- Recruiters search by meaning, review evidence, and send a bid (interview request with salary range and perks).
- Student can stay anonymous until a company bids.
- Company reputation (response rate, ratings) is visible to students.

Speaker notes: Walk the loop: assess, publish, discover, bid, accept, confirm. Mention the three objectives from the proposal: AI interviewer, fair ranking, dashboard to search and bid. Say that all three exist; what remains is validation with a live model and real users.

---

## Slide 4: Architecture

- Next.js and TypeScript frontend with student and company portals; route guard by role.
- FastAPI backend: auth, assessment, evaluation, integrity, search, bids, notifications, leaderboard, recommendations.
- PostgreSQL with pgvector (HNSW) for relational and vector data; Alembic migrations 0001 to 0013.
- DeepSeek (via LangChain) for follow-ups and evaluation; embeddings run locally.

Speaker notes: Show the diagram from `ARCHITECTURE.md` [TEAM INPUT]. Explain that the proposal's API gateway is realised by Vercel routing (`vercel.json`) and that the proposal's Pinecone was replaced by pgvector so there is one database and no external vector service. Hosting is planned on Vercel and Neon but has not been exercised (slide 12).

---

## Slide 5: Verified Score

- Verified Score = 0.70 x AI assessment + 0.30 x GPA (0 to 100) - integrity penalty.
- GPA is required and normalised from the student's 4, 5 or 10 point scale; there is no neutral fallback.
- Integrity penalty by integrity score: 90 and above 0; 75 to 89 minus 3; 60 to 74 minus 8; below 60 minus 15.
- AI assessment = 0.35 technical + 0.25 problem solving + 0.15 reasoning + 0.15 system design + 0.10 code quality; weak answers are capped deterministically.

Speaker notes: Explain the change from the proposal's 50 AI / 30 GitHub / 20 GPA. GitHub analysis was removed from scope, and the remaining 50:20 ratio was rounded to 70:30. Be honest that 70:30 is a decision, not an empirical result. Each report stores `score_version` so older reports stay explainable, and changing the GPA re-scores reports (test `test_gpa_change_rescores_existing_reports`). Expected question: "Is GPA self-reported?" Answer: yes, it is labelled as such; transcript verification is future work.

---

## Slide 6: Adaptive AI interviewer

- After each text, scenario, design or communication answer, one decision: ask a follow-up or continue.
- With a DeepSeek key: LangChain chain with structured output. Without a key: heuristic (answer under 60 words or under half the expected concepts covered).
- Limits: one follow-up per question, three per session, never a follow-up to a follow-up.
- Any provider error means no follow-up; the interview never blocks.

Speaker notes: The proposal promised that the AI analyses the previous answer and probes deeper. The chain prompt asks for a follow-up when an answer is vague, memorised-sounding, skips a concept or makes a claim worth probing, and forbids revealing the answer. Question bank: 486 generated plus 48 curated questions across six roles; the generated ones are not human-reviewed. A live DeepSeek run has not yet been done, so quality of live follow-ups is unmeasured. Follow-ups are stored with the session and appear in the report.

---

## Slide 7: Semantic search

- Local BAAI/bge-small-en-v1.5 (BERT architecture, 384 dimensions) via fastembed; no API key.
- Stored in PostgreSQL pgvector with an HNSW cosine index; queried with `<=>`.
- Final match = 0.55 semantic + 0.30 verified score + 0.10 role fit + 0.05 availability - integrity risk (0/2/6/12).
- Evidence: paraphrased queries rank UI and accessibility to Frontend, server-side services to Backend/DevOps, ML and retrieval to AI/ML.

Speaker notes: Contrast with keyword search, which needs shared words. The earlier version used a hash stub that was not semantic; it was replaced. The API reports "keyword" mode honestly if the model is not available. Evidence is a small seeded data set, not a benchmark, and we say so. Candidate names are excluded from the embedding text.

---

## Slide 8: Marketplace: bids, anonymity, reputation

- Bid carries role, interview mode, salary range, perks and message; states pending, accepted, declined, withdrawn; recruiter confirms the interview.
- Notifications with read state for each transition.
- Anonymity: name and AI summaries replaced by "Candidate #XXXXXX" until the viewing recruiter has bid; enforced on the server, per recruiter.
- Reputation (90 days): response rate = accepted bids that the company confirmed / accepted bids; median hours to confirm; average rating.

Speaker notes: Profiles hold no gender or photo, so there is nothing further to hide; the deck's "name, gender, photo" became name and AI summaries. Another recruiter who has not bid still sees the alias (Playwright test `anonymity.spec.ts`). The response-rate definition measures follow-through on candidates who said yes; it does not measure hiring. Also mention global and domain leaderboards, computed on read so ranks update immediately, and the recommendation feed from saved searches, hiring preferences and recent searches.

---

## Slide 9: Integrity

- Browser events (tab switches, paste) plus server-side checks the candidate cannot disable.
- Camera face check in the browser (MediaPipe): no face for 3 s, more than one face for 2 s, facing away for 3 s. Only events are sent; no video or images are stored.
- Paste and drop are blocked in answers and copy is blocked anywhere on the interview page except the candidate's own answers and the code runner output; each attempt is recorded.
- Camera declined or stopped: the interview continues and integrity is capped at 80.
- Server checks: typing speed above 15 characters per second, paste share of at least half, similarity of 0.85 or more to another candidate's answer (5-shingle Jaccard), stock AI phrases or style shift.
- Output is reviewable evidence in the report and a penalty of at most 15 points.
- Signals are heuristics: evidence for a reviewer, not proof of cheating.

Speaker notes: The audit found that severity was chosen by the client, so a candidate could downgrade their own events; severity is now assigned by the server. The code runner is off by default, uses an empty child environment, rejects nine tested escape routes, and is refused in production; it is not a sandbox. No false-positive study has been done. The deck's EfficientNet-based proctoring was not built. A smaller on-device face detector was built instead. It was tested only with a fake camera, so the owner hand-checks face, two faces and facing away on the demo laptop before the demo. It cannot see a second screen or someone off-camera. Details: `docs/INTEGRITY.md`.

---

## Slide 10: Testing results

- Backend default lane: 316 passed (SQLite, stub AI). PostgreSQL and real-model lanes: 5 passed. Playwright: 2 of 2 passed.
- PostgreSQL lane applies migrations to a fresh pgvector database; Playwright runs candidate to recruiter to accept in the browser.
- Local latency (Docker Postgres, stub AI): assessment start 0.15 to 0.21 s, answer submit about 0.09 s, report 0.43 to 0.61 s, search 0.10 to 0.15 s.
- October (remote Neon, live LLM): 4 to 10 s per request, 3 to 5 min per report.

Speaker notes: Explain that the difference is remote database round trips and model response time, not a code optimisation, and that local figures with a stub do not predict hosted latency with a live model. Security tests: code runner escape routes, production startup refusal for default JWT secret, demo login or code runner enabled, rate limits (31st login request in a minute returns 429), and anonymity across two recruiters. Full per-file table is in `TEST_REPORT.md`.

---

## Slide 11: Scope changes since the proposal

- GitHub analysis: out of scope; score reweighted 50/30/20 to 70/30.
- LLM: Gemini replaced by DeepSeek orchestrated with LangChain.
- Vector store: Pinecone replaced by PostgreSQL pgvector (HNSW); embeddings are local BERT-architecture (bge-small, 384-d).
- Anonymity covers name and AI summaries; messaging and password reset out of scope.

Speaker notes: Justify each change in one sentence: GitHub scraping was deferred to keep the core verifiable; DeepSeek was already integrated and cheaper; pgvector keeps one database and avoids an external service; the local model needs no key. [TEAM INPUT] State the date and form of the supervisor's approval of these changes.

---

## Slide 12: Limitations and what is not yet verified

- Verified live (3 Dec): hosted Vercel + Neon with DeepSeek, score 80, report in 12.8 s, Playwright 2 of 2.
- Not verified: load testing, cold starts, evaluation consistency across many candidates.
- Question bank: 486 of 534 questions machine-generated and unreviewed; rate limiter is in-process; code runner is not a sandbox; GPA is self-reported.
- Integrity heuristics and search quality were not evaluated against human judgement at scale.

Speaker notes: State these before the examiners find them. For each item, say what will close it: a load test, a consistency study over many live evaluations, and a human review of the bank. [TEAM INPUT] Update this slide with any item completed before the defense.

---

## Slide 13: Future work

- Deeper visual proctoring (gaze tracking); static code analysis of GitHub repositories.
- Financial bidding; mobile apps (from the deck's future scope).
- Messaging and password reset; sandboxed code judge in containers.
- Live evaluation study, human review of the bank, transcript verification of GPA, shared rate-limit storage.

Speaker notes: Prioritise: first the live evaluation study and the hosted run, then the sandboxed judge, then GitHub analysis (restores the proposal's third score term), then proctoring (needs consent and bias review). Financial bidding needs legal and payment-provider work and is the furthest from the current system.

---

## Slide 14: Live demo script (part 1: preparation and candidate)

Before the defense (30 minutes earlier):

1. Start Docker PostgreSQL (pgvector), then backend: `uvicorn app.main:app --port 8000` from `backend/`. Run `alembic upgrade head`.
2. Backend `.env`: `ENABLE_DEMO_LOGIN=true`, `EMBEDDING_PROVIDER=local`, `RAG_EMBEDDING_PROVIDER=local`. For live AI set `DEFAULT_AI_PROVIDER=deepseek` and `DEEPSEEK_API_KEY`. Without a key use the keyless rehearsal settings from `docs/DEPLOYMENT.md` (stub AI) and tell the audience.
3. Frontend: run a production build, not the dev server. The dev server compiles each page on first visit (10 to 15 s) and shows Next.js dev badges. In PowerShell: `$env:NEXT_PUBLIC_DEMO_FALLBACK="false"; npm run build`, then `npm run start -- --port 3100`. `NEXT_PUBLIC_*` values are fixed at build time, so rebuild after changing them; with fallback off a dead backend cannot show fake data. The port must be listed in the backend's `CORS_ORIGINS` (the default lists only 3000).
4. Pre-create one published candidate and one recruiter account (do not rely on creating them live); open two browser windows, one signed in to each, plus a third profile for a second recruiter.

Click path, candidate (window A):

1. Open `/login`, sign in as the candidate (or use the demo candidate button).
2. Open `/onboarding` only if showing profile entry: point out GPA and GPA scale as required fields.
3. Go to `/dashboard/student`, click "Start AI Assessment" (opens `/dashboard/student/interview/prep`), then "Start Assessment".
4. In `/dashboard/student/interview`, give a deliberately short answer to a text question, submit, and show the inserted follow-up question; then give a thorough answer to the next question and show that no follow-up appears.
5. Finish the session, open `/dashboard/student/results`: show the AI score, GPA term, integrity penalty and the Verified Score computed as 0.70 x AI + 0.30 x GPA minus penalty. Show skill tags.
6. Publish the profile from the results page, then open `/dashboard/student/visibility` and switch on the anonymity toggle.

Speaker notes: Narrate which provider is active. If the live provider is slow, use the previously generated report and say so (progress report contingency rule: label rehearsed data clearly). Do not use pre-baked data without saying it. Rehearse the short-answer example beforehand: with the heuristic decider an answer under 60 words normally triggers a follow-up; with DeepSeek the follow-up text will differ and may not appear. [TEAM INPUT] Verify the exact button labels against the build before the defense.

---

## Slide 15: Live demo script (part 2: recruiter, bid, anonymity, reputation)

Click path, recruiter (window B):

1. Open `/login`, sign in as recruiter. Land on `/dashboard/company`: point to "Recommended verified talent".
2. Open `/dashboard/company/search`. In the search box (placeholder "e.g. AI ML FastAPI RAG") type "someone who builds accessible user interfaces" and click "Search". Show the label "Semantic vector match (BERT embeddings + pgvector)", the match percentage, and that the anonymous candidate appears as "Candidate #XXXXXX".
3. Try a second paraphrase: "built scalable server-side services" and show that Backend candidates rank first.
4. Open `/dashboard/company/leaderboard`: switch the domain filter and show ranks.
5. Open the candidate (`/dashboard/company/candidate?candidateId=...`): show the alias, skill tags, integrity evidence, then open the report page to show transcript, code results and communication analysis.
6. Click "Invite to Interview"; enter salary range (for example 150000 and 200000), perks "Laptop, Mentorship", then "Send Interview Request". The button changes to "Invite Sent".
7. Switch to window C (second recruiter) and open the same candidate: the name is still hidden.
8. Switch to window B again: the candidate's real name is now visible to this recruiter.

Click path, back to candidate (window A):

9. The notification bell shows one unread notification. Open `/dashboard/student/requests`: the bid shows "PKR 150,000 - 200,000 / month" and the perks and the company's reputation. Click "Accept".

Click path, recruiter again (window B):

10. Open `/dashboard/company/offers`, open the "Accepted" tab, click "Confirm interview". The page shows "Interview confirmed".
11. Show the company's reputation: response rate 100 percent for this company (API `GET /api/v1/recruiter/reputation`, or the reputation display where shown). [TEAM INPUT] Confirm where the reputation appears in the UI.

Fallback if the browser flow fails: run `python scripts/smoke_e2e.py` from `backend/` and show the per-step latency output; or run `npx playwright test` and show 2 passed.

Speaker notes: Total time about 8 minutes. The point to land: the recruiter found the candidate without any shared keyword, the anonymity held for the second recruiter, the bid carried real terms, and the reputation metric updated from the actual events. If asked "Is this live AI?", answer according to what the provider was in step 2 of the preparation.

---

## Slide 16: Questions and answers

- Summary: full reverse-marketplace flow delivered; 316 + 5 + 2 automated tests passing, hosted live run passed; remaining gaps stated openly.
- Likely questions and short answers are in the notes.
- Thank you.

Speaker notes: Prepared answers.
- Why 70/30? GitHub was removed, so the proposal's 50:20 ratio of AI to GPA was rounded to 70:30; it is a decision, not a fitted value.
- Why not Pinecone? One database for relational and vector data is simpler and sufficient at this scale; pgvector with HNSW gives an indexed nearest-neighbour search.
- Is the semantic search really BERT? The model is BAAI/bge-small-en-v1.5, a BERT-architecture sentence encoder with 384 dimensions, run locally.
- Can candidates cheat? Some ways remain. Server-side heuristics flag speed, paste, similarity and stock AI phrases; they are evidence, not proof. The camera face check and copy-paste blocking add to this, but cannot see a second screen or someone off-camera.
- Is the LLM grading fair? Not yet evaluated against human graders; deterministic caps limit the worst cases; a live evaluation study is the first future task.
- Why is it fast now when it took minutes in October? Remote database latency and LLM time, not code; we do not claim a code speed-up.
- What if the recruiter learns the name some other way? Redaction is server-side in every recruiter serializer, and embedding text excludes the name; names inside free text are scrubbed.
- What is out of scope? GitHub analysis, messaging, password reset, financial bidding, mobile apps, gaze tracking.
- What is the code runner risk? It is not a sandbox; it is off by default and production refuses to start with it enabled.
