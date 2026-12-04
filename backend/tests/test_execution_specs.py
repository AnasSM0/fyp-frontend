"""Execution specs: loading from repo files, seeding, the verify command, the coding slot."""
import copy
import importlib.util
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.assessment import AssessmentQuestion, AssessmentSession, QuestionBank
from app.models.profile import CandidateProfile
from app.models.user import User
from app.services import question_bank_seed
from app.services.assessment_service import (
    ASSESSMENT_BUCKET_PLAN,
    build_curated_session_plan,
    choose_best_question,
    choose_reused_runnable_coding_question,
    question_bucket,
    runnable_coding_questions,
)
from app.services.code_execution_service import execution_spec
from app.services.question_bank_seed import (
    ExecutionSpecFileError,
    QUESTION_BANK,
    full_question_bank,
    load_execution_specs,
    runnable_coding_counts,
    seed_question_bank,
)
from app.services.sandbox.spec import parse_execution_spec

SPEC = {
    "kind": "function",
    "function_name": "scale",
    "signature": {"params": [{"name": "values", "type": "list<int>"}, {"name": "factor", "type": "int"}], "returns": "list<int>"},
    "languages": ["python"],
    "starter": {"python": "def scale(values, factor):\n    pass\n"},
    "examples": [{"name": "small", "args": [[1, 2], 3], "expected": [3, 6]}],
    "hidden": [{"name": "empty", "args": [[], 5], "expected": []}, {"name": "hidden_secret_case", "args": [[7], 2], "expected": [14]}],
    "reference": {"python": "def scale(values, factor):\n    return [v * factor for v in values]  # REFERENCE_SENTINEL\n"},
}
QUESTION = QUESTION_BANK[0]


def write_spec(root: Path, role: str, question_id: str, data) -> Path:
    path = root / role / f"{question_id}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")
    return path


@pytest.fixture()
def spec_dir(tmp_path, monkeypatch) -> Path:
    monkeypatch.setattr(question_bank_seed, "EXECUTION_SPEC_DIR", tmp_path)
    return tmp_path


def bank_row(db: Session, question_id: str) -> QuestionBank:
    db.expire_all()
    return db.get(QuestionBank, question_id)


def test_seed_merges_execution_spec(db_session: Session, spec_dir: Path) -> None:
    write_spec(spec_dir, QUESTION["role"], QUESTION["id"], SPEC)
    seed_question_bank(db_session)
    execution = bank_row(db_session, QUESTION["id"]).scoring_rubric["execution"]
    assert execution["execution_supported"] is True
    assert execution["function_name"] == "scale"
    # the merged rubric is exactly what the runner treats as runnable
    assert parse_execution_spec(execution).kind == "function"
    # the shared in-memory bank is not mutated, and other questions are untouched
    assert "execution" not in QUESTION["scoring_rubric"]
    other = QUESTION_BANK[1]
    assert "execution" not in bank_row(db_session, other["id"]).scoring_rubric


def test_reseed_updates_and_removes_execution(db_session: Session, spec_dir: Path) -> None:
    path = write_spec(spec_dir, QUESTION["role"], QUESTION["id"], SPEC)
    seed_question_bank(db_session)
    seed_question_bank(db_session)  # idempotent
    changed = copy.deepcopy(SPEC)
    changed["function_name"] = "scale2"
    changed["signature"] = SPEC["signature"]
    changed["reference"] = {"python": SPEC["reference"]["python"].replace("scale", "scale2")}
    changed["starter"] = {"python": SPEC["starter"]["python"].replace("scale", "scale2")}
    path.write_text(json.dumps(changed), encoding="utf-8")
    seed_question_bank(db_session)
    assert bank_row(db_session, QUESTION["id"]).scoring_rubric["execution"]["function_name"] == "scale2"
    path.unlink()
    seed_question_bank(db_session)
    assert "execution" not in bank_row(db_session, QUESTION["id"]).scoring_rubric


def test_bad_spec_files_fail_loudly(spec_dir: Path) -> None:
    broken = write_spec(spec_dir, QUESTION["role"], QUESTION["id"], "{not json")
    with pytest.raises(ExecutionSpecFileError, match=broken.name):
        load_execution_specs()
    broken.write_text(json.dumps({**SPEC, "kind": "nonsense"}), encoding="utf-8")
    with pytest.raises(ExecutionSpecFileError, match=broken.name):
        full_question_bank()
    broken.unlink()
    unknown = write_spec(spec_dir, "backend", "no-such-question", SPEC)
    with pytest.raises(ExecutionSpecFileError, match="no-such-question"):
        load_execution_specs()
    unknown.unlink()
    wrong_role = write_spec(spec_dir, "not-the-role", QUESTION["id"], SPEC)
    with pytest.raises(ExecutionSpecFileError, match="role"):
        load_execution_specs()
    wrong_role.unlink()


def make_coding_question(question_id: str, execution: dict | None, role: str = "backend") -> QuestionBank:
    rubric = {"requires_code": True, "excellent": "x", "adequate": "y", "poor": "z"}
    if execution is not None:
        rubric["execution"] = {**execution, "execution_supported": True}
    return QuestionBank(
        id=question_id, role=role, category="technical_fundamentals", tech_stack=["Python"],
        difficulty="intermediate", question_type="coding", question_text=f"{question_id}: write a function that scales a list.",
        expected_concepts=["a", "b"], scoring_rubric=rubric, time_limit_seconds=600, follow_up_templates=[],
    )


def pick(questions, seed: str, bucket: str = "coding", role: str = "backend"):
    return choose_best_question(
        questions, set(), role, "intermediate", set(), None, selection_seed=seed, required_bucket=bucket
    )


def test_coding_slot_picks_runnable_question() -> None:
    runnable = make_coding_question("coding-runnable", SPEC)
    plain = make_coding_question("coding-plain", None)
    old_format = make_coding_question("coding-old-format", {"test_cases": [{"args": [1], "expected": 1}]})
    unusable = make_coding_question("coding-unusable", {"kind": "function"})
    questions = [plain, old_format, unusable, runnable]
    for index in range(20):
        assert pick(questions, f"seed-{index}").id == "coding-runnable"


def test_coding_slot_falls_back_when_role_has_no_runnable_question() -> None:
    questions = [make_coding_question("coding-a", None), make_coding_question("coding-b", None)]
    assert {pick(questions, f"seed-{i}").id for i in range(20)} <= {"coding-a", "coding-b"}
    assert pick(questions, "seed-0") is not None


def test_runnable_filter_is_scoped_to_the_interview_role() -> None:
    runnable = make_coding_question("backend-runnable", SPEC, role="backend")
    plain_backend = make_coding_question("backend-plain", None, role="backend")
    plain_db = [make_coding_question(f"database-plain-{i}", None, role="database") for i in range(3)]
    questions = [runnable, plain_backend, *plain_db]
    for index in range(20):
        assert pick(questions, f"seed-{index}", role="backend").id == "backend-runnable"
        # database has no runnable question: it falls back to its own plain ones, never backend's
        assert pick(questions, f"seed-{index}", role="database").id.startswith("database-plain-")


def test_coding_slot_prefers_same_role_runnable_over_general() -> None:
    # No tag overlap: frontend scores 4+3 and general 1+3, both inside the max_score - 3 window.
    frontend = [make_coding_question(f"frontend-runnable-{i}", SPEC, role="frontend") for i in range(2)]
    general = [make_coding_question(f"general-runnable-{i}", SPEC, role="general") for i in range(4)]
    for index in range(200):
        assert pick([*general, *frontend], f"seed-{index}", role="frontend").id.startswith("frontend-runnable-")
    # a role with no runnable question of its own still gets a general runnable one
    plain_frontend = make_coding_question("frontend-plain", None, role="frontend")
    picks = {pick([plain_frontend, *general], f"seed-{index}", role="frontend").id for index in range(50)}
    assert picks <= {question.id for question in general}
    assert len(picks) > 1  # still varied by seed


def test_coding_slot_uses_fresh_general_when_same_role_runnables_are_used(caplog) -> None:
    frontend = [make_coding_question(f"frontend-runnable-{i}", SPEC, role="frontend") for i in range(2)]
    general = [make_coding_question(f"general-runnable-{i}", SPEC, role="general") for i in range(2)]
    plain = make_coding_question("frontend-plain", None, role="frontend")
    used = {question.id for question in frontend}
    general_ids = {question.id for question in general}

    def choose(seed: str, allow_reused: bool, avoid: set[str]):
        return choose_best_question(
            [plain, *frontend, *general], set(), "frontend", "intermediate", set(), None,
            avoid_ids=avoid, selection_seed=seed, required_bucket="coding", allow_reused=allow_reused,
        )

    with caplog.at_level("INFO"):
        for index in range(50):
            chosen = choose(f"seed-{index}", False, used)
            assert chosen is not None and chosen.id in general_ids
    assert "no_fresh_same_role_runnable_using_general" in caplog.text
    # Every runnable used before: reuse prefers same-role, and no reuse gives None as before.
    everything = used | general_ids
    for index in range(50):
        assert choose(f"seed-{index}", True, everything).id.startswith("frontend-runnable-")
    assert choose("seed-0", False, everything) is None


def test_real_bank_frontend_coding_slot_stays_in_role(monkeypatch) -> None:
    monkeypatch.setattr(question_bank_seed.get_settings(), "question_bank_include_generated", True)
    bank = [QuestionBank(**item) for item in full_question_bank()]
    for index in range(200):
        chosen = choose_best_question(
            bank, set(), "frontend", "intermediate", {"cobol"}, "technical_fundamentals",
            selection_seed=f"profile-{index}", required_bucket="coding",
        )
        assert chosen.role == "frontend" and execution_spec(chosen) is not None, chosen.id


def test_runnable_filter_only_applies_to_coding_slot() -> None:
    text = make_coding_question("text-q", None)
    text.question_type, text.category = "text", "role_specific"
    text.question_text = "text-q: explain how caching works."
    runnable = make_coding_question("coding-runnable", SPEC)
    assert pick([text, runnable], "seed", bucket="role_conceptual").id == "text-q"


def test_real_bank_specs_all_parse() -> None:
    specs = load_execution_specs(question_bank_seed.EXECUTION_SPEC_DIR)
    for data in specs.values():
        parse_execution_spec(data)


def test_every_role_has_six_runnable_coding_questions(monkeypatch) -> None:
    # conftest turns the generated bank off for speed; the real bank includes it.
    monkeypatch.setattr(question_bank_seed.get_settings(), "question_bank_include_generated", True)
    counts = runnable_coding_counts()
    # Every role an interview can draw coding questions for. system_design has no
    # coding questions at all (its slot is design work), so it is not in this list.
    coding_roles = {item["role"] for item in full_question_bank() if item["question_type"] == "coding"}
    assert coding_roles == {"frontend", "backend", "full_stack", "ai_ml", "database", "general"}
    for role in coding_roles:
        by_difficulty = counts[role]
        assert sum(by_difficulty.values()) >= 6, (role, by_difficulty)
        assert all(by_difficulty[level] >= 1 for level in ("beginner", "intermediate", "advanced")), (role, by_difficulty)


def test_runnable_coding_counts_counts_specs(spec_dir: Path) -> None:
    before = runnable_coding_counts()
    coding = next(i for i in QUESTION_BANK if i["question_type"] == "coding")
    write_spec(spec_dir, coding["role"], coding["id"], {**SPEC, "starter": SPEC["starter"]})
    after = runnable_coding_counts()
    assert after[coding["role"]][coding["difficulty"]] == before[coding["role"]][coding["difficulty"]] + 1


# ---- coding slot once fresh runnable questions run out -------------------------------------

def test_reused_runnable_order_is_same_role_then_least_recent() -> None:
    frontend = [make_coding_question(f"frontend-runnable-{i}", SPEC, role="frontend") for i in range(3)]
    general = [make_coding_question(f"general-runnable-{i}", SPEC, role="general") for i in range(2)]
    plain = make_coding_question("frontend-plain", None, role="frontend")
    backend = make_coding_question("backend-runnable", SPEC, role="backend")
    questions = [plain, backend, *general, *frontend]
    # (last_seen session position, times seen): general ones were seen longest ago.
    history = {
        "frontend-runnable-0": (5, 1),
        "frontend-runnable-1": (2, 1),
        "frontend-runnable-2": (7, 1),
        "general-runnable-0": (1, 1),
        "general-runnable-1": (0, 1),
        "backend-runnable": (0, 1),
        "frontend-plain": (0, 1),
    }

    def pick(selected: set[str], seen: dict = history):
        return choose_reused_runnable_coding_question(
            questions, selected, "frontend", "intermediate", seen, selection_seed="seed"
        )

    assert pick(set()).id == "frontend-runnable-1"  # least recent same-role beats an older general
    assert pick({"frontend-runnable-1"}).id == "frontend-runnable-0"
    assert pick({"frontend-runnable-0", "frontend-runnable-1"}).id == "frontend-runnable-2"
    assert pick({q.id for q in frontend}).id == "general-runnable-1"  # then general, least recent first
    # Same last_seen: the one seen less often goes first.
    assert pick(set(), {**history, "frontend-runnable-0": (2, 1), "frontend-runnable-1": (2, 3)}).id == "frontend-runnable-0"
    # Never another role's runnable, never a question without a spec.
    assert pick({q.id for q in [*frontend, *general]}) is None


def test_reused_runnable_rotates_through_the_pool() -> None:
    frontend = [make_coding_question(f"frontend-runnable-{i}", SPEC, role="frontend") for i in range(3)]
    history = {question.id: (index, 1) for index, question in enumerate(frontend)}
    picks = []
    for position in range(3, 9):
        chosen = choose_reused_runnable_coding_question(frontend, set(), "frontend", "intermediate", history)
        picks.append(chosen.id)
        history[chosen.id] = (position, history[chosen.id][1] + 1)
    assert picks == [question.id for question in frontend] * 2


def save_abandoned_session(db: Session, profile: CandidateProfile, selected, metadata: dict, index: int) -> None:
    session = AssessmentSession(
        candidate_id=profile.id,
        status="abandoned",  # every question of an abandoned session counts as seen
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc) + timedelta(minutes=index),
        session_plan_metadata=metadata,
        total_questions=len(selected),
    )
    db.add(session)
    db.flush()
    for order_index, question in enumerate(selected):
        db.add(
            AssessmentQuestion(
                session_id=session.id, question_bank_id=question.id, order_index=order_index,
                question_text=question.question_text, question_type=question.question_type,
                category=question.category, difficulty=question.difficulty,
                time_limit_seconds=question.time_limit_seconds, expected_concepts=[], scoring_rubric={},
            )
        )
    db.commit()


def test_coding_slot_stays_runnable_across_25_sessions(db_session: Session, monkeypatch, caplog) -> None:
    # The real bank (generated questions on), one frontend candidate whose tags match
    # nothing, 25 sessions in a row: the demo account reused across rehearsals.
    monkeypatch.setattr(question_bank_seed.get_settings(), "question_bank_include_generated", True)
    seed_question_bank(db_session)
    user = User(email="coding-reuse@example.com", password_hash="x", role="candidate")
    db_session.add(user)
    db_session.flush()
    profile = CandidateProfile(
        user_id=user.id, target_role="Frontend Developer", experience_level="Student / Early Career",
        skills=["Cobol"], tech_stack=["Fortran"], profile_complete=True,
    )
    db_session.add(profile)
    db_session.commit()

    bank = {question.id: question for question in db_session.scalars(select(QuestionBank))}
    runnable = runnable_coding_questions(bank.values(), "frontend")
    same_role = {question.id for question in runnable if question.role == "frontend"}
    general = {question.id for question in runnable if question.role == "general"}
    assert len(same_role) >= 8 and len(general) >= 6, (len(same_role), len(general))
    assert len(same_role) + len(general) < 25  # the loop must run past the fresh pool

    last_seen: dict[str, int] = {}
    reused_sessions = 0
    with caplog.at_level("INFO"):
        for index in range(25):
            selected, metadata = build_curated_session_plan(db_session, profile, session_seed=f"coding-reuse-{index}")
            coding = [entry for entry in metadata["selection_trace"] if entry["selection_bucket"] == "coding"]
            assert len(coding) == 1, (index, metadata["selection_trace"])
            chosen = bank[coding[0]["source_question_id"]]
            assert chosen.id in {question.id for question in runnable}, (index, chosen.id)
            assert execution_spec(chosen) is not None
            fresh_same_role = same_role - last_seen.keys()
            fresh_general = general - last_seen.keys()
            if fresh_same_role:
                assert chosen.id in fresh_same_role and not coding[0]["reused_question"], index
            elif fresh_general:
                assert chosen.id in fresh_general and not coding[0]["reused_question"], index
            else:
                # Pool exhausted: reuse a same-role runnable, the one seen least recently.
                assert chosen.role == "frontend" and coding[0]["reused_question"], index
                assert last_seen[chosen.id] == min(last_seen[question_id] for question_id in same_role), index
                reused_sessions += 1
            assert len(selected) == 6
            save_abandoned_session(db_session, profile, selected, metadata, index)
            for question in selected:
                last_seen[question.id] = index

    assert reused_sessions == 25 - len(same_role) - len(general)
    assert "[ASSESSMENT_SELECTION_FALLBACK] bucket=coding reason=reusing_runnable_question" in caplog.text


# ---- non-coding slots stay in the candidate's role ------------------------------------------

def make_text_question(question_id: str, role: str, difficulty: str = "intermediate") -> QuestionBank:
    return QuestionBank(
        id=question_id, role=role, category="debugging", tech_stack=[], difficulty=difficulty,
        question_type="scenario", question_text=f"{question_id}: debug this failing page.",
        expected_concepts=["a"], scoring_rubric={"excellent": "x"}, time_limit_seconds=300, follow_up_templates=[],
    )


def test_non_coding_slot_prefers_role_over_exact_difficulty(caplog) -> None:
    # The drift: another role's exact-difficulty question used to beat the role's own
    # fresh question one difficulty step away.
    frontend = make_text_question("frontend-debug", "frontend", difficulty="advanced")
    general = make_text_question("general-debug", "general", difficulty="beginner")
    backend = [make_text_question(f"backend-debug-{i}", "backend") for i in range(3)]

    def choose(seed: str, avoid: set[str], allow_reused: bool = False, allow_other_roles: bool = True):
        return choose_best_question(
            [*backend, general, frontend], set(), "frontend", "intermediate", set(), "debugging",
            avoid_ids=avoid, selection_seed=seed, required_bucket="debugging",
            allow_reused=allow_reused, allow_other_roles=allow_other_roles,
        )

    for index in range(30):
        assert choose(f"seed-{index}", set()).id == "frontend-debug"
    with caplog.at_level("INFO"):
        assert choose("seed", {"frontend-debug"}).id == "general-debug"  # fresh general next
    assert "bucket=debugging reason=no_fresh_same_role_using_general" in caplog.text
    in_role_used = {"frontend-debug", "general-debug"}
    # Reuse allowed: the role's own question again, before a fresh backend one.
    assert choose("seed", in_role_used, allow_reused=True).id == "frontend-debug"
    # Other roles only once the role has nothing, and only when allowed.
    assert choose("seed", in_role_used, allow_other_roles=False) is None
    assert choose("seed", in_role_used).id.startswith("backend-debug-")


@pytest.mark.parametrize("drop_general", [False, True], ids=["real_bank", "no_general_non_coding"])
def test_every_slot_stays_in_role_across_25_sessions(
    db_session: Session, monkeypatch, caplog, drop_general: bool
) -> None:
    # One frontend candidate (tags match nothing) on the real bank, 25 sessions in a row:
    # the demo account reused across rehearsals. Without general non-coding questions the
    # role's own buckets run out inside 25 sessions, so the reuse rule is exercised too.
    monkeypatch.setattr(question_bank_seed.get_settings(), "question_bank_include_generated", True)
    seed_question_bank(db_session)
    if drop_general:
        for question in db_session.scalars(select(QuestionBank).where(QuestionBank.role == "general")).all():
            if question_bucket(question.question_type, question.category, question.question_text) != "coding":
                db_session.delete(question)
        db_session.commit()
    user = User(email=f"in-role-{drop_general}@example.com", password_hash="x", role="candidate")
    db_session.add(user)
    db_session.flush()
    profile = CandidateProfile(
        user_id=user.id, target_role="Frontend Developer", experience_level="Student / Early Career",
        skills=["Cobol"], tech_stack=["Fortran"], profile_complete=True,
    )
    db_session.add(profile)
    db_session.commit()

    in_role = {"frontend", "general"}
    bank = {question.id: question for question in db_session.scalars(select(QuestionBank))}

    def bucket_of(question: QuestionBank) -> str:
        return question_bucket(question.question_type, question.category, question.question_text)

    pools = {
        bucket: {question.id for question in bank.values() if question.role in in_role and bucket_of(question) == bucket}
        for bucket in set(ASSESSMENT_BUCKET_PLAN) - {"coding"}
    }
    last_seen: dict[str, int] = {}
    reused_buckets: dict[str, int] = {}
    with caplog.at_level("INFO"):
        for index in range(25):
            selected, metadata = build_curated_session_plan(db_session, profile, session_seed=f"in-role-{index}")
            trace = metadata["selection_trace"]
            assert [entry["selection_bucket"] for entry in trace] == ASSESSMENT_BUCKET_PLAN, (index, trace)
            assert all(question.role in in_role for question in selected), (
                index, [(question.id, question.role) for question in selected]
            )
            picked_this_session: set[str] = set()
            for entry in trace:
                chosen = bank[entry["source_question_id"]]
                bucket = entry["selection_bucket"]
                if bucket != "coding":
                    assert bucket_of(chosen) == bucket, (index, chosen.id)
                    available = pools[bucket] - picked_this_session
                    fresh_same = {i for i in available if bank[i].role == "frontend" and i not in last_seen}
                    fresh_general = {i for i in available if bank[i].role == "general" and i not in last_seen}
                    if fresh_same:
                        assert chosen.id in fresh_same and not entry["reused_question"], (index, bucket, chosen.id)
                    elif fresh_general:
                        assert chosen.id in fresh_general and not entry["reused_question"], (index, bucket, chosen.id)
                    else:
                        # Bucket exhausted: reuse the role's own question seen least recently.
                        same = {i for i in available if bank[i].role == "frontend"}
                        assert entry["reused_question"] and chosen.role == "frontend", (index, bucket, chosen.id)
                        assert last_seen[chosen.id] == min(last_seen[i] for i in same), (index, bucket)
                        reused_buckets[bucket] = reused_buckets.get(bucket, 0) + 1
                picked_this_session.add(chosen.id)
            save_abandoned_session(db_session, profile, selected, metadata, index)
            for question in selected:
                last_seen[question.id] = index

    if drop_general:
        assert {"role_conceptual", "system_design", "debugging", "communication"} <= reused_buckets.keys(), reused_buckets
        assert "reason=reusing_in_role_question" in caplog.text
    else:
        assert not reused_buckets, reused_buckets


# ---- verify_execution_specs.py ------------------------------------------------------------

def load_verify_module():
    path = Path(__file__).resolve().parents[1] / "scripts" / "verify_execution_specs.py"
    module_spec = importlib.util.spec_from_file_location("verify_execution_specs", path)
    module = importlib.util.module_from_spec(module_spec)
    module_spec.loader.exec_module(module)
    return module


def fake_result(status: str, passed: int, total: int, failed_names=()):
    results = [SimpleNamespace(name=n, passed=False) for n in failed_names]
    return SimpleNamespace(status=status, passed_count=passed, total_count=total, test_results=results)


def test_verify_reports_each_language_and_never_leaks(capsys) -> None:
    verify = load_verify_module()
    two_lang = {**SPEC, "languages": ["python", "javascript"], "reference": {**SPEC["reference"], "javascript": "// js ref"}}
    calls = []
    lines: list[str] = []

    def fake_run(spec, language, code, tests):
        calls.append((language, len(tests)))
        if language == "javascript":
            return fake_result("failed", 2, 3, ["hidden_secret_case"])
        return fake_result("passed", 3, 3)

    code = verify.verify(
        specs={"q1": two_lang}, roles={"q1": "backend"}, run_tests=fake_run,
        runner_status=lambda: {"status": "ready"}, out=lines.append,
    )
    text = "\n".join(lines)
    assert code == 1
    assert calls == [("python", 3), ("javascript", 3)]  # sequential, examples + hidden
    assert "PASS  q1  python  3/3" in text and "FAIL  q1  javascript  2/3" in text
    assert "REFERENCE_SENTINEL" not in text and "[14]" not in text and "// js ref" not in text


def test_verify_all_pass_filters_and_offline() -> None:
    verify = load_verify_module()
    specs = {"q1": SPEC, "q2": SPEC}
    roles = {"q1": "backend", "q2": "frontend"}
    seen = []

    def run(spec, language, code, tests):
        seen.append(language)
        return fake_result("passed", 3, 3)

    ready = lambda: {"status": "ready"}  # noqa: E731
    out = []
    assert verify.verify(role="frontend", specs=specs, roles=roles, run_tests=run, runner_status=ready, out=out.append) == 0
    assert seen == ["python"] and "q2" in out[0] and "q1" not in out[0]
    assert verify.verify(question="missing", specs=specs, roles=roles, run_tests=run, runner_status=ready, out=out.append) == 2
    out.clear()
    assert verify.verify(specs=specs, roles=roles, run_tests=run, runner_status=lambda: {"status": "offline"}, out=out.append) == 2
    assert "offline" in out[0].lower()
    assert len(seen) == 1  # offline ran nothing


def test_verify_missing_reference_and_bad_files_fail() -> None:
    verify = load_verify_module()
    no_ref = {**SPEC, "reference": {}}
    out = []
    assert verify.verify(specs={"q": no_ref}, roles={"q": "backend"}, run_tests=lambda *a: None, runner_status=lambda: {"status": "ready"}, out=out.append) == 1
    assert "no reference" in out[0]


# ---- RAG coding questions -------------------------------------------------------------------

RAG_RUNNABLE_ID = "task-fastapi-invite-001"


def rag_item(record_id: str, rubric: dict | None = None, metadata: dict | None = None):
    from app.services.assessment_service import RagAssessmentItem

    document = SimpleNamespace(
        id=record_id,
        content="Write can_invite.",
        title="t",
        question_type="coding",
        category="api-design",
        difficulty="intermediate",
        expected_concepts=[],
        scoring_rubric=rubric or {},
        metadata_json=metadata or {},
    )
    return RagAssessmentItem(rag_document=document, result=None, time_limit_seconds=900)


def frozen_question(item):
    from app.models.assessment import AssessmentQuestion
    from app.services.assessment_service import RAG_SENTINEL_QUESTION_ID

    return AssessmentQuestion(
        id="q-rag",
        session_id="s",
        question_bank_id=RAG_SENTINEL_QUESTION_ID,
        order_index=0,
        question_text=item.question_text,
        question_type=item.question_type,
        category=item.category,
        difficulty=item.difficulty,
        time_limit_seconds=item.time_limit_seconds,
        expected_concepts=item.expected_concepts,
        scoring_rubric=dict(item.scoring_rubric),
        kind="planned",
    )


def test_rag_coding_question_exposes_repo_execution_spec() -> None:
    item = rag_item(RAG_RUNNABLE_ID, rubric={"criteria": ["x"]})
    rubric = item.scoring_rubric
    assert rubric["criteria"] == ["x"]
    assert rubric["execution"]["execution_supported"] is True
    spec = execution_spec(frozen_question(item))
    assert spec is not None and spec.function_name == "can_invite"
    assert set(spec.languages) == {"python", "javascript", "typescript", "java", "cpp"}
    assert len(spec.hidden) >= 6


def test_rag_question_read_never_leaks_hidden_tests_or_reference() -> None:
    from app.services.assessment_service import question_read

    question = frozen_question(rag_item(RAG_RUNNABLE_ID))
    spec = execution_spec(question)
    read = question_read(question).model_dump(mode="json")
    dumped = json.dumps(read)
    assert read["execution_supported"] is True
    assert "execution" not in read["scoring_rubric"]
    assert [example["name"] for example in read["examples"]] == [example["name"] for example in spec.examples]
    for test in spec.hidden:
        assert test["name"] not in dumped
    for code in spec.reference.values():
        assert code not in dumped
    assert "_normalize" not in dumped  # helper that only the Python reference defines


def test_rag_metadata_test_cases_no_longer_run() -> None:
    legacy = {
        "execution_supported": True,
        "language": "python",
        "function_name": "can_invite",
        "starter_code": "def can_invite(a, b, c):\n    pass\n",
        "test_cases": [{"name": "t", "args": [[], "c1", "Dev"], "expected": True}],
    }
    # A coding document with no spec file stays AI-graded whatever its row carries.
    item = rag_item("task-react-skill-tags-001", rubric={"execution": {**SPEC, **legacy}}, metadata=legacy)
    assert "execution" not in item.scoring_rubric
    assert execution_spec(frozen_question(item)) is None
    # A spec file wins over anything the row carries.
    runnable = rag_item(RAG_RUNNABLE_ID, rubric={"execution": SPEC}, metadata=legacy)
    assert runnable.scoring_rubric["execution"]["function_name"] == "can_invite"


def test_rag_spec_loader_rules(tmp_path: Path, monkeypatch) -> None:
    from app.services.question_bank_seed import load_rag_execution_specs, rag_execution_spec

    real = load_rag_execution_specs()
    assert RAG_RUNNABLE_ID in real
    assert not any(spec_id in real for spec_id in load_execution_specs())  # bank loader skips rag/
    for bad in ("../backend/x", "c:evil", "", "UPPER"):
        assert rag_execution_spec(bad) is None
    assert rag_execution_spec("task-react-skill-tags-001") is None

    monkeypatch.setattr(question_bank_seed, "EXECUTION_SPEC_DIR", tmp_path)
    write_spec(tmp_path, "rag", "no-such-rag-record", SPEC)
    with pytest.raises(ExecutionSpecFileError):
        load_rag_execution_specs(tmp_path)
    (tmp_path / "rag" / "no-such-rag-record.json").unlink()
    write_spec(tmp_path, "rag", "rubric-react-component-001", SPEC)
    with pytest.raises(ExecutionSpecFileError):
        load_rag_execution_specs(tmp_path)
    (tmp_path / "rag" / "rubric-react-component-001.json").unlink()
    write_spec(tmp_path, "rag", RAG_RUNNABLE_ID, "{not json")
    assert rag_execution_spec(RAG_RUNNABLE_ID) is None  # bad file: logged, AI-graded
    # A rag/ folder never trips the bank loader's folder == role rule.
    assert load_execution_specs(tmp_path) == {}
