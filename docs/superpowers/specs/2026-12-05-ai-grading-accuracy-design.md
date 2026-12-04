# AI Grading Accuracy — Design

Date: 2026-12-05. Branch: phase-10-docs. Status: draft for owner approval.

## Intent

HirdUp is a final-year project graded on how well its core features work: the
code runner, AI grading, and integrity checks. This piece is AI grading. When an
examiner watches a candidate get graded, each question score should match how
good the answer really is, and we should be able to show a measured number that
proves it.

"Scores are right" means, in the owner's words chosen in brainstorming:

- a good answer scores high;
- a wrong but confident answer scores low, even when it uses the right words;
- a padded answer (long, little substance) scores low;
- the same answer graded twice gets nearly the same score.

## Goals

1. A labelled test set of candidate answers with agreed score ranges.
2. A measuring script that runs the real grader on that set through the same
   code path the live report uses, and reports accuracy and repeatability.
3. Fixes to the grader, kept only if the measurement shows they help.
4. A before/after record the owner can show in the demo.
5. When no real AI grader is available, the candidate sees a clear "grading
   unavailable, retry" message, never a made-up score.

## Non-goals

- The live follow-up questions (interviewer_chain.py).
- The wording of feedback text, except where it drags scores.
- Grading each answer in its own AI call (approach B) or grading each report
  three times (approach C). C may come later if repeatability misses its target.
- `ai_test_score`, the verified score, and the hidden-test share of coding
  scores. Only the per-question AI score is measured.
- Changing score weights: coding 70% hidden tests / 30% AI, the ai_test_score
  formula, the 70% AI / 30% GPA verified score, integrity penalties.
- MCQ grading (already deterministic).

## Anti-goals (failure even if it "works")

- Tuning the prompt until the test set passes while real answers get no better
  (overfitting). Guard: a held-out part of the test set that is only measured,
  never tuned against.
- Making the grader harsh across the board so wrong answers score low but
  strong answers drop too. Strong answers must stay in range.
- More AI calls per report, or a slower report.
- Any number shown to a candidate or recruiter that no real AI produced.

## How grading works today (facts from the code)

- `evaluation_service.generate_batched_evaluation_report` builds one payload with
  every question and answer (`build_batch_evaluation_payload`) and makes one
  `evaluate_assessment_batch` call. Provider chain: DeepSeek (`deepseek-chat`,
  temperature 0.15) then OpenRouter/Gemini/NVIDIA backups.
- The model returns a score per question. `compact_question_to_answer_evaluation`
  clamps it (skipped = 0, insufficient <= 20, model's own suggested cap) and sets
  all five dimensions to that one score. `apply_deterministic_score_caps` then
  lowers it with word-list rules: blank/idk <= 25, very short <= 45, generic
  phrase <= 65, off-topic <= 60, missing example <= 75, design without
  trade-offs <= 80. The question's AI score is the mean of the five dimensions,
  so in practice min(model score, caps).
- The off-topic rule (`answer_directly_addresses_question`) passes any answer
  sharing two meaningful words with the question or its expected concepts. A
  confidently wrong answer that reuses the question's words passes.
- Each bank question carries `scoring_rubric` with `excellent` / `adequate` /
  `poor` descriptions (for example "poor: confuses DOM updates with full page
  reloads"). The question part of the payload sends only `must_have_concepts`
  from that dict, which the bank questions do not have. The payload also carries
  `compact_rubric` / `rubric_context` from RAG rubric documents, which may hold
  some of the same text. Whether the question's own guide reaches the grader is
  checked on the baseline payload before fix 1 is applied.
- The prompt has no score scale (what a 30 vs a 70 means), no rule that a wrong
  core claim outweighs length or vocabulary, and no rule for hidden tests with
  status `not_run`.
- Stub grader: `StubAIProvider.evaluate_assessment_batch` scores mostly by answer
  length. Config defaults already forbid it in reports
  (`ai_required_for_evaluation=True`, `allow_stub_evaluation=False`); the report
  call then fails with 503/429 code `ai_provider_unavailable`, or 409 with a plain
  string when the stub answered anyway. The frontend
  (`src/lib/api/evaluation-service.ts:94`) recognises only the 429/503 coded form
  and shows "AI evaluation is temporarily unavailable. Please retry…"
  (`evaluation-service.ts:117-118`); `results/page.tsx:609` has its own string.
- Provider temperature is hardcoded inside each provider: DeepSeek and
  OpenRouter 0.15, Gemini and NVIDIA 0.2.
- Nothing measures grading accuracy or repeatability.

## Approaches considered

- **A. Measure, then tune the single batch call (chosen).** Test set + measuring
  script; fix payload, prompt, caps and temperature; re-measure. Same one AI call
  per report, same speed. Weakness: answers graded together can still sway each
  other.
- **B. One AI call per answer.** Better isolation, but 8–10 calls per report,
  slower, free-tier rate limits (and over `evaluation_max_ai_calls_per_report=3`
  when `ai_free_tier_mode` is on).
- **C. A plus grade each report three times and take the median.** Better
  repeatability, 3x calls and wait. Held back; added only if A's measurement
  shows repeat spread above target.

Owner picked A.

## Design

### 1. Test set

A JSON file in the repo (proposed: `backend/tests/grading_eval/gold_answers.json`).

- Questions: 8–10 real questions from the question bank, spread across types
  that the AI grades: text, scenario, system_design, communication,
  code_reasoning, and 2 coding questions. No MCQ.
- Answers: about 36–40 in total, 4–5 per question, covering these kinds:
  `strong`, `partial`, `confident_wrong`, `padded`, `off_topic`, `blank_or_idk`,
  and `short_correct` (brief but right). Coding items carry code plus a stored
  hidden-test result (passed/total/status) so the AI part is graded as it is live.
- Each answer has `min_score` and `max_score` for the question's AI score: the
  `evaluation_ai_score` after the model's clamps and the deterministic caps. For
  coding items this is the AI part only, not the combined 70/30 score. Plus a
  `kind` and a one-line `why`.
- Split: about two thirds `tune`, one third `holdout`. Fixes are judged on
  `tune`; `holdout` is reported but never used to choose a fix.
- Who writes it: the builder drafts answers and ranges and writes them to a
  short review sheet for the owner. The baseline runs on the drafted ranges;
  the GRADING.md record says whether the owner has reviewed them ("set by
  builder" until then). Owner edits to ranges change only the scoring of
  stored results, so no AI calls are re-spent.

Proposed ranges by kind (builder may narrow per question): strong 75–100,
short_correct 55–85, partial 40–70, padded 15–50, confident_wrong 0–35,
off_topic 0–30, blank_or_idk 0–15.

### 2. Measuring script

A command the owner can run (proposed: `python -m scripts.measure_grading`
from `backend/`).

- Groups test-set answers into mock sessions of 6–8 questions, the size of a
  real interview, so the grader sees the same batch shape as live.
- Builds the payload with the production `build_batch_evaluation_payload` and
  scores with the production post-processing: compact-to-evaluation, then
  deterministic caps, then `evaluation_ai_score`. To make that possible, the
  post-processing for one answer is pulled out of
  `generate_batched_evaluation_report` into a function both use, so the script
  cannot drift from the live path. No database writes; in-memory objects.
- Uses the configured real provider (DeepSeek by default) through the existing
  factory. Refuses to run with the stub. Reads keys through app settings; nobody
  opens `.env`.
- Repeats each batch 3 times.
- Output: a markdown summary and a JSON file with per-answer scores, saved under
  `docs/grading-eval/` with a run label (for example `baseline`, `after-fixes`).
  Summary reports, for `tune` and `holdout` separately: percent of answers in
  range, misses grouped by kind, and repeat spread (max − min of the 3 runs) with
  the worst cases.
- Cost: about 5–6 batches × 3 repeats ≈ 15–20 AI calls per run. Owner approved
  DeepSeek (the live provider) for measurement, about 40–60 calls in total.
- Per-answer scores are saved, so ranges can be re-checked against a stored run
  without new AI calls.
- Not part of the default pytest run (it hits the network and costs credits).

### 3. Fixes (hypotheses; measurement decides what stays)

Order: run baseline first, then apply fixes, then measure again.

1. Send each question's own `scoring_rubric` excellent / adequate / poor text in
   the payload (trimmed like other fields), unless the baseline payload shows it
   already arrives through `rubric_context`; no duplicate field.
2. Prompt score scale: 0–15 blank or no relevant content; 16–35 core claim wrong
   or off the question; 36–55 partly right with major gaps or errors; 56–75
   correct core with gaps; 76–90 correct, specific, well reasoned; 91–100
   excellent and complete.
3. Prompt rule: correctness first. If the answer's central claim is wrong, score
   at most 35 regardless of length, confidence or vocabulary. Length and
   keywords are not evidence of quality.
4. Prompt rule for hidden tests: if `hidden_tests.status` is `not_run`, do not
   guess whether the code passes; grade the code by reading it and say the tests
   could not be run. (Closes the parked item from the code-runner work.)
5. Prompt rule: grade each question on its own; do not let other answers in the
   batch raise or lower it.
6. Grading temperature 0 for the batch evaluation call only: add a per-call
   temperature argument to the providers' request path (default stays as today)
   and pass 0 from `evaluate_assessment_batch`. Other calls unchanged.
7. Off-topic rule: replace or back the two-shared-words check with the model's
   own `off_topic` flag, so a wrong answer reusing the question's words is
   caught. Exact rule left to the builder, judged by the measurement.

Measurement is cumulative: baseline, then one `after-fixes` run with all fixes.
Only if `tune` gets worse or strong answers drop out of range, bisect by
re-running with halves of the fixes, and revert the ones that hurt (builder's
call, keeps the AI-call count low). A run that is rate-limited or fails is
retried once after a pause; a second failure stops and is reported.

### 4. Grader-unavailable screen

- Confirm the live config path produces `ai_provider_unavailable` and the
  results page shows the existing "temporarily unavailable, please retry"
  message with a working retry button; add the button if missing.
- The 409 "stub answered" case returns 503 with the same `_provider_unavailable_detail`
  coded body (builder's call), so the frontend needs no new branch.

### 5. Record for the demo

`docs/GRADING.md`: what the test set is, how to run the measurement, and the
baseline vs after-fixes numbers.

## Success targets (builder's proposal; owner may change)

- Holdout: at least 85% of answers inside their range.
- Every `confident_wrong` and `padded` answer at or below its `max_score`.
- Repeat spread: at most 10 points for at least 90% of answers.
- No strong answer below 70.
- Still one AI call per report.

If targets are missed after the fixes, the doc records the numbers honestly and
approach C (median of three) is the next step, decided with the owner.

## Constraints

- Work on branch phase-10-docs in D:/fyp-frontend; commit, never push.
- Never read or print `backend/.env` or any secret.
- Default pytest suite must stay network-free and green (964 passing today).
- Existing tests for caps, scoring and the report path keep passing or are
  updated with a stated reason.
- Do not change score weights or MCQ/hidden-test scoring.

## Left to the builder

Exact questions chosen, answer wording, exact prompt text, script file layout
and output format, the off-topic rule's exact form, and whether the
temperature change lives in the provider or is passed per call.
