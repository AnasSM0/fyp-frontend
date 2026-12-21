"""Build the code-runner images (idempotent: Docker's layer cache makes re-runs cheap).

    python scripts/build_sandbox_images.py            # every image
    python scripts/build_sandbox_images.py sql        # only the named ones

Builds each ``sandbox/images/<name>/Dockerfile`` as ``hirdup-runner-<name>:1``,
one at a time, with ``sandbox/`` as the build context so images can bake in files
from ``sandbox/harness`` (the Java and C++ harnesses are compiled into their
images: rebuild after changing them). ``sql`` is the PostgreSQL 16 server that
SQL questions run against.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

SANDBOX_DIR = Path(__file__).resolve().parent.parent / "sandbox"
IMAGES_DIR = SANDBOX_DIR / "images"
TAG_VERSION = "1"


def main(names: list[str]) -> int:
    dockerfiles = sorted(IMAGES_DIR.glob("*/Dockerfile"))
    if names:
        unknown = set(names) - {d.parent.name for d in dockerfiles}
        if unknown:
            print(f"no Dockerfile for {', '.join(sorted(unknown))} under {IMAGES_DIR}", file=sys.stderr)
            return 1
        dockerfiles = [d for d in dockerfiles if d.parent.name in names]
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
    print("sandbox images built")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
