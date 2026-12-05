import json
from collections import Counter
from pathlib import Path

import pytest

from app.services.grading_eval import GOLD_PATH, bank_by_id, load_gold_set


DEFAULT_RANGES = {
    "strong": (75, 100),
    "short_correct": (55, 85),
    "partial": (40, 70),
    "padded": (15, 50),
    "confident_wrong": (0, 35),
    "off_topic": (0, 30),
    "blank_or_idk": (0, 15),
}


def test_gold_set_is_valid() -> None:
    items = load_gold_set()
    assert 36 <= len(items) <= 42

    ids = [item.id for item in items]
    assert len(ids) == len(set(ids))

    bank = bank_by_id()
    for item in items:
        assert item.question_id in bank, item.id
        assert bank[item.question_id]["question_type"] != "mcq", item.id

    question_ids = {item.question_id for item in items}
    assert 8 <= len(question_ids) <= 10
    types = Counter(bank[question_id]["question_type"] for question_id in question_ids)
    assert types["coding"] >= 2
    for required in ("text", "scenario", "system_design"):
        assert types[required] >= 1, required

    kinds = Counter(item.kind for item in items)
    assert set(kinds) == set(DEFAULT_RANGES)
    assert all(count >= 3 for count in kinds.values()), kinds

    for item in items:
        low, high = DEFAULT_RANGES[item.kind]
        assert 0 <= item.min_score < item.max_score <= 100, item.id
        assert low <= item.min_score and item.max_score <= high, item.id

    holdout = [item for item in items if item.split == "holdout"]
    assert 0.30 <= len(holdout) / len(items) <= 0.40
    assert {item.kind for item in holdout} == set(DEFAULT_RANGES)

    for item in items:
        if bank[item.question_id]["question_type"] == "coding":
            assert item.code_text.strip(), item.id
            hidden = item.hidden_tests
            assert isinstance(hidden, dict), item.id
            assert set(hidden) == {"status", "passed", "total"}, item.id
            assert hidden["status"] in {"passed", "failed", "not_run"}, item.id
            assert isinstance(hidden["passed"], int) and isinstance(hidden["total"], int), item.id
            assert 0 <= hidden["passed"] <= hidden["total"], item.id


def test_loader_rejects_bad_range(tmp_path: Path) -> None:
    data = json.loads(GOLD_PATH.read_text(encoding="utf-8"))
    target = data["items"][0]
    target["min_score"], target["max_score"] = target["max_score"], target["min_score"]
    bad = tmp_path / "gold.json"
    bad.write_text(json.dumps(data), encoding="utf-8")

    with pytest.raises(ValueError, match=target["id"]):
        load_gold_set(bad)


def test_loader_rejects_range_outside_kind_default(tmp_path: Path) -> None:
    data = json.loads(GOLD_PATH.read_text(encoding="utf-8"))
    target = next(item for item in data["items"] if item["kind"] == "padded")
    target["max_score"] = 60
    bad = tmp_path / "gold.json"
    bad.write_text(json.dumps(data), encoding="utf-8")

    with pytest.raises(ValueError, match=target["id"]):
        load_gold_set(bad)
