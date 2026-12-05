# Grading accuracy record

This page records how well the AI per-question grader agrees with human-labelled answers, what was changed to improve it, and where it still falls short. It was written from the stored run files in `docs/grading-eval/`.

## Summary

- On the main gold set the grader was already close to ceiling before any fix (97.6% of answers in range). The fixes did not raise that number. The final state matches the baseline on accuracy.
- Repeatability gain was measured on the hard set only: items identical across all 3 repeats rose from 5/14 to 9/14, mean spread fell from 3.0 to 1.4 and max spread from 10 to 5. On the main set it was essentially unchanged (mean 1.3 to 1.3, max 8 to 8; 25/41 to 30/41 identical, partly because the since-removed cap clamped mutation-partial to 35, 35, 35). The final kept state was measured with 1 repeat only, so its repeatability was not measured.
- On the hard set, the grader gets confident-wrong, off-topic, strong, padded and short-correct answers right. It does not reliably score partial answers: two of them come out above their range.
- All ranges are "set by builder" until the owner reviews them (see Known limits).

## What is measured and why

The grader gives each answer a score from 0 to 100. A grader that is wrong in a few specific ways would hurt candidates or recruiters, so each labelled answer has a range its score should land in, and the harness checks four targets:

| Target | Rule |
|---|---|
| holdout_in_range | at least 85% of holdout answers land in their range |
| wrong_and_padded_at_most_max | every confident_wrong and padded answer scores at or below its range maximum |
| no_strong_below_70 | no strong answer scores below 70 |
| spread_within_10 | the spread between repeats is 10 points or less for at least 90% of answers |

The score measured is the per-question AI score after the live clamps and deterministic caps. "In range" uses the median of the repeats.

## The gold sets

Both sets live in `backend/tests/grading_eval/`. Each item is one answer to one real question-bank question, labelled by kind. Each item is marked `tune` (used while changing the grader) or `holdout` (kept aside to check the result).

| Set | File | Items | Tune | Holdout |
|---|---|---|---|---|
| main | `gold_answers.json` | 41 | 26 | 15 |
| hard | `gold_answers_hard.json` | 14 | 9 | 5 |

Kinds in the main set: strong, short_correct, padded, confident_wrong, blank_or_idk, partial, off_topic. The hard set holds the harder cases: confident_wrong, off_topic, strong, padded, short_correct and partial answers on topics where a surface read is easy to get wrong.

Ranges sit inside per-kind defaults (for example strong 75-100, short_correct 55-85, padded 15-50, confident_wrong 0-35, off_topic 0-30, partial 40-70); individual ranges may be narrower than the kind default (for example props-partial 40-65). They were never widened to make a run pass. They are "set by builder": the builder chose them, and the owner has not yet reviewed them. The review sheets are `docs/grading-eval/ranges-review.md` (main) and `docs/grading-eval/ranges-review-hard.md` (hard).

## Results

All runs used DeepSeek (`deepseek-chat`). Run files are in `docs/grading-eval/` as `NAME.json` (data) and `NAME.md` (report).

| Run | Gold set | Code state | Repeats | Tune | Holdout | All | Spread <= 10 |
|---|---|---|---|---|---|---|---|
| baseline | main (41) | before fixes | 3 | 96.2% (25/26) | 100% (15/15) | 97.6% | 100% |
| after-fixes | main | all fixes, including the wrong-core-claim cap | 3 | 92.3% | 93.3% | 92.7% | 100% |
| bisect-no-core-cap | main | final kept state (cap removed) | 1 | 96.2% | 100% | 97.6% | n/a (1 repeat) |
| baseline-hard | hard (14) | before fixes | 3 | 77.8% (7/9) | 100% (5/5) | 85.7% | 100% |
| after-fixes-hard | hard | all fixes, including the cap | 3 | 77.8% | 100% | 85.7% | 100% |
| final-hard | hard | final kept state | 1 | 77.8% | 100% | 85.7% | n/a (1 repeat) |

All four targets passed at baseline and in every 3-repeat run.

The two 1-repeat runs (`bisect-no-core-cap`, `final-hard`) show FAIL on the spread target in their reports. This is an artifact, not a failure: spread needs at least 2 repeats, so with 1 repeat it cannot be computed and reads 0.0%. The other three targets pass in both runs.

### Repeatability

From the two 3-repeat comparisons (baseline against after-fixes):

| Measure | Main set | Hard set |
|---|---|---|
| Items with identical scores on all 3 repeats | 25/41 -> 30/41 | 5/14 -> 9/14 |
| Mean spread between repeats | 1.3 -> 1.3 (already tight) | 3.0 -> 1.4 points |
| Max spread | 8 -> 8 points | 10 -> 5 points |

## What changed in the grader

Kept:

- Grade guide, scored scale and prompt rules for correctness, independence, not_run and off_topic (commits `7feb62d`, `a1ba56f`). `compact_rubric` was cut to 1 bullet of 70 characters in compressed mode to keep an existing test's compressed payload under 15 000 characters. 15 000 is the threshold above which the live report compresses, not a payload ceiling: real 7-question compressed payloads are about 19-22 k characters, and a 7-question report now crosses the 20 000-character warning threshold, so it logs `[EVALUATION_PAYLOAD_LARGE]`. `rubric_context` and the grade guide still carry the rubric.
- Temperature 0 for the batch grading call only (`ece7842`).
- Caps driven by the grader's own flags (`fb1144e`). The off-topic cap now applies when the model sets its "off_topic" flag or the answer shares zero words with the question (it used to apply on fewer than 2 shared words). The missing-example cap no longer hits code answers on coding questions. The prompt still asks the model for a "wrong_core_claim" flag, which is stored but no longer used by any cap.
- MCQ answers skip every text-quality cap (added after the measured runs, on the owner's request). An MCQ is scored by the option checked, so its option text no longer meets the short-answer, generic, example, trade-off or off-topic caps, nor the model's flags or suggested cap. The per-answer report path (used only when `batch_evaluation_enabled` is off) now also scores an MCQ by the option checked instead of asking the AI. Before this, 10 of the 75 bank MCQs scored below 100 on a correct pick (for example "O(log n)" scored 45); now all 75 score 100, and a wrong pick still scores 0. MCQs are not in either gold set, so the measured numbers above are unchanged.
- When the AI returns only a stub answer, the report now returns HTTP 503 with code `ai_provider_unavailable` (`21a5d03`). The results page shows "temporarily unavailable, please retry" with its existing "Retry Report Generation" button. No score is shown.

Tried and removed:

- A `wrong_core_claim` cap of 35, added in `fb1144e`. It pushed two main-set partial answers (mutation-partial, props-partial) to exactly 35. A bisect run without it (`bisect-no-core-cap`) put them back at 55, with every confident_wrong answer still at 35 or below. It was removed in `0bbb3b3`. The main-set drop from 97.6% to 92.7% in `after-fixes` came from this cap.

## Known limits

- The main set was near ceiling at baseline. The fixes did not raise main-set accuracy, and the repeatability gain is measured on the hard set only.
- Hard-set partial answers are not solved. hard-storage-partial went from 75 to 85 with the fixes (the grade guide did not help it), and hard-password-partial scores 75; both have range 40-70. The grader does not notice a missing excellent-band element even with the guide. A median of three calls would not address this. A per-band check, or an owner-reviewed range change, would.
- Label flaws, not grader faults (ranges were not widened): mutation-short (88 at baseline) and nplus1-short (88 after fixes) cover nearly the whole excellent band, above the short_correct ceiling of 85. hard-intervals-short sits exactly at its floor of 55.
- The final kept state was measured with 1 repeat per set, because the budget of about 60 DeepSeek calls was used. Its repeatability was not measured.
- Ranges are "set by builder" until the owner reviews the two sheets named above.
- The harness retrieves rubrics with the local branch over the `backend/data/rag` documents, and batches use a Full Stack profile.
- Only one model (DeepSeek `deepseek-chat`) was measured.

## How to run

Run from `backend/`, using the project virtualenv.

Live run (calls the AI provider and spends budget):

```
.venv/Scripts/python scripts/measure_grading.py --label NAME [--repeats 3] [--gold hard]
```

Rescore a stored run (no AI calls):

```
.venv/Scripts/python scripts/measure_grading.py --rescore ../docs/grading-eval/NAME.json [--gold hard]
```

Regenerate the ranges review sheet:

```
.venv/Scripts/python scripts/measure_grading.py --ranges-sheet [--gold hard]
```

Offline tests (no AI calls):

```
.venv/Scripts/python -m pytest tests/test_grading_eval.py tests/test_grading_caps.py tests/test_grading_prompt.py tests/test_grading_temperature.py tests/test_grading_unavailable.py tests/test_grading_shared_path.py -q
```

## Demo checklist

- Set `NEXT_PUBLIC_DEMO_FALLBACK=false`. When it is on, server errors show preset demo scores instead of the real grader result or the "temporarily unavailable" message.
