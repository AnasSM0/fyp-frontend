# Execution specs

One file per runnable coding question: `backend/data/execution/<role>/<question_id>.json`, where `<role>` is the question's role and `<question_id>` is its id in the question bank. The file is the `execution` object described in `docs/superpowers/specs/2026-12-03-code-runner-design.md` and validated by `parse_execution_spec` (`app/services/sandbox/spec.py`): `kind` (`function`, `class` or `sql`), `languages`, `starter`, `examples`, `hidden`, `reference`, plus `function_name` and `signature`, or `class_name` and `methods`, or `schema_sql`.

**Trust rule: specs may only come from files in this folder (or the hand-written seed module), never from database rows, LLM output, recruiter input or any API, because SQL specs run as the database superuser inside the SQL sandbox.**

- Seeding (`app/seed/question_bank.py`) merges each spec into the question's `scoring_rubric["execution"]` with `execution_supported: true`. A file that does not parse, or whose id/role does not match a bank question, stops seeding with the file path. Re-seeding is idempotent and replaces the stored spec; deleting a file removes `execution` from that question on the next seed.
- Only questions with a spec are runnable; the interview's coding slot picks only those.
- Verify before committing: `python scripts/verify_execution_specs.py [--role R] [--question ID]` (needs Docker and the images). It runs every reference solution in every listed language against examples plus hidden tests and exits non-zero on any failure. Its output shows counts and test names only.
