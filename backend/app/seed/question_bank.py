from collections import Counter

from app.db.session import SessionLocal
from app.services.assessment_service import question_bucket
from app.services.question_bank_seed import full_question_bank, seed_question_bank


def main() -> None:
    db = SessionLocal()
    try:
        count = seed_question_bank(db)
    finally:
        db.close()
    bank = full_question_bank()
    print(f"Seeded {count} HirdUp assessment questions.")
    coverage = Counter((item["role"], item["difficulty"]) for item in bank)
    buckets = Counter(question_bucket(item["question_type"], item["category"], item["question_text"]) for item in bank)
    print("by role/difficulty:", dict(sorted(coverage.items())))
    print("by bucket:", dict(buckets))


if __name__ == "__main__":
    main()
