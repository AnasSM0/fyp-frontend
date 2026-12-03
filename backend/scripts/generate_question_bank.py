"""Regenerate one role's question file with DeepSeek through LangChain.

The bank in data/question_bank/*.json was first written from SPEC.md (in the
same folder) and then validated and de-duplicated by
app/services/question_bank_seed.py. Use this script to regenerate or extend a
role with the project's own DeepSeek key:

    .venv/Scripts/python.exe scripts/generate_question_bank.py --role backend [--out data/question_bank/backend.json]

The output is validated with the same checks the seeder uses; invalid records
are dropped and reported. Generated questions are marked reviewed=false until a
team member reviews them.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.services.question_bank_seed import GENERATED_BANK_DIR, question_problems  # noqa: E402

DIFFICULTIES = ("beginner", "intermediate", "advanced")


def generate(role: str, difficulty: str) -> list[dict]:
    from langchain_core.messages import HumanMessage, SystemMessage
    from langchain_deepseek import ChatDeepSeek

    settings = get_settings()
    if not settings.deepseek_api_key:
        raise SystemExit("DEEPSEEK_API_KEY is not set in backend/.env")
    spec = (GENERATED_BANK_DIR / "SPEC.md").read_text(encoding="utf-8")
    llm = ChatDeepSeek(
        model=settings.deepseek_model,
        api_key=settings.deepseek_api_key,
        api_base=settings.deepseek_base_url,
        temperature=0.7,
        timeout=300,
        max_retries=1,
        model_kwargs={"response_format": {"type": "json_object"}},
    )
    instruction = (
        f"Generate only the 27 '{difficulty}' questions for role '{role}' following the spec. "
        'Return a JSON object {"questions": [...]} instead of writing a file.'
    )
    reply = llm.invoke([SystemMessage(content=spec), HumanMessage(content=instruction)])
    return json.loads(reply.content).get("questions", [])


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate HirdUp questions for one role with DeepSeek.")
    parser.add_argument("--role", required=True)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    out = args.out or GENERATED_BANK_DIR / f"{args.role}.json"

    questions: list[dict] = []
    for difficulty in DIFFICULTIES:
        batch = generate(args.role, difficulty)
        valid = [item for item in batch if isinstance(item, dict) and not question_problems(item)]
        print(f"{args.role}/{difficulty}: {len(valid)} valid of {len(batch)}")
        questions.extend(valid)
    out.write_text(json.dumps(questions, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(questions)} questions to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
