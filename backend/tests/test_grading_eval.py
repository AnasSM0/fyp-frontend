import importlib.util
import json
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.schemas.evaluation import AIBatchEvaluationDraft
from app.services.ai_provider import ProviderState, StubAIProvider
from app.services.grading_eval import (
    GOLD_PATH,
    HARD_GOLD_PATH,
    HARD_RULES,
    MAIN_RULES,
    GoldItem,
    RunResult,
    bank_by_id,
    build_mock_batches,
    grade_mock_batch,
    load_gold_set,
    load_hard_gold_set,
    rubric_documents,
    run_measurement,
    summarize,
)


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


# --- Hard gold set ---------------------------------------------------------------------

HARD_KIND_MINIMUMS = {
    "confident_wrong": 3,
    "padded": 2,
    "short_correct": 2,
    "off_topic": 2,
    "partial": 2,
    "strong": 2,
}


def test_hard_gold_set_is_valid() -> None:
    items = load_hard_gold_set()
    assert 12 <= len(items) <= 14

    ids = [item.id for item in items]
    assert len(ids) == len(set(ids))
    main_ids = {item.id for item in load_gold_set()}
    assert not main_ids.intersection(ids), "hard ids must not collide with main ids"

    bank = bank_by_id()
    for item in items:
        assert item.question_id in bank, item.id
        assert bank[item.question_id]["question_type"] != "mcq", item.id

    per_question = Counter(item.question_id for item in items)
    assert len(per_question) >= 7
    assert max(per_question.values()) <= 2, per_question
    types = Counter(bank[question_id]["question_type"] for question_id in per_question)
    assert types["coding"] >= 1
    assert sum(1 for required in ("text", "scenario", "system_design") if types[required] >= 1) >= 2

    kinds = Counter(item.kind for item in items)
    for kind, minimum in HARD_KIND_MINIMUMS.items():
        assert kinds[kind] >= minimum, (kind, kinds)

    for item in items:
        low, high = DEFAULT_RANGES[item.kind]
        assert 0 <= item.min_score < item.max_score <= 100, item.id
        assert low <= item.min_score and item.max_score <= high, item.id
        assert item.why.strip(), item.id

    holdout = [item for item in items if item.split == "holdout"]
    assert 0.30 <= len(holdout) / len(items) <= 0.40
    assert {"confident_wrong", "padded", "off_topic", "strong"} <= {item.kind for item in holdout}

    for item in items:
        if bank[item.question_id]["question_type"] == "coding":
            assert item.code_text.strip(), item.id
            hidden = item.hidden_tests
            assert isinstance(hidden, dict) and set(hidden) == {"status", "passed", "total"}, item.id
            assert 0 <= hidden["passed"] <= hidden["total"], item.id
        else:
            assert not item.code_text.strip() and item.hidden_tests is None, item.id

    # At most 2 answers per question keeps a run at 2 batches of the live size.
    assert len(build_mock_batches(items, bank)) == 2


def test_main_rules_unchanged() -> None:
    assert len(load_gold_set()) == 41
    assert len(load_gold_set(GOLD_PATH, MAIN_RULES)) == 41
    assert (MAIN_RULES.min_items, MAIN_RULES.max_items) == (36, 42)
    assert (MAIN_RULES.min_questions, MAIN_RULES.max_questions) == (8, 10)
    assert MAIN_RULES.max_items_per_question is None
    assert MAIN_RULES.min_coding_questions == 2
    assert MAIN_RULES.required_types == ("text", "scenario", "system_design")
    assert MAIN_RULES.min_required_types == 3
    assert dict(MAIN_RULES.min_per_kind) == {kind: 3 for kind in DEFAULT_RANGES}
    assert MAIN_RULES.holdout_share == (0.30, 0.40)
    assert set(MAIN_RULES.holdout_kinds) == set(DEFAULT_RANGES)

    # The hard set is far too small for the main rules, and the main set too big for the hard ones.
    with pytest.raises(ValueError, match="items"):
        load_gold_set(HARD_GOLD_PATH)
    with pytest.raises(ValueError, match="items"):
        load_gold_set(GOLD_PATH, HARD_RULES)


def test_hard_rules_reject_three_per_question(tmp_path: Path) -> None:
    data = json.loads(HARD_GOLD_PATH.read_text(encoding="utf-8"))
    bank = bank_by_id()
    per_question = Counter(item["question_id"] for item in data["items"])
    # Retarget one text item onto another text question that already has 2 answers, so
    # only the per-question rule breaks (item count, question types and kinds still hold).
    text_items = [item for item in data["items"] if bank[item["question_id"]]["question_type"] == "text"]
    target_question = next(
        question_id for question_id, count in per_question.items()
        if count == 2 and bank[question_id]["question_type"] == "text"
    )
    mover = next(item for item in text_items if item["question_id"] != target_question)
    mover["question_id"] = target_question
    bad = tmp_path / "hard.json"
    bad.write_text(json.dumps(data), encoding="utf-8")

    with pytest.raises(ValueError, match="at most 2 items per question"):
        load_gold_set(bad, HARD_RULES)


# --- Measuring harness ---------------------------------------------------------------


SCRIPT_PATH = Path(__file__).resolve().parents[1] / "scripts" / "measure_grading.py"

# Local rubric retrieval exactly as live runs it in local mode, without any network.
HARNESS_SETTINGS = SimpleNamespace(
    enable_rag_evaluation=True,
    enable_rag_evaluation_fallback=True,
    ai_free_tier_mode=False,
    rag_evaluation_embedding_mode="local",
)


class FakeProvider:
    """Returns a chosen score per question id; ids in ``omit`` are left out of the reply."""

    def __init__(self, scores: dict[str, int] | None = None, *, default: int = 70, omit: set[str] | None = None):
        self.scores = scores or {}
        self.default = default
        self.omit = omit or set()
        self.payloads: list[dict] = []
        self.state = ProviderState(provider="fake", model="fake-model")

    def evaluate_assessment_batch(self, payload: dict) -> AIBatchEvaluationDraft:
        self.payloads.append(payload)
        evaluations = []
        for entry in payload["questions"]:
            question_id = entry["question"]["assessment_question_id"]
            if question_id in self.omit:
                continue
            evaluations.append(
                {
                    "question_id": question_id,
                    "score": self.scores.get(question_id, self.default),
                    "answer_status": "answered",
                    "feedback": "Fake feedback.",
                    "evidence_found": ["fake evidence"],
                }
            )
        return AIBatchEvaluationDraft(question_evaluations=evaluations, candidate_summary="Fake summary.")


def load_script():
    module_spec = importlib.util.spec_from_file_location("measure_grading", SCRIPT_PATH)
    module = importlib.util.module_from_spec(module_spec)
    module_spec.loader.exec_module(module)
    return module


def batch_containing(item_id: str):
    batches = build_mock_batches(load_gold_set(), bank_by_id())
    return next(batch for batch in batches if item_id in [item.id for item in batch.items])


def test_batches_never_repeat_a_question() -> None:
    items = load_gold_set()
    batches = build_mock_batches(items, bank_by_id())

    placed = [item.id for batch in batches for item in batch.items]
    assert sorted(placed) == sorted(item.id for item in items)
    for batch in batches:
        question_ids = [item.question_id for item in batch.items]
        assert len(question_ids) == len(set(question_ids))
        assert 1 <= len(batch.items) <= 7

    again = build_mock_batches(items, bank_by_id())
    assert [[item.id for item in batch.items] for batch in again] == [[item.id for item in batch.items] for batch in batches]


def test_answer_ids_are_gold_ids() -> None:
    items = load_gold_set()
    bank = bank_by_id()
    for batch in build_mock_batches(items, bank):
        assert [answer.assessment_question_id for answer in batch.answers] == [item.id for item in batch.items]
        assert batch.integrity.integrity_score == 100
        assert batch.integrity.risk_level == "low"
        for answer, item in zip(batch.answers, batch.items):
            record = bank[item.question_id]
            assert answer.id is not None
            assert answer.assessment_question.id == item.id
            assert answer.assessment_question.question_text == record["question_text"]
            assert answer.answer_text == item.answer_text
            if record["question_type"] == "coding":
                hidden = answer.answer_metadata["hidden_tests"]
                assert {key: hidden[key] for key in ("status", "passed", "total")} == item.hidden_tests
                assert hidden["language"] == "python"
            else:
                assert "hidden_tests" not in answer.answer_metadata


def test_grade_mock_batch_uses_live_caps() -> None:
    batch = batch_containing("auth401-idk")
    provider = FakeProvider(default=90)

    scores = grade_mock_batch(provider, batch, HARNESS_SETTINGS)

    assert set(scores) == {item.id for item in batch.items}
    assert scores["auth401-idk"] <= 25
    assert len(provider.payloads) == 1
    sent_ids = [entry["question"]["assessment_question_id"] for entry in provider.payloads[0]["questions"]]
    assert sent_ids == [item.id for item in batch.items]


def test_omitted_item_reported_missing() -> None:
    batch = batch_containing("auth401-strong")
    provider = FakeProvider(default=80, omit={"auth401-strong"})

    scores = grade_mock_batch(provider, batch, HARNESS_SETTINGS)

    assert scores["auth401-strong"] is None
    assert all(isinstance(score, int) for item_id, score in scores.items() if item_id != "auth401-strong")

    items = load_gold_set()
    run = RunResult(
        label="t", provider="fake", model="fake-model", timestamp="2026-12-05T00:00:00+00:00",
        scores={item_id: [score] for item_id, score in scores.items()},
    )
    summary = summarize([item for item in items if item.id in scores], run)
    assert summary["missing"] == ["auth401-strong"]
    assert "auth401-strong" not in [miss["id"] for miss in summary["misses"]]


def test_omitted_insufficient_answer_keeps_live_deterministic_score() -> None:
    batch = batch_containing("auth401-idk")
    provider = FakeProvider(default=80, omit={"auth401-idk"})

    scores = grade_mock_batch(provider, batch, HARNESS_SETTINGS)

    assert isinstance(scores["auth401-idk"], int)
    assert scores["auth401-idk"] <= 15

    items = load_gold_set()
    run = RunResult(
        label="t", provider="fake", model="fake-model", timestamp="2026-12-05T00:00:00+00:00",
        scores={item_id: [score] for item_id, score in scores.items()},
    )
    summary = summarize([item for item in items if item.id in scores], run)
    assert "auth401-idk" not in summary["missing"]
    assert "auth401-idk" not in summary["unscored"]

def gold(item_id: str, kind: str, split: str, low: int, high: int) -> GoldItem:
    return GoldItem(
        id=item_id, question_id="q", kind=kind, split=split, answer_text="a",
        min_score=low, max_score=high, why="w",
    )


def test_summarize_median_and_spread() -> None:
    items = [gold("a", "strong", "holdout", 75, 100), gold("b", "partial", "tune", 40, 70)]
    run = RunResult(
        label="t", provider="fake", model="fake-model", timestamp="2026-12-05T00:00:00+00:00",
        scores={"a": [80, 60, 70], "b": [50, 52, 51]},
    )

    summary = summarize(items, run)

    per_item = {row["id"]: row for row in summary["items"]}
    assert per_item["a"]["median"] == 70
    assert per_item["a"]["spread"] == 20
    assert summary["misses"] == [
        {"id": "a", "kind": "strong", "split": "holdout", "scores": [80, 60, 70], "median": 70, "min": 75, "max": 100}
    ]
    assert summary["in_range_pct"] == {"tune": 100.0, "holdout": 0.0, "all": 50.0}
    assert summary["by_kind"] == {"strong": 0.0, "partial": 100.0}
    assert summary["spread"]["within_10_pct"] == 50.0
    assert summary["spread"]["worst"][0] == {"id": "a", "spread": 20, "scores": [80, 60, 70]}
    targets = {target["name"]: target["pass"] for target in summary["targets"]}
    assert targets == {
        "holdout_in_range": False,
        "wrong_and_padded_at_most_max": True,
        "no_strong_below_70": True,  # 70 is not below 70
        "spread_within_10": False,
    }


def test_retry_once_then_abort_keeps_finished_scores() -> None:
    items = load_gold_set()

    class FailingProvider(FakeProvider):
        def evaluate_assessment_batch(self, payload: dict) -> AIBatchEvaluationDraft:
            if len(self.payloads) >= 1:
                self.payloads.append(payload)
                raise RuntimeError("rate_limited")
            return super().evaluate_assessment_batch(payload)

    sleeps: list[float] = []
    run, sample_payload = run_measurement(
        FailingProvider(), items, bank_by_id(), HARNESS_SETTINGS, label="t", repeats=2, sleep=sleeps.append,
    )

    assert sleeps == [20]
    assert run.complete is False
    assert "rate_limited" in (run.error or "")
    first_batch = build_mock_batches(items, bank_by_id())[0]
    assert set(run.scores) == {item.id for item in first_batch.items}
    assert all(len(scores) == 1 for scores in run.scores.values())
    assert sample_payload is not None


def test_rescore_needs_no_provider(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    script = load_script()

    def no_provider(*_args, **_kwargs):
        raise AssertionError("rescore must not build a provider")

    monkeypatch.setattr(script.ai_provider_factory, "build_real_provider", no_provider)
    items = load_gold_set()
    run = RunResult(
        label="old", provider="deepseek", model="deepseek-chat", timestamp="2026-12-05T00:00:00+00:00",
        scores={item.id: [item.min_score, item.min_score, item.max_score] for item in items},
    )
    stored = tmp_path / "old.json"
    stored.write_text(run.model_dump_json(), encoding="utf-8")

    script.main(["--rescore", str(stored), "--out-dir", str(tmp_path)])

    written = (tmp_path / "old-rescore.md").read_text(encoding="utf-8")
    assert "old" in written
    assert "holdout" in written


def test_script_gold_hard_rescore_rejects_foreign_ids(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    script = load_script()
    monkeypatch.setattr(script.ai_provider_factory, "build_real_provider", lambda *_a, **_k: pytest.fail("no provider"))
    main_items = load_gold_set()
    main_run = RunResult(
        label="main-run", provider="deepseek", model="deepseek-chat", timestamp="2026-12-05T00:00:00+00:00",
        scores={item.id: [item.min_score] for item in main_items},
    )
    stored = tmp_path / "main-run.json"
    stored.write_text(main_run.model_dump_json(), encoding="utf-8")

    with pytest.raises(SystemExit) as raised:
        script.main(["--gold", "hard", "--rescore", str(stored), "--out-dir", str(tmp_path)])

    assert raised.value.code not in (0, None)
    err = capsys.readouterr().err
    assert "hard" in err and main_items[0].id in err
    assert not (tmp_path / "main-run-rescore.md").exists()

    hard_items = load_hard_gold_set()
    hard_run = RunResult(
        label="hard-run", provider="deepseek", model="deepseek-chat", timestamp="2026-12-05T00:00:00+00:00",
        scores={item.id: [item.max_score] for item in hard_items},
    )
    stored_hard = tmp_path / "hard-run.json"
    stored_hard.write_text(hard_run.model_dump_json(), encoding="utf-8")

    script.main(["--gold", "hard", "--rescore", str(stored_hard), "--out-dir", str(tmp_path)])

    written = (tmp_path / "hard-run-rescore.md").read_text(encoding="utf-8")
    assert f"Gold items: {len(hard_items)}" in written

    # The same hard run against the default (main) gold set is refused too.
    with pytest.raises(SystemExit) as raised_main:
        script.main(["--rescore", str(stored_hard), "--label", "again", "--out-dir", str(tmp_path)])
    assert raised_main.value.code not in (0, None)
    assert not (tmp_path / "again.md").exists()


def test_ranges_sheet_hard_writes_hard_file(tmp_path: Path) -> None:
    script = load_script()

    script.main(["--gold", "hard", "--ranges-sheet", "--out-dir", str(tmp_path)])

    assert not (tmp_path / "ranges-review.md").exists()
    sheet = (tmp_path / "ranges-review-hard.md").read_text(encoding="utf-8")
    assert "gold_answers_hard.json" in sheet
    for item in load_hard_gold_set():
        assert f"| {item.id} |" in sheet
    assert "auth401-strong" not in sheet

    script.main(["--ranges-sheet", "--out-dir", str(tmp_path)])

    main_sheet = (tmp_path / "ranges-review.md").read_text(encoding="utf-8")
    assert "`backend/tests/grading_eval/gold_answers.json`" in main_sheet
    assert "auth401-strong" in main_sheet


def test_script_refuses_stub(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture) -> None:
    script = load_script()
    monkeypatch.setattr(script.ai_provider_factory, "build_real_provider", lambda *_a, **_k: (StubAIProvider(), None))

    with pytest.raises(SystemExit) as raised:
        script.main(["--label", "nope", "--repeats", "1", "--out-dir", str(tmp_path)])

    assert raised.value.code not in (0, None)
    assert "stub" in capsys.readouterr().err.lower()
    assert list(tmp_path.iterdir()) == []


def test_script_refuses_missing_provider(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    script = load_script()
    monkeypatch.setattr(script.ai_provider_factory, "build_real_provider", lambda *_a, **_k: (None, "init failed"))

    with pytest.raises(SystemExit) as raised:
        script.main(["--label", "nope", "--out-dir", str(tmp_path)])

    assert raised.value.code not in (0, None)
    assert list(tmp_path.iterdir()) == []


def test_rubric_documents_loaded() -> None:
    documents = rubric_documents()
    assert documents
    assert all(document.source_type == "rubric" for document in documents)
