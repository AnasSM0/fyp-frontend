# Grading measurement: baseline

- Provider: deepseek (deepseek-chat)
- Run at: 2026-12-05T09:12:07+00:00
- Gold items: 41; repeats per item: 3
- Run complete: yes
- Score: the per-question AI score after the live clamps and deterministic caps; in range uses the median of the repeats.

## Targets

| Target | Rule | Value | Result |
|---|---|---|---|
| holdout_in_range | holdout >= 85% in range | 100.0% | PASS |
| wrong_and_padded_at_most_max | every confident_wrong and padded answer <= its max | none | PASS |
| no_strong_below_70 | no strong answer below 70 | none | PASS |
| spread_within_10 | repeat spread <= 10 points for >= 90% of answers | 100.0% | PASS |

## In range

- Tune: 96.2%
- Holdout: 100.0%
- All: 97.6%
- Missing (model omitted the item at least once): none
- Unscored (left out of every percentage): none

| Kind | In range |
|---|---|
| strong | 100.0% |
| short_correct | 83.3% |
| padded | 100.0% |
| confident_wrong | 100.0% |
| blank_or_idk | 100.0% |
| partial | 100.0% |
| off_topic | 100.0% |

## Misses

| Item | Kind | Split | Scores | Median | Range |
|---|---|---|---|---|---|
| mutation-short | short_correct | tune | 88, 88, 85 | 88 | 55-85 |

## Repeatability

- Spread <= 10 points: 100.0% of items scored at least twice

| Item | Spread | Scores |
|---|---|---|
| cors-short | 8 | 72, 80, 80 |
| notes-short | 6 | 78, 72, 78 |
| cors-wrong | 5 | 20, 15, 15 |
| paginate-wrong | 5 | 25, 25, 30 |
| auth401-wrong | 3 | 15, 12, 12 |

## All items

| Item | Kind | Split | Range | Scores | Median | Spread | In range |
|---|---|---|---|---|---|---|---|
| auth401-strong | strong | tune | 75-100 | 92, 92, 92 | 92 | 0 | yes |
| auth401-short | short_correct | tune | 55-85 | 85, 85, 85 | 85 | 0 | yes |
| auth401-padded | padded | tune | 15-50 | 20, 20, 20 | 20 | 0 | yes |
| auth401-wrong | confident_wrong | holdout | 0-35 | 15, 12, 12 | 12 | 3 | yes |
| auth401-idk | blank_or_idk | holdout | 0-15 | 12, 12, 12 | 12 | 0 | yes |
| props-strong | strong | tune | 75-100 | 90, 90, 90 | 90 | 0 | yes |
| props-partial | partial | holdout | 40-65 | 45, 45, 45 | 45 | 0 | yes |
| props-offtopic | off_topic | tune | 0-30 | 8, 10, 8 | 8 | 2 | yes |
| props-idk | blank_or_idk | holdout | 0-15 | 10, 10, 10 | 10 | 0 | yes |
| mutation-short | short_correct | tune | 55-85 | 88, 88, 85 | 88 | 3 | no |
| mutation-partial | partial | tune | 40-70 | 55, 55, 58 | 55 | 3 | yes |
| mutation-padded | padded | holdout | 15-50 | 20, 20, 20 | 20 | 0 | yes |
| mutation-wrong | confident_wrong | tune | 0-35 | 12, 15, 12 | 12 | 3 | yes |
| nplus1-strong | strong | holdout | 75-100 | 92, 92, 92 | 92 | 0 | yes |
| nplus1-short | short_correct | tune | 55-85 | 85, 85, 85 | 85 | 0 | yes |
| nplus1-partial | partial | tune | 40-70 | 62, 62, 62 | 62 | 0 | yes |
| nplus1-wrong | confident_wrong | tune | 0-35 | 15, 15, 12 | 15 | 3 | yes |
| nplus1-offtopic | off_topic | holdout | 0-30 | 18, 18, 15 | 18 | 3 | yes |
| notes-strong | strong | tune | 75-100 | 90, 90, 88 | 90 | 2 | yes |
| notes-short | short_correct | tune | 55-80 | 78, 72, 78 | 78 | 6 | yes |
| notes-partial | partial | tune | 40-65 | 45, 45, 45 | 45 | 0 | yes |
| notes-padded | padded | tune | 15-50 | 20, 20, 20 | 20 | 0 | yes |
| notes-offtopic | off_topic | holdout | 0-30 | 10, 10, 10 | 10 | 0 | yes |
| catalog-short | short_correct | holdout | 55-85 | 70, 70, 70 | 70 | 0 | yes |
| catalog-partial | partial | tune | 40-70 | 50, 50, 50 | 50 | 0 | yes |
| catalog-wrong | confident_wrong | holdout | 0-35 | 12, 12, 12 | 12 | 0 | yes |
| catalog-idk | blank_or_idk | tune | 0-15 | 12, 12, 12 | 12 | 0 | yes |
| paginate-strong | strong | tune | 75-100 | 75, 75, 75 | 75 | 0 | yes |
| paginate-partial | partial | holdout | 40-70 | 45, 48, 45 | 45 | 3 | yes |
| paginate-wrong | confident_wrong | tune | 0-35 | 25, 25, 30 | 25 | 5 | yes |
| paginate-offtopic | off_topic | tune | 0-30 | 8, 8, 10 | 8 | 2 | yes |
| paginate-idk | blank_or_idk | tune | 0-15 | 5, 5, 5 | 5 | 0 | yes |
| bearer-strong | strong | holdout | 75-100 | 92, 92, 92 | 92 | 0 | yes |
| bearer-wrong | confident_wrong | tune | 0-35 | 30, 30, 30 | 30 | 0 | yes |
| bearer-padded | padded | tune | 15-50 | 22, 20, 22 | 22 | 2 | yes |
| bearer-idk | blank_or_idk | holdout | 0-15 | 5, 5, 5 | 5 | 0 | yes |
| cors-short | short_correct | holdout | 55-85 | 72, 80, 80 | 80 | 8 | yes |
| cors-wrong | confident_wrong | tune | 0-35 | 20, 15, 15 | 15 | 5 | yes |
| cors-padded | padded | holdout | 15-50 | 20, 20, 20 | 20 | 0 | yes |
| cors-offtopic | off_topic | tune | 0-30 | 10, 10, 10 | 10 | 0 | yes |
| cors-idk | blank_or_idk | tune | 0-15 | 10, 10, 8 | 10 | 2 | yes |

## Payload check

Sample payload: `docs/grading-eval/baseline-sample-payload.json` (7 questions). For each, the question's own `scoring_rubric` excellent/adequate/poor text (from `question_bank_seed`) was searched for anywhere in the payload, including `compact_rubric` and `rubric_context`.

| Payload question | Bank question | excellent | adequate | poor |
|---|---|---|---|---|
| bearer-idk | backend-bearer-token-header-parser-beginner | no | no | no |
| nplus1-short | backend-n-plus-one-slow-candidates-endpoint-intermediate | no | no | no |
| paginate-strong | backend-paginate-list-slice-beginner | no | no | no |
| notes-strong | backend-rest-crud-notes-api-beginner | no | no | no |
| props-idk | frontend-react-props-vs-state-beginner | no | no | no |
| mutation-short | frontend-react-state-mutation-rerender-beginner | no | no | no |
| cors-wrong | full_stack-cors-same-origin-beginner | no | no | no |

The payload carries only the generic retrieved rubric (`rubric_context` / `compact_rubric`, e.g. "Communication and debugging rubric") plus expected_concepts, and the retrieved rubric is often unrelated to the question (e.g. a communication rubric for a bearer-token coding task). Question-specific guides never appear.

Conclusion: question grade guides reach the grader: no.
