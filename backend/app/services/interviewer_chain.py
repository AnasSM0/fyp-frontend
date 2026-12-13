"""Adaptive interviewer: decides whether to ask a follow-up after an answer.

The proposal's "Adaptive Questioning Logic": the AI analyses the candidate's
previous answer and asks a follow-up to probe deeper understanding.

Two deciders share one interface:
- LangChainFollowUpDecider: DeepSeek through LangChain (langchain-deepseek)
  with structured output. Used when a DeepSeek key is configured.
- HeuristicFollowUpDecider: keyless fallback. Asks the question's own follow-up
  template when the answer is short or misses most expected concepts.

Any error or timeout returns None: the interview never blocks on this call.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from typing import Protocol

from pydantic import BaseModel, Field

from app.core.config import get_settings

logger = logging.getLogger(__name__)

FOLLOW_UP_ELIGIBLE_TYPES = {"text", "scenario", "system_design", "communication"}
MAX_FOLLOW_UPS_PER_SESSION = 3
TOKEN_RE = re.compile(r"[a-zA-Z0-9+#.]+")


class FollowUpDecision(BaseModel):
    """Structured output of the interviewer chain."""

    ask: bool = Field(description="True if one follow-up question would reveal real depth or a gap.")
    question_text: str = Field(default="", description="The follow-up question, one or two sentences, addressed to the candidate.")
    reason: str = Field(default="", description="Short internal reason, for example which concept was missing or vague.")
    targets_concepts: list[str] = Field(default_factory=list, description="Expected concepts the follow-up probes.")


@dataclass
class FollowUpContext:
    question_text: str
    question_type: str
    expected_concepts: list[str]
    answer_text: str
    code_text: str = ""
    templates: list[str] = field(default_factory=list)
    target_role: str = ""


class FollowUpDecider(Protocol):
    name: str

    def decide(self, context: FollowUpContext) -> FollowUpDecision | None:
        ...


def concept_coverage(answer: str, concepts: list[str]) -> float:
    if not concepts:
        return 1.0
    answer_tokens = {token.lower() for token in TOKEN_RE.findall(answer or "")}
    covered = 0
    for concept in concepts:
        concept_tokens = {token.lower() for token in TOKEN_RE.findall(concept) if len(token) > 2}
        if concept_tokens and concept_tokens & answer_tokens:
            covered += 1
    return covered / len(concepts)


class HeuristicFollowUpDecider:
    name = "heuristic"

    def decide(self, context: FollowUpContext) -> FollowUpDecision | None:
        words = len((context.answer_text or "").split())
        coverage = concept_coverage(context.answer_text, context.expected_concepts)
        if words >= 60 and coverage >= 0.5:
            return FollowUpDecision(ask=False, reason="answer covers the expected concepts")
        missing = [
            concept
            for concept in context.expected_concepts
            if concept_coverage(context.answer_text, [concept]) == 0
        ][:2]
        if context.templates:
            text = context.templates[0]
        elif missing:
            text = f"You didn't mention {' or '.join(missing)}. How would that apply to your answer?"
        else:
            text = "Can you walk through a concrete example of how you would apply that, step by step?"
        return FollowUpDecision(
            ask=True,
            question_text=text,
            reason=f"short or incomplete answer ({words} words, {round(coverage * 100)}% concept coverage)",
            targets_concepts=missing,
        )


SYSTEM_PROMPT = """You are the technical interviewer for HirdUp, an AI skill-verification platform for students and fresh graduates.
After each answer you decide whether ONE follow-up question would show whether the candidate really understands the topic.
Ask a follow-up when the answer is vague, memorised-sounding, skips an expected concept, or makes a claim worth probing.
Do not ask when the answer is already thorough and specific.
The follow-up must build on what the candidate actually said, be answerable in a few sentences, and never reveal the expected answer."""

HUMAN_PROMPT = """Target role: {target_role}
Question type: {question_type}
Question: {question_text}
Expected concepts: {expected_concepts}
Suggested follow-up ideas (optional): {templates}

Candidate answer:
{answer_text}

Candidate code (may be empty):
{code_text}"""


class LangChainFollowUpDecider:
    name = "langchain-deepseek"

    def __init__(self, api_key: str, model: str, base_url: str, timeout_seconds: float):
        self.model = model
        from langchain_core.prompts import ChatPromptTemplate
        from langchain_deepseek import ChatDeepSeek

        llm = ChatDeepSeek(
            model=model,
            api_key=api_key,
            api_base=base_url,
            temperature=0.2,
            timeout=timeout_seconds,
            max_retries=0,
            # deepseek-flash thinks by default; a follow-up decision must be quick.
            extra_body={"thinking": {"type": "disabled"}},
        )
        prompt = ChatPromptTemplate.from_messages([("system", SYSTEM_PROMPT), ("human", HUMAN_PROMPT)])
        self.chain = prompt | llm.with_structured_output(FollowUpDecision)

    def decide(self, context: FollowUpContext) -> FollowUpDecision | None:
        result = self.chain.invoke(
            {
                "target_role": context.target_role or "software developer",
                "question_type": context.question_type,
                "question_text": context.question_text,
                "expected_concepts": ", ".join(context.expected_concepts) or "none listed",
                "templates": " | ".join(context.templates) or "none",
                "answer_text": (context.answer_text or "")[:4000],
                "code_text": (context.code_text or "")[:3000],
            }
        )
        return result if isinstance(result, FollowUpDecision) else FollowUpDecision.model_validate(result)


def build_follow_up_decider() -> FollowUpDecider | None:
    """Pick the decider from FOLLOW_UP_MODE: auto | llm | heuristic | off."""
    settings = get_settings()
    mode = (getattr(settings, "follow_up_mode", "auto") or "auto").strip().lower()
    if mode == "off":
        return None
    if mode == "heuristic":
        return HeuristicFollowUpDecider()
    if settings.deepseek_api_key:
        try:
            return LangChainFollowUpDecider(
                api_key=settings.deepseek_api_key,
                model=settings.deepseek_model,
                base_url=settings.deepseek_base_url,
                timeout_seconds=float(getattr(settings, "follow_up_timeout_seconds", 8)),
            )
        except Exception as exc:  # pragma: no cover - import/config problems
            logger.warning("[FOLLOW_UP_DECIDER_INIT_FAILED] %s", exc)
    return HeuristicFollowUpDecider() if mode == "auto" else None


def decide_follow_up(decider: FollowUpDecider | None, context: FollowUpContext) -> FollowUpDecision | None:
    if decider is None:
        return None
    from app.services.ai_usage_service import booth_ai_budget_reached, record_ai_usage

    is_llm = isinstance(decider, LangChainFollowUpDecider)
    if is_llm and booth_ai_budget_reached():
        decider, is_llm = HeuristicFollowUpDecider(), False

    def record(success: bool) -> None:
        if is_llm:
            record_ai_usage(
                purpose="follow_up_decision",
                provider="deepseek",
                model=str(getattr(decider, "model", "") or "deepseek-flash"),
                success=success,
            )

    try:
        decision = decider.decide(context)
    except Exception as exc:
        logger.warning("[FOLLOW_UP_DECISION_FAILED] decider=%s error=%s", getattr(decider, "name", "?"), exc)
        record(False)
        return None
    record(True)
    if decision is None or not decision.ask or not decision.question_text.strip():
        return None
    decision.question_text = decision.question_text.strip()[:1000]
    return decision
