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

## frontend

React component questions whose skill is JSX, markup or ARIA rendering stay AI-graded. Where a component question has a logic core (filtering, keyboard reducer, focus order, windowing maths, storage state, response handling), the text is rewritten around that core, keeps its id, role and difficulty, and says that the markup is not tested. Starters throw in every function or non-constructor method, so an unchanged starter passes no test. Where time matters, tests use the fake clock: `clock.set_timeout`/`clock.clear_timeout`/`clock.now()` in Python, `clock.setTimeout`/`clock.clearTimeout`/`clock.now()` in JavaScript and TypeScript, `Clock.setTimeout`/`Clock.clearTimeout`/`Clock.now()` in Java, and `Clock::set_timeout`/`Clock::clear_timeout`/`Clock::now()` in C++. The `tech_stack`, expected concepts, rubric and follow-ups of the rewritten questions no longer mention React, TypeScript-only APIs or `AbortSignal`.

- `frontend-debounce-helper-function-beginner`: class+clock; all. The `debounce(fn, delay)` closure becomes a `Debouncer` class, because the harness calls methods, not returned functions:
  - The constructor takes `delay_ms` (>= 1). `call(value)` is the debounced function, `pending()` reports a scheduled run, and `fired()` returns the values the action ran with.
  - The text names the set/clear timer calls for each language and forbids real timers.
  - A run happens exactly `delay_ms` after the latest call, with that call's value. `pending()` is false before any call and after the run.
- `frontend-accessible-toggle-button-beginner`: AI-graded. The skill is the React markup itself: a native `button`, `aria-pressed` kept in sync, and an `onChange` prop. The only logic is a boolean flip, which is too thin to test.
- `frontend-filterable-table-component-beginner`: function; all. Rewritten to `filter_users(users, query)`, which returns ids (`list<int>`) so Java and C++ need no record copying. Input users are `UsersItem` in Java and C++. The text pins these rules:
  - The query is trimmed and lowercased, and matching is by substring of the lowercased name or role. An empty or whitespace-only query matches everyone.
  - Sorting is by lowercased name in character-code order (not locale collation), with ties by id. Data is ASCII letters, digits and spaces.
  - The old follow-up about leading and trailing spaces is now answered by the text, so it was replaced.
- `frontend-use-local-storage-hook-intermediate`: class; all. Rewritten from `useLocalStorage<T>` to `StoredState(storage, available, key, initial_value)` over a fake storage passed in as `map<string,string>`. `available: false` stands for SSR. The methods are `get`, `set`, `remove` and `storage_contents() -> map<string,string>`:
  - `storage_contents()` returns the whole map rather than one nullable entry. A JavaScript `Map.get` returning `undefined` cannot fail a correct answer, and one call shows that other keys were left alone.
  - Values are integers stored as decimal text. Every starter provides `parse_stored(text)`, which throws on malformed text: anything but `-?(0|[1-9][0-9]{0,14})`. It throws `ValueError`, `Error`, `IllegalArgumentException` or `std::invalid_argument`, and the C++ version is a hand-written loop rather than `std::regex`.
  - Malformed test inputs (`{bad`, `1.5`, `12abc`, `null`, the empty string) are rejected by the helper and by the natural alternatives that check for an integer (`JSON.parse` plus `Number.isInteger`, `json.loads` plus an `int` check, `Long.parseLong`). A bare `std::stoll` or `int(float(...))` would accept some of them, but the text tells candidates to use `parse_stored`.
  - The constructor reads the key once and never writes. The text says unavailable storage is never touched.
- `frontend-accessible-tabs-keyboard-component-intermediate`: function; all. Rewritten to the keyboard reducer `next_tab_index(disabled, active_index, key, orientation)` (WAI-ARIA tabs, automatic activation):
  - Horizontal lists use ArrowLeft and ArrowRight, vertical lists use ArrowUp and ArrowDown, and the other orientation's arrows are ignored.
  - Navigation wraps and skips disabled tabs. Home and End go to the first and last enabled tab. Any other key leaves the active tab unchanged.
  - The active tab is always enabled.
- `frontend-typed-api-fetch-wrapper-intermediate`: function; all. Rewritten from an async generic `fetchJson<T>` to the pure `normalize_response(status, content_type, body) -> {outcome, status, data, message}` (`Result` in Java and C++), with no network, no JSON parsing and no `AbortSignal`:
  - The media type is the part before `;`, trimmed and lowercased. It is JSON if it equals `application/json` or ends with `+json`.
  - For 2xx: 204, 205 or an empty body give `empty`; a JSON type gives `ok` with the body unchanged; anything else gives `error` with the message `unexpected content type: <media>`.
  - Other statuses give `error` with the message `HTTP <status>`, and keep the body only for a JSON type.
  - The text states the rule order and the exact messages. Tests pad content types with spaces only, never tabs.
- `frontend-request-dedup-cache-utility-advanced`: class+clock; all. Rewritten from a Promise-based `createDedupedFetcher(ttlMs)` to a `DedupedFetcher(ttl_ms)` whose network is driven by the tests:
  - `request(url)` returns `cache`, `joined` or `fetch`. `resolve(url, ok)` ends the in-flight fetch and returns how many requests shared it, on failure too.
  - Only successes are cached, timestamped at resolve time, and an entry expires at exactly `ttl_ms`. Cache hits do not extend it, and URLs are exact strings.
  - Times and TTLs are binary fractions of a second, so the `now()`-timestamp and `set_timeout`-eviction implementations agree at the exact boundary.
- `frontend-focus-trap-modal-hook-advanced`: class; all. Rewritten from `useFocusTrap(containerRef, isOpen)` to `FocusTrap(container_id, elements)` with `open(trigger_id)`, `tab()`, `shift_tab()` and `close()`, each returning the focused id. Elements are `{id, tabindex, disabled}` (`ElementsItem` in Java and C++). The text pins these rules:
  - The browser's tab order: positive tabindex ascending, equal values in DOM order, then tabindex 0 in DOM order. Disabled and negative-tabindex elements are skipped. A hidden test covers equal positive tabindex, since `std::sort` is unstable.
  - Focus wraps both ways.
  - With nothing focusable, the container itself takes focus.
  - `close()` restores the trigger, and reopening starts from the first element again.
- `frontend-virtual-list-slice-component-advanced`: function; all. Rewritten from the `VirtualList<T>` component to its windowing maths, `visible_range(item_count, item_height, container_height, scroll_top, overscan) -> {start, end, offset_top, total_height}`:
  - `scroll_top` is clamped to `[0, max(0, total - container)]`.
  - `first` is `floor(top / h)` and `last` is `ceil((top + container) / h)`, so a row starting exactly at the bottom edge is not visible.
  - The range is widened by `overscan` and clamped to `[0, item_count]`, and `end` is exclusive.
  - The text gives the formulas and an exact-boundary example, because libraries disagree there.

Runnable: 8 of 9 (beginner 2, intermediate 3, advanced 3).

## full_stack

All nine are runnable in all five languages. The framework-bound questions (fetch, FastAPI with Pydantic, a React form, a React hook, a Next.js handler with Zod, a reducer) are rewritten around their logic core. They keep their id, role and difficulty, and the text says the framework or markup is not tested. Starters throw in every function and non-constructor method, so an unchanged starter passes no test. Nullable inputs are named in the text as `null` / `None` / an empty `Optional` / `std::nullopt`. JS/TS parameter names are snake_case like the returned fields. `tech_stack` now lists concepts rather than TypeScript, React, FastAPI, Next.js or Zod, and follow-ups that the new text answers, or that named a framework, were replaced.

- `full_stack-typed-fetch-wrapper-beginner`: function; all. Rewritten from an async generic `fetchJson<T>` to `check_response(status, body) -> {ok, status, data, message}` (`Result` in Java and C++). It is a simpler core than frontend's `normalize_response`: no content type, and the body stays text. The rules:
  - 200 to 299 inclusive is success. data is the body, or `""` for 204 or an empty body.
  - Any other status gives message `HTTP <status>`, plus `: <body>` when the body is not empty.
  - The 204 follow-up is now answered by the text, so it was replaced.
- `full_stack-fastapi-pydantic-create-beginner`: function; all. Rewritten from a FastAPI handler to `create_item(title: string?, price: float?) -> {status, errors, title, price}`.
  - Null means the field is missing.
  - Messages are exact: `title: field required`, `title: must not be empty` (after trimming spaces), `price: field required`, `price: must be greater than 0` (0 is rejected). Title errors come before price errors.
  - 422 returns `title ""` and `price 0.0`. 201 returns the trimmed title.
  - Tests pad with spaces only. The follow-up asked for the 422 status, which the text now states, so it was replaced.
- `full_stack-react-controlled-login-beginner`: class; all. The React component becomes a `LoginForm` class holding the form's controlled state:
  - `change(field, value)` stores the value as typed and clears the error.
  - `submit()` returns the error it set, or `""` after recording an onSubmit call.
  - `error()` returns the current error, and `submissions()` returns `list<list<string>>` of `[email, password]`.
  - The rules: a field is empty if it is `""` or only spaces. There are three exact messages (both, email only, password only). The email is submitted trimmed, the password as typed. Submitting does not clear the fields.
- `full_stack-paginated-response-helper-intermediate`: function; all. `build_paginated_response(items: list<int>, total, page, page_size)` returns snake_case fields (`Result`). The normalisation order is pinned:
  - A negative total becomes 0.
  - `page_size` is clamped to 1..100.
  - `total_pages` is a ceiling division, 0 when total is 0.
  - `page` is clamped to `1..max(total_pages, 1)`.
  - `has_prev` and `has_next` use the clamped page.
  - A 10^12 total checks 64-bit arithmetic.
- `full_stack-use-debounced-value-hook-intermediate`: class+clock; all. The hook becomes a `DebouncedValue(value, delay_ms)` class with `render(value, delay_ms) -> string`, `current()` and `unmount()`. It differs from frontend's `Debouncer` because it keeps React's `[value, delay]` dependency semantics:
  - A render with unchanged props does nothing, and a pending update keeps its time.
  - A changed value or delay cancels and reschedules. This includes going back to the shown value, which cancels a pending different value.
  - `render` returns the value shown before any new update.
  - `unmount` cancels the pending update.
  - The text names each language's fake-timer set and clear calls. Boundaries are tested at 1 ms before and exactly at the due time.
- `full_stack-nextjs-zod-route-handler-intermediate`: function; all. Rewritten from a Next.js/Zod handler to `handle_post(json_ok: bool, email: string?, role: string?) -> {status, error, fields, email, role}`. Candidates never parse JSON (Java has no JSON parser for candidates): `json_ok: false` stands for malformed JSON. The rules:
  - Malformed JSON gives `400 invalid_json`.
  - The email rule is pinned instead of Zod's regex: no space, exactly one `@` with a non-empty part before it, and a domain with at least one `.` and no empty label. The text lists rejected examples. The oracle checks the rule with a regex, and the references use splits and loops.
  - The role is exactly `candidate` or `recruiter`.
  - Invalid fields are listed in the order email, role under `400 validation_failed`.
  - The `safeParse` follow-up became a language-neutral one about non-throwing validation.
- `full_stack-singleflight-refresh-coding-advanced`: class; all. Rewritten from a Promise-based `createAuthClient` to an `AuthClient(token)` whose network and refresh call are driven by the tests, like frontend's dedup fetcher:
  - `send(request_id)` returns the `Bearer` header.
  - `receive(request_id, status)` returns `done`, `refreshing`, `waiting` or `failed`.
  - `finish_refresh(ok, new_token)` returns the waiting ids in the order their 401s arrived, and retries them with the new token or fails them with 401.
  - `result(request_id)` is 0 until the request finishes. `header(request_id)` and `refresh_count()` complete the API.
  - The text pins three rules: at most one refresh in flight, the in-flight state is cleared after success and after failure, and a 401 on the retry fails without another refresh.
  - The text also pins the simple rule for a 401 that carried an already-replaced token: it starts a new refresh. A test covers it, and the follow-up now asks how to avoid that refresh.
- `full_stack-sliding-window-ratelimit-coding-advanced`: class; all. `SlidingWindowLimiter(limit, window_ms)` with `allow(key, now_ms: int) -> {allowed, remaining, retry_after_seconds}` (`AllowResult` in Java and C++). Time is an argument, so no clock is needed. The rules:
  - A request is active while `now - t < window_ms`.
  - Rejected requests are not recorded.
  - `remaining` is counted after recording.
  - `retry_after_seconds` is the ceiling of `(oldest + window_ms - now) / 1000` in whole seconds, with examples for 1, 1000 and 1001 ms.
  - `cleanup(now_ms)` drops keys with no active request and returns the number still tracked. It is defined in the text, so the rubric's memory cleanup is observable.
  - `now_ms` never decreases.
  - Unlike `backend-sliding-window-rate-limiter-intermediate`, it adds retry-after, remaining and cleanup. The follow-up no longer names Node or FastAPI.
- `full_stack-optimistic-reducer-coding-advanced`: function; all. `todo_reducer(state: list<object{id,title,pending}>, action: object{type,temp_id,title,server_id}) -> list<…>`.
  - Java and C++ receive `StateItem` and `Action` and return `ResultItem`, a one-line copy per item. The starters name all three.
  - Every action field is present, and unused ones are `""`. Temporary ids are unique and never equal a server id.
  - COMMIT replaces in place with the action's title. If the server id is already listed, the temp item is dropped instead. An unknown temp id or type leaves the list unchanged.
  - Non-mutation of the input cannot be observed by the tests and is judged by the AI part.

Runnable: 9 of 9 (beginner 3, intermediate 3, advanced 3).

## database

SQL questions run for real in PostgreSQL 16 (the `hirdup-sql-sandbox` container): one SELECT (a `WITH ... SELECT` is fine) inside a READ ONLY transaction. So questions that need DDL, writes or a function definition stay AI-graded. Conventions for the six runnable ones:
- `schema_sql` holds only the `CREATE TABLE`s. Every test brings its own rows in `seed_sql`; an empty-table test has no `seed_sql` and runs on the bare schema. Seeds do not end with `ANALYZE`: the SQL runner analyzes the user tables of every run's databases itself and sets `jit = off` for the candidate role (commits 6b86ecb and 6998fe7). A bare `ANALYZE` in a seed also walks the system catalogs, which costs 65 to 120 ms per database.
- The question text states every table with its column names, types and constraints, exactly as `schema_sql` creates them. It also states the output columns in order (only position and values are compared, not names), the row order, ties, NULLs and boundaries.
- Columns are `integer`, `text`, `numeric(10,2)` and `timestamp` (no time zone). Sums of `numeric` are exact and compare as numbers within 1e-6, so no rounding or casting is asked for. No output column is boolean or a float average.
- The only timestamp in any output is the inactive-users `created_at`. It is returned as the stored value, which arrives as `2024-01-02T09:00:00`; the text says not to format it.
- No query depends on `now()` or `CURRENT_DATE`.
- Starters are `SELECT 'replace this query' AS todo`: one sentinel row, which fails every test, including the zero-row ones.
- Every expected row comes from a plain-Python oracle, not from running the reference.

- `database-top-customers-spend-query-beginner`: SQL. The text pins these rules:
  - The schema of `customers` and `orders`, and that only `status = 'completed'` (always lowercase) counts.
  - Output `customer_id, full_name, order_count, total_spent`, with `order_count` the number of completed orders and `total_spent` the exact sum.
  - Customers without a completed order are left out, so fewer than 5 rows, or none, can come back. Customers sharing a `full_name` are separate.
  - Sorted by `total_spent DESC, customer_id ASC`, and row order is checked. Never more than 5 rows: a tie across 5th place lets the lower `customer_id` in.
- `database-inactive-users-query-beginner`: SQL. "Inactive" means never placed an order, as the bank text always said. There is no date window, so no `as_of` date or since-boundary applies. The text pins these rules:
  - `orders.user_id` is nullable: guest checkouts belong to no user. Hidden tests with NULL user_ids fail a `NOT IN` answer, which is the rubric's point, and the follow-up asks why.
  - Output `id, email, created_at`, with `created_at` as the stored timestamp.
  - Sorted by `created_at, id`, and row order is checked. Zero rows when everyone has ordered.
- `database-running-total-window-intermediate`: SQL. The text pins these rules:
  - Output `id, customer_id, amount, running_total`. `paid_at` is left out of the output, so no timestamp format is involved.
  - Each customer's payments are taken in `(paid_at, id)` order. Same-`paid_at` payments accumulate one at a time by id, with a worked example; a hidden test catches the default RANGE frame of `ORDER BY paid_at` alone.
  - Amounts can be negative (refunds). Any row order is accepted.
- `database-deduplicate-latest-event-intermediate`: SQL. The text pins these rules:
  - Output `shipment_id, event_id, status`.
  - The latest event is the greatest `occurred_at`, with ties going to the highest id. The text says ids are not in time order, so a highest-id shortcut fails.
  - One row per shipment, and any row order is accepted.
- `database-recursive-cte-org-chart-advanced`: SQL. The root comes from a one-row table, `chart_root(root_id)`, so hidden tests can vary it. The text pins these rules:
  - Output `id, full_name, depth`, with depth 1 for direct reports. The root itself is never returned.
  - Loops are possible: an employee can be their own manager, or a chain can lead back to the root. With one `manager_id` per employee, those are the only loops a walk down from the root can meet, and the tests cover both.
  - An unknown root, or a root without reports, returns no rows. Any row order is accepted.
  - Seeds insert employees first and then set `manager_id` with UPDATEs, so cycles satisfy the foreign key.
- `database-sessionize-gaps-islands-sql-advanced`: SQL. The text pins these rules:
  - Output `id, user_id, session_number`.
  - Each user's events are taken in `(clicked_at, id)` order. A new session starts only when the gap from the previous event is strictly more than 30 minutes. Exactly 30:00 stays, events at the same moment share a session, and the gap is measured from the previous event, not from the session start.
  - The text has a worked example. Any row order is accepted.
- `database-create-products-ddl-beginner`: AI-graded. The task is a `CREATE TABLE` statement, which cannot run inside the runner's READ ONLY transaction, and its constraints are judged against the rubric. Text unchanged.
- `database-atomic-upsert-inventory-intermediate`: AI-graded. The task is an `INSERT ... ON CONFLICT` write, which the READ ONLY runner rejects. Text unchanged.
- `database-atomic-transfer-plpgsql-advanced`: AI-graded. The task defines a PL/pgSQL function that locks rows and updates balances: DDL plus writes, which the READ ONLY runner rejects. Text unchanged.

Runnable: 6 of 9 (beginner 2, intermediate 2, advanced 2).

## hand-written seed questions (`app/services/question_bank_seed.py`)

Ten coding questions are hand-written in the seed module rather than in `data/question_bank/*.json`. The loader requires a spec's folder to be its question's role, so the eight runnable ones have their spec files in their role folders (`frontend/`, `backend/`, `full_stack/`, `ai_ml/` and `database/`), not in a separate `seed/` folder. Their text, expected concepts, rubric, `tech_stack` and follow-ups were rewritten in the seed module where the new text answered the old follow-up or no longer exercised a framework; id, role, category, difficulty and time limit are unchanged. The conventions of the role sections above apply: starters throw in every function and non-constructor method (SQL starters return the sentinel row), JS/TS parameter names are snake_case like the returned fields, nullable values are named as null / None / an empty `Optional` / `std::nullopt`, and the Java and C++ record names are the generated ones and are named in the text.

- `frontend-coding-skill-tags-intermediate`: class; all. The React tag editor becomes a `TagEditor(max_tags)` class with `add(text) -> list<string>`, `remove(tag) -> bool`, `tags()` and `submit()`; the markup is not tested. The text pins these rules:
  - `add` splits on every comma and trims spaces from each part; n commas always give n + 1 parts, so `""` is one empty part and a trailing comma gives an empty last part (stated in the text and shown by the `add("Go,")` example, because Java's `split(",")` and a C++ `getline` loop drop those parts). Each part gets one status, checked in this order: `empty`, `duplicate` (ignoring case), `full`, `added`.
  - Tags are stored as typed. `remove` trims and ignores case. A re-added tag goes to the end. `submit()` returns the tags lowercased and does not change the editor.
- `frontend-coding-dashboard-loader-advanced`: function; all. The typed parallel fetch loader becomes `load_dashboard(responses, timeout_ms) -> {page, loaded, failed, empty, elapsed_ms}` (`ResponsesItem` and `Result` in Java and C++). It has no network and no `Promise.allSettled`, and keeps the skills of parallel loading, partial failure and blocking versus optional data:
  - A response later than `timeout_ms` fails whatever its status. Arriving exactly at the timeout is in time.
  - 2xx loads a section. A 404 for `assessment` or `report` loads it as an empty section; any other status fails it.
  - `page` is `error` when the profile failed, `partial` when another section failed, and `ready` otherwise. Lists use the fixed order profile, assessment, report, invites.
  - `elapsed_ms` is the largest `min(duration, timeout)`, so a serial sum fails.
- `backend-coding-profile-validation-intermediate`: function; all. The FastAPI/Pydantic validator becomes `validate_profile_update(role, skills, tech_stack, gpa, availability_status) -> {status, errors, fields}`, all five parameters nullable. The text pins these rules:
  - Partial update semantics: null means not sent, and an empty list was sent. Sending nothing gives 422 with `body: no fields to update`.
  - At most one exact error per field, in field order: role 1 to 80 characters after trimming; lists of 1 to 20 items, then no blank item, then no duplicate ignoring case; gpa 0 to 4 inclusive.
  - `availability_status` is one of HirdUp's own values `open`, `interviewing`, `paused`, compared case-sensitively.
- `backend-coding-answer-submit-advanced`: AI-graded. The task is service-layer pseudocode whose point is the transaction: saving the answer and advancing the session index atomically, plus the unique constraint and the 409 that stop a racing duplicate. Single-threaded tests cannot observe atomicity or races, and the observable state machine is already runnable in `fullstack-coding-assessment-flow-intermediate`. Text unchanged.
- `fullstack-coding-assessment-flow-intermediate`: class; all. Becomes `AssessmentFlow(question_ids)`, the server-side session state, with `current()`, `submit(question_id, answer)`, `progress()` (`ProgressResult` in Java and C++) and `answers()`. The text pins these rules:
  - `submit` checks in this order: `duplicate` (the id was already answered, so the first answer is kept), `complete`, `wrong_question` (ids are case-sensitive, unknown ids included), `empty_answer` (blank after trimming spaces), `accepted`. A blank answer for a non-current id is tested and must give `wrong_question`.
  - A rejected submit changes nothing. Answers are stored exactly as typed.
  - `current()` is `""` when finished, and `current_index` then equals `total`.
- `fullstack-coding-report-polling-advanced`: AI-graded. The task is frontend plus backend pseudocode: an idempotent submit, a background report job, a status endpoint, and polling with cleanup and retry. Its skill is the architecture across both tiers. A runnable poller would test only the frontend half and drop the job and idempotency design that the rubric scores. Text unchanged.
- `aiml-coding-score-normalization-intermediate`: function; all. The Python/pandas task becomes `score_summary(rows, categories) -> {breakdown, overall}` over plain lists. The Java and C++ types are `RowsItem`, `CategoriesItem`, `Result` and `ResultBreakdownItem`, and the text says the Python image has no pandas or NumPy. The text pins these rules:
  - Each row becomes `score / max_score * 100`. An unanswered (null) score counts as 0, and the result is clamped to 0 to 100.
  - Rows from unlisted categories are ignored.
  - The breakdown follows the `categories` order. An empty category has average 0.0 and count 0.
  - `overall` is the weighted mean over the categories that have rows, and 0.0 when none do.
  - No rounding: numbers compare within 1e-6. Tests use values whose results do not depend on summation order beyond 1e-12.
- `aiml-coding-profile-cleaning-advanced`: function; all. Becomes `clean_profiles(profiles, aliases)` over plain lists and a `map<string,string>`. The output field lists are nullable, so the result is `ResultItem` with `Optional<List<String>>` / `std::optional<std::vector<std::string>>` fields. The text pins these rules:
  - Keep the first profile per id. A null field stays null; an empty list stays empty.
  - Trim each item and drop blanks. Look up the alias by the lowercased item, otherwise keep the item as typed.
  - Deduplicate ignoring case, keeping the first spelling.
  - The text tells JavaScript and TypeScript to use null, not undefined.
- `database-coding-pending-invites-query-intermediate`: SQL. Runs on HirdUp's own tables, narrowed to the columns used: `company_profiles(id, company_name)` and `invites(id, candidate_id, company_id, role_title, salary_range, status, created_at)`. Ids are integers rather than UUID strings. The candidate comes from a one-row `invite_query(candidate_id)` table, like `chart_root`, so hidden tests can vary it. The text pins these rules:
  - Only `pending` (lowercase) counts.
  - `company_id` can be NULL, so a LEFT JOIN is needed and such invites keep a NULL `company_name`. `salary_range` can be NULL.
  - Output `id, company_name, role_title, salary_range, created_at`, with `created_at` as the stored timestamp.
  - Rows are sorted by `created_at DESC, id DESC`, and row order is checked.
  - Known-wrong check: an inner join with no id tie-break fails 4 of 11 tests.
- `database-coding-leaderboard-query-advanced`: SQL. Runs on HirdUp's `candidate_profiles(id, full_name, target_role, profile_visibility)` and `evaluation_reports(id, candidate_id, verified_score, published, created_at)`, with the role and row limit in a one-row `leaderboard_query(target_role, max_rows)` table. One deviation from the database conventions: `profile_visibility` and `published` are `boolean` columns, as in HirdUp. They are inputs only, and no output column is boolean. The text pins these rules:
  - Only visible profiles for the exact role (case-sensitive) count.
  - A candidate's score comes from their latest published report: greatest `created_at`, then highest id. Unpublished reports are ignored even when newer.
  - Output `candidate_id, full_name, verified_score`, sorted by score DESC then id ASC, at most `max_rows` rows.
  - Known-wrong check: `MAX(verified_score)` per candidate fails 4 of 12 tests.

Runnable: 8 of 10 (frontend 2, backend 1, full_stack 1, ai_ml 2, database 2). With the bank questions, the runnable totals per role are frontend 10, backend 10, full_stack 10, ai_ml 11, database 8 and general 9.

## rag (`data/rag/*.json` coding tasks, specs in `data/execution/rag/`)

RAG tasks are `RagDocument` rows, not `QuestionBank` rows, so their specs live in `rag/<rag_record_id>.json` (the one folder not named after a role). The specs come only from these repo files: `RagAssessmentItem.scoring_rubric` drops any `execution` key on the row and adds the file's spec, which is then frozen into the session question under `RAG_SENTINEL_QUESTION_ID` like any other rubric. The old metadata keys (`execution_supported`, `execution_reason`, `language`, `function_name`, `starter_code`, `test_cases`) were removed from all 16 records of `xlr8hire_core_rag_dataset.json` and nothing reads them. The six runnable records got new task text, concept `tech_stack`, `expected_concepts`, answer outline and `embedding_text` segments; tags were kept for retrieval. All are intermediate.

- `task-fastapi-profile-update-001` (backend): function; all. `validate_profile(profile: Profile) -> {valid, errors}`; gpa 0..4 inclusive, non-empty lists with no blank items, status exactly `open`/`interviewing`/`paused`, errors in a fixed field order. 12 tests.
- `task-fastapi-invite-001` (backend): function; all. `can_invite(existing_invites, candidate_id, role_title) -> bool`; titles compared trimmed (spaces) and case-insensitively, blank title is false, only an exact `pending` invite for the same candidate blocks. 12 tests, 6 expecting true and 6 false, so a constant answer earns at most half.
- `task-sql-pending-requests-001` (database): SQL on `invites(id, candidate_id, status, company_name, role_title, salary_range, created_at)` plus a one-row `invite_query(candidate_id)`; outputs `company_name, role_title, salary_range, created_at`, `created_at DESC, id DESC`, NULL salary kept. 10 tests.
- `task-sql-score-ranking-001` (database): SQL on `candidates(id, target_role, published boolean, verified_score numeric(5,2))` plus a one-row `ranking_query(target_role, max_rows)`; outputs `id, verified_score`, score DESC then id ASC, at most `max_rows`. 11 tests.
- `task-fullstack-assessment-flow-001` (full_stack): function; all. `advance_session(session: Session, answer: Answer) -> {accepted, answered, current_order_index, is_complete}`; rejects a complete session or a blank answer without changing counters. 10 tests.
- `task-pandas-cleaning-001` (ai_ml): function; all. `clean_skill_lists(profiles) -> list<{id, skills}>` over plain lists (no pandas in the runner): first profile per id, split on commas, trim, ASCII first-letter capitalisation, dedupe, code-point sort, null skills give `[]`. 11 tests.

Every reference passes in every language, every unchanged starter scores 0, and one alternative solution per spec passes (TypeScript, JavaScript, C++, Java, a `IN (subquery)` query and a `ROW_NUMBER()` query).

AI-graded RAG coding tasks (no spec file): `frontend-react-state-001`, `frontend-accessibility-001`, `task-react-skill-tags-001`, `task-next-dashboard-fetch-001` (React/Next component behaviour, rendering and accessibility); `backend-fastapi-validation-001` and `database-sql-query-001` (short concept tasks that overlap the runnable ones above); `fullstack-coding-filter-001`, `fullstack-coding-requests-filter-001` and `task-fullstack-report-publish-001` (UI plus API contract across tiers); `aiml-coding-pandas-001` and `task-ml-evaluate-model-001` (pandas / scikit-learn work the runner images cannot execute).

**Counts.** `runnable_coding_counts()` stays bank-only: it is what the bank coding slot draws from, and RAG records have no bank role or id. RAG runnables are counted separately by `runnable_rag_coding_counts()`, keyed by the record's `role_family`: backend 2, database 2, full_stack 1, ai_ml 1 (all intermediate), frontend 0.

**RAG selection finding.** `balanced_rag_selection` fills its coding slot with `slot_for_result` and has no runnable preference, and RAG retrieval weights role at only 15%, so a RAG interview can still land on an AI-graded coding task or (for frontend, which has no RAG runnable) always will. RAG assessment is off by default (`enable_rag_assessment=False`); the demo path is the bank selection, which now prefers same-role runnable questions. Not changed here.

**Dataset concern.** `full_stack_demo.json` and `xlr8hire_core_rag_dataset.json` share three ids (`backend-fastapi-validation-001`, `role-discovery-fullstack-001`, `rubric-api-database-001`), so `load_rag_dataset_dir` on `data/rag` (the default `RAG_DATASET_PATH`) raises `RAGDatasetLoadError`. This predates this work; the RAG spec loader reads each file on its own instead and the first file (sorted by name) wins for a shared id. None of the shared ids has a spec.
