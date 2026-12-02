"""End-to-end API smoke test for the HirdUp marketplace flow.

Runs against a live backend (default http://localhost:8000):
candidate signup -> profile with GPA -> assessment -> AI report -> publish ->
recruiter signup -> search -> invite -> candidate accepts -> recruiter sees it.

Prints per-step latency so runs can be compared with the October baseline
(4-10 s per assessment request, 3-5 min per report).

Usage (from backend/):
    .venv/Scripts/python.exe scripts/smoke_e2e.py [--base-url URL] [--json]
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import uuid
from contextlib import contextmanager

import httpx

GOOD_ANSWER = (
    "I would start by clarifying requirements and constraints, then define clear component and API "
    "boundaries. On the backend I would use FastAPI with typed Pydantic schemas, validate inputs, and "
    "handle errors explicitly. I would add indexes for the main query paths, cache hot reads, and write "
    "tests for the edge cases such as empty input, duplicates and timeouts. Finally I would monitor "
    "latency and error rates after release and iterate."
)
GOOD_CODE = (
    "def solve(nums, target):\n"
    "    seen = {}\n"
    "    for index, value in enumerate(nums):\n"
    "        if target - value in seen:\n"
    "            return [seen[target - value], index]\n"
    "        seen[value] = index\n"
    "    return []\n"
)


class SmokeFailure(RuntimeError):
    pass


class Smoke:
    def __init__(self, base_url: str, timeout: float) -> None:
        self.client = httpx.Client(base_url=base_url.rstrip("/"), timeout=timeout)
        self.timings: dict[str, float] = {}

    @contextmanager
    def timed(self, name: str):
        start = time.perf_counter()
        yield
        self.timings[name] = round(time.perf_counter() - start, 2)

    def call(self, method: str, path: str, token: str | None = None, expect: int = 200, **kwargs) -> dict:
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        response = self.client.request(method, path, headers=headers, **kwargs)
        if response.status_code != expect:
            raise SmokeFailure(f"{method} {path} -> {response.status_code}: {response.text[:400]}")
        return response.json() if response.content else {}

    def signup(self, role: str) -> str:
        email = f"smoke-{role}-{uuid.uuid4().hex[:8]}@example.com"
        data = self.call("POST", "/auth/signup", json={"email": email, "password": "password123", "role": role}, expect=201)
        return data["access_token"]


def answer_payload(question: dict) -> dict:
    payload: dict = {"assessment_question_id": question["id"], "duration_seconds": 180, "metadata": {"smoke": True}}
    options = question.get("objective_options") or []
    if question.get("objective_question") and options:
        payload["selected_option_id"] = options[0]["id"]
        return payload
    payload["answer_text"] = GOOD_ANSWER
    if question.get("requires_code") or question.get("question_type") in {"coding", "code_reasoning"}:
        payload["code_text"] = GOOD_CODE
    return payload


def run(base_url: str, timeout: float) -> dict:
    smoke = Smoke(base_url, timeout)
    smoke.call("GET", "/health")

    candidate = smoke.signup("candidate")
    smoke.call(
        "PUT",
        "/profiles/candidate/me",
        token=candidate,
        json={
            "full_name": "Smoke Candidate",
            "university": "MAJU",
            "degree": "BS Computer Science",
            "graduation_year": 2026,
            "gpa": 3.6,
            "gpa_scale": 4.0,
            "target_role": "Backend Developer",
            "experience_level": "Student / Early Career",
            "tech_stack": ["Python", "FastAPI", "PostgreSQL", "Docker"],
            "skills": ["Python", "FastAPI", "PostgreSQL", "REST APIs", "System Design"],
            "portfolio_url": "https://example.com/portfolio",
            "profile_complete": True,
        },
    )

    with smoke.timed("assessment_start_s"):
        detail = smoke.call("POST", "/assessments/sessions", token=candidate, json={})
    session_id = detail["session"]["id"]
    question = detail["current_question"]
    answer_times: list[float] = []
    asked = 0
    while question is not None:
        asked += 1
        if asked > 20:
            raise SmokeFailure("assessment did not finish after 20 questions")
        start = time.perf_counter()
        result = smoke.call("POST", f"/assessments/sessions/{session_id}/answers", token=candidate, json=answer_payload(question))
        answer_times.append(time.perf_counter() - start)
        question = result["next_question"]
    smoke.timings["answer_submit_avg_s"] = round(sum(answer_times) / len(answer_times), 2)
    smoke.timings["answer_submit_max_s"] = round(max(answer_times), 2)
    smoke.call("POST", f"/assessments/sessions/{session_id}/finish", token=candidate, json={})

    with smoke.timed("report_ready_s"):
        report = smoke.call("POST", f"/evaluations/sessions/{session_id}/generate", token=candidate, json={})
    score = report["verified_score"]
    published = False
    if score >= 60:
        smoke.call("POST", f"/evaluations/reports/{report['id']}/publish", token=candidate)
        published = True

    recruiter = smoke.signup("recruiter")
    with smoke.timed("recruiter_search_s"):
        search = smoke.call(
            "GET",
            "/api/v1/recruiter/candidates/search",
            token=recruiter,
            params={"q": "backend python fastapi postgres", "page_size": 50},
        )
    me = smoke.call("GET", "/profiles/candidate/me", token=candidate)
    found = any(item["profile_id"] == me["id"] for item in search["items"])

    accepted = False
    if published and found:
        target = next(item for item in search["items"] if item["profile_id"] == me["id"])
        invite = smoke.call(
            "POST",
            "/api/v1/recruiter/invites",
            token=recruiter,
            json={
                "candidate_id": target["candidate_id"],
                "proposed_role": "Backend Engineer Intern",
                "interview_mode": "online",
                "message": "Smoke test invite",
            },
        )
        smoke.call("PATCH", f"/invites/{invite['id']}/respond", token=candidate, json={"status": "accepted"})
        invites = smoke.call("GET", "/api/v1/recruiter/invites", token=recruiter)
        accepted = any(item["id"] == invite["id"] and item["status"] == "accepted" for item in invites["items"])

    return {
        "questions_answered": asked,
        "verified_score": score,
        "score_version": report.get("report_json", {}).get("score_version"),
        "ai_provider": (report.get("report_json", {}).get("provider_metadata") or {}).get("provider"),
        "published": published,
        "found_in_search": found,
        "matching_mode": search.get("matching_mode"),
        "invite_accepted": accepted,
        "timings": smoke.timings,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base-url", default="http://localhost:8000")
    parser.add_argument("--timeout", type=float, default=600.0)
    parser.add_argument("--json", action="store_true", help="print only the JSON result")
    args = parser.parse_args()
    try:
        result = run(args.base_url, args.timeout)
    except (SmokeFailure, httpx.HTTPError) as exc:
        print(f"SMOKE FAILED: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    ok = result["published"] and result["found_in_search"] and result["invite_accepted"]
    if not args.json:
        print("SMOKE PASSED" if ok else "SMOKE INCOMPLETE (see flags above)")
    return 0 if ok else 2


if __name__ == "__main__":
    raise SystemExit(main())
