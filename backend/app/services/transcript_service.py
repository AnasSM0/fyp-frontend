"""Full interview transcript with code evidence for recruiters (proposal §5:
Code Snippet Verification and Transcripts & Sentiment Analysis).

Access: any recruiter may read the transcript behind a candidate's published,
visible report (the same rule as the profile preview). Identity redaction from
pre-bid anonymity still applies to the name.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.assessment import AssessmentAnswer, AssessmentQuestion
from app.models.user import User
from app.schemas.transcript import CandidateTranscriptResponse, TranscriptItem
from app.services.communication_analysis_service import analyze_answer, summarize
from app.services.identity_service import bid_candidate_ids, display_name, display_text
from app.services.recruiter_marketplace_service import get_discoverable_profile_or_404


def candidate_transcript(db: Session, recruiter: User, candidate_id: str) -> CandidateTranscriptResponse:
    profile, report = get_discoverable_profile_or_404(db, candidate_id, recruiter)
    revealed = bid_candidate_ids(db, recruiter.id)
    scored = {
        str(item.get("question_id") or item.get("assessment_question_id")): item
        for item in (report.report_json or {}).get("question_wise_scores") or []
    }
    questions = db.scalars(
        select(AssessmentQuestion)
        .where(AssessmentQuestion.session_id == report.session_id)
        .order_by(AssessmentQuestion.order_index)
    ).all()
    answers = {
        answer.assessment_question_id: answer
        for answer in db.scalars(select(AssessmentAnswer).where(AssessmentAnswer.session_id == report.session_id)).all()
    }
    items: list[TranscriptItem] = []
    analyses: list[dict] = []
    ai_comm: list[float] = []
    for question in questions:
        answer = answers.get(question.id)
        score_row = scored.get(question.id, {})
        evaluation = score_row.get("evaluation") or {}
        metadata = (answer.answer_metadata or {}) if answer else {}
        run_result = metadata.get("latest_run_result") if metadata.get("run_result_source") == "server" else None
        analysis = analyze_answer(answer.answer_text if answer else None)
        analyses.append(analysis)
        if evaluation.get("communication_clarity") is not None:
            ai_comm.append(float(evaluation["communication_clarity"]))
        items.append(
            TranscriptItem(
                order=question.order_index + 1,
                question_id=question.id,
                kind=question.kind or "planned",
                parent_question_id=question.parent_question_id,
                question_text=question.question_text,
                question_type=question.question_type,
                category=question.category,
                answer_text=display_text(answer.answer_text, profile, revealed) if answer else None,
                code_text=answer.code_text if answer else None,
                duration_seconds=answer.duration_seconds if answer else None,
                verified_run_result=run_result,
                score=score_row.get("score"),
                code_tests=score_row.get("code_tests"),
                tests_passed=score_row.get("tests_passed"),
                tests_total=score_row.get("tests_total"),
                ai_part=score_row.get("ai_part"),
                combined=score_row.get("combined"),
                feedback=display_text(score_row.get("feedback_summary") or score_row.get("improvement_advice") or score_row.get("feedback"), profile, revealed),
                evidence_found=[display_text(str(item), profile, revealed) for item in score_row.get("evidence_found") or []],
                missing_concepts=[display_text(str(item), profile, revealed) for item in score_row.get("missing_concepts") or []],
                ai_communication_score=evaluation.get("communication_clarity"),
                communication_analysis=analysis,
            )
        )
    return CandidateTranscriptResponse(
        candidate_id=profile.id,
        display_name=display_name(profile, revealed),
        report_id=report.id,
        verified_score=round(report.verified_score, 2),
        communication_summary=summarize(analyses, ai_comm),
        items=items,
    )
