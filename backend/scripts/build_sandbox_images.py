"""Build the code-runner images (idempotent: Docker's layer cache makes re-runs cheap).

    python scripts/build_sandbox_images.py

Builds every ``sandbox/images/<name>/Dockerfile`` as ``hirdup-runner-<name>:1``,
with ``sandbox/`` as the build context so images can bake in files from
``sandbox/harness`` (the Java and C++ harnesses are compiled into their images:
rebuild after changing them).
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

SANDBOX_DIR = Path(__file__).resolve().parent.parent / "sandbox"
IMAGES_DIR = SANDBOX_DIR / "images"
TAG_VERSION = "1"


def main() -> int:
    dockerfiles = sorted(IMAGES_DIR.glob("*/Dockerfile"))
    if not dockerfiles:
        print(f"no Dockerfiles under {IMAGES_DIR}", file=sys.stderr)
        return 1
    failed = []
    for dockerfile in dockerfiles:
        tag = f"hirdup-runner-{dockerfile.parent.name}:{TAG_VERSION}"
        print(f"building {tag} ...", flush=True)
        done = subprocess.run(["docker", "build", "-q", "-t", tag, "-f", str(dockerfile), str(SANDBOX_DIR)])
        if done.returncode != 0:
            failed.append(tag)
    if failed:
        print("failed: " + ", ".join(failed), file=sys.stderr)
        return 1
    print("all sandbox images built")
    return 0


if __name__ == "__main__":
    sys.exit(main())
