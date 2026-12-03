"""requirements.txt and pyproject.toml must list the same packages.

Vercel installs the backend from pyproject.toml; local setups use
requirements.txt. A package missing from one of them (pgvector once was)
only fails on the host that reads it.
"""

import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Pulled in transitively by langchain-deepseek; not imported by the app.
ALLOWED_ONLY_IN_REQUIREMENTS = {"openai"}


def _name(spec: str) -> str:
    return re.split(r"[\[<>=!~ ;]", spec.strip(), maxsplit=1)[0].lower().replace("_", "-")


def test_requirements_and_pyproject_list_the_same_packages():
    requirements = {
        _name(line)
        for line in (ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    }
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    declared = {_name(spec) for spec in pyproject["project"]["dependencies"]}

    assert requirements - declared - ALLOWED_ONLY_IN_REQUIREMENTS == set()
    assert declared - requirements == set()


def test_pgvector_is_declared_for_postgres_hosts():
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    assert any(_name(spec) == "pgvector" for spec in pyproject["project"]["dependencies"])
