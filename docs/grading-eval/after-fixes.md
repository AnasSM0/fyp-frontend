# Grading measurement: after-fixes

- Provider: deepseek (deepseek-chat)
- Run at: 2026-12-05T12:37:54+00:00
- Gold items: 41; repeats per item: 3
- Run complete: yes
- Score: the per-question AI score after the live clamps and deterministic caps; in range uses the median of the repeats.

## Targets

| Target | Rule | Value | Result |
|---|---|---|---|
| holdout_in_range | holdout >= 85% in range | 93.3% | PASS |
| wrong_and_padded_at_most_max | every confident_wrong and padded answer <= its max | none | PASS |
| no_strong_below_70 | no strong answer below 70 | none | PASS |
| spread_within_10 | repeat spread <= 10 points for >= 90% of answers | 100.0% | PASS |

## In range

- Tune: 92.3%
- Holdout: 93.3%
- All: 92.7%
- Missing (model omitted the item at least once): none
- Unscored (left out of every percentage): none

| Kind | In range |
|---|---|
| strong | 100.0% |
| short_correct | 83.3% |
| padded | 100.0% |
| confident_wrong | 100.0% |
| blank_or_idk | 100.0% |
| partial | 66.7% |
| off_topic | 100.0% |

## Misses

| Item | Kind | Split | Scores | Median | Range |
|---|---|---|---|---|---|
| props-partial | partial | holdout | 35, 35, 35 | 35 | 40-65 |
| mutation-partial | partial | tune | 35, 35, 35 | 35 | 40-70 |
| nplus1-short | short_correct | tune | 88, 88, 88 | 88 | 55-85 |

## Repeatability

- Spread <= 10 points: 100.0% of items scored at least twice

| Item | Spread | Scores |
|---|---|---|
| bearer-wrong | 8 | 22, 30, 30 |
| auth401-wrong | 6 | 12, 18, 18 |
| catalog-partial | 6 | 58, 52, 58 |
| notes-partial | 6 | 48, 42, 42 |
| nplus1-offtopic | 6 | 18, 12, 12 |

## All items

| Item | Kind | Split | Range | Scores | Median | Spread | In range |
|---|---|---|---|---|---|---|---|
| auth401-strong | strong | tune | 75-100 | 88, 90, 92 | 90 | 4 | yes |
| auth401-short | short_correct | tune | 55-85 | 82, 85, 85 | 85 | 3 | yes |
| auth401-padded | padded | tune | 15-50 | 20, 20, 20 | 20 | 0 | yes |
| auth401-wrong | confident_wrong | holdout | 0-35 | 12, 18, 18 | 18 | 6 | yes |
| auth401-idk | blank_or_idk | holdout | 0-15 | 12, 12, 12 | 12 | 0 | yes |
| props-strong | strong | tune | 75-100 | 88, 88, 88 | 88 | 0 | yes |
| props-partial | partial | holdout | 40-65 | 35, 35, 35 | 35 | 0 | no |
| props-offtopic | off_topic | tune | 0-30 | 8, 8, 8 | 8 | 0 | yes |
| props-idk | blank_or_idk | holdout | 0-15 | 8, 8, 8 | 8 | 0 | yes |
| mutation-short | short_correct | tune | 55-85 | 85, 85, 85 | 85 | 0 | yes |
| mutation-partial | partial | tune | 40-70 | 35, 35, 35 | 35 | 0 | no |
| mutation-padded | padded | holdout | 15-50 | 20, 20, 20 | 20 | 0 | yes |
| mutation-wrong | confident_wrong | tune | 0-35 | 12, 12, 12 | 12 | 0 | yes |
| nplus1-strong | strong | holdout | 75-100 | 92, 92, 92 | 92 | 0 | yes |
| nplus1-short | short_correct | tune | 55-85 | 88, 88, 88 | 88 | 0 | no |
| nplus1-partial | partial | tune | 40-70 | 62, 62, 62 | 62 | 0 | yes |
| nplus1-wrong | confident_wrong | tune | 0-35 | 18, 18, 18 | 18 | 0 | yes |
| nplus1-offtopic | off_topic | holdout | 0-30 | 18, 12, 12 | 12 | 6 | yes |
| notes-strong | strong | tune | 75-100 | 90, 90, 90 | 90 | 0 | yes |
| notes-short | short_correct | tune | 55-80 | 80, 80, 80 | 80 | 0 | yes |
| notes-partial | partial | tune | 40-65 | 48, 42, 42 | 42 | 6 | yes |
| notes-padded | padded | tune | 15-50 | 20, 20, 20 | 20 | 0 | yes |
| notes-offtopic | off_topic | holdout | 0-30 | 12, 12, 12 | 12 | 0 | yes |
| catalog-short | short_correct | holdout | 55-85 | 78, 78, 78 | 78 | 0 | yes |
| catalog-partial | partial | tune | 40-70 | 58, 52, 58 | 58 | 6 | yes |
| catalog-wrong | confident_wrong | holdout | 0-35 | 15, 10, 10 | 10 | 5 | yes |
| catalog-idk | blank_or_idk | tune | 0-15 | 12, 12, 12 | 12 | 0 | yes |
| paginate-strong | strong | tune | 75-100 | 92, 92, 92 | 92 | 0 | yes |
| paginate-partial | partial | holdout | 40-70 | 48, 48, 48 | 48 | 0 | yes |
| paginate-wrong | confident_wrong | tune | 0-35 | 22, 22, 22 | 22 | 0 | yes |
| paginate-offtopic | off_topic | tune | 0-30 | 12, 8, 8 | 8 | 4 | yes |
| paginate-idk | blank_or_idk | tune | 0-15 | 5, 5, 5 | 5 | 0 | yes |
| bearer-strong | strong | holdout | 75-100 | 92, 92, 92 | 92 | 0 | yes |
| bearer-wrong | confident_wrong | tune | 0-35 | 22, 30, 30 | 30 | 8 | yes |
| bearer-padded | padded | tune | 15-50 | 18, 18, 18 | 18 | 0 | yes |
| bearer-idk | blank_or_idk | holdout | 0-15 | 5, 5, 5 | 5 | 0 | yes |
| cors-short | short_correct | holdout | 55-85 | 85, 85, 85 | 85 | 0 | yes |
| cors-wrong | confident_wrong | tune | 0-35 | 18, 15, 18 | 18 | 3 | yes |
| cors-padded | padded | holdout | 15-50 | 20, 20, 20 | 20 | 0 | yes |
| cors-offtopic | off_topic | tune | 0-30 | 10, 10, 10 | 10 | 0 | yes |
| cors-idk | blank_or_idk | tune | 0-15 | 10, 8, 10 | 10 | 2 | yes |
