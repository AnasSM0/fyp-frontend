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
    GoldItem,
    RunResult,
    bank_by_id,
    build_mock_batches,
    grade_mock_batch,
    load_gold_set,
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
