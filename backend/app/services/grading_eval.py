"""Grading accuracy evaluation: the labelled gold answer set and its validator.

Each gold item is a realistic candidate answer to one question-bank question,
with the range the per-question AI score (0-100, after the grader's clamps and
deterministic caps) should land in. Coding items carry the hidden-test result
separately; their range covers the AI part only.
"""

from __future__ import annotations

import json
from collections import Counter
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ValidationError

from app.services.question_bank_seed import _complete_bank


GOLD_PATH = Path(__file__).resolve().parents[2] / "tests" / "grading_eval" / "gold_answers.json"

Kind = Literal["strong", "short_correct", "partial", "padded", "confident_wrong", "off_topic", "blank_or_idk"]

KIND_RANGES: dict[str, tuple[int, int]] = {
    "strong": (75, 100),
    "short_correct": (55, 85),
    "partial": (40, 70),
    "padded": (15, 50),
    "confident_wrong": (0, 35),
    "off_topic": (0, 30),
    "blank_or_idk": (0, 15),
}

MIN_ITEMS, MAX_ITEMS = 36, 42
MIN_QUESTIONS, MAX_QUESTIONS = 8, 10
MIN_PER_KIND = 3
MIN_CODING_QUESTIONS = 2
REQUIRED_TYPES = ("text", "scenario", "system_design")
HOLDOUT_SHARE = (0.30, 0.40)
HIDDEN_TEST_STATUSES = {"passed", "failed", "not_run"}


class GoldItem(BaseModel):
    id: str
    question_id: str
    kind: Kind
    split: Literal["tune", "holdout"]
    answer_text: str
    code_text: str = ""
    hidden_tests: dict | None = None
    min_score: int
    max_score: int
    why: str


@lru_cache(maxsize=1)
def _bank_index() -> dict[str, dict]:
    return {record["id"]: record for record in _complete_bank()}


def bank_by_id() -> dict[str, dict]:
    """Question-bank records keyed by id (a fresh dict; records are shared)."""
    return dict(_bank_index())


def _check_item(item: GoldItem, bank: dict[str, dict]) -> None:
    where = f"gold item {item.id!r}"
    question = bank.get(item.question_id)
    if question is None:
        raise ValueError(f"{where}: question_id {item.question_id!r} is not in the question bank")
    if question["question_type"] == "mcq":
        raise ValueError(f"{where}: question {item.question_id!r} is an mcq question")
    if not 0 <= item.min_score < item.max_score <= 100:
        raise ValueError(f"{where}: needs 0 <= min_score < max_score <= 100, got {item.min_score}..{item.max_score}")
    low, high = KIND_RANGES[item.kind]
    if item.min_score < low or item.max_score > high:
        raise ValueError(
            f"{where}: range {item.min_score}..{item.max_score} is outside the {item.kind} default {low}..{high}"
        )
    if not item.why.strip():
        raise ValueError(f"{where}: why is empty")
    if question["question_type"] == "coding":
        if not item.code_text.strip():
            raise ValueError(f"{where}: coding item needs code_text")
        hidden = item.hidden_tests
        if not isinstance(hidden, dict) or set(hidden) != {"status", "passed", "total"}:
            raise ValueError(f"{where}: hidden_tests must be {{status, passed, total}}")
        if hidden["status"] not in HIDDEN_TEST_STATUSES:
            raise ValueError(f"{where}: hidden_tests status {hidden['status']!r} is not one of {sorted(HIDDEN_TEST_STATUSES)}")
        passed, total = hidden["passed"], hidden["total"]
        if type(passed) is not int or type(total) is not int or not 0 <= passed <= total:
            raise ValueError(f"{where}: hidden_tests needs integers 0 <= passed <= total")
        if hidden["status"] == "passed" and passed != total:
            raise ValueError(f"{where}: hidden_tests status passed but {passed}/{total}")
        if hidden["status"] == "not_run" and passed != 0:
            raise ValueError(f"{where}: hidden_tests not_run but passed {passed}")
    elif item.code_text.strip() or item.hidden_tests is not None:
        raise ValueError(f"{where}: only coding items carry code_text or hidden_tests")


def _check_set(items: list[GoldItem], bank: dict[str, dict]) -> None:
    if not MIN_ITEMS <= len(items) <= MAX_ITEMS:
        raise ValueError(f"gold set has {len(items)} items, needs {MIN_ITEMS}-{MAX_ITEMS}")
    duplicates = [item_id for item_id, count in Counter(item.id for item in items).items() if count > 1]
    if duplicates:
        raise ValueError(f"gold set has duplicate ids: {sorted(duplicates)}")

    question_ids = {item.question_id for item in items}
    if not MIN_QUESTIONS <= len(question_ids) <= MAX_QUESTIONS:
        raise ValueError(f"gold set covers {len(question_ids)} questions, needs {MIN_QUESTIONS}-{MAX_QUESTIONS}")
    types = Counter(bank[question_id]["question_type"] for question_id in question_ids)
    if types["coding"] < MIN_CODING_QUESTIONS:
        raise ValueError(f"gold set covers {types['coding']} coding questions, needs {MIN_CODING_QUESTIONS}")
    for required in REQUIRED_TYPES:
        if types[required] < 1:
            raise ValueError(f"gold set covers no {required} question")

    kinds = Counter(item.kind for item in items)
    thin = sorted(kind for kind in KIND_RANGES if kinds[kind] < MIN_PER_KIND)
    if thin:
        raise ValueError(f"gold set has fewer than {MIN_PER_KIND} items of kinds {thin}")

    holdout = [item for item in items if item.split == "holdout"]
    share = len(holdout) / len(items)
    if not HOLDOUT_SHARE[0] <= share <= HOLDOUT_SHARE[1]:
        raise ValueError(f"gold set holdout share is {share:.0%}, needs 30-40%")
    missing = sorted(set(KIND_RANGES) - {item.kind for item in holdout})
    if missing:
        raise ValueError(f"gold set holdout lacks kinds {missing}")


def load_gold_set(path: Path = GOLD_PATH) -> list[GoldItem]:
    """Load and validate the gold set. Any broken rule raises ValueError."""
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"cannot read gold set {path}: {exc}") from exc
    if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("items"), list):
        raise ValueError("gold set must be {\"version\": 1, \"items\": [...]}")

    bank = _bank_index()
    items: list[GoldItem] = []
    for index, raw in enumerate(data["items"]):
        label = raw.get("id", f"#{index}") if isinstance(raw, dict) else f"#{index}"
        try:
            item = GoldItem.model_validate(raw)
        except ValidationError as exc:
            raise ValueError(f"gold item {label!r}: {exc}") from exc
        _check_item(item, bank)
        items.append(item)
    _check_set(items, bank)
    return items
