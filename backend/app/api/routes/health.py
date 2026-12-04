from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.services.code_execution_service import code_runner_health

router = APIRouter(tags=["health"])


@router.get("/health")
def health(db: Session = Depends(get_db)) -> dict[str, str]:
    # The runner probe can take up to 15 s when Docker is slow: run it before the
    # session checks out a connection (on its first execute), not while one is held.
    code_runner = code_runner_health()
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok", "code_runner": code_runner}
