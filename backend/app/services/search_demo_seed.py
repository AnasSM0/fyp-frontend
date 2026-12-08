from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.services.embedding_provider import build_embedding_provider
from app.models.assessment import AssessmentSession
from app.models.evaluation import EvaluationReport
from app.models.profile import CandidateProfile
from app.services.candidate_embedding_service import rebuild_candidate_embedding
from app.services.demo_accounts import DEMO_PASSWORD, ensure_user


DEMO_SEARCH_CANDIDATES = [
    {
        "slug": "react-next-frontend",
        "email": "demo.react@xlr8hire.demo",
        "full_name": "Maya Iqbal",
        "target_role": "Frontend Engineer",
        "tech_stack": ["React", "Next.js", "TypeScript", "Tailwind CSS"],
        "skills": ["React", "Next.js", "TypeScript", "Accessibility", "Debugging"],
        "verified_score": 91,
        "ai_test_score": 89,
        "project_quality_score": 86,
        "communication_score": 88,
        "role_fit": 93,
        "summary": "Strong React and Next.js candidate with polished UI engineering evidence.",
    },
    {
        "slug": "fastapi-postgres-backend",
        "email": "demo.backend@xlr8hire.demo",
        "full_name": "Hamza Khan",
        "target_role": "Backend Engineer",
        "tech_stack": ["FastAPI", "PostgreSQL", "SQLAlchemy", "Redis"],
        "skills": ["FastAPI", "PostgreSQL", "API Design", "Authentication", "Testing"],
        "verified_score": 88,
        "ai_test_score": 87,
        "project_quality_score": 84,
        "communication_score": 82,
        "role_fit": 90,
        "summary": "Backend-focused candidate with API, database, and auth implementation depth.",
    },
    {
        "slug": "fullstack-typescript",
        "email": "demo.fullstack@xlr8hire.demo",
        "full_name": "Sara Ahmed",
        "target_role": "Full Stack Developer",
        "tech_stack": ["TypeScript", "React", "Node.js", "PostgreSQL"],
        "skills": ["TypeScript", "Full Stack Architecture", "React", "APIs", "System Design"],
        "verified_score": 86,
        "ai_test_score": 85,
        "project_quality_score": 83,
        "communication_score": 90,
        "role_fit": 88,
        "summary": "Full-stack candidate who connects frontend architecture with API and data modeling.",
    },
    {
        "slug": "ai-ml-engineer",
        "email": "demo.aiml@xlr8hire.demo",
        "full_name": "Bilal Raza",
        "target_role": "AI/ML Engineer",
        "tech_stack": ["Python", "FastAPI", "RAG", "PostgreSQL", "pgvector"],
        "skills": ["Machine Learning", "Embeddings", "Vector Search", "Python", "RAG"],
        "verified_score": 84,
        "ai_test_score": 83,
        "project_quality_score": 81,
        "communication_score": 78,
        "role_fit": 89,
        "summary": "AI/ML candidate with FastAPI RAG, embedding search, LLM orchestration, and Python evidence.",
    },
    {
        "slug": "devops-backend",
        "email": "demo.systems@xlr8hire.demo",
        "full_name": "Ayesha Malik",
        "target_role": "DevOps Backend Engineer",
        "tech_stack": ["Docker", "FastAPI", "PostgreSQL", "CI/CD", "Observability"],
        "skills": ["Debugging", "Performance", "Databases", "DevOps", "Testing"],
        "verified_score": 82,
        "ai_test_score": 81,
        "project_quality_score": 78,
        "communication_score": 85,
        "role_fit": 86,
        "summary": "DevOps/backend candidate with Docker, FastAPI, database reasoning, and production failure analysis.",
    },
]


def _sample(
    slug: str,
    name: str,
    university: str,
    target_role: str,
    tech_stack: list[str],
    skills: list[str],
    strengths: list[str],
    weakness: str,
    project: str,
    summary: str,
    scores: tuple[int, int],
    *,
    anonymous: bool = False,
    integrity: tuple[int, str] = (100, "clean"),
) -> dict:
    """One extra sample candidate. scores is (verified_score, communication_score)."""
    verified, communication = scores
    return {
        "slug": slug,
        "email": f"demo.{slug}@xlr8hire.demo",
        "full_name": name,
        "university": university,
        "target_role": target_role,
        "tech_stack": tech_stack,
        "skills": skills,
        "strengths": strengths,
        "weaknesses": [weakness],
        "project_summary": project,
        "verified_score": verified,
        "ai_test_score": verified - 1,
        "project_quality_score": verified - 4,
        "communication_score": communication,
        "role_fit": min(verified + 2, 98),
        "summary": summary,
        "anonymous_until_bid": anonymous,
        "integrity_score": integrity[0],
        "integrity_risk": integrity[1],
    }


DEMO_SEARCH_CANDIDATES += [
    # Frontend
    _sample(
        "vue-nuxt-frontend", "Zainab Farooq", "LUMS", "Frontend Developer",
        ["Vue", "Nuxt", "Pinia", "Vite"], ["Vue", "Nuxt", "State Management", "Component Design", "Vitest"],
        ["Vue component composition", "Pinia store design", "Vitest component tests"],
        "Limited exposure to server rendering at scale.",
        "A Vue storefront with a shared component kit and a cart store covered by unit tests.",
        "Vue and Nuxt developer who structures component kits and keeps state predictable.",
        (79, 84),
    ),
    _sample(
        "angular-rxjs-frontend", "Usman Tariq", "NUST", "Frontend Engineer",
        ["Angular", "RxJS", "NgRx", "SCSS"], ["Angular", "RxJS", "NgRx", "Forms", "Karma"],
        ["Reactive streams with RxJS", "Typed Angular forms", "NgRx effects"],
        "Has not yet shipped to real end users.",
        "An Angular admin dashboard with reactive filtering and a typed form builder.",
        "Angular specialist who is comfortable with RxJS streams, NgRx and dense data-entry screens.",
        (72, 76),
    ),
    _sample(
        "svelte-web-frontend", "Hina Siddiqui", "COMSATS", "Frontend Developer",
        ["Svelte", "SvelteKit", "Vite", "CSS Grid"], ["Svelte", "SvelteKit", "CSS Grid", "Responsive Layout", "Storybook"],
        ["Responsive layouts with CSS Grid", "SvelteKit routing", "Storybook documentation"],
        "Testing habits are still forming.",
        "A SvelteKit portfolio generator with a responsive grid system and a Storybook catalogue.",
        "Svelte developer with a good eye for responsive layout and tidy component documentation.",
        (66, 80), anonymous=True,
    ),
    _sample(
        "motion-react-frontend", "Rayyan Chaudhry", "UET", "Frontend Engineer",
        ["React", "Framer Motion", "Three.js", "Vite"], ["React", "Animation", "WebGL", "Performance Profiling", "Three.js"],
        ["Animation timing and easing", "WebGL scene composition", "Render profiling"],
        "Prefers visual polish over documentation.",
        "An interactive 3D product viewer with animated transitions and a measured frame budget.",
        "Creative front-end engineer who ships animation-heavy pages and profiles their render cost.",
        (85, 82), anonymous=True,
    ),
    # Backend
    _sample(
        "nest-mongo-backend", "Omar Sheikh", "ITU", "Node.js Developer",
        ["Node.js", "NestJS", "MongoDB", "BullMQ"], ["Node.js", "NestJS", "MongoDB", "Job Queues", "Jest"],
        ["NestJS module design", "Mongo schema modelling", "Jest unit tests"],
        "Little experience with relational migrations.",
        "A NestJS invoice reminder tool that emails customers from a BullMQ worker.",
        "Node.js developer comfortable with NestJS modules, Mongo schemas and background jobs.",
        (84, 79),
    ),
    _sample(
        "django-celery-backend", "Fatima Zahid", "IBA", "Python Developer",
        ["Python", "Django", "Celery", "RabbitMQ"], ["Django", "Celery", "Django REST Framework", "Permissions", "pytest"],
        ["Django ORM fluency", "Celery task retries", "Role-based permissions"],
        "Has not profiled slow queries in production.",
        "A Django clinic scheduler with role-based permissions and retrying reminder tasks.",
        "Django developer with practical permission modelling and background task experience.",
        (76, 81), anonymous=True,
    ),
    _sample(
        "go-kafka-backend", "Daniyal Qureshi", "FAST NUCES", "Go Developer",
        ["Go", "gRPC", "Kafka", "Protobuf"], ["Go", "gRPC", "Kafka", "Concurrency", "Protobuf"],
        ["Goroutine worker pools", "Protobuf contract design", "Kafka consumer groups"],
        "Frontend knowledge is thin.",
        "A Go telemetry pipeline that fans sensor readings out to Kafka consumers.",
        "Go programmer focused on concurrency, event streams and strict wire contracts.",
        (90, 77),
    ),
    _sample(
        "spring-java-backend", "Mehwish Anjum", "UET", "Java Developer",
        ["Java", "Spring Boot", "Hibernate", "Maven"], ["Java", "Spring Boot", "Hibernate", "JUnit", "OOP"],
        ["Spring Boot configuration", "Hibernate entity mapping", "JUnit coverage"],
        "Rarely works outside the Java ecosystem.",
        "A Spring Boot library lending system with layered code and a JUnit suite.",
        "Java developer who writes tidy Spring layers and keeps tests next to the code.",
        (68, 74), anonymous=True,
    ),
    # Full stack
    _sample(
        "nextjs-prisma-fullstack", "Talha Mirza", "NUST", "Full Stack Developer",
        ["Next.js", "Prisma", "PostgreSQL", "tRPC"], ["Next.js", "Prisma", "tRPC", "Authentication", "Vercel"],
        ["Typed procedure calls with tRPC", "Prisma schema changes", "Vercel preview deployments"],
        "Mobile clients are new to him.",
        "A tutor booking site with Next.js pages and a Prisma schema.",
        "Full-stack builder who carries a feature from the schema to the screen.",
        (87, 86),
    ),
    _sample(
        "flutter-firebase-fullstack", "Areeba Nadeem", "LUMS", "Full Stack Developer",
        ["Flutter", "Dart", "Firebase", "Cloud Functions"], ["Flutter", "Dart", "Firebase", "Cloud Functions", "Push Notifications"],
        ["Shipping a whole mobile product alone", "Firestore data modelling", "Release automation"],
        "Caching strategy is untested.",
        "A tutoring marketplace app built with Flutter and Firebase, with a published beta.",
        "Flutter and Firebase developer who ships a whole mobile product single-handedly.",
        (74, 83), anonymous=True,
    ),
    _sample(
        "mern-fullstack", "Hassan Javed", "COMSATS", "Full Stack Developer",
        ["MongoDB", "Express", "React", "Node.js"], ["MERN", "Express", "React", "JWT", "Postman"],
        ["Quick prototypes", "JWT session handling", "Postman collections"],
        "Code review feedback was slow to land.",
        "A MERN classifieds app with token sessions and an image upload flow.",
        "MERN developer who turns ideas into working prototypes quickly.",
        (63, 70), integrity=(72, "moderate"),
    ),
    _sample(
        "laravel-vue-fullstack", "Noor ul Ain Baig", "IBA", "Full Stack Developer",
        ["Laravel", "Vue", "MySQL", "Inertia"], ["Laravel", "Vue", "Eloquent", "Inertia", "Blade"],
        ["Laravel resource controllers", "Inertia page wiring", "Eloquent relationships"],
        "Limited TypeScript experience.",
        "A Laravel and Inertia inventory tool for a campus society store.",
        "Laravel and Vue developer who ships complete CRUD products on a small team budget.",
        (70, 78),
    ),
    # AI/ML
    _sample(
        "vision-pytorch-ml", "Ibrahim Saleem", "LUMS", "AI/ML Engineer",
        ["Python", "PyTorch", "OpenCV", "ONNX"], ["Computer Vision", "PyTorch", "Object Detection", "Model Export", "OpenCV"],
        ["Object detection fine-tuning", "ONNX export for edge devices", "Careful validation splits"],
        "Writes sparse comments in notebooks.",
        "A crop-disease detector trained on field photos and exported to run on a phone.",
        "Computer vision engineer who trains, validates and compresses detection models.",
        (94, 85), anonymous=True,
    ),
    _sample(
        "urdu-nlp-ml", "Sidra Aslam", "FAST NUCES", "Machine Learning Engineer",
        ["Python", "Hugging Face", "spaCy", "Transformers"], ["NLP", "Transformers", "Text Classification", "Model Evaluation", "Tokenization"],
        ["Urdu text classification", "Fine-tuning small transformers", "Error analysis write-ups"],
        "Limited deployment experience.",
        "An Urdu news classifier with a labelled corpus and a documented error analysis.",
        "NLP engineer working on Urdu text, tokenizer choices and honest evaluation.",
        (89, 87),
    ),
    _sample(
        "mlops-pipeline-ml", "Faizan Butt", "ITU", "AI/ML Engineer",
        ["Python", "MLflow", "Airflow", "Docker"], ["MLOps", "MLflow", "Experiment Tracking", "Airflow", "Model Monitoring"],
        ["Experiment tracking with MLflow", "Scheduled retraining", "Drift monitoring"],
        "Theory behind some models is shallow.",
        "A retraining pipeline that logs runs, promotes models and watches input drift.",
        "ML engineer who cares about reproducible training runs and what happens after release.",
        (81, 80),
    ),
    _sample(
        "forecasting-data-ml", "Laiba Rehman", "NUST", "Data Scientist",
        ["Python", "pandas", "scikit-learn", "Prophet"], ["Time Series", "Forecasting", "pandas", "Feature Engineering", "Statistics"],
        ["Demand forecasting", "Feature engineering for seasonality", "Clear statistical reasoning"],
        "Seldom writes production code.",
        "A retail demand forecaster compared against naive baselines over rolling windows.",
        "Data scientist who forecasts demand and always checks results against a simple baseline.",
        (77, 88), anonymous=True,
    ),
    _sample(
        "llm-agents-ml", "Shahzaib Gill", "COMSATS", "AI/ML Engineer",
        ["Python", "LangChain", "OpenAI API", "Chroma"], ["LLM", "Prompt Design", "Agents", "Function Calling", "Chroma"],
        ["Prompt iteration", "Tool-calling agents", "Cost-aware prompting"],
        "Evaluation sets are small.",
        "A study-helper chatbot with tool calls and a vector store over lecture notes.",
        "LLM application developer who wires models to tools and keeps token cost in mind.",
        (71, 75),
    ),
    # Database
    _sample(
        "postgres-tuning-db", "Kiran Abbasi", "FAST NUCES", "Database Engineer",
        ["PostgreSQL", "pgBouncer", "SQL", "Grafana"], ["PostgreSQL", "Query Tuning", "Indexing", "EXPLAIN", "Partitioning"],
        ["Reading EXPLAIN plans", "Index design", "Table partitioning"],
        "Application code is a secondary skill.",
        "A slow-query clinic that cut report latency by rewriting joins and adding partial indexes.",
        "Database engineer who tunes PostgreSQL by reading query plans rather than guessing.",
        (83, 79),
    ),
    _sample(
        "spark-airflow-data", "Moiz Hashmi", "UET", "Data Engineer",
        ["Spark", "Airflow", "Parquet", "Python"], ["Spark", "Airflow", "ETL", "Parquet", "Data Modelling"],
        ["Batch ETL design", "Airflow scheduling", "Columnar file layouts"],
        "Streaming experience is limited.",
        "A nightly ETL that lands campus sensor data into partitioned Parquet tables.",
        "Data engineer comfortable with batch pipelines and partitioned storage layouts.",
        (78, 76), anonymous=True,
    ),
    _sample(
        "mysql-admin-db", "Rabia Anwar", "IBA", "Database Administrator",
        ["MySQL", "Percona", "Bash", "Linux"], ["MySQL", "Replication", "Backups", "Linux", "Monitoring"],
        ["Replica setup", "Backup and restore drills", "Shell automation"],
        "Little exposure to NoSQL stores.",
        "A primary and replica MySQL cluster with scripted backups and restore rehearsals.",
        "Database administrator who rehearses restores and keeps replicas honest.",
        (69, 77),
    ),
    _sample(
        "dbt-warehouse-data", "Arslan Ghani", "NUST", "Data Engineer",
        ["dbt", "BigQuery", "SQL", "Looker"], ["dbt", "BigQuery", "SQL Modelling", "Warehousing", "Dashboards"],
        ["Layered dbt models", "Warehouse cost awareness", "Dashboard handover"],
        "Struggles to explain trade-offs aloud.",
        "A dbt project that turns raw sales extracts into tested reporting tables.",
        "Analytics-minded data engineer who models warehouse tables in layers.",
        (62, 68), integrity=(72, "moderate"),
    ),
    # General
    _sample(
        "android-kotlin-general", "Mariam Tahir", "ITU", "Mobile Application Developer",
        ["Kotlin", "Jetpack Compose", "Room", "Firebase"], ["Kotlin", "Android", "Jetpack Compose", "Room", "Firebase"],
        ["Compose screens", "Offline-first storage", "Push notification flows"],
        "Has not published to the Play Store.",
        "An Android carpool app that keeps working offline and syncs when the network returns.",
        "Android developer who builds offline-first apps with Compose.",
        (82, 83), anonymous=True,
    ),
    _sample(
        "cpp-systems-general", "Wasi Haider", "COMSATS", "Software Engineer",
        ["C++", "CMake", "Linux", "gdb"], ["C++", "Data Structures", "Operating Systems", "Linux", "Debugging"],
        ["Memory-aware C++", "Debugger-driven fixes", "Operating systems coursework"],
        "Prefers lower-level work over product features.",
        "A small key-value store written in C++ with a write-ahead log and a crash test.",
        "Systems-minded programmer who is happy with C++, Linux and a debugger.",
        (75, 72),
    ),
    _sample(
        "test-automation-general", "Anum Kamran", "IBA", "Test Automation Engineer",
        ["Selenium", "Playwright", "Python", "GitHub Actions"], ["Test Automation", "Playwright", "Selenium", "CI Pipelines", "Bug Reports"],
        ["Stable browser tests", "CI pipeline wiring", "Precise bug reports"],
        "Little experience writing feature code.",
        "A Playwright suite for a student portal that runs on every pull request.",
        "Test automation engineer who builds stable browser suites and wires them into CI.",
        (73, 85),
    ),
    _sample(
        "unity-game-general", "Junaid Rauf", "UET", "Game Developer",
        ["Unity", "C#", "Blender", "Git"], ["Unity", "C#", "Game Loops", "Physics", "Blender"],
        ["Gameplay scripting", "Physics tuning", "Asset pipelines"],
        "Business logic outside games is untested.",
        "A two-player Unity racing prototype with tuned physics and imported Blender assets.",
        "Game developer who scripts gameplay in C# and tunes physics until it feels right.",
        (67, 74), anonymous=True,
    ),
]


def find_seed_session(db: Session, profile: CandidateProfile, slug: str) -> AssessmentSession | None:
    sessions = db.scalars(select(AssessmentSession).where(AssessmentSession.candidate_id == profile.id)).all()
    return next(
        (
            session
            for session in sessions
            if (session.session_plan_metadata or {}).get("seed_slug") == slug
        ),
        None,
    )


def seed_search_demo_data(db: Session) -> int:
    provider = build_embedding_provider()
    count = 0
    for item in DEMO_SEARCH_CANDIDATES:
        user = ensure_user(db, item["email"], "candidate", DEMO_PASSWORD)
        profile = user.candidate_profile
        if profile is None:
            profile = CandidateProfile(user_id=user.id)
            db.add(profile)
            db.flush()
        profile.full_name = item["full_name"]
        profile.university = item.get("university", "FAST NUCES")
        profile.degree = "BS Computer Science"
        profile.graduation_year = 2026
        profile.gpa = 3.6
        profile.gpa_scale = 4.0
        profile.target_role = item["target_role"]
        profile.experience_level = "Student / Early Career"
        profile.tech_stack = item["tech_stack"]
        profile.skills = item["skills"]
        profile.portfolio_url = f"https://xlr8hire.demo/{item['slug']}"
        profile.linkedin_url = f"https://linkedin.example/{item['slug']}"
        profile.resume_url = f"https://resume.example/{item['slug']}.pdf"
        profile.anonymous_until_bid = bool(item.get("anonymous_until_bid", False))
        profile.profile_visibility = True
        profile.availability_status = "open"
        profile.profile_complete = True
        session = find_seed_session(db, profile, item["slug"])
        if session is None:
            session = AssessmentSession(
                candidate_id=profile.id,
                status="completed",
                target_role=profile.target_role,
                experience_level=profile.experience_level,
                selected_difficulty="intermediate",
                current_order_index=1,
                total_questions=1,
                session_plan_metadata={"seed_slug": item["slug"], "source": "phase5_search_seed"},
            )
            db.add(session)
            db.flush()
        report = db.scalar(select(EvaluationReport).where(EvaluationReport.session_id == session.id))
        report_json = {
            "seed_slug": item["slug"],
            # Every seeded candidate is a labelled sample; re-running the seed re-tags old rows too.
            "sample": True,
            "strengths": item.get("strengths") or item["skills"][:3],
            "weaknesses": item.get("weaknesses") or ["Needs more production internship evidence."],
            "recommended_improvements": ["Add measured project outcomes."],
            "role_fit": [
                {
                    "role": item["target_role"],
                    "score": item["role_fit"],
                    "reason": item["summary"],
                }
            ],
            "recruiter_summary": item["summary"],
            "integrity_summary": {
                "integrity_score": item.get("integrity_score", 100),
                "risk_level": item.get("integrity_risk", "clean"),
                "summary": (
                    "No seeded integrity concerns."
                    if item.get("integrity_risk", "clean") == "clean"
                    else "Some browser focus changes were recorded during the assessment."
                ),
            },
            "project_quality": {
                "summary": item.get("project_summary")
                or "Seeded project metadata shows role-relevant implementation depth.",
            },
        }
        if report is None:
            report = EvaluationReport(session_id=session.id, candidate_id=profile.id)
            db.add(report)
        report.ai_test_score = item["ai_test_score"]
        report.technical_score = item["ai_test_score"]
        report.communication_score = item["communication_score"]
        report.problem_solving_score = item["ai_test_score"]
        report.system_design_score = item["role_fit"]
        report.code_quality_score = item["ai_test_score"] - 2
        report.project_quality_score = item["project_quality_score"]
        report.academic_score = 90
        report.integrity_score = item.get("integrity_score", 100)
        report.verified_score = item["verified_score"]
        report.report_json = report_json
        report.recruiter_summary = item["summary"]
        report.published = True
        db.flush()
        rebuild_candidate_embedding(db, profile, report=report, provider=provider, commit=False)
        count += 1
    db.commit()
    return count
