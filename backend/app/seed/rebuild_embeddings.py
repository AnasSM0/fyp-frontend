"""Re-embed every discoverable candidate and every active RAG document.

Run after changing the embedding model or after migration 0009:
    python -m app.seed.rebuild_embeddings
"""

from fastapi import HTTPException
from sqlalchemy import select

from app.db.session import SessionLocal
from app.models.profile import CandidateProfile
from app.services.candidate_embedding_service import rebuild_candidate_embedding
from app.services.embedding_provider import build_embedding_provider
from app.services.rag_ingestion_service import rebuild_rag_embeddings


def main() -> None:
    provider = build_embedding_provider()
    rebuilt = skipped = fallback = 0
    with SessionLocal() as db:
        profiles = db.scalars(select(CandidateProfile).where(CandidateProfile.profile_visibility.is_(True))).all()
        for profile in profiles:
            try:
                _, metadata = rebuild_candidate_embedding(db, profile, provider=provider)
            except HTTPException:
                skipped += 1  # visible but no published report yet
                continue
            rebuilt += 1
            fallback += int(metadata.fallback_used)
        rag = rebuild_rag_embeddings(db)
    print(f"Embedding model: {provider.provider} / {provider.model}")
    print(f"Candidates re-embedded: {rebuilt} (skipped without published report: {skipped}, stub fallback: {fallback})")
    print(f"RAG documents re-embedded: {rag.embeddings_generated} (stub fallback: {rag.fallback_embeddings})")


if __name__ == "__main__":
    main()
