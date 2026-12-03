"""Candidate communication and confidence analysis for recruiters (proposal §5:
"see the AI's analysis of the student's communication skills and confidence
levels").

Two clearly separated signals:
- The AI evaluator's per-answer communication score (communication_clarity).
- Text signals computed here, with quotes as evidence: hedging versus decisive
  language (confidence), sentence length and structure (clarity).

Note: the evaluator's own `confidence` field is the grader's certainty in its
score, not the candidate's confidence, and is never shown as such.
"""

from __future__ import annotations

import re
from statistics import mean

SENTENCE_RE = re.compile(r"(?<=[.!?])\s+|\n+")
WORD_RE = re.compile(r"[A-Za-z0-9']+")
HEDGES = (
    "i think", "i guess", "maybe", "probably", "not sure", "i'm not sure", "i am not sure", "perhaps",
    "might be", "kind of", "sort of", "i believe", "possibly", "i don't know", "hopefully",
)
DECISIVE = (
    "i would", "i will", "i'd", "the root cause", "because", "therefore", "first,", "then", "finally",
    "the trade-off", "the tradeoff", "i chose", "i recommend", "this ensures", "which means",
)
STRUCTURE_MARKERS = re.compile(r"(^|\n)\s*(\d+[.)]|[-*•])\s+|\b(first|second|third|then|finally|next)\b", re.IGNORECASE)


def _sentences(text: str) -> list[str]:
    return [sentence.strip() for sentence in SENTENCE_RE.split(text or "") if sentence.strip()]


def _quote_containing(sentences: list[str], phrase: str) -> str | None:
    for sentence in sentences:
        if phrase in sentence.lower():
            return sentence[:200]
    return None


def analyze_answer(text: str | None) -> dict:
    text = (text or "").strip()
    words = WORD_RE.findall(text)
    sentences = _sentences(text)
    if len(words) < 8:
        return {"analyzed": False, "reason": "answer too short to analyse", "words": len(words)}
    lowered = text.lower()
    hedges = [phrase for phrase in HEDGES if phrase in lowered]
    decisive = [phrase for phrase in DECISIVE if phrase in lowered]
    avg_sentence = len(words) / max(1, len(sentences))
    structure_hits = len(STRUCTURE_MARKERS.findall(text))

    confidence = 60 + 8 * min(len(decisive), 4) - 12 * min(len(hedges), 4)
    clarity = 85 - max(0, avg_sentence - 22) * 2 - (15 if len(words) < 25 else 0)
    structure = min(100, 45 + 15 * min(structure_hits, 4) + (10 if len(sentences) >= 3 else 0))
    return {
        "analyzed": True,
        "words": len(words),
        "avg_sentence_words": round(avg_sentence, 1),
        "confidence_score": int(max(0, min(100, confidence))),
        "clarity_score": int(max(0, min(100, clarity))),
        "structure_score": int(max(0, min(100, structure))),
        "hedging_quotes": [quote for phrase in hedges[:3] if (quote := _quote_containing(sentences, phrase))],
        "decisive_quotes": [quote for phrase in decisive[:2] if (quote := _quote_containing(sentences, phrase))],
    }


def summarize(analyses: list[dict], ai_communication_scores: list[float]) -> dict:
    analysed = [item for item in analyses if item.get("analyzed")]
    confidence = round(mean(item["confidence_score"] for item in analysed)) if analysed else None
    label = None
    if confidence is not None:
        label = "confident" if confidence >= 70 else "measured" if confidence >= 50 else "hesitant"
    return {
        "ai_communication_score": round(mean(ai_communication_scores)) if ai_communication_scores else None,
        "confidence_score": confidence,
        "confidence_label": label,
        "clarity_score": round(mean(item["clarity_score"] for item in analysed)) if analysed else None,
        "structure_score": round(mean(item["structure_score"] for item in analysed)) if analysed else None,
        "answers_analysed": len(analysed),
        "method": "AI evaluator communication score + text signals (hedging vs decisive language, sentence length, structure)",
    }
