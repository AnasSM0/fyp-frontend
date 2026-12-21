"""Batch grading runs at temperature 0; every other provider call keeps its own value."""
import json
import sys
import urllib.request
from types import SimpleNamespace

import pytest

from app.services.deepseek_provider import DeepSeekProvider
from app.services.gemini_provider import GeminiProvider
from app.services.nvidia_provider import NVIDIAProvider
from app.services.openrouter_provider import OpenRouterProvider

BATCH_JSON = json.dumps(
    {
        "question_evaluations": [
            {
                "question_id": "q1",
                "score": 82,
                "answer_status": "answered",
                "skill_area": "API design",
                "strengths": ["clear API contract"],
                "missing_concepts": ["edge cases"],
                "feedback": "Good.",
                "improvement_tip": "Add failure modes.",
            }
        ],
        "category_scores": {
            "technical_accuracy": 82,
            "problem_solving": 80,
            "communication": 78,
            "code_quality": 76,
            "system_design": 74,
        },
        "overall_strengths": ["Clear."],
        "overall_growth_areas": ["Depth."],
        "candidate_summary": "Progressing.",
        "recruiter_summary": "Credible.",
        "role_fit_summary": "Aligned.",
        "recommended_next_steps": ["Practice."],
        "improvement_plan": [{"day": "Day 1", "focus": "API errors", "task": "Design 4 error cases."}],
    }
)
COACH_JSON = json.dumps({"answer": "Practice error handling."})


def batch_payload() -> dict:
    return {
        "profile": {"target_role": "Full Stack Developer", "tech_stack": ["FastAPI"]},
        "session": {"target_role": "Full Stack Developer", "total_questions": 1},
        "integrity_summary": {"integrity_score": 100, "risk_level": "clean"},
        "questions": [
            {
                "question": {
                    "assessment_question_id": "q1",
                    "question_text": "Design a FastAPI endpoint.",
                    "question_type": "conceptual",
                    "category": "api-design",
                    "expected_concepts": ["validation"],
                    "rubric_context": [],
                },
                "answer": {"answer_status": "answered", "answer_text": "Validate inputs.", "code_text": ""},
            }
        ],
    }


class FakeHTTPResponse:
    status = 200

    def __init__(self, body: dict):
        self._body = body

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self):
        return json.dumps(self._body).encode("utf-8")


def capture_urlopen(monkeypatch, make_body):
    bodies: list[dict] = []

    def fake_urlopen(request, timeout=None):
        bodies.append(json.loads(request.data.decode("utf-8")))
        return FakeHTTPResponse(make_body(bodies[-1]))

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    return bodies


def chat_body(content: str):
    return lambda _req: {"choices": [{"message": {"content": content}}]}


def deepseek() -> DeepSeekProvider:
    return DeepSeekProvider(
        api_key="k", base_url="https://deepseek.test", model="deepseek-chat",
        reasoner_model="deepseek-reasoner", timeout_seconds=1,
    )


def openrouter() -> OpenRouterProvider:
    return OpenRouterProvider(
        api_key="k", base_url="https://openrouter.test/api/v1", model="m1",
        coder_model="m2", fallback_model="m3", app_name="t", site_url="http://t", timeout_seconds=1,
    )


def gemini() -> GeminiProvider:
    return GeminiProvider(api_key="k", model="gemini-test", timeout_seconds=1)


def gemini_body(content: str):
    return lambda _req: {"candidates": [{"content": {"parts": [{"text": content}]}}]}


@pytest.mark.parametrize(
    ("factory", "body_factory", "default_temp", "get_temp"),
    [
        (deepseek, chat_body, 0.15, lambda b: b["temperature"]),
        (openrouter, chat_body, 0.15, lambda b: b["temperature"]),
        (gemini, gemini_body, 0.2, lambda b: b["generationConfig"]["temperature"]),
    ],
    ids=["deepseek", "openrouter", "gemini"],
)
def test_http_providers_batch_zero_coach_default(monkeypatch, factory, body_factory, default_temp, get_temp):
    bodies = capture_urlopen(monkeypatch, body_factory(BATCH_JSON))
    factory().evaluate_assessment_batch(batch_payload())
    assert len(bodies) == 1
    assert get_temp(bodies[0]) == 0
    assert "temperature" in json.dumps(bodies[0])

    bodies = capture_urlopen(monkeypatch, body_factory(COACH_JSON))
    factory().generate_coach_response("How do I improve?")
    assert len(bodies) == 1
    assert get_temp(bodies[0]) == default_temp


def test_openrouter_batch_zero_on_every_fallback_model(monkeypatch):
    bodies: list[dict] = []
    responses = iter(["not json", BATCH_JSON])  # two distinct models: default, then fallback

    def fake_urlopen(request, timeout=None):
        bodies.append(json.loads(request.data.decode("utf-8")))
        return FakeHTTPResponse({"choices": [{"message": {"content": next(responses)}}]})

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    openrouter().evaluate_assessment_batch(batch_payload())
    assert [b["model"] for b in bodies] == ["m1", "m3"]
    assert [b["temperature"] for b in bodies] == [0, 0]


def test_nvidia_batch_zero_coach_default(monkeypatch):
    calls: list[dict] = []
    contents = iter([BATCH_JSON, COACH_JSON])

    class FakeCompletions:
        def create(self, **kwargs):
            calls.append(kwargs)
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=next(contents)))])

    class FakeOpenAI:
        def __init__(self, **_kwargs):
            self.chat = SimpleNamespace(completions=FakeCompletions())

    monkeypatch.setitem(sys.modules, "openai", SimpleNamespace(OpenAI=FakeOpenAI))
    provider = NVIDIAProvider(api_key="k", model="nv-test", base_url="https://nvidia.test/v1", timeout_seconds=1)

    provider.evaluate_assessment_batch(batch_payload())
    provider.generate_coach_response("How do I improve?")

    assert calls[0]["temperature"] == 0
    assert calls[1]["temperature"] == 0.2
