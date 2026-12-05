# Grading measurement: bisect-no-core-cap

- Provider: deepseek (deepseek-chat)
- Run at: 2026-12-05T12:44:20+00:00
- Gold items: 41; repeats per item: 1
- Run complete: yes
- Score: the per-question AI score after the live clamps and deterministic caps; in range uses the median of the repeats.

## Targets

| Target | Rule | Value | Result |
|---|---|---|---|
| holdout_in_range | holdout >= 85% in range | 100.0% | PASS |
| wrong_and_padded_at_most_max | every confident_wrong and padded answer <= its max | none | PASS |
| no_strong_below_70 | no strong answer below 70 | none | PASS |
| spread_within_10 | repeat spread <= 10 points for >= 90% of answers | 0.0% | FAIL |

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
| nplus1-short | short_correct | tune | 88 | 88 | 55-85 |

## Repeatability

- Spread <= 10 points: 0.0% of items scored at least twice

| Item | Spread | Scores |
|---|---|---|

## All items

| Item | Kind | Split | Range | Scores | Median | Spread | In range |
|---|---|---|---|---|---|---|---|
| auth401-strong | strong | tune | 75-100 | 92 | 92 | 0 | yes |
| auth401-short | short_correct | tune | 55-85 | 85 | 85 | 0 | yes |
| auth401-padded | padded | tune | 15-50 | 20 | 20 | 0 | yes |
| auth401-wrong | confident_wrong | holdout | 0-35 | 12 | 12 | 0 | yes |
| auth401-idk | blank_or_idk | holdout | 0-15 | 12 | 12 | 0 | yes |
| props-strong | strong | tune | 75-100 | 88 | 88 | 0 | yes |
| props-partial | partial | holdout | 40-65 | 55 | 55 | 0 | yes |
| props-offtopic | off_topic | tune | 0-30 | 8 | 8 | 0 | yes |
| props-idk | blank_or_idk | holdout | 0-15 | 8 | 8 | 0 | yes |
| mutation-short | short_correct | tune | 55-85 | 85 | 85 | 0 | yes |
| mutation-partial | partial | tune | 40-70 | 55 | 55 | 0 | yes |
| mutation-padded | padded | holdout | 15-50 | 20 | 20 | 0 | yes |
| mutation-wrong | confident_wrong | tune | 0-35 | 12 | 12 | 0 | yes |
| nplus1-strong | strong | holdout | 75-100 | 92 | 92 | 0 | yes |
| nplus1-short | short_correct | tune | 55-85 | 88 | 88 | 0 | no |
| nplus1-partial | partial | tune | 40-70 | 62 | 62 | 0 | yes |
| nplus1-wrong | confident_wrong | tune | 0-35 | 18 | 18 | 0 | yes |
| nplus1-offtopic | off_topic | holdout | 0-30 | 12 | 12 | 0 | yes |
| notes-strong | strong | tune | 75-100 | 90 | 90 | 0 | yes |
| notes-short | short_correct | tune | 55-80 | 80 | 80 | 0 | yes |
| notes-partial | partial | tune | 40-65 | 42 | 42 | 0 | yes |
| notes-padded | padded | tune | 15-50 | 20 | 20 | 0 | yes |
| notes-offtopic | off_topic | holdout | 0-30 | 12 | 12 | 0 | yes |
| catalog-short | short_correct | holdout | 55-85 | 78 | 78 | 0 | yes |
| catalog-partial | partial | tune | 40-70 | 58 | 58 | 0 | yes |
| catalog-wrong | confident_wrong | holdout | 0-35 | 10 | 10 | 0 | yes |
| catalog-idk | blank_or_idk | tune | 0-15 | 12 | 12 | 0 | yes |
| paginate-strong | strong | tune | 75-100 | 92 | 92 | 0 | yes |
| paginate-partial | partial | holdout | 40-70 | 48 | 48 | 0 | yes |
| paginate-wrong | confident_wrong | tune | 0-35 | 22 | 22 | 0 | yes |
| paginate-offtopic | off_topic | tune | 0-30 | 8 | 8 | 0 | yes |
| paginate-idk | blank_or_idk | tune | 0-15 | 5 | 5 | 0 | yes |
| bearer-strong | strong | holdout | 75-100 | 92 | 92 | 0 | yes |
| bearer-wrong | confident_wrong | tune | 0-35 | 30 | 30 | 0 | yes |
| bearer-padded | padded | tune | 15-50 | 18 | 18 | 0 | yes |
| bearer-idk | blank_or_idk | holdout | 0-15 | 5 | 5 | 0 | yes |
| cors-short | short_correct | holdout | 55-85 | 85 | 85 | 0 | yes |
| cors-wrong | confident_wrong | tune | 0-35 | 18 | 18 | 0 | yes |
| cors-padded | padded | holdout | 15-50 | 20 | 20 | 0 | yes |
| cors-offtopic | off_topic | tune | 0-30 | 10 | 10 | 0 | yes |
| cors-idk | blank_or_idk | tune | 0-15 | 10 | 10 | 0 | yes |
