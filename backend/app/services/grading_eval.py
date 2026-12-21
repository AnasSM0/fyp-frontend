"""Grading accuracy evaluation: the labelled gold answer set, its validator and
the measuring harness.

Each gold item is a realistic candidate answer to one question-bank question,
with the range the per-question AI score (0-100, after the grader's clamps and
deterministic caps) should land in. Coding items carry the hidden-test result
separately; their range covers the AI part only.

The harness grades gold items through exactly the live batch path: transient
ORM objects, live local rubric retrieval, ``build_batch_evaluation_payload``
(compressed above 15 000 chars, as live), the provider's batch call, then
``grade_answer_from_batch`` and ``evaluation_ai_score``.
"""

from __future__ import annotations

import json
import math
import statistics
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from types import MappingProxyType
from typing import Any, Callable, Literal, Mapping

from pydantic import BaseModel, Field, ValidationError

import app.models  # noqa: F401  (registers every mapper so transient ORM objects resolve)
from app.models.assessment import AssessmentAnswer, AssessmentQuestion, AssessmentSession
from app.models.profile import CandidateProfile
from app.models.rag import RagDocument
from app.schemas.integrity import IntegritySummary
from app.services.evaluation_service import (
    answer_status_for,
    batch_answer_evaluations_by_question,
    batch_payload_size_summary,
    build_batch_evaluation_payload,
    compact_rubric_context_for_answer,
    grade_answer_from_batch,
    objective_result_for,
    strongly_compress_batch_payload,
)
from app.services.question_bank_seed import _complete_bank
from app.schemas.rag import RAGDatasetRecord
from app.services.rag_dataset import load_rag_dataset_file
from app.services.rag_ingestion_service import _assign_record, rag_content_hash
from app.services.scoring_service import evaluation_ai_score


GOLD_DIR = Path(__file__).resolve().parents[2] / "tests" / "grading_eval"
GOLD_PATH = GOLD_DIR / "gold_answers.json"
HARD_GOLD_PATH = GOLD_DIR / "gold_answers_hard.json"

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

HIDDEN_TEST_STATUSES = {"passed", "failed", "not_run"}


@dataclass(frozen=True)
class GoldSetRules:
    """Set-level limits a gold set must meet (per-item rules are shared by every set)."""

    min_items: int
    max_items: int
    min_questions: int
    max_questions: int | None  # None: no upper bound
    max_items_per_question: int | None  # None: no cap
    min_coding_questions: int
    required_types: tuple[str, ...]
    min_required_types: int  # how many of required_types the set must cover
    min_per_kind: Mapping[str, int]  # read-only; kinds not listed have no minimum
    holdout_share: tuple[float, float]
    holdout_kinds: tuple[str, ...]  # kinds the holdout split must contain


MAIN_RULES = GoldSetRules(
    min_items=36,
    max_items=42,
    min_questions=8,
    max_questions=10,
    max_items_per_question=None,
    min_coding_questions=2,
    required_types=("text", "scenario", "system_design"),
    min_required_types=3,
    min_per_kind=MappingProxyType({kind: 3 for kind in KIND_RANGES}),
    holdout_share=(0.30, 0.40),
    holdout_kinds=tuple(KIND_RANGES),
)

HARD_RULES = GoldSetRules(
    min_items=12,
    max_items=14,
    min_questions=7,
    max_questions=None,
    max_items_per_question=2,  # keeps a run at 2 batches
    min_coding_questions=1,
    required_types=("text", "scenario", "system_design"),
    min_required_types=2,
    min_per_kind=MappingProxyType(
        {
            "confident_wrong": 3,
            "padded": 2,
            "short_correct": 2,
            "off_topic": 2,
            "partial": 2,
            "strong": 2,
            "blank_or_idk": 0,
        }
    ),
    holdout_share=(0.30, 0.40),
    holdout_kinds=("confident_wrong", "padded", "off_topic", "strong"),
)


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


def _check_set(items: list[GoldItem], bank: dict[str, dict], rules: GoldSetRules = MAIN_RULES) -> None:
    if not rules.min_items <= len(items) <= rules.max_items:
        raise ValueError(f"gold set has {len(items)} items, needs {rules.min_items}-{rules.max_items}")
    duplicates = [item_id for item_id, count in Counter(item.id for item in items).items() if count > 1]
    if duplicates:
        raise ValueError(f"gold set has duplicate ids: {sorted(duplicates)}")

    per_question = Counter(item.question_id for item in items)
    cap = rules.max_items_per_question
    if cap is not None:
        crowded = sorted(question_id for question_id, count in per_question.items() if count > cap)
        if crowded:
            raise ValueError(f"gold set has more than {cap} items for questions {crowded}; needs at most {cap} items per question")

    question_ids = set(per_question)
    if rules.max_questions is None:
        if len(question_ids) < rules.min_questions:
            raise ValueError(f"gold set covers {len(question_ids)} questions, needs at least {rules.min_questions}")
    elif not rules.min_questions <= len(question_ids) <= rules.max_questions:
        raise ValueError(
            f"gold set covers {len(question_ids)} questions, needs {rules.min_questions}-{rules.max_questions}"
        )
    types = Counter(bank[question_id]["question_type"] for question_id in question_ids)
    if types["coding"] < rules.min_coding_questions:
        raise ValueError(f"gold set covers {types['coding']} coding questions, needs {rules.min_coding_questions}")
    if rules.min_required_types >= len(rules.required_types):
        for required in rules.required_types:
            if types[required] < 1:
                raise ValueError(f"gold set covers no {required} question")
    else:
        covered = [required for required in rules.required_types if types[required] >= 1]
        if len(covered) < rules.min_required_types:
            raise ValueError(
                f"gold set covers question types {covered}, needs {rules.min_required_types} of {list(rules.required_types)}"
            )

    kinds = Counter(item.kind for item in items)
    thin = sorted(kind for kind, minimum in rules.min_per_kind.items() if kinds[kind] < minimum)
    if thin:
        minimums = {rules.min_per_kind[kind] for kind in thin}
        if len(minimums) == 1:
            raise ValueError(f"gold set has fewer than {minimums.pop()} items of kinds {thin}")
        needs = ", ".join(f"{kind} {rules.min_per_kind[kind]}" for kind in thin)
        raise ValueError(f"gold set has too few items of kinds {thin} (needs {needs})")

    holdout = [item for item in items if item.split == "holdout"]
    share = len(holdout) / len(items)
    low, high = rules.holdout_share
    if not low <= share <= high:
        raise ValueError(f"gold set holdout share is {share:.0%}, needs {round(low * 100)}-{round(high * 100)}%")
    missing = sorted(set(rules.holdout_kinds) - {item.kind for item in holdout})
    if missing:
        raise ValueError(f"gold set holdout lacks kinds {missing}")


def load_gold_set(path: Path = GOLD_PATH, rules: GoldSetRules = MAIN_RULES) -> list[GoldItem]:
    """Load and validate a gold set against ``rules``. Any broken rule raises ValueError."""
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
    _check_set(items, bank, rules)
    return items


def load_hard_gold_set() -> list[GoldItem]:
    """The hard gold set (answers aimed at known grader traps), validated by HARD_RULES."""
    return load_gold_set(HARD_GOLD_PATH, HARD_RULES)


# --- Measuring harness --------------------------------------------------------------------

RAG_DATA_DIR = Path(__file__).resolve().parents[2] / "data" / "rag"
CORE_RAG_DATASET = "xlr8hire_core_rag_dataset.json"
COMPRESSION_THRESHOLD_CHARS = 15000  # the live report compresses above this
RETRY_DELAY_SECONDS = 20
CODING_LANGUAGE = "python"  # every gold coding answer is Python; GoldItem has no language field
EXPERIENCE_LEVEL = "Student / Early Career"
MIXED_ROLE = "full_stack"

ROLE_PROFILES: dict[str, dict[str, Any]] = {
    "backend": {
        "target_role": "Backend Developer",
        "tech_stack": ["Python", "FastAPI", "PostgreSQL", "SQLAlchemy"],
        "skills": ["REST APIs", "SQL", "Authentication"],
    },
    "frontend": {
        "target_role": "Frontend Developer",
        "tech_stack": ["React", "JavaScript", "TypeScript"],
        "skills": ["Components", "State management", "CSS"],
    },
    "full_stack": {
        "target_role": "Full Stack Developer",
        "tech_stack": ["React", "FastAPI", "PostgreSQL"],
        "skills": ["REST APIs", "React", "SQL"],
    },
}

TARGET_HOLDOUT_IN_RANGE_PCT = 85.0
TARGET_STRONG_FLOOR = 70
TARGET_SPREAD_POINTS = 10
TARGET_SPREAD_WITHIN_PCT = 90.0


def _clean_integrity() -> IntegritySummary:
    return IntegritySummary(
        integrity_score=100,
        risk_level="low",
        summary="No suspicious browser or webcam integrity events were recorded.",
        events_by_type={},
        events_by_severity={},
        strongest_flags=[],
        recommendation="No action needed.",
        total_events=0,
        total_duration_ms=0,
        penalty_breakdown={"low": 0, "medium": 0, "high": 0, "repeated": 0, "duration": 0, "total": 0},
    )


@dataclass
class MockBatch:
    """One mock interview: gold items as transient answers, graded in one batch call."""

    index: int
    role: str
    items: list[GoldItem]
    profile: CandidateProfile
    session: AssessmentSession
    answers: list[AssessmentAnswer]
    integrity: IntegritySummary = field(default_factory=_clean_integrity)


def _batch_role(items: list[GoldItem], bank: dict[str, dict]) -> str:
    """The batch's interview role: the single role of its questions, else full stack.

    A live payload carries one profile per session, and a full-stack interview is the
    one that mixes backend, frontend and full-stack questions.
    """
    roles = {bank[item.question_id]["role"] for item in items}
    if len(roles) == 1 and next(iter(roles)) in ROLE_PROFILES:
        return next(iter(roles))
    return MIXED_ROLE


def _transient_profile(role: str) -> CandidateProfile:
    spec = ROLE_PROFILES[role]
    return CandidateProfile(
        id=f"grading-eval-{role}",
        target_role=spec["target_role"],
        experience_level=EXPERIENCE_LEVEL,
        tech_stack=list(spec["tech_stack"]),
        skills=list(spec["skills"]),
        verified_skills=[],
    )


def _transient_answer(item: GoldItem, record: dict, order_index: int, session_id: str) -> AssessmentAnswer:
    question = AssessmentQuestion(
        id=item.id,
        session_id=session_id,
        question_bank_id=record["id"],
        order_index=order_index,
        question_text=record["question_text"],
        question_type=record["question_type"],
        category=record["category"],
        difficulty=record["difficulty"],
        time_limit_seconds=record.get("time_limit_seconds") or 300,
        expected_concepts=list(record.get("expected_concepts") or []),
        scoring_rubric=dict(record.get("scoring_rubric") or {}),
        kind="planned",
    )
    metadata: dict[str, Any] = {}
    if record["question_type"] == "coding" and item.hidden_tests is not None:
        metadata["hidden_tests"] = {**item.hidden_tests, "language": CODING_LANGUAGE}
    # id must be set by hand: a transient answer has no flushed id, and the live
    # path treats an answer without an id as skipped.
    answer = AssessmentAnswer(
        id=item.id,
        session_id=session_id,
        assessment_question_id=item.id,
        question_bank_id=record["id"],
        order_index=order_index,
        answer_text=item.answer_text,
        code_text=item.code_text or None,
        duration_seconds=0,
        answer_metadata=metadata,
        ai_evaluation={},
    )
    answer.assessment_question = question
    return answer


def build_mock_batches(items: list[GoldItem], bank: dict[str, dict], batch_size: int = 7) -> list[MockBatch]:
    """Deal the gold items into mock interviews, never two answers to one question per batch.

    Items are sorted by (question_id, id) and dealt round-robin into
    max(ceil(n / batch_size), largest per-question count) batches, so the order is
    deterministic and batch sizes differ by at most one.
    """
    if not items:
        return []
    if batch_size < 1:
        raise ValueError("batch_size must be at least 1")
    per_question = Counter(item.question_id for item in items)
    count = max(math.ceil(len(items) / batch_size), max(per_question.values()))
    dealt: list[list[GoldItem]] = [[] for _ in range(count)]
    for position, item in enumerate(sorted(items, key=lambda gold: (gold.question_id, gold.id))):
        dealt[position % count].append(item)

    batches: list[MockBatch] = []
    for index, batch_items in enumerate(dealt):
        role = _batch_role(batch_items, bank)
        profile = _transient_profile(role)
        session = AssessmentSession(
            id=f"grading-eval-batch-{index + 1}",
            candidate_id=profile.id,
            status="completed",
            target_role=profile.target_role,
            experience_level=profile.experience_level,
            selected_difficulty="intermediate",
            current_order_index=len(batch_items),
            total_questions=len(batch_items),
            session_plan_metadata={},
        )
        answers = [
            _transient_answer(item, bank[item.question_id], order_index, session.id)
            for order_index, item in enumerate(batch_items)
        ]
        batches.append(
            MockBatch(index=index, role=role, items=batch_items, profile=profile, session=session, answers=answers)
        )
    return batches


@lru_cache(maxsize=1)
def _rubric_documents() -> tuple[RagDocument, ...]:
    # The dataset files share a few ids, so the directory loader refuses them together.
    # The core dataset is the file the deployment docs import, so its records win.
    records: dict[str, RAGDatasetRecord] = {}
    files = sorted(RAG_DATA_DIR.glob("*.json"), key=lambda path: (path.name == CORE_RAG_DATASET, path.name))
    for dataset_file in files:
        for record in load_rag_dataset_file(dataset_file).records:
            if record.source_type == "rubric":
                records[record.id] = record
    documents = []
    for record in records.values():
        document = RagDocument(id=record.id)
        _assign_record(document, record, rag_content_hash(record))  # exactly what ingestion stores
        documents.append(document)
    return tuple(documents)


def rubric_documents() -> list[RagDocument]:
    """Transient rubric documents built from backend/data/rag/*.json, as ingestion builds them."""
    return list(_rubric_documents())


class _ScalarRows:
    def __init__(self, rows: list[Any]):
        self._rows = rows

    def all(self) -> list[Any]:
        return list(self._rows)


class FakeRubricDB:
    """Stands in for the database session in local rubric retrieval.

    ``compact_rubric_context_for_answer`` only calls ``db.scalars(select(RagDocument)
    .where(active).where(source_type == "rubric")).all()`` in its local branch; these
    documents are already exactly that set.
    """

    def __init__(self, documents: list[RagDocument] | None = None):
        self.documents = list(documents) if documents is not None else rubric_documents()

    def scalars(self, _statement) -> _ScalarRows:
        return _ScalarRows([document for document in self.documents if document.is_active])


def mock_batch_payload(batch: MockBatch, settings, db: FakeRubricDB | None = None) -> dict:
    """The batch payload exactly as the live report builds it (compressed above 15 000 chars)."""
    db = db or FakeRubricDB()
    compact_rubrics_by_question: dict[str, list[dict]] = {}
    for answer in batch.answers:
        compact_rubrics, _context, _requested, _used = compact_rubric_context_for_answer(
            db, batch.profile, answer, settings
        )
        compact_rubrics_by_question[answer.assessment_question_id] = compact_rubrics
    payload = build_batch_evaluation_payload(
        batch.profile, batch.session, batch.answers, batch.integrity, compact_rubrics_by_question
    )
    if batch_payload_size_summary(payload)["total_estimated_chars"] > COMPRESSION_THRESHOLD_CHARS:
        payload = strongly_compress_batch_payload(payload)
    return payload


def grade_mock_batch(provider, batch: MockBatch, settings, db: FakeRubricDB | None = None) -> dict[str, int | None]:
    """Item id to per-question AI score for one batch call.

    ``None`` means the model omitted an item whose live score depends on the model:
    no objective result, and an original answer status that is neither skipped nor
    insufficient_response. Live would put a fallback number there (12), which says
    nothing about the model's grading, so the harness records the omission instead.
    Every other answer is scored exactly as live scores it, deterministically and
    whether or not the model returned it.
    """
    payload = mock_batch_payload(batch, settings, db)
    draft = provider.evaluate_assessment_batch(payload)
    compact_by_id = batch_answer_evaluations_by_question(draft)
    scores: dict[str, int | None] = {}
    for item, answer in zip(batch.items, batch.answers):
        compact = compact_by_id.get(answer.assessment_question_id)
        if compact is None and _uses_model_score(answer):
            scores[item.id] = None
            continue
        _status, evaluation, _caps = grade_answer_from_batch(answer, compact)
        scores[item.id] = evaluation_ai_score(evaluation)
    return scores


def _uses_model_score(answer) -> bool:
    """True when live grades this answer from the model's evaluation (not deterministically)."""
    return objective_result_for(answer) is None and answer_status_for(answer) not in {"skipped", "insufficient_response"}


class RunResult(BaseModel):
    label: str
    provider: str
    model: str
    timestamp: str
    scores: dict[str, list[int | None]] = Field(default_factory=dict)
    repeats: int = 1
    complete: bool = True
    error: str | None = None
    notes: list[str] = Field(default_factory=list)


class _RecordingProvider:
    def __init__(self, provider):
        self._provider = provider
        self.payloads: list[dict] = []

    def evaluate_assessment_batch(self, payload: dict):
        self.payloads.append(payload)
        return self._provider.evaluate_assessment_batch(payload)


def _provider_identity(provider) -> tuple[str, str]:
    state = getattr(provider, "state", None)
    return str(getattr(state, "provider", "unknown")), str(getattr(state, "model", "unknown"))


def run_measurement(
    provider,
    items: list[GoldItem],
    bank: dict[str, dict],
    settings,
    *,
    label: str,
    repeats: int = 3,
    batch_size: int = 7,
    sleep: Callable[[float], None] = time.sleep,
    log: Callable[[str], None] = lambda _message: None,
) -> tuple[RunResult, dict | None]:
    """Grade every batch ``repeats`` times. Returns the run and the first batch's payload.

    A failed batch is retried once after 20 s; a second failure stops the run, which
    keeps only what finished and is marked incomplete.
    """
    batches = build_mock_batches(items, bank, batch_size)
    db = FakeRubricDB()
    recorder = _RecordingProvider(provider)
    provider_name, model = _provider_identity(provider)
    run = RunResult(
        label=label,
        provider=provider_name,
        model=model,
        timestamp=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        repeats=repeats,
    )
    sample_payload: dict | None = None
    for repeat in range(repeats):
        for batch in batches:
            where = f"repeat {repeat + 1}/{repeats}, batch {batch.index + 1}/{len(batches)}"
            try:
                scores = grade_mock_batch(recorder, batch, settings, db)
            except Exception as first:  # noqa: BLE001 - any provider failure follows the retry rule
                log(f"{where} failed ({first}); retrying once in {RETRY_DELAY_SECONDS} s")
                sleep(RETRY_DELAY_SECONDS)
                try:
                    scores = grade_mock_batch(recorder, batch, settings, db)
                except Exception as second:  # noqa: BLE001
                    run.complete = False
                    run.error = f"{where} failed twice: {second}"
                    log(run.error)
                    return run, sample_payload
            if sample_payload is None and recorder.payloads:
                sample_payload = recorder.payloads[-1]
            for item_id, score in scores.items():
                run.scores.setdefault(item_id, []).append(score)
            log(f"{where} done")
        provider_name, model = _provider_identity(provider)
        run.provider, run.model = provider_name, model
    return run, sample_payload


def _pct(part: int, whole: int) -> float:
    return round(100.0 * part / whole, 1) if whole else 0.0


def _median(values: list[int]) -> float | int:
    middle = statistics.median(values)
    return int(middle) if float(middle).is_integer() else float(middle)


def summarize(items: list[GoldItem], run: RunResult) -> dict:
    """Accuracy and repeatability of one run against the gold ranges.

    In range uses the median of an item's non-``None`` repeats; spread is their max - min.
    ``missing`` lists items the model omitted at least once; an item with no score at all
    (``unscored``: omitted every time, or never run in an aborted run) is left out of every
    percentage, and any target that covers such an item cannot pass.
    """
    rows: list[dict] = []
    for item in items:
        scores = list(run.scores.get(item.id, []))
        valid = [score for score in scores if score is not None]
        median = _median(valid) if valid else None
        rows.append(
            {
                "id": item.id,
                "kind": item.kind,
                "split": item.split,
                "min": item.min_score,
                "max": item.max_score,
                "scores": scores,
                "median": median,
                "spread": (max(valid) - min(valid)) if valid else None,
                "repeats_scored": len(valid),
                "in_range": (item.min_score <= median <= item.max_score) if median is not None else None,
            }
        )
    scored = [row for row in rows if row["median"] is not None]
    unscored = [row["id"] for row in rows if row["median"] is None]

    def in_range_pct(selected: list[dict]) -> float:
        return _pct(sum(1 for row in selected if row["in_range"]), len(selected))

    by_kind_rows: dict[str, list[dict]] = defaultdict(list)
    for row in scored:
        by_kind_rows[row["kind"]].append(row)
    kinds_in_order = list(dict.fromkeys(item.kind for item in items))

    repeatable = [row for row in scored if row["repeats_scored"] >= 2]
    worst = sorted(repeatable, key=lambda row: (-row["spread"], row["id"]))[:5]
    within_10_pct = _pct(sum(1 for row in repeatable if row["spread"] <= TARGET_SPREAD_POINTS), len(repeatable))

    summary_in_range = {
        "tune": in_range_pct([row for row in scored if row["split"] == "tune"]),
        "holdout": in_range_pct([row for row in scored if row["split"] == "holdout"]),
        "all": in_range_pct(scored),
    }

    def unscored_of(predicate) -> list[str]:
        return [row["id"] for row in rows if row["median"] is None and predicate(row)]

    targets = []
    holdout_gaps = unscored_of(lambda row: row["split"] == "holdout")
    targets.append(
        {
            "name": "holdout_in_range",
            "rule": f"holdout >= {TARGET_HOLDOUT_IN_RANGE_PCT:g}% in range",
            "value": summary_in_range["holdout"],
            "pass": summary_in_range["holdout"] >= TARGET_HOLDOUT_IN_RANGE_PCT and not holdout_gaps,
            "unscored": holdout_gaps,
        }
    )
    over_max = [
        row["id"] for row in scored if row["kind"] in {"confident_wrong", "padded"} and row["median"] > row["max"]
    ]
    wrong_gaps = unscored_of(lambda row: row["kind"] in {"confident_wrong", "padded"})
    targets.append(
        {
            "name": "wrong_and_padded_at_most_max",
            "rule": "every confident_wrong and padded answer <= its max",
            "value": over_max,
            "pass": not over_max and not wrong_gaps,
            "unscored": wrong_gaps,
        }
    )
    weak_strong = [row["id"] for row in scored if row["kind"] == "strong" and row["median"] < TARGET_STRONG_FLOOR]
    strong_gaps = unscored_of(lambda row: row["kind"] == "strong")
    targets.append(
        {
            "name": "no_strong_below_70",
            "rule": f"no strong answer below {TARGET_STRONG_FLOOR}",
            "value": weak_strong,
            "pass": not weak_strong and not strong_gaps,
            "unscored": strong_gaps,
        }
    )
    targets.append(
        {
            "name": "spread_within_10",
            "rule": f"repeat spread <= {TARGET_SPREAD_POINTS} points for >= {TARGET_SPREAD_WITHIN_PCT:g}% of answers",
            "value": within_10_pct,
            "pass": bool(repeatable) and within_10_pct >= TARGET_SPREAD_WITHIN_PCT and not unscored,
            "unscored": unscored,
        }
    )

    return {
        "in_range_pct": summary_in_range,
        "misses": [
            {
                "id": row["id"],
                "kind": row["kind"],
                "split": row["split"],
                "scores": row["scores"],
                "median": row["median"],
                "min": row["min"],
                "max": row["max"],
            }
            for row in scored
            if not row["in_range"]
        ],
        "missing": [row["id"] for row in rows if None in row["scores"]],
        "unscored": unscored,
        "by_kind": {kind: in_range_pct(by_kind_rows[kind]) for kind in kinds_in_order if by_kind_rows[kind]},
        "spread": {
            "within_10_pct": within_10_pct,
            "worst": [{"id": row["id"], "spread": row["spread"], "scores": row["scores"]} for row in worst],
        },
        "targets": targets,
        "items": rows,
    }


def _cell(value: Any) -> str:
    text = "" if value is None else str(value)
    return text.replace("\r", " ").replace("\n", " ").replace("|", "\\|")


def _scores_text(scores: list[int | None]) -> str:
    return ", ".join("missing" if score is None else str(score) for score in scores) or "not run"


def render_markdown(items: list[GoldItem], run: RunResult, summary: dict) -> str:
    lines = [
        f"# Grading measurement: {run.label}",
        "",
        f"- Provider: {run.provider} ({run.model})",
        f"- Run at: {run.timestamp}",
        f"- Gold items: {len(items)}; repeats per item: {run.repeats}",
        f"- Run complete: {'yes' if run.complete else 'no, aborted: ' + _cell(run.error)}",
        "- Score: the per-question AI score after the live clamps and deterministic caps; "
        "in range uses the median of the repeats.",
    ]
    for note in run.notes:
        lines.append(f"- Note: {note}")
    lines += ["", "## Targets", "", "| Target | Rule | Value | Result |", "|---|---|---|---|"]
    for target in summary["targets"]:
        value = target["value"]
        value_text = f"{value}%" if isinstance(value, float) else (", ".join(value) or "none")
        result = "PASS" if target["pass"] else "FAIL"
        if target["unscored"]:
            result += f" (unscored: {', '.join(target['unscored'])})"
        lines.append(f"| {target['name']} | {_cell(target['rule'])} | {_cell(value_text)} | {_cell(result)} |")

    in_range = summary["in_range_pct"]
    lines += [
        "",
        "## In range",
        "",
        f"- Tune: {in_range['tune']}%",
        f"- Holdout: {in_range['holdout']}%",
        f"- All: {in_range['all']}%",
        f"- Missing (model omitted the item at least once): {', '.join(summary['missing']) or 'none'}",
        f"- Unscored (left out of every percentage): {', '.join(summary['unscored']) or 'none'}",
        "",
        "| Kind | In range |",
        "|---|---|",
    ]
    lines += [f"| {kind} | {pct}% |" for kind, pct in summary["by_kind"].items()]

    lines += ["", "## Misses", ""]
    if summary["misses"]:
        lines += ["| Item | Kind | Split | Scores | Median | Range |", "|---|---|---|---|---|---|"]
        lines += [
            f"| {miss['id']} | {miss['kind']} | {miss['split']} | {_scores_text(miss['scores'])} | "
            f"{miss['median']} | {miss['min']}-{miss['max']} |"
            for miss in summary["misses"]
        ]
    else:
        lines.append("None.")

    spread = summary["spread"]
    lines += [
        "",
        "## Repeatability",
        "",
        f"- Spread <= {TARGET_SPREAD_POINTS} points: {spread['within_10_pct']}% of items scored at least twice",
        "",
        "| Item | Spread | Scores |",
        "|---|---|---|",
    ]
    lines += [f"| {row['id']} | {row['spread']} | {_scores_text(row['scores'])} |" for row in spread["worst"]]

    lines += [
        "",
        "## All items",
        "",
        "| Item | Kind | Split | Range | Scores | Median | Spread | In range |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for row in summary["items"]:
        verdict = "-" if row["in_range"] is None else ("yes" if row["in_range"] else "no")
        lines.append(
            f"| {row['id']} | {row['kind']} | {row['split']} | {row['min']}-{row['max']} | "
            f"{_scores_text(row['scores'])} | {_cell(row['median'])} | {_cell(row['spread'])} | {verdict} |"
        )
    return "\n".join(lines) + "\n"


def _excerpt(text: str, limit: int = 110) -> str:
    flat = " ".join(text.split())
    return flat if len(flat) <= limit else flat[: limit - 3].rstrip() + "..."


def ranges_review_sheet(items: list[GoldItem], source: Path = GOLD_PATH) -> str:
    """A table of every gold item's question, kind, answer excerpt and range, for the owner to check."""
    bank = bank_by_id()
    source_name = f"backend/tests/grading_eval/{Path(source).name}"
    lines = [
        "# Gold answer ranges: review sheet",
        "",
        "Each row is one labelled answer and the range its per-question AI score should land in. "
        "Ranges sit inside the kind defaults and are never widened to make a run pass. "
        f"Source: `{source_name}`.",
        "",
        "| Question | Item | Kind | Split | Answer excerpt | Range |",
        "|---|---|---|---|---|---|",
    ]
    for item in sorted(items, key=lambda gold: (gold.question_id, gold.id)):
        record = bank.get(item.question_id, {})
        question = f"{item.question_id} ({record.get('question_type', '?')}): {_excerpt(record.get('question_text', ''), 90)}"
        answer = _excerpt(item.answer_text)
        if item.code_text.strip():
            hidden = item.hidden_tests or {}
            answer += f" [+ code; hidden tests {hidden.get('status')} {hidden.get('passed')}/{hidden.get('total')}]"
        lines.append(
            f"| {_cell(question)} | {item.id} | {item.kind} | {item.split} | "
            f"{_cell(answer)} | {item.min_score}-{item.max_score} |"
        )
    return "\n".join(lines) + "\n"
