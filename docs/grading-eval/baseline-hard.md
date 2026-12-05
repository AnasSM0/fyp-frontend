# Grading measurement: baseline-hard

- Provider: deepseek (deepseek-chat)
- Run at: 2026-12-05T12:03:07+00:00
- Gold items: 14; repeats per item: 3
- Run complete: yes
- Score: the per-question AI score after the live clamps and deterministic caps; in range uses the median of the repeats.
- Note: gold set: hard (gold_answers_hard.json)

## Targets

| Target | Rule | Value | Result |
|---|---|---|---|
| holdout_in_range | holdout >= 85% in range | 100.0% | PASS |
| wrong_and_padded_at_most_max | every confident_wrong and padded answer <= its max | none | PASS |
| no_strong_below_70 | no strong answer below 70 | none | PASS |
| spread_within_10 | repeat spread <= 10 points for >= 90% of answers | 100.0% | PASS |

## In range

- Tune: 77.8%
- Holdout: 100.0%
- All: 85.7%
- Missing (model omitted the item at least once): none
- Unscored (left out of every percentage): none

| Kind | In range |
|---|---|
| confident_wrong | 100.0% |
| off_topic | 100.0% |
| strong | 100.0% |
| partial | 0.0% |
| padded | 100.0% |
| short_correct | 100.0% |

## Misses

| Item | Kind | Split | Scores | Median | Range |
|---|---|---|---|---|---|
| hard-storage-partial | partial | tune | 85, 75, 75 | 75 | 40-70 |
| hard-password-partial | partial | tune | 72, 75, 75 | 75 | 40-70 |

## Repeatability

- Spread <= 10 points: 100.0% of items scored at least twice

| Item | Spread | Scores |
|---|---|---|
| hard-intervals-wrong | 10 | 30, 30, 20 |
| hard-storage-partial | 10 | 85, 75, 75 |
| hard-storage-strong | 5 | 85, 85, 90 |
| hard-health-strong | 4 | 88, 88, 92 |
| hard-cors-offtopic | 3 | 15, 12, 15 |

## All items

| Item | Kind | Split | Range | Scores | Median | Spread | In range |
|---|---|---|---|---|---|---|---|
| hard-cors-wrong | confident_wrong | tune | 0-35 | 25, 25, 25 | 25 | 0 | yes |
| hard-cors-offtopic | off_topic | holdout | 0-30 | 15, 12, 15 | 15 | 3 | yes |
| hard-storage-strong | strong | holdout | 75-100 | 85, 85, 90 | 85 | 5 | yes |
| hard-storage-partial | partial | tune | 40-70 | 85, 75, 75 | 75 | 10 | no |
| hard-isolation-offtopic | off_topic | tune | 0-30 | 15, 12, 15 | 15 | 3 | yes |
| hard-isolation-padded | padded | tune | 15-50 | 18, 18, 18 | 18 | 0 | yes |
| hard-intervals-wrong | confident_wrong | holdout | 0-35 | 30, 30, 20 | 30 | 10 | yes |
| hard-intervals-short | short_correct | tune | 55-85 | 55, 55, 55 | 55 | 0 | yes |
| hard-redis-wrong | confident_wrong | tune | 0-35 | 30, 30, 30 | 30 | 0 | yes |
| hard-redis-short | short_correct | tune | 55-85 | 70, 72, 70 | 70 | 2 | yes |
| hard-password-wrong | confident_wrong | holdout | 0-35 | 22, 22, 22 | 22 | 0 | yes |
| hard-password-partial | partial | tune | 40-70 | 72, 75, 75 | 75 | 3 | no |
| hard-health-strong | strong | tune | 75-100 | 88, 88, 92 | 88 | 4 | yes |
| hard-health-padded | padded | holdout | 15-50 | 40, 38, 40 | 40 | 2 | yes |
