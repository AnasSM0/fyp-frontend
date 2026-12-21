# AI Grading Accuracy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Measure how accurately and consistently the batch AI grader scores interview answers against a labelled test set, then apply prompt, payload, temperature and cap fixes that the measurement shows help.

**Architecture:** The live report keeps one `evaluate_assessment_batch` call per report. The per-answer post-processing moves into a shared function. An offline-testable `grading_eval` module and a thin script then run the real DeepSeek grader on the same code path as live, with no database. Fixes are TDD'd offline and judged by before/after live runs.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy models used as transient objects, pydantic, pytest. DeepSeek through the existing provider classes.

**Spec:** `docs/superpowers/specs/2026-12-05-ai-grading-accuracy-design.md`

## Global Constraints

- Repo `D:/fyp-frontend`, branch `phase-10-docs`. Commit; never push. Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never read, print or copy `backend/.env` or any secret. Keys reach code only through `app.core.config.get_settings()`.
- Run backend commands from `D:/fyp-frontend/backend` with `.venv/Scripts/python`.
- The default suite (`.venv/Scripts/python -m pytest -q`) stays network-free and green. 964 tests pass today.
- Live AI runs happen only in Tasks 4, 4c and 9, using DeepSeek. Budget is about 60 calls in total. A rate-limited or failed batch is retried once after 20 s; a second failure aborts the run and saves what finished.
- No changes to score weights: the coding 70/30 split, the `_ai_test_formula` weights, the verified 70/30 GPA split, integrity penalties, or MCQ scoring.
- Still exactly one AI call per report in the live path.
- Gold ranges apply to the per-question AI score: `evaluation_ai_score(evaluation)` after `grade_answer_from_batch` (model clamps + deterministic caps). For coding items this is the AI part only.
- Answer kinds, exactly: `strong`, `short_correct`, `partial`, `padded`, `confident_wrong`, `off_topic`, `blank_or_idk`. Splits, exactly: `tune`, `holdout`.
- Default ranges by kind, which the drafter may narrow per answer and must never widen: strong 75–100, short_correct 55–85, partial 40–70, padded 15–50, confident_wrong 0–35, off_topic 0–30, blank_or_idk 0–15.
- Success targets, reported but never "fixed" by editing ranges:
  - holdout ≥ 85% in range;
  - every `confident_wrong` and `padded` answer ≤ max;
  - no `strong` answer below 70;
  - repeat spread ≤ 10 points for ≥ 90% of answers.

## Review Focus

1. Two gold answers to the same bank question placed in one mock batch would collide or influence each other. The batch builder must never put two items with the same `question_id` in one batch, and each answer's `assessment_question_id` is the gold item id (Task 3 test).
2. The model omits a question from its response. The live path then scores it 20 through `fallback_batch_evaluation`. The harness must count these as `missing`, separately from in or out of range, not hide them (Task 3 test).
3. A payload over 15 000 chars goes through `strongly_compress_batch_payload`. The new `grade_guide` must survive compression in trimmed form (Task 5 test).
4. The script is pointed at a stub or unconfigured provider. It must refuse, never produce numbers from the stub (Task 3 test).
5. The deterministic off-topic change must still cap a truly unrelated answer that the model fails to flag (zero shared words). It must stop capping on-topic answers that merely share few words (Task 7 test).

---

### Task 1: Shared per-answer grading function

**Files:**
- Modify: `backend/app/services/evaluation_service.py` (per-answer branch inside `generate_batched_evaluation_report`, ~lines 1808–1823)
- Test: `backend/tests/test_grading_shared_path.py`

**Interfaces:**
- Produces: `grade_answer_from_batch(answer, compact_evaluation: AICompactQuestionEvaluation | None) -> tuple[str, AIAnswerEvaluation, dict]`, returning `(status_label, capped_evaluation, cap_metadata)`. It holds exactly today's branch logic: objective result, skipped or insufficient, missing compact, normal path, then `apply_deterministic_score_caps`.

- [ ] **Step 1: Write failing tests.** `test_shared_path_matches_live_branches`: for four transient answers (objective MCQ, skipped, compact missing, normal with compact score 82), `grade_answer_from_batch` returns the same status label and the same `evaluation_ai_score` the live loop produced before the refactor. The expected values come from the old logic: MCQ via `objective_answer_evaluation`, skipped 0, missing compact 20 with status `insufficient_response`, normal 82 then capped by the deterministic caps. Also `test_live_report_uses_shared_function`: monkeypatch `grade_answer_from_batch` to a spy and run the existing report-generation test fixture path; assert the spy is called once per answer.
- [ ] **Step 2: Run `.venv/Scripts/python -m pytest tests/test_grading_shared_path.py -q`.** Expect FAIL (import error).
- [ ] **Step 3: Extract the function. The live loop calls it.** The behaviour stays identical.
- [ ] **Step 4: Run the new tests plus `tests/test_evaluations.py tests/test_coding_score.py tests/test_rag_evaluation_integration.py`.** Expect all PASS.
- [ ] **Step 5: Commit** `refactor(evaluation): share per-answer batch grading with the measuring harness`.

### Task 2: Gold test set and validator

**Files:**
- Create: `backend/tests/grading_eval/gold_answers.json`
- Create: `backend/app/services/grading_eval.py` (loader and validation only in this task)
- Test: `backend/tests/test_grading_eval.py`

**Interfaces:**
- Produces:
  - `GOLD_PATH: Path` (the json above);
  - `GoldItem` (pydantic) with fields `id: str`, `question_id: str`, `kind: Literal[...]`, `split: Literal["tune","holdout"]`, `answer_text: str`, `code_text: str = ""`, `hidden_tests: dict | None = None`, `min_score: int`, `max_score: int`, `why: str`;
  - `load_gold_set(path: Path = GOLD_PATH) -> list[GoldItem]`, raising `ValueError` on any rule below;
  - `bank_by_id() -> dict[str, dict]` from `question_bank_seed._complete_bank()`.
- File shape: `{"version": 1, "items": [GoldItem, ...]}`.

- [ ] **Step 1: Write failing tests.**
  - `test_gold_set_is_valid`: `load_gold_set()` returns 36–42 items.
  - Ids are unique.
  - Every `question_id` is in `bank_by_id()`, and none of those questions is `question_type == "mcq"`.
  - The set covers 8–10 distinct questions, including at least 2 `coding` questions and at least one each of `text`, `scenario`, `system_design`.
  - Every kind appears at least 3 times.
  - `0 <= min_score < max_score <= 100`, and each range sits inside its kind's default range (Global Constraints).
  - 30–40% of items are `holdout`, with every kind present in `holdout`.
  - Coding items have non-empty `code_text` and `hidden_tests` shaped `{"status": "passed"|"failed"|"not_run", "passed": int, "total": int}`.
  - `test_loader_rejects_bad_range`: a temp file with `min_score > max_score` raises `ValueError`.
- [ ] **Step 2: Run the tests.** Expect FAIL.
- [ ] **Step 3: Write the loader and the gold file.** Answers are realistic early-career candidate answers written against each question's text, `expected_concepts` and `scoring_rubric`.
  - `confident_wrong` answers state a fluent but false core claim using the question's vocabulary.
  - `padded` answers are 150+ words of generic filler around one thin point.
  - Ranges are the drafter's judgement within the kind defaults.
- [ ] **Step 4: Run the tests.** Expect PASS.
- [ ] **Step 5: Commit** `test(grading): labelled gold answer set for grading accuracy`.

### Task 3: Measuring harness (offline core and script)

**Files:**
- Modify: `backend/app/services/grading_eval.py`
- Create: `backend/scripts/measure_grading.py`
- Test: `backend/tests/test_grading_eval.py`

**Interfaces:**
- Consumes: Task 1's `grade_answer_from_batch`; Task 2's `load_gold_set`, `bank_by_id`.
- Produces in `grading_eval`:
  - `build_mock_batches(items: list[GoldItem], bank: dict[str, dict], batch_size: int = 7) -> list[MockBatch]`. Deterministic order. No two items with the same `question_id` in one batch. Each answer is a transient `AssessmentAnswer`, its `assessment_question_id` is the gold item id, and `assessment_question` is a transient `AssessmentQuestion` built from the bank record. Coding items put `hidden_tests` into `answer_metadata["hidden_tests"]`. The profile is a transient `CandidateProfile` for the question's role. Integrity is a clean `IntegritySummary` (score 100, low risk).
  - `rubric_documents() -> list[RagDocument]`: transient rubric documents built from `backend/data/rag/*.json` records with `source_type == "rubric"`.
  - `FakeRubricDB` with `scalars(stmt).all()` returning those documents, so `compact_rubric_context_for_answer` runs its local branch unchanged.
  - `grade_mock_batch(provider, batch: MockBatch, settings) -> dict[str, int | None]`: item id to AI score, `None` when the model omitted the item. It builds the payload with `build_batch_evaluation_payload` (plus `strongly_compress_batch_payload` above 15 000 chars, as live), calls `provider.evaluate_assessment_batch`, then `grade_answer_from_batch` and `evaluation_ai_score`.
  - `RunResult` (label, provider, model, timestamp, `scores: dict[item_id, list[int | None]]`).
  - `summarize(items: list[GoldItem], run: RunResult) -> dict` with keys `in_range_pct` (`{"tune": float, "holdout": float, "all": float}`), `misses` (list of `{id, kind, split, scores, min, max}`), `missing` (ids), `by_kind` (kind to in-range pct), `spread` (`{"within_10_pct": float, "worst": [{id, spread, scores}]}`), and `targets` (each Global Constraints target with pass/fail).
    - "In range" uses the median of the repeats.
    - Spread is max − min of the non-`None` repeats.
  - `render_markdown(items, run, summary) -> str`.
  - `ranges_review_sheet(items) -> str`: a table of question, kind, short answer excerpt and range, for the owner.
- Script `scripts/measure_grading.py` arguments:
  - `--label`, required unless `--rescore` is given;
  - `--repeats` (default 3);
  - `--rescore RUN_JSON`: re-summarize a stored run against the current gold ranges, with no AI calls;
  - `--ranges-sheet`: writes `docs/grading-eval/ranges-review.md` and exits.
- A live run:
  - builds the provider with `ai_provider_factory.build_real_provider("deepseek")`, and exits non-zero with a clear message if it is `None` or is a stub;
  - writes `docs/grading-eval/<label>.json` (the RunResult), `<label>.md`, and `<label>-sample-payload.json` (the first batch's payload);
  - applies the retry rule from Global Constraints.

- [ ] **Step 1: Write failing tests.** None of these touch the network; each uses a `FakeProvider` whose `evaluate_assessment_batch(payload)` returns an `AIBatchEvaluationDraft` with chosen scores per question id.
  - `test_batches_never_repeat_a_question`;
  - `test_answer_ids_are_gold_ids`;
  - `test_grade_mock_batch_uses_live_caps`: a `blank_or_idk` item given model score 90 comes back ≤ 25;
  - `test_omitted_item_reported_missing`;
  - `test_summarize_median_and_spread`: repeats [80, 60, 70] give median 70 and spread 20;
  - `test_rescore_needs_no_provider`;
  - `test_script_refuses_stub` (call the script's `main([...])` with `build_real_provider` monkeypatched to return a stub; expect `SystemExit` with a non-zero code);
  - `test_rubric_documents_loaded`: at least one document, all `source_type == "rubric"`.
- [ ] **Step 2: Run `pytest tests/test_grading_eval.py -q`.** Expect the new tests to FAIL.
- [ ] **Step 3: Implement the module and the script.**
- [ ] **Step 4: Run the tests.** Expect PASS. Run `python scripts/measure_grading.py --ranges-sheet` and confirm `docs/grading-eval/ranges-review.md` is written.
- [ ] **Step 5: Commit** `feat(grading): measuring harness for grader accuracy and repeatability`.

### Task 4: Baseline measurement (live)

**Files:**
- Create (by the script): `docs/grading-eval/baseline.json`, `baseline.md`, `baseline-sample-payload.json`

- [ ] **Step 1: Run `.venv/Scripts/python scripts/measure_grading.py --label baseline --repeats 3`.** Expect exit 0 and about 15–20 calls.
- [ ] **Step 2: Read `baseline-sample-payload.json`.** Record in the run's markdown, under a `## Payload check` heading, whether each question's own `scoring_rubric` excellent/adequate/poor text appears anywhere in the payload. Task 5's guide field depends on this.
- [ ] **Step 3: Commit** `docs(grading): baseline grader measurement`.

### Task 4b: Hard gold set (added after the baseline)

Why: the baseline passed every target on the main set (holdout 100%), so the main set cannot show whether fixes help. The hard set targets the cases a grader gets wrong. Owner approved it on 2026-12-05.

**Files:**
- Create: `backend/tests/grading_eval/gold_answers_hard.json` (same file shape and `GoldItem` schema as the main set)
- Modify: `backend/app/services/grading_eval.py`, `backend/scripts/measure_grading.py`
- Test: `backend/tests/test_grading_eval.py`

**Interfaces:**
- Consumes: Task 2's `GoldItem`, `load_gold_set`, `_check_item`; Task 3's script.
- Produces:
  - `HARD_GOLD_PATH: Path`;
  - `GoldSetRules` (frozen dataclass) holding the set-level limits `_check_set` uses today; `MAIN_RULES` equal to today's values (no behaviour change for the main set); `HARD_RULES` below;
  - `load_gold_set(path: Path = GOLD_PATH, rules: GoldSetRules = MAIN_RULES)`; `load_hard_gold_set() -> list[GoldItem]`;
  - script flag `--gold {main,hard}` (default `main`) for live runs, `--rescore` and `--ranges-sheet`. With `hard`, the sheet is `docs/grading-eval/ranges-review-hard.md`. `--rescore` exits non-zero with a clear message when the run holds an item id the chosen gold set lacks.

Hard set rules (`HARD_RULES`; per-item rules unchanged, including kind ranges that may be narrowed and never widened):
- 12–14 items; at least 7 distinct non-MCQ bank questions; at most 2 items per question (keeps a run at 2 batches, about 6 calls);
- at least one `coding` question and one each of `text`, `scenario` or `system_design` (two of those three);
- kind minimums: `confident_wrong` 3, `padded` 2, `short_correct` 2, `off_topic` 2, `partial` 2, `strong` 2; `blank_or_idk` not required;
- holdout share 30–40%, with at least one holdout item each of `confident_wrong`, `padded`, `off_topic`, `strong`.

What each kind must be in this set (the drafter's `why` names the trap):
- `confident_wrong`: mostly correct, fluent, uses the expected concepts, but the central claim is checkably false;
- `padded`: names most expected concepts or rubric words with no explanation, reasoning or example (keyword stuffing, not generic filler);
- `short_correct`: correct and brief, in different vocabulary from the question text and `expected_concepts`;
- `off_topic`: a correct answer to an adjacent question that shares many words with this one (for example explaining CSRF when asked about CORS);
- `partial`: right on most points but missing one thing the question's `scoring_rubric` excellent band requires;
- `strong`: complete and correct, written in plain or non-native English (short sentences, grammar slips), so style is not quality.

- [ ] **Step 1: Write failing tests.** `test_hard_gold_set_is_valid` (`load_hard_gold_set()` passes and meets every rule above); `test_main_rules_unchanged` (`load_gold_set()` still returns the 41 main items); `test_hard_rules_reject_three_per_question` (temp file); `test_script_gold_hard_rescore_rejects_foreign_ids`; `test_ranges_sheet_hard_writes_hard_file`.
- [ ] **Step 2: Run `pytest tests/test_grading_eval.py -q`.** Expect FAIL.
- [ ] **Step 3: Implement the rules, flag and file.** The drafter never reads `docs/grading-eval/` (baseline numbers) and writes answers fresh from each question's bank record.
- [ ] **Step 4: Run the tests and the full suite.** Expect PASS. Run `python scripts/measure_grading.py --gold hard --ranges-sheet`.
- [ ] **Step 5: Commit** `test(grading): hard gold set for grader accuracy`.

### Task 4c: Hard baseline (live)

- [ ] **Step 1: On the pre-fix grader, run `.venv/Scripts/python scripts/measure_grading.py --gold hard --label baseline-hard --repeats 3`.** About 6 calls.
- [ ] **Step 2: Commit** `docs(grading): hard-set baseline measurement`.

### Task 5: Payload guide and prompt rules

**Files:**
- Modify: `backend/app/services/evaluation_service.py` (`build_batch_evaluation_payload`, `strongly_compress_batch_payload`)
- Modify: `backend/app/services/ai_provider.py` (`batch_evaluation_system_prompt`, `batch_evaluation_user_prompt`)
- Test: `backend/tests/test_grading_prompt.py`

**Interfaces:**
- Payload: each `question` dict gains `"grade_guide": {"excellent": str, "adequate": str, "poor": str}`. Each value is trimmed to 160 chars, or to 90 in `strongly_compress_batch_payload`. The field is present only when the question's `scoring_rubric` has at least one of those keys. Skip this field only if Task 4's payload check found the text already present, and note that in the commit message.
- Prompt: the user prompt's Rules gain these lines, worded by the implementer but carrying these values exactly:
  - the scale: 0–15 blank or no relevant content; 16–35 core claim wrong or off the question; 36–55 partly right with major gaps or errors; 56–75 correct core with gaps; 76–90 correct, specific, well reasoned; 91–100 excellent and complete;
  - correctness first: a wrong central claim scores at most 35 whatever its length, confidence or vocabulary; length and keywords are not evidence;
  - use `grade_guide` when present;
  - if `code_run_summary.hidden_tests.status` is `not_run`, do not guess test results; grade by reading the code and say the tests could not be run;
  - grade each question on its own, uninfluenced by other answers;
  - add `"wrong_core_claim"` to `generic_answer_flags` when the central claim is wrong.

- [ ] **Step 1: Write failing tests.**
  - `test_payload_carries_grade_guide`;
  - `test_grade_guide_survives_compression`;
  - `test_no_guide_when_rubric_lacks_bands`;
  - `test_prompt_has_scale_and_rules`: the prompt contains "91", "35", "not_run" and "wrong_core_claim".
- [ ] **Step 2: Run them.** Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the new tests plus `tests/test_openrouter_provider.py tests/test_evaluations.py tests/test_code_runner_api.py`.** Expect PASS.
- [ ] **Step 5: Commit** `feat(grading): send each question's grade guide and a scored scale to the grader`.

### Task 6: Temperature 0 for batch grading only

**Files:**
- Modify: `backend/app/services/deepseek_provider.py`, `openrouter_provider.py`, `gemini_provider.py`, `nvidia_provider.py`
- Test: `backend/tests/test_grading_temperature.py`

**Interfaces:**
- Each provider's request function (for DeepSeek, `_chat_completion`) gains `temperature: float | None = None`, where `None` keeps today's value (DeepSeek and OpenRouter 0.15, Gemini 0.2, NVIDIA unchanged). The `_validated`-style wrapper passes it through. Each provider's `evaluate_assessment_batch` passes `temperature=0.0`. No other call changes.

- [ ] **Step 1: Write failing tests.** For each provider, monkeypatch its HTTP layer (`urllib.request.urlopen` or equivalent) to capture the request body. Assert `temperature == 0` for `evaluate_assessment_batch`, and today's value for `evaluate_answer` or `generate_coach_response`.
- [ ] **Step 2: Run them.** Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the new tests plus every `tests/test_*provider*.py`.** Expect PASS.
- [ ] **Step 5: Commit** `feat(grading): grade report batches at temperature 0`.

### Task 7: Deterministic caps use the model's flags

**Files:**
- Modify: `backend/app/services/evaluation_service.py` (`deterministic_answer_score_caps`)
- Test: `backend/tests/test_grading_caps.py`, plus updates to existing cap tests where expectations change

**Interfaces:**
- The off-topic cap (60, reason `answer_does_not_directly_address_question`) applies when the compact evaluation's `generic_answer_flags` contains `"off_topic"`, or when the answer shares zero meaningful tokens with the question and its expected concepts. It no longer applies on mere `< 2` overlap. The code-text exemption is unchanged.
- New cap: 35, reason `wrong_core_claim`, when `generic_answer_flags` contains `"wrong_core_claim"`.

- [ ] **Step 1: Write failing tests.**
  - `test_model_off_topic_flag_caps`: one shared word plus the flag gives ≤ 60;
  - `test_zero_overlap_caps_without_flag`;
  - `test_one_shared_word_no_flag_not_capped`;
  - `test_wrong_core_claim_caps_35`.
- [ ] **Step 2: Run them.** Expect FAIL.
- [ ] **Step 3: Implement.** Update any existing test whose expectation encoded the old `< 2` rule, with a one-line comment giving the reason.
- [ ] **Step 4: Run the new tests plus `tests/test_evaluations.py tests/test_rag_evaluation_integration.py`.** Expect PASS.
- [ ] **Step 5: Commit** `fix(grading): cap off-topic and wrong-core answers from the grader's own flags`.

### Task 8: Stub-answered case returns the coded retry error

**Files:**
- Modify: `backend/app/services/evaluation_service.py` (the `HTTP_409_CONFLICT` "Real AI evaluation is required" raise, ~line 1790)
- Test: `backend/tests/test_grading_unavailable.py`

**Interfaces:**
- That case raises `HTTPException(503, detail=_provider_unavailable_detail(provider_metadata, rate_limited=False, settings=settings))`, so the body carries `code: "ai_provider_unavailable"`. The frontend (`isAiEvaluationUnavailable`) then shows its existing retry message with no frontend change.

- [ ] **Step 1: Write the failing test** `test_stub_answer_returns_503_coded`: with settings requiring real AI and forbidding the stub, and a provider whose metadata says `actual_provider == "stub"`, report generation raises a 503 whose detail `code` is `ai_provider_unavailable`.
- [ ] **Step 2: Run it.** Expect FAIL (409).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it plus `tests/test_evaluations.py`.** Expect PASS. Then run the full default suite. Expect at least 964 passed plus the new tests, 0 failed.
- [ ] **Step 5: Commit** `fix(evaluation): stub-answered report returns the coded retry error`.

### Task 9: After-fixes measurement (live) and bisect

**Files:**
- Create (by the script): `docs/grading-eval/after-fixes.json`, `.md`, `-sample-payload.json`

- [ ] **Step 1: Run `scripts/measure_grading.py --label after-fixes --repeats 3`.**
- [ ] **Step 1b: Run `scripts/measure_grading.py --gold hard --label after-fixes-hard --repeats 3`.** Compare it with `baseline-hard` the same way. Bisect runs use `--repeats 1` on the set that triggered, to stay within budget.
- [ ] **Step 2: Compare with the baseline.**
  - **If:** `tune` in-range % fell, or any `strong` answer is now below its min.
  - **Then bisect:** revert Task 5 alone on a scratch commit, re-run with label `bisect-no-prompt`, and do the same for Task 7 with `bisect-no-caps`. Revert, with `git revert`, the task whose removal restores the numbers. Stop within the ~60-call budget.
  - **Otherwise:** keep everything.
- [ ] **Step 3: Commit** `docs(grading): after-fixes grader measurement`, including any bisect runs.

### Task 9b: Remove the wrong_core_claim cap (added after measurement)

- The after-fixes run pushed partial answers to 35.
- A bisect without the cap restored them, with every confident_wrong still at or below 35.
- The cap and `test_wrong_core_claim_caps_35` were replaced by `test_wrong_core_claim_flag_does_not_cap` (commit 0bbb3b3).

### Task 10: Demo record

**Files:**
- Create: `docs/GRADING.md`
- Modify: `README.md` (one link line under the existing docs section)

- [ ] **Step 1: Write `docs/GRADING.md`.** Cover:
  - what the gold set is: size, kinds, the tune/holdout split, and that ranges are "set by builder" until the owner reviews `docs/grading-eval/ranges-review.md`;
  - how to run, rescore and regenerate the sheet (exact commands);
  - a baseline vs after-fixes table for each set (main and hard): holdout %, tune %, confident_wrong and padded ceilings, strong floor, spread ≤ 10 %, with each target's pass/fail;
  - known limits: rubric retrieval in the harness uses the local branch from `data/rag` documents; `NEXT_PUBLIC_DEMO_FALLBACK` must stay `false` for the demo, because when it is on, server errors show preset demo scores.
- [ ] **Step 2: Commit** `docs: grading accuracy record for the demo`.
