"""Measure the AI grader's accuracy and repeatability on the labelled gold answer set.

Grades every gold answer through the live batch grading path and compares the
per-question AI score with each answer's labelled range.

    .venv/Scripts/python scripts/measure_grading.py --label baseline --repeats 3   (live DeepSeek calls)
    .venv/Scripts/python scripts/measure_grading.py --rescore ../docs/grading-eval/baseline.json   (no AI)
    .venv/Scripts/python scripts/measure_grading.py --ranges-sheet   (no AI)

--gold hard (default main) uses the hard gold set instead, for every mode; its ranges
sheet is ranges-review-hard.md.

A live run writes <label>.json (the run), <label>.md (the summary) and
<label>-sample-payload.json (the first batch's payload, exactly as sent) to the
output folder (default docs/grading-eval). A rescore writes <label>-rescore.md.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.config import get_settings  # noqa: E402
from app.services import ai_provider_factory  # noqa: E402
from app.services.ai_provider import StubAIProvider  # noqa: E402
from app.services.grading_eval import (  # noqa: E402
    GOLD_PATH,
    HARD_GOLD_PATH,
    HARD_RULES,
    MAIN_RULES,
    GoldItem,
    RunResult,
    bank_by_id,
    load_gold_set,
    ranges_review_sheet,
    render_markdown,
    run_measurement,
    summarize,
)

DEFAULT_OUT_DIR = BACKEND_ROOT.parent / "docs" / "grading-eval"
PROVIDER_NAME = "deepseek"

# gold set name -> (file, set rules, ranges sheet file name)
GOLD_SETS = {
    "main": (GOLD_PATH, MAIN_RULES, "ranges-review.md"),
    "hard": (HARD_GOLD_PATH, HARD_RULES, "ranges-review-hard.md"),
}


def fail(message: str, code: int = 2) -> None:
    print(f"measure_grading: {message}", file=sys.stderr)
    raise SystemExit(code)


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--label", help="name of the run and its output files (required for a live run)")
    parser.add_argument("--repeats", type=int, default=3, help="grading passes over the gold set (default 3)")
    parser.add_argument("--rescore", metavar="RUN_JSON", help="re-summarize a stored run against the current gold ranges; no AI calls")
    parser.add_argument("--ranges-sheet", action="store_true", help="write the ranges review sheet for the owner and exit; no AI calls")
    parser.add_argument("--gold", choices=sorted(GOLD_SETS), default="main", help="gold set to use (default main)")
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR), help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    if not args.ranges_sheet and not args.rescore and not args.label:
        parser.error("--label is required unless --rescore or --ranges-sheet is given")
    if args.repeats < 1:
        parser.error("--repeats must be at least 1")
    return args


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    print(f"wrote {path}")


def print_targets(summary: dict) -> None:
    in_range = summary["in_range_pct"]
    print(f"in range: tune {in_range['tune']}%, holdout {in_range['holdout']}%, all {in_range['all']}%")
    print(f"missing: {', '.join(summary['missing']) or 'none'}")
    for target in summary["targets"]:
        print(f"  {'PASS' if target['pass'] else 'FAIL'}  {target['rule']}")


def load_gold(gold: str) -> list[GoldItem]:
    path, rules, _sheet = GOLD_SETS[gold]
    return load_gold_set(path, rules)


def ranges_sheet(out_dir: Path, gold: str) -> None:
    path, _rules, sheet_name = GOLD_SETS[gold]
    write_text(out_dir / sheet_name, ranges_review_sheet(load_gold(gold), path))


def rescore(run_path: Path, out_dir: Path, label: str | None, gold: str) -> None:
    try:
        run = RunResult.model_validate_json(run_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        fail(f"cannot read run {run_path}: {exc}")
    items = load_gold(gold)
    foreign = sorted(set(run.scores) - {item.id for item in items})
    if foreign:
        shown = ", ".join(foreign[:10]) + (f" and {len(foreign) - 10} more" if len(foreign) > 10 else "")
        fail(
            f"run {run_path} holds {len(foreign)} item id(s) the {gold} gold set lacks ({shown}); "
            "pick the gold set the run was made with (--gold)"
        )
    summary = summarize(items, run)
    write_text(out_dir / f"{label or run.label + '-rescore'}.md", render_markdown(items, run, summary))
    print_targets(summary)


def real_provider():
    """The DeepSeek provider exactly as configured for live evaluation; refuses anything else."""
    settings = get_settings()
    provider, warning = ai_provider_factory.build_real_provider(
        PROVIDER_NAME, timeout_ms=getattr(settings, "deepseek_timeout_ms", None)
    )
    if provider is None:
        fail(f"no {PROVIDER_NAME} provider could be built ({warning or 'no reason given'}); refusing to measure")
    if isinstance(provider, StubAIProvider) or getattr(getattr(provider, "state", None), "provider", None) == "stub":
        fail("the provider is the deterministic stub; refusing to produce numbers from it")
    if not ai_provider_factory.provider_configured(PROVIDER_NAME, settings):
        fail(f"{PROVIDER_NAME} is not configured (its API key setting is empty); refusing to measure")
    return provider, settings


def grading_settings(settings) -> tuple[object, list[str]]:
    """Live settings, with rubric retrieval pinned to its local branch (the harness has no vector DB)."""
    notes: list[str] = []
    local = getattr(settings, "ai_free_tier_mode", False) or getattr(settings, "rag_evaluation_embedding_mode", "external") == "local"
    if getattr(settings, "enable_rag_evaluation", False) and not local:
        settings = settings.model_copy(update={"rag_evaluation_embedding_mode": "local"})
        notes.append("rubric retrieval forced to local mode for this run (live setting is not local)")
    return settings, notes


def live_run(label: str, repeats: int, out_dir: Path, gold: str) -> None:
    provider, settings = real_provider()
    settings, notes = grading_settings(settings)
    items = load_gold(gold)
    if gold != "main":
        notes.append(f"gold set: {gold} ({GOLD_SETS[gold][0].name})")
    run, sample_payload = run_measurement(
        provider, items, bank_by_id(), settings, label=label, repeats=repeats, log=print
    )
    run.notes.extend(notes)
    summary = summarize(items, run)
    write_text(out_dir / f"{label}.json", run.model_dump_json(indent=2) + "\n")
    write_text(out_dir / f"{label}.md", render_markdown(items, run, summary))
    if sample_payload is not None:
        write_text(out_dir / f"{label}-sample-payload.json", json.dumps(sample_payload, indent=2, ensure_ascii=False) + "\n")
    print_targets(summary)
    if not run.complete:
        fail(f"run aborted, partial results saved: {run.error}", code=3)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    out_dir = Path(args.out_dir)
    if args.ranges_sheet:
        ranges_sheet(out_dir, args.gold)
        return
    if args.rescore:
        rescore(Path(args.rescore), out_dir, args.label, args.gold)
        return
    live_run(args.label, args.repeats, out_dir, args.gold)


if __name__ == "__main__":
    main()
