# Coding question classification

One line per coding question (`scoring_rubric.requires_code`): id, kind, languages, and a rewrite note where the question text changed. Kinds: function, class, class+clock (uses the harness's fake clock), callback (takes a scripted `callback<T>` argument), SQL, AI-graded (no execution spec). Language list `all` means python, javascript, typescript, java, cpp.

## backend

- `backend-paginate-list-slice-beginner`: function; all. Text made language-neutral and pinned: page_size 1 to 100 inclusive, `total_pages` is 0 for an empty list, a page past the end returns empty `items`.
- `backend-bearer-token-header-parser-beginner`: function; all. Text made language-neutral and pinned: split on spaces (leading, trailing and repeated spaces allowed), exactly two parts, scheme `bearer` in any case, error on anything else including a missing (null) header.
- `backend-slugify-unique-title-beginner`: function; all. Text made language-neutral and pinned: only ASCII `a-z0-9` survive (no accent folding, since that differs per language), empty slug falls back to `untitled`, suffixes `-2`, `-3`, ... take the first free one. Tests use ASCII titles only.
- `backend-sliding-window-rate-limiter-intermediate`: class; all. Time is passed in as `now_seconds`, so no fake clock. Text pinned: a timestamp expires once `t <= now - window`, rejected requests are not recorded, `now_seconds` never decreases.
- `backend-exponential-backoff-retry-helper-intermediate`: function; all. Rewritten from an async retry helper to `simulate_retries(status_codes, max_attempts, base_delay_ms, max_delay_ms)`, which returns `{outcome, attempts, delays_ms}`. It keeps the retryable-vs-fatal predicate (2xx success, 429 and 5xx transient, anything else fatal), the capped exponential delay, and the rule of no wait after the last attempt, all observable in the result. Random jitter is dropped so results are deterministic; the text asks the candidate to explain jitter in the approach note. Not built on `callback<T>`, because `fails_then` has one failure kind and cannot express the retryable predicate.
- `backend-hmac-webhook-verifier-intermediate`: function; all. HMAC is supplied as a provided helper in every starter: `hmac_sha256_hex` in Python and C++, `hmacSha256Hex` in JavaScript, TypeScript and Java. C++ has no crypto library in the image, so its starter carries a self-contained SHA-256/HMAC. Returns a status string, in this order: `invalid_timestamp` (empty or non-digit), `stale` (outside the inclusive tolerance, past or future), `invalid_signature`, `valid`. Constant-time comparison is required by the text and judged by the AI part.
- `backend-idempotent-request-middleware-advanced`: class; all. Rewritten from an async `execute_idempotent(store, key, payload_hash, handler)` to an `IdempotencyStore` with `begin(key, payload_hash)`, which returns `{status, response}` with status `started`, `in_progress`, `replay` or `conflict`, plus `complete(key, response)` and `fail(key)`. This makes the in-flight state testable without async. `response` is `""` rather than null for non-replay statuses, so a JavaScript `undefined` field cannot fail a correct answer.
- `backend-circuit-breaker-wrapper-advanced`: class+clock and callback; all. Not async any more: `call(operation)` takes a scripted `callback<int>` and returns `ok`, `failed` or `rejected` instead of raising, since steps cannot expect errors. `state()` returns `closed`, `open` or `half_open`. Time comes from the fake clock's `now()` (`clock.now()`, `Clock.now()`, `Clock::now()`). Text pinned: failures are consecutive, the timeout is inclusive, and `state()` reports `half_open` as soon as the timeout has elapsed.
- `backend-async-worker-concurrency-pool-advanced`: function; all. Python `async def` is not supported, so this is rewritten as a deterministic scheduling simulation: `run_bounded(jobs, max_concurrency)` with jobs `{duration_ms, fails}`. It returns `{status, start_ms, end_ms}` per job in input order, and raises when `max_concurrency < 1`. It keeps the concurrency cap, order preservation and per-item error isolation.

Runnable: 9 of 9 (beginner 3, intermediate 3, advanced 3).

## general

- `general-valid-parentheses-stack-beginner`: function; all. Text made language-neutral and pinned: input holds only `()[]{}`, the empty string is valid, an unmatched closer or a leftover opener is invalid.
- `general-two-sum-hash-map-beginner`: function; all. Uses the `valid_two_sum` checker on every test, so any valid pair in either order passes. Text pinned: 0-based indices, a pair always exists, values fit in 64 bits, the same index cannot be used twice.
- `general-word-frequency-top-k-beginner`: function; all. Text pinned: lowercase, a word is a maximal run of `a-z` and everything else separates words; order by count descending, ties by word ascending; fewer than k distinct words returns them all; `k <= 0` or no words returns `[]`. Tests are ASCII and put punctuation only next to whitespace, so "split on non-letters" and "split on whitespace, strip punctuation" agree.
- `general-merge-overlapping-intervals-intermediate`: function; all. Text pinned: endpoints inclusive (touching intervals merge), input in any order with possible negatives, duplicates, nesting and zero-length intervals, output sorted by start, `[]` for empty input.
- `general-lru-cache-implementation-intermediate`: class; all. Text pinned: `get` returns -1 on a miss (values are >= 0), `put` returns nothing, a hit and every `put` refresh recency, a miss changes nothing, updating an existing key never evicts.
- `general-binary-tree-level-order-intermediate`: function (`tree` input); all. Parameter renamed `root` -> `values`: the tree arrives as a level-order list with nulls (LeetCode convention: children of a missing node are not listed, no trailing nulls; Java `List<Long>` with nulls, C++ `std::vector<std::optional<long>>`). Every starter provides `TreeNode` and `build_tree` / `buildTree`, so the queue traversal stays the skill. The text's example differs from heap (2i+1) indexing.
- `general-topological-sort-cycle-detection-advanced`: function; all. Rewritten from `build_order(tasks, dependencies)` to `build_order(nodes, edges)` because the `valid_topological_order` checker reads params named `nodes` and `edges` (without `nodes` it would drop isolated tasks). Any valid order passes; a cycle (including a self-loop) must throw/raise (`raises` tests); repeated pairs are allowed. Starters return a placeholder list so they fail the cycle tests too. Longest dependency path in tests is 200, so a recursive DFS fits Python's recursion limit.
- `general-trie-insert-search-delete-advanced`: class; all. `delete(word)` renamed `remove(word)` (C++ reserves `delete`), returning true if the word was stored. Text pinned: words are `a-z`, set semantics (inserting twice stores once), `starts_with` is true only if some stored word has the prefix (so pruning is observable), prefixes are never empty, the empty word is valid.
- `general-token-bucket-rate-limiter-advanced`: class+clock; all. Time comes from the fake clock (`clock.now()`, `Clock.now()`, `Clock::now()`), starting at 0. Text pinned: starts full, fractional refill accumulates up to `max_capacity`, a request is granted only if `1 <= tokens <= available`, otherwise false with nothing removed; `tokens` is always passed. Thread safety cannot be observed by single-threaded tests and is judged by the AI part. Rates and advances are binary fractions so float refill is exact in every language.

Runnable: 9 of 9 (beginner 3, intermediate 3, advanced 3).

## ai_ml

All nine are rewritten from NumPy, async or tuple-returning Python signatures to plain lists of floats, so every one runs in all five languages. The Python image has no NumPy, and the text says so. Defaults such as `k = 60`, `bins = 10`, `eps = 1e-6` and `max_retries = 2` are now required parameters, since the grammar has no defaults. Wherever the result order depends on float values (RRF, top-k, MMR), the generator recomputes each test under several equivalent formulas: `dot/(|a||b|)`, `dot/sqrt(|a|^2 |b|^2)`, normalize-then-dot and `hypot`. For MMR it also mixes the relevance and redundancy formulas and both forms of the objective. A test is rejected unless every variant gives the same order and every near tie (within 1e-9) comes from identical vectors or from values that are exactly 0.0.

- `ai_ml-cosine-similarity-numpy-beginner`: function; all. Inputs are `list<float>`. Lengths are checked first, so a length mismatch raises even when a vector is zero. Zero norm, including two empty lists, returns 0.0.
- `ai_ml-f1-metrics-from-counts-beginner`: function; all. Returns `object{precision, recall, f1_score}`, which is the `Result` record or struct in Java and C++. A zero denominator gives 0.0, so f1 is 0.0 when p + r = 0. Counts are >= 0.
- `ai_ml-chunk-text-overlap-beginner`: function; all. The text pins these rules:
  - Words are split on spaces, tabs and newlines, and chunks are joined by single spaces.
  - The step is `chunk_size - overlap`.
  - Chunking stops after the first chunk that contains the last word; the text gives a 7-word example with no redundant tail chunk.
  - Empty or blank text returns `[]`.
  - It raises when `chunk_size <= 0`, `overlap < 0` or `overlap >= chunk_size`. Tests never combine invalid arguments with empty text.
- `ai_ml-reciprocal-rank-fusion-coding-intermediate`: function; all. The rules:
  - Returns `list<object{doc_id, score}>` (`ResultItem`) instead of tuples.
  - Ranks are 1-based, and only the first occurrence of an id within a list counts.
  - Ties go to `doc_id` ascending. Ids are `a-z0-9`, so `localeCompare` agrees with code-point order.
  - `k` is required.
  - Tied docs in tests have at most two contributions, so float sums tie bit-for-bit.
- `ai_ml-top-k-cosine-numpy-coding-intermediate`: function; all. Returns `list<object{row_index, similarity}>` (`ResultItem`). A zero query or zero row gives 0.0. Ties go to the lower `row_index`. `k <= 0` or an empty matrix returns `[]`, and `k > n` returns all rows. The vectorization requirement is dropped; the rubric now accepts a full sort or a size-k heap.
- `ai_ml-retry-structured-llm-coding-intermediate`: function; all. Rewritten from an async `extract_with_retry(call_llm, prompt, parse_fn, max_retries)` to `extract_with_retry(prompt, responses, max_retries)`.
  - The LLM is simulated by `responses`: call i returns `responses[i]`.
  - Every starter provides the parser `parse_score` / `parseScore`. It accepts 1-3 digits, value <= 100, and throws `ValueError` / `Error` / `IllegalArgumentException` / `std::invalid_argument` with a fixed message.
  - Returns `{value, attempts, prompts}`. The retry prompt is exactly `prompt + "\nPrevious answer was invalid: " + message`, built from the latest error only.
  - It raises after `max_retries + 1` failed calls. Every exhaustion test has a valid answer later in `responses`, so a loop that retries too often returns instead of raising and fails.
  - `callback<T>` (`fails_then`) is not used: it cannot vary the error message or observe the prompt.
- `ai_ml-mmr-rerank-coding-advanced`: function; all. The rules:
  - Similarity is cosine, 0.0 for zero norm, and the redundancy term is 0 while nothing is selected.
  - Ties go to the lower index.
  - `0 < lambda_mult <= 1` is stated, because at 0 "most query-similar first" and the formula disagree.
  - Returns indices in pick order. `k <= 0` or no docs returns `[]`, and `k > n` returns all.
- `ai_ml-psi-drift-detector-coding-advanced`: function; all. Quantile edges are pinned to nearest rank: `edge_j = sorted(expected)[floor(j*n/bins)]` in integer arithmetic. Interpolated quantiles differ between languages and can shift an edge by an ulp. The other rules:
  - A value's bin is the number of edges <= x, so duplicate edges leave empty bins.
  - Proportions are `max(count/len, eps)` with no renormalising, and PSI uses the natural log.
  - It raises for an empty sample or `bins < 1`.
- `ai_ml-token-budget-packer-coding-advanced`: function; all. Input is `list<object{id, doc_id, text, score, tokens}>`, which is `ChunksItem` in Java and C++. The output is `list<string>` of ids rather than chunk objects, so Java and C++ need no record copying. The rules:
  - Deduplicate first, keeping the highest score. Copies of an id differ only in score, so "dedupe first" and "skip ids already seen" agree.
  - Candidates are taken by score descending, ties by id ascending.
  - At most two chunks per `doc_id`, and only chunks actually taken count toward that cap.
  - A chunk that doesn't fit is skipped, and the scan continues.
  - `max_tokens <= 0` returns `[]`.

Runnable: 9 of 9 (beginner 3, intermediate 3, advanced 3).
