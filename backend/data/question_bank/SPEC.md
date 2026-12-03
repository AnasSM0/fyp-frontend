You are writing interview questions for HirdUp, an AI technical-assessment platform for computer-science students and fresh graduates (entry level). Questions are answered in a web form, scored by an AI evaluator against the rubric.

TASK: For EACH role listed at the end, create the file `data/question_bank/<role>.json` (relative to the working directory). Create the folder if missing. Each file is a JSON array of exactly 81 question objects. Write ONLY these files. Do not edit any other file. Do not run git.

Per role, 27 questions per difficulty (beginner, intermediate, advanced), and within each difficulty exactly:
- 9 "role_conceptual": question_type "text" (5) or "mcq" (4); category "technical_fundamentals" or "role_specific"
- 5 "system_design": question_type "system_design"; category "system_design"
- 5 "debugging": question_type "scenario"; category "debugging"; describe a concrete bug/symptom to diagnose
- 3 "coding": question_type "coding"; category "technical_fundamentals"; candidate writes a small function or component
- 5 "communication": question_type "communication"; category "communication"; explaining a tradeoff/decision to a teammate or non-technical stakeholder

Object schema (all keys required, no extra keys):
{
  "id": "<role>-<short-kebab-topic>-<difficulty>",          // unique across the file, lowercase, max 80 chars
  "role": "<role>",
  "category": "<as above>",
  "tech_stack": ["2-4 relevant technologies"],
  "difficulty": "beginner" | "intermediate" | "advanced",
  "question_type": "<as above>",
  "question_text": "<one clear question, 1-3 sentences, specific and realistic, no answer hints>",
  "expected_concepts": ["3-5 short concept names, e.g. 'React Hooks', 'database normalization', 'idempotency'"],
  "scoring_rubric": { ... see below ... },
  "time_limit_seconds": <beginner 300, intermediate 420, advanced 600; coding +300; mcq 120>,
  "follow_up_templates": ["one probing follow-up question"]          // [] for mcq
}

scoring_rubric:
- text/scenario/system_design/communication: {"excellent": "...", "adequate": "...", "poor": "..."} (one sentence each)
- coding: {"requires_code": true, "excellent": "...", "adequate": "...", "poor": "..."}
- mcq: {"mcq": {"correct_option_id": "a|b|c|d", "options": [{"id":"a","text":"..."},{"id":"b","text":"..."},{"id":"c","text":"..."},{"id":"d","text":"..."}]}}
  Spread correct answers across a, b, c and d. Distractors must be plausible. Exactly one correct option.

IMPORTANT wording rules (an automatic classifier reads question_text):
- role_conceptual questions must NOT contain the words "code", "coding", "algorithm", "debug", "scenario", "design", "architecture", "system", "communication", "tradeoff", "stakeholder".
- communication questions must contain "explain", "tradeoff" or "stakeholder" and must NOT contain "code", "debug", "scenario".
- debugging questions must NOT contain "code" or "algorithm" (say "function", "query", "component", "endpoint" instead).
- system_design questions must NOT contain "code", "debug", "scenario", "communication", "tradeoff", "stakeholder".
- Each question must be meaningfully different from every other (no rephrased duplicates). Cover breadth of the role.
- Difficulty must be real: beginner = fundamentals, intermediate = applied, advanced = scale/edge cases/failure modes, still answerable by a strong graduate.
- English, no markdown inside strings, valid JSON (double quotes, no trailing commas, no comments).

Role scopes:
- frontend: HTML/CSS, accessibility, JavaScript, TypeScript, React, Next.js, state management, performance, testing.
- backend: HTTP/REST, Python/FastAPI or Node, auth/JWT, databases from the API side, caching, queues, security, testing.
- full_stack: end-to-end features spanning React/Next.js + API + database, deployment, auth flows, integration testing.
- ai_ml: Python data handling, ML fundamentals, model evaluation, embeddings, RAG, LLM prompting, MLOps basics.
- database: SQL, schema design, normalization, indexing, transactions, isolation levels, PostgreSQL, query optimization.
- general: computer-science fundamentals for any developer: data structures, complexity, Git, OS/networking basics, clean code practices, testing basics.

When done, reply with one line per file: "<role>: <count> questions".

ROLES FOR THIS RUN:
