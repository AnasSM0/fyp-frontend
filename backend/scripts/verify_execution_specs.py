"""Check every execution spec: each reference solution must pass its own tests.

    python scripts/verify_execution_specs.py [--role R] [--question ID]

Parses every spec under ``data/execution/`` (``--role rag`` selects the RAG coding
tasks' specs in ``data/execution/rag/``), runs the reference solution in every
listed language against the spec's examples plus hidden tests through the real
runner (one run at a time) and prints one line per question and language. Exits 0
when everything passes, 1 on any failure (or an unusable spec file), 2 when the
runner is offline or the filters match nothing.

The output is safe to show: counts, statuses and test names only, never hidden test
contents, expected values or reference code.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Callable

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.services.question_bank_seed import (  # noqa: E402
    ExecutionSpecFileError,
    load_execution_specs,
    load_rag_execution_specs,
)
from app.services.sandbox import docker_runner, executor  # noqa: E402
from app.services.sandbox.spec import parse_execution_spec  # noqa: E402

OK, FAILED, OFFLINE = 0, 1, 2


def _roles_by_question() -> dict[str, str]:
    return {path.stem: path.parent.name for path in (BACKEND_DIR / "data" / "execution").glob("*/*.json")}


def verify(
    role: str | None = None,
    question: str | None = None,
    *,
    run_tests: Callable = executor.run_tests,
    runner_status: Callable[[], dict] = docker_runner.runner_status,
    specs: dict[str, dict] | None = None,
    roles: dict[str, str] | None = None,
    out=print,
) -> int:
    try:
        specs = {**load_execution_specs(), **load_rag_execution_specs()} if specs is None else specs
    except ExecutionSpecFileError as exc:
        out(f"SPEC FILE ERROR  {exc}")
        return FAILED
    roles = _roles_by_question() if roles is None else roles
    wanted = {
        qid: data for qid, data in sorted(specs.items())
        if (role is None or roles.get(qid) == role) and (question is None or qid == question)
    }
    if not wanted:
        out("No execution specs match the given --role/--question.")
        return OFFLINE
    if runner_status().get("status") != "ready":
        out("Code runner offline: start Docker and build the images (python scripts/build_sandbox_images.py), then retry.")
        return OFFLINE

    failures = 0
    for qid, data in wanted.items():
        spec = parse_execution_spec(data)
        tests = spec.examples + spec.hidden
        for language in spec.languages:
            code = spec.reference.get(language)
            if not code:
                out(f"FAIL  {qid}  {language}  no reference solution")
                failures += 1
                continue
            result = run_tests(spec, language, code, tests)
            ok = result.status == "passed"
            line = f"{'PASS' if ok else 'FAIL'}  {qid}  {language}  {result.passed_count}/{result.total_count} passed"
            if not ok:
                failed = [t.name for t in result.test_results if not t.passed]
                line += f"  status={result.status}"
                if failed:
                    line += f"  failed tests: {', '.join(failed)}"
                failures += 1
            out(line)
    out(f"{'FAILED' if failures else 'OK'}: {failures} failing run(s) across {len(wanted)} question(s)")
    return FAILED if failures else OK


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--role", help="only this role's questions")
    parser.add_argument("--question", help="only this question id")
    args = parser.parse_args(argv)
    return verify(args.role, args.question)


if __name__ == "__main__":
    sys.exit(main())
