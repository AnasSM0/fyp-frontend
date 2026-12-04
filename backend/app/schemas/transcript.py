from pydantic import BaseModel, Field


class TranscriptItem(BaseModel):
    order: int
    question_id: str
    kind: str
    parent_question_id: str | None = None
    question_text: str
    question_type: str
    category: str
    answer_text: str | None = None
    code_text: str | None = None
    duration_seconds: int | None = None
    verified_run_result: dict | None = None
    score: float | None = None
    # A runnable coding question: hidden-test counts (never their contents) and the 70/30 split.
    code_tests: dict | None = None
    tests_passed: int | None = None
    tests_total: int | None = None
    ai_part: int | None = None
    combined: int | None = None
    feedback: str | None = None
    evidence_found: list = Field(default_factory=list)
    missing_concepts: list = Field(default_factory=list)
    ai_communication_score: float | None = None
    communication_analysis: dict = Field(default_factory=dict)


class CandidateTranscriptResponse(BaseModel):
    candidate_id: str
    display_name: str | None
    report_id: str
    verified_score: float
    communication_summary: dict
    items: list[TranscriptItem]
