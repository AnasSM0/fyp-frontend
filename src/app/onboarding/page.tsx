"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  AlertTriangle,
  Brain,
  Briefcase,
  Check,
  CheckCircle2,
  Code2,
  FolderOpen,
  GraduationCap,
  FileText,
  Loader2,
  Plus,
  ShieldCheck,
  Upload,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { RagDebugPanel } from "@/components/debug/rag-debug-panel";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { BrandLogo } from "@/components/brand-logo";
import { cn } from "@/lib/utils";
import { fadeUp } from "@/lib/motion";
import { providerLabel } from "@/lib/candidate-view-adapters";
import {
  canUseOnboardingAIDemoFallback,
  onboardingAIErrorMessage,
  parseResume,
  resumeParseErrorMessage,
  sendOnboardingChatMessage,
} from "@/lib/api/onboarding-ai-service";
import {
  canUseProfileDemoFallback,
  getCandidateProfile,
  isCandidateProfileMissing,
  profileErrorMessage,
  updateCandidateProfile,
} from "@/lib/api/profile-service";
import {
  CandidateProfile,
  CandidateProfileUpdate,
  ExtractedResumeProfile,
  OnboardingChatResponse,
  OnboardingProfileDraft,
  ResumeParseResponse,
} from "@/lib/api/types";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { useBoothVisit } from "@/lib/booth/use-booth-visit";
import { IdleGuard } from "@/components/booth/idle-guard";
import { NextVisitorButton } from "@/components/booth/next-visitor-button";

type BuilderStep = "identity" | "role" | "skills" | "projects" | "blueprint";
type OnboardingMode = "choice" | "manual" | "resume";
type ReviewTone = "ok" | "review" | "missing";

interface FieldReviewStatus {
  label: string;
  tone: ReviewTone;
}

interface BuilderForm {
  fullName: string;
  university: string;
  degree: string;
  graduationYear: string;
  gpa: string;
  gpaScale: string;
  targetRole: string;
  experienceLevel: string;
  careerGoal: string;
  preferredWorkType: string;
  skills: string[];
  projectSummary: string;
  projectContribution: string;
  projectStack: string;
  hardestChallenge: string;
  portfolioUrl: string;
  linkedinUrl: string;
  resumeUrl: string;
}

const STEPS: Array<{ id: BuilderStep; label: string; icon: typeof GraduationCap }> = [
  { id: "identity", label: "Identity", icon: GraduationCap },
  { id: "role", label: "Target Role", icon: Briefcase },
  { id: "skills", label: "Skills", icon: Code2 },
  { id: "projects", label: "Projects", icon: FolderOpen },
  { id: "blueprint", label: "Blueprint", icon: Brain },
];

const ROLE_CARDS = [
  { role: "Frontend Developer", focus: "React UI, accessibility, performance, and frontend architecture." },
  { role: "Backend Developer", focus: "API design, validation, auth, database integration, and reliability." },
  { role: "Full Stack Developer", focus: "Frontend, backend APIs, database modeling, integration, and debugging." },
  { role: "AI/ML Engineer", focus: "ML fundamentals, Python, model evaluation, data workflows, and applied AI." },
  { role: "Database Engineer", focus: "Schema design, SQL, indexing, data integrity, and query optimization." },
];

const EXPERIENCE_LEVELS = ["student", "junior", "internship-ready", "project-experienced"];
const WORK_TYPES = ["Frontend-heavy", "Backend-heavy", "Balanced full-stack", "AI/data-heavy", "Systems/database"];
const MAX_RESUME_FILE_SIZE = 5 * 1024 * 1024;
const RESUME_FILE_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const SKILL_GROUPS = [
  { label: "Frontend", skills: ["React", "Next.js", "TypeScript", "Tailwind", "Accessibility"] },
  { label: "Backend", skills: ["FastAPI", "Python", "REST APIs", "JWT", "Docker"] },
  { label: "Data", skills: ["PostgreSQL", "SQL", "Database Design", "SQLAlchemy"] },
  { label: "AI/ML", skills: ["Machine Learning", "LLM", "Data Preprocessing", "Model Evaluation"] },
];

const DEFAULT_FORM: BuilderForm = {
  fullName: "",
  university: "",
  degree: "",
  graduationYear: "",
  gpa: "",
  gpaScale: "4",
  targetRole: "Full Stack Developer",
  experienceLevel: "student",
  careerGoal: "",
  preferredWorkType: "Balanced full-stack",
  skills: ["React", "Next.js", "TypeScript", "FastAPI", "PostgreSQL"],
  projectSummary: "",
  projectContribution: "",
  projectStack: "",
  hardestChallenge: "",
  portfolioUrl: "",
  linkedinUrl: "",
  resumeUrl: "",
};

function splitList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function numberOrNull(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function textOrNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed || null;
}

const GPA_SCALES = ["4", "5", "10"] as const;

// GPA is required: it is 30% of the Verified Score (backend scoring_service.py).
function gpaValidationError(form: BuilderForm): string | null {
  const gpa = Number(form.gpa);
  const scale = Number(form.gpaScale);
  if (!form.gpa.trim() || !Number.isFinite(gpa)) return "Enter your GPA. It counts for 30% of your Verified Score.";
  if (!GPA_SCALES.includes(form.gpaScale as (typeof GPA_SCALES)[number])) return "Choose your GPA scale (out of 4, 5 or 10).";
  if (gpa < 0 || gpa > scale) return `GPA must be between 0 and ${scale}.`;
  return null;
}

function profileDraftFromForm(form: BuilderForm, aiDraft: OnboardingProfileDraft | null): OnboardingProfileDraft {
  return {
    ...aiDraft,
    full_name: textOrNull(form.fullName),
    university: textOrNull(form.university),
    degree: textOrNull(form.degree),
    graduation_year: numberOrNull(form.graduationYear),
    gpa: numberOrNull(form.gpa),
    target_role: textOrNull(form.targetRole),
    experience_level: textOrNull(form.experienceLevel),
    tech_stack: unique([...form.skills, ...splitList(form.projectStack)]),
    skills: unique([...form.skills, ...splitList(form.projectStack)]),
    portfolio_url: textOrNull(form.portfolioUrl),
    linkedin_url: textOrNull(form.linkedinUrl),
    resume_url: textOrNull(form.resumeUrl),
    availability_status: "open",
    project_summary: textOrNull([form.projectSummary, form.projectContribution, form.hardestChallenge].filter(Boolean).join(" ")),
    career_goal: textOrNull(form.careerGoal),
  };
}

function profileUpdateFromForm(
  form: BuilderForm,
  aiDraft: OnboardingProfileDraft | null,
  existingProfile: CandidateProfile | null
): CandidateProfileUpdate {
  const draft = profileDraftFromForm(form, aiDraft);
  const stack = unique([...(draft.tech_stack ?? []), ...(existingProfile?.tech_stack ?? [])]);
  return {
    full_name: draft.full_name ?? existingProfile?.full_name ?? null,
    university: draft.university ?? existingProfile?.university ?? null,
    degree: draft.degree ?? existingProfile?.degree ?? null,
    graduation_year: draft.graduation_year ?? existingProfile?.graduation_year ?? null,
    gpa: draft.gpa ?? existingProfile?.gpa ?? null,
    gpa_scale: numberOrNull(form.gpaScale) ?? existingProfile?.gpa_scale ?? null,
    target_role: draft.target_role ?? existingProfile?.target_role ?? null,
    experience_level: draft.experience_level ?? existingProfile?.experience_level ?? "student",
    tech_stack: stack,
    skills: stack.length ? stack : existingProfile?.skills ?? [],
    portfolio_url: draft.portfolio_url ?? existingProfile?.portfolio_url ?? null,
    linkedin_url: draft.linkedin_url ?? existingProfile?.linkedin_url ?? null,
    resume_url: draft.resume_url ?? existingProfile?.resume_url ?? null,
    profile_visibility: existingProfile?.profile_visibility ?? false,
    availability_status: existingProfile?.availability_status ?? "open",
    profile_complete: true,
  };
}

function localSkillSuggestions(form: BuilderForm): string[] {
  const role = form.targetRole.toLowerCase();
  const selected = new Set(form.skills);
  const suggestions =
    role.includes("full stack")
      ? ["REST APIs", "PostgreSQL", "API Design", "Debugging", "System Design"]
      : role.includes("frontend")
        ? ["Accessibility", "State Management", "Performance", "Next.js"]
        : role.includes("backend")
          ? ["API Design", "Authentication", "PostgreSQL", "Docker"]
          : role.includes("ai")
            ? ["Python", "Machine Learning", "Model Evaluation", "Data Preprocessing"]
            : ["SQL", "Database Design", "Query Optimization", "Data Integrity"];
  return suggestions.filter((item) => !selected.has(item)).slice(0, 4);
}

function assessmentFocus(form: BuilderForm, aiResponse: OnboardingChatResponse | null): string[] {
  const stackText = [...form.skills, form.targetRole].join(" ").toLowerCase();
  const focus = new Set<string>();
  if (stackText.includes("react")) focus.add("React component design");
  if (stackText.includes("next")) focus.add("Next.js routing and data fetching");
  if (stackText.includes("fastapi") || stackText.includes("api")) focus.add("Backend API design");
  if (stackText.includes("postgres") || stackText.includes("sql")) focus.add("PostgreSQL database modeling");
  if (form.targetRole.toLowerCase().includes("full stack")) focus.add("Full-stack integration");
  if (form.targetRole.toLowerCase().includes("ai")) focus.add("Model evaluation and data preprocessing");
  focus.add("Debugging and tradeoff reasoning");
  focus.add("System design / communication");
  for (const skill of aiResponse?.suggested_skills ?? []) {
    if (focus.size >= 7) break;
    focus.add(`${skill} evidence check`);
  }
  return Array.from(focus).slice(0, 7);
}

function missingFields(form: BuilderForm): string[] {
  const missing: string[] = [];
  if (!form.fullName.trim()) missing.push("full name");
  if (!form.university.trim()) missing.push("university");
  if (!form.degree.trim()) missing.push("degree");
  if (!form.graduationYear.trim()) missing.push("graduation year");
  if (!form.targetRole.trim()) missing.push("target role");
  if (form.skills.length < 3) missing.push("3+ skills");
  if (!form.projectSummary.trim()) missing.push("strongest project");
  if (!form.projectContribution.trim()) missing.push("personal contribution");
  return missing;
}

function completionPercent(form: BuilderForm): number {
  const total = 9;
  const complete = [
    form.fullName,
    form.university,
    form.degree,
    form.graduationYear,
    form.targetRole,
    form.experienceLevel,
    form.skills.length >= 3 ? "skills" : "",
    form.projectSummary,
    form.projectContribution,
  ].filter(Boolean).length;
  return Math.round((complete / total) * 100);
}

function mergeAiDraft(
  current: OnboardingProfileDraft | null,
  response: OnboardingChatResponse
): OnboardingProfileDraft {
  return {
    ...current,
    ...response.extracted_fields,
    target_role: response.extracted_fields.target_role ?? response.inferred_target_role ?? current?.target_role,
    experience_level:
      response.extracted_fields.experience_level ?? response.inferred_experience_level ?? current?.experience_level,
    skills: response.extracted_fields.skills?.length
      ? response.extracted_fields.skills
      : response.suggested_skills.length
        ? response.suggested_skills
        : current?.skills,
    tech_stack: response.extracted_fields.tech_stack?.length
      ? response.extracted_fields.tech_stack
      : current?.tech_stack,
  };
}

function summarizeResumeProjects(projects: ExtractedResumeProfile["projects"]): string {
  return projects
    .map((project) => [project.title, project.description].filter(Boolean).join(": "))
    .filter(Boolean)
    .join("\n");
}

function resumeDraftFromProfile(profile: ExtractedResumeProfile): OnboardingProfileDraft {
  return {
    full_name: profile.full_name,
    university: profile.university,
    degree: profile.degree,
    graduation_year: profile.graduation_year,
    gpa: profile.gpa,
    target_role: profile.target_role,
    experience_level: profile.experience_level,
    skills: profile.skills,
    tech_stack: profile.tech_stack,
    portfolio_url: profile.portfolio_url,
    linkedin_url: profile.linkedin_url,
  };
}

function filledOrCurrent(value: string | null | undefined, current: string): string {
  const trimmed = value?.trim();
  return trimmed || current;
}

function formFromResumeProfile(profile: ExtractedResumeProfile, current: BuilderForm): BuilderForm {
  const projectTechnologies = profile.projects.flatMap((project) => project.technologies);
  const stack = unique([...profile.tech_stack, ...profile.skills, ...projectTechnologies]);
  const projectSummary = summarizeResumeProjects(profile.projects);
  const projectStack = unique([...profile.tech_stack, ...projectTechnologies]).join(", ");
  return {
    ...current,
    fullName: filledOrCurrent(profile.full_name, current.fullName),
    university: filledOrCurrent(profile.university, current.university),
    degree: filledOrCurrent(profile.degree, current.degree),
    graduationYear: profile.graduation_year ? String(profile.graduation_year) : current.graduationYear,
    gpa: profile.gpa !== null ? String(profile.gpa) : current.gpa,
    targetRole: filledOrCurrent(profile.target_role, current.targetRole),
    experienceLevel: filledOrCurrent(profile.experience_level, current.experienceLevel),
    skills: stack.length ? stack : current.skills,
    projectSummary: projectSummary || current.projectSummary,
    projectStack: projectStack || current.projectStack,
    portfolioUrl: filledOrCurrent(profile.portfolio_url, current.portfolioUrl),
    linkedinUrl: filledOrCurrent(profile.linkedin_url, current.linkedinUrl),
  };
}

function reviewStatusForField(
  field: keyof ResumeParseResponse["confidence"],
  value: string | string[] | null | undefined,
  resumeParseResult: ResumeParseResponse | null
): FieldReviewStatus | undefined {
  if (!resumeParseResult) return undefined;
  const hasValue = Array.isArray(value) ? value.length > 0 : Boolean(value?.trim());
  if (!hasValue) return { label: "Could not verify", tone: "missing" };
  const confidence = resumeParseResult.confidence[field] ?? 0;
  const fieldText = field.replaceAll("_", " ");
  const relatedWarning = resumeParseResult.warnings.some((warning) =>
    warning.toLowerCase().includes(fieldText)
  );
  if (confidence > 0 && confidence < 0.7) return { label: "Low confidence", tone: "review" };
  if (relatedWarning) return { label: "Review suggested", tone: "review" };
  return { label: "Imported", tone: "ok" };
}

function extractedInfoRows(form: BuilderForm, profile: ExtractedResumeProfile | null) {
  return [
    { label: "Name", value: form.fullName },
    { label: "Email", value: profile?.email ?? "" },
    { label: "Phone", value: profile?.phone ?? "" },
    { label: "LinkedIn", value: form.linkedinUrl },
    { label: "Target role", value: form.targetRole },
    { label: "Skills", value: form.skills.length ? form.skills.slice(0, 5).join(", ") : "" },
    { label: "University", value: form.university },
    { label: "Degree", value: form.degree },
    { label: "GPA", value: form.gpa },
  ];
}

export default function TalentProfileBuilderPage() {
  const router = useRouter();
  const boothVisit = useBoothVisit();
  const { completeProfile } = useMarketplaceStore();
  const [onboardingMode, setOnboardingMode] = useState<OnboardingMode>("choice");
  const [stepIndex, setStepIndex] = useState(0);
  const [form, setForm] = useState<BuilderForm>(DEFAULT_FORM);
  const [customSkill, setCustomSkill] = useState("");
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [resumeState, setResumeState] = useState<"idle" | "loading" | "parsed" | "error">("idle");
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [resumeWarnings, setResumeWarnings] = useState<string[]>([]);
  const [resumeParseResult, setResumeParseResult] = useState<ResumeParseResponse | null>(null);
  const [resumeReviewActive, setResumeReviewActive] = useState(false);
  const [existingProfile, setExistingProfile] = useState<CandidateProfile | null>(null);
  const [aiResponse, setAiResponse] = useState<OnboardingChatResponse | null>(null);
  const [aiDraft, setAiDraft] = useState<OnboardingProfileDraft | null>(null);
  const [aiState, setAiState] = useState<"idle" | "loading" | "fallback" | "error">("idle");
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  const currentStep = STEPS[stepIndex];
  const completion = completionPercent(form);
  const missing = missingFields(form);
  const focusItems = useMemo(() => assessmentFocus(form, aiResponse), [form, aiResponse]);
  const suggestions = useMemo(() => {
    const aiSuggestions = aiResponse
      ? unique([
          ...(aiResponse.extracted_fields.tech_stack ?? []),
          ...(aiResponse.extracted_fields.skills ?? []),
          ...aiResponse.suggested_skills,
        ]).filter((skill) => !form.skills.includes(skill))
      : [];
    return unique([...aiSuggestions, ...localSkillSuggestions(form)]).slice(0, 6);
  }, [aiResponse, form]);

  useEffect(() => {
    let cancelled = false;
    async function loadExistingProfile() {
      try {
        const profile = await getCandidateProfile();
        if (cancelled) return;
        setExistingProfile(profile);
        setForm((current) => ({
          ...current,
          fullName: profile.full_name ?? current.fullName,
          university: profile.university ?? current.university,
          degree: profile.degree ?? current.degree,
          graduationYear: profile.graduation_year ? String(profile.graduation_year) : current.graduationYear,
          gpa: profile.gpa ? String(profile.gpa) : current.gpa,
          gpaScale: profile.gpa_scale ? String(profile.gpa_scale) : current.gpaScale,
          targetRole: profile.target_role ?? current.targetRole,
          experienceLevel: profile.experience_level ?? current.experienceLevel,
          skills: profile.tech_stack?.length ? profile.tech_stack : current.skills,
          portfolioUrl: profile.portfolio_url ?? current.portfolioUrl,
          linkedinUrl: profile.linkedin_url ?? current.linkedinUrl,
          resumeUrl: profile.resume_url ?? current.resumeUrl,
        }));
      } catch (error) {
        if (!isCandidateProfileMissing(error) && !canUseProfileDemoFallback(error)) {
          setProfileError(profileErrorMessage(error));
        }
      }
    }
    loadExistingProfile();
    return () => {
      cancelled = true;
    };
  }, []);

  const updateForm = (patch: Partial<BuilderForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setProfileError(null);
    setProfileNotice(null);
  };

  const toggleSkill = (skill: string) => {
    setForm((current) => ({
      ...current,
      skills: current.skills.includes(skill)
        ? current.skills.filter((item) => item !== skill)
        : unique([...current.skills, skill]),
    }));
  };

  const addCustomSkill = () => {
    const trimmed = customSkill.trim();
    if (!trimmed) return;
    setForm((current) => ({ ...current, skills: unique([...current.skills, trimmed]) }));
    setCustomSkill("");
  };

  const chooseManualFlow = () => {
    setOnboardingMode("manual");
    setResumeError(null);
    setResumeWarnings([]);
    setResumeParseResult(null);
    setResumeReviewActive(false);
  };

  const chooseResumeFlow = () => {
    setOnboardingMode("resume");
    setResumeError(null);
    setResumeWarnings([]);
    setResumeParseResult(null);
  };

  const handleResumeFileChange = (file: File | null) => {
    setResumeFile(file);
    setResumeError(null);
    setResumeState("idle");
    setResumeParseResult(null);
  };

  const validateResumeFile = (file: File): string | null => {
    const extension = file.name.toLowerCase().slice(file.name.lastIndexOf("."));
    if (file.size > MAX_RESUME_FILE_SIZE) return "Resume file is too large. Upload a PDF or DOCX up to 5MB.";
    if (!RESUME_FILE_TYPES.has(file.type) || ![".pdf", ".docx"].includes(extension)) {
      return "Upload a PDF or DOCX resume.";
    }
    return null;
  };

  const handleParseResume = async () => {
    if (!resumeFile || resumeState === "loading") return;
    const validationError = validateResumeFile(resumeFile);
    if (validationError) {
      setResumeError(validationError);
      setResumeState("error");
      return;
    }
    setResumeState("loading");
    setResumeError(null);
    try {
      const response = await parseResume(resumeFile);
      setForm((current) => formFromResumeProfile(response.extracted_profile, current));
      setAiDraft(resumeDraftFromProfile(response.extracted_profile));
      setResumeWarnings(response.warnings);
      setResumeParseResult(response);
      setResumeReviewActive(true);
      setResumeState("parsed");
      setOnboardingMode("manual");
      setStepIndex(0);
      setProfileNotice("Resume imported successfully. Please review and complete any missing information before continuing.");
    } catch (error) {
      setResumeState("error");
      setResumeError(resumeParseErrorMessage(error));
    }
  };

  const runAiAssist = async (intent: "skills" | "project" | "blueprint") => {
    setAiState("loading");
    setAiMessage(null);
    try {
      const draft = profileDraftFromForm(form, aiDraft);
      const userMessage =
        intent === "skills"
          ? `Suggest role-fit skills for ${form.targetRole}. Current stack: ${form.skills.join(", ")}. Career goal: ${form.careerGoal || "not provided"}.`
          : intent === "project"
            ? `Improve and extract evidence from this project. Summary: ${form.projectSummary}. Contribution: ${form.projectContribution}. Challenge: ${form.hardestChallenge}. Stack: ${form.projectStack}.`
            : `Generate an assessment blueprint for role ${form.targetRole} with stack ${form.skills.join(", ")} and project evidence ${form.projectSummary}.`;
      const response = await sendOnboardingChatMessage({
        current_profile: draft,
        user_message: userMessage,
        conversation_history: [],
        current_step: intent,
      });
      setAiResponse(response);
      setAiDraft(mergeAiDraft(aiDraft, response));
      setAiState(response.provider_metadata.fallback_used ? "fallback" : "idle");
      setAiMessage(response.assistant_message);
    } catch (error) {
      if (canUseOnboardingAIDemoFallback(error)) {
        setAiState("fallback");
        setAiMessage("AI is in demo fallback. I generated local guidance from your selected role and stack.");
        return;
      }
      setAiState("error");
      setAiMessage(onboardingAIErrorMessage(error));
    }
  };

  const applyAISuggestions = () => {
    if (!aiResponse) return;
    const nextSkills = unique([
      ...form.skills,
      ...(aiResponse.extracted_fields.tech_stack ?? []),
      ...(aiResponse.extracted_fields.skills ?? []),
      ...aiResponse.suggested_skills,
    ]);
    updateForm({
      targetRole: aiResponse.inferred_target_role ?? aiResponse.extracted_fields.target_role ?? form.targetRole,
      experienceLevel:
        aiResponse.inferred_experience_level ?? aiResponse.extracted_fields.experience_level ?? form.experienceLevel,
      skills: nextSkills,
      projectSummary: aiResponse.extracted_fields.project_summary ?? form.projectSummary,
      careerGoal: aiResponse.extracted_fields.career_goal ?? form.careerGoal,
    });
    setProfileNotice("AI suggestions applied. Review the profile preview before saving.");
  };

  const goNext = () => {
    if (currentStep.id === "skills") void runAiAssist("skills");
    if (currentStep.id === "projects") void runAiAssist("project");
    if (stepIndex < STEPS.length - 1) setStepIndex((value) => value + 1);
  };

  const goBack = () => {
    if (stepIndex > 0) setStepIndex((value) => value - 1);
  };

  const completeLocalProfile = async (notice: string, destination: string) => {
    completeProfile();
    setProfileNotice(notice);
    await new Promise((resolve) => setTimeout(resolve, 500));
    router.push(destination);
  };

  const handleSaveProfile = async (destination = "/dashboard/student") => {
    if (isSavingProfile) return;
    if (!form.fullName.trim() || !form.targetRole.trim() || form.skills.length < 1) {
      setProfileError("Add your name, target role, and at least one skill before saving.");
      return;
    }
    const gpaError = gpaValidationError(form);
    if (gpaError) {
      setProfileError(gpaError);
      return;
    }
    setIsSavingProfile(true);
    setProfileError(null);
    setProfileNotice(null);

    try {
      let profile = existingProfile;
      if (!profile) {
        try {
          profile = await getCandidateProfile();
          setExistingProfile(profile);
        } catch (error) {
          if (isCandidateProfileMissing(error)) {
            profile = null;
          } else if (canUseProfileDemoFallback(error)) {
            await completeLocalProfile("Backend unavailable. Continuing with local demo profile.", destination);
            return;
          } else {
            setProfileError(profileErrorMessage(error));
            return;
          }
        }
      }

      await updateCandidateProfile(profileUpdateFromForm(form, aiDraft, profile));
      completeProfile();
      setProfileNotice("Profile saved. Opening your next step...");
      await new Promise((resolve) => setTimeout(resolve, 500));
      router.push(destination);
    } catch (error) {
      if (canUseProfileDemoFallback(error)) {
        await completeLocalProfile("Backend unavailable. Continuing with local demo profile.", destination);
      } else {
        setProfileError(profileErrorMessage(error));
      }
    } finally {
      setIsSavingProfile(false);
    }
  };

  const showBuilder = onboardingMode === "manual";

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] antialiased">
      <header className="glass relative z-20 flex h-14 shrink-0 items-center justify-between border-b border-[var(--color-border-subtle)] px-4 md:px-8">
        <div className="flex items-center gap-3">
          <BrandLogo imageClassName="h-7" />
          <span className="hidden text-[13px] text-[var(--color-text-secondary)] sm:inline">Profile setup</span>
        </div>
        <div className="flex items-center gap-3">
          <NextVisitorButton className="h-9 w-auto px-4 text-[14px]" />
          <ThemeToggle />
        </div>
      </header>
      <IdleGuard />

      <main className="relative z-10 min-h-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto grid h-full max-w-[1200px] gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section className="flex min-h-0 flex-col overflow-hidden">
            <div className="shrink-0 pb-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[14px] text-[var(--color-text-secondary)] tabular-nums">
                    Step {showBuilder ? stepIndex + 2 : 1} of {STEPS.length + 1}
                  </p>
                  <h1 className="mt-1 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] md:text-large-title">Build your verified talent profile</h1>
                  {boothVisit?.path === "full" && (
                    <p className="mt-2 text-[17px] text-[var(--color-text-secondary)]">
                      Your profile stays anonymous until a recruiter sends you a bid.
                    </p>
                  )}
                </div>
                {showBuilder && (
                  <div className="text-right">
                    <div className="text-[13px] text-[var(--color-text-secondary)]">Profile completion</div>
                    <div className="text-[28px] font-semibold leading-tight tracking-[-0.02em] tabular-nums">{completion}%</div>
                  </div>
                )}
              </div>
              <div className="mb-5 h-1 overflow-hidden rounded-full bg-[var(--color-bg-secondary)]" aria-hidden>
                <div
                  className="h-full rounded-full bg-[var(--color-accent)] transition-transform duration-500 ease-out origin-left"
                  style={{ transform: `scaleX(${(showBuilder ? stepIndex + 2 : 1) / (STEPS.length + 1)})` }}
                />
              </div>
              {showBuilder && (
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {STEPS.map((step, index) => {
                    const Icon = step.icon;
                    const active = index === stepIndex;
                    const complete = index < stepIndex;
                    return (
                      <button
                        key={step.id}
                        type="button"
                        onClick={() => setStepIndex(index)}
                        className={cn(
                          "flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium transition-[background-color,color] duration-150",
                          active
                            ? "bg-[var(--color-text-primary)] text-[var(--color-bg-primary)]"
                            : "bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
                        )}
                      >
                        {complete ? <CheckCircle2 className="h-4 w-4 text-[var(--color-verified)]" strokeWidth={1.75} /> : <Icon className="h-4 w-4" strokeWidth={1.75} />}
                        {step.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pb-4">
              {onboardingMode === "choice" && (
                <ChoiceScreen onManual={chooseManualFlow} onResume={chooseResumeFlow} />
              )}

              {onboardingMode === "resume" && (
                <ResumeUploadScreen
                  file={resumeFile}
                  state={resumeState}
                  error={resumeError}
                  onFileChange={handleResumeFileChange}
                  onParse={() => void handleParseResume()}
                  onManual={chooseManualFlow}
                />
              )}

              {showBuilder && (
              <motion.div key={currentStep.id} variants={fadeUp} initial="hidden" animate="visible">
                {resumeReviewActive && (
                  <div className="mb-4 rounded-[14px] border border-emerald-500/30 bg-emerald-500/10 p-4">
                    <div className="flex items-start gap-3">
                      <FileText className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-verified)]" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-emerald-600">
                          Resume imported successfully. Please review and complete any missing information before continuing.
                        </p>
                        <ExtractedInformation
                          rows={extractedInfoRows(form, resumeParseResult?.extracted_profile ?? null)}
                        />
                        {resumeWarnings.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {resumeWarnings.map((warning) => (
                              <span
                                key={warning}
                                className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-600"
                              >
                                {warning}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
                {currentStep.id === "identity" && (
                  <StepCard
                    icon={GraduationCap}
                    title="Basic identity"
                    description="These are normal profile fields. No AI needed."
                  >
                    <div className="grid gap-4 md:grid-cols-2">
                      <Field label="Full name" autoComplete="name" value={form.fullName} onChange={(value) => updateForm({ fullName: value })} placeholder="e.g. Anas Malik" review={reviewStatusForField("full_name", form.fullName, resumeParseResult)} />
                      <Field label="University" value={form.university} onChange={(value) => updateForm({ university: value })} placeholder="e.g. FAST NUCES" review={reviewStatusForField("university", form.university, resumeParseResult)} />
                      <Field label="Degree" value={form.degree} onChange={(value) => updateForm({ degree: value })} placeholder="e.g. BS Computer Science" review={reviewStatusForField("degree", form.degree, resumeParseResult)} />
                      <Field label="Graduation year" value={form.graduationYear} onChange={(value) => updateForm({ graduationYear: value })} placeholder="2026" type="number" review={reviewStatusForField("graduation_year", form.graduationYear, resumeParseResult)} />
                      <Field label="GPA (required)" inputMode="decimal" value={form.gpa} onChange={(value) => updateForm({ gpa: value })} placeholder="3.5" type="number" review={reviewStatusForField("gpa", form.gpa, resumeParseResult)} />
                      <label className="block">
                        <span className="mb-2 flex items-center gap-2 text-[13px] font-medium text-[var(--color-text-primary)]">
                          GPA scale (required)
                        </span>
                        <select
                          value={form.gpaScale}
                          onChange={(event) => updateForm({ gpaScale: event.target.value })}
                          className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3.5 py-2.5 text-[15px] text-[var(--color-text-primary)] outline-none transition focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
                        >
                          {GPA_SCALES.map((scale) => (
                            <option key={scale} value={scale}>
                              Out of {scale}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </StepCard>
                )}

                {currentStep.id === "role" && (
                  <StepCard
                    icon={Briefcase}
                    title="Target role"
                    description="Choose the role family your assessment should calibrate around."
                  >
                    <div className="grid gap-3 md:grid-cols-2">
                      {ROLE_CARDS.map((item) => (
                        <button
                          key={item.role}
                          type="button"
                          aria-pressed={form.targetRole === item.role}
                          onClick={() => updateForm({ targetRole: item.role })}
                          className={cn(
                            "rounded-card p-4 text-left transition-[background-color,box-shadow] duration-150",
                            form.targetRole === item.role
                              ? "bg-[var(--color-bg-primary)] shadow-[inset_0_0_0_2px_var(--color-accent)]"
                              : "bg-[var(--color-bg-primary)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] hover:bg-[var(--color-bg-subtle)]"
                          )}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="font-bold text-[var(--color-text-primary)]">{item.role}</div>
                            {form.targetRole === item.role && <Check className="h-4 w-4 text-[var(--color-accent-ink)]" aria-hidden />}
                          </div>
                          <p className="mt-2 text-sm leading-6 text-[var(--color-text-secondary)]">{item.focus}</p>
                        </button>
                      ))}
                    </div>
                    <div className="mt-5 grid gap-4 md:grid-cols-2">
                      <SelectField label="Experience level" value={form.experienceLevel} values={EXPERIENCE_LEVELS} onChange={(value) => updateForm({ experienceLevel: value })} review={reviewStatusForField("experience_level", form.experienceLevel, resumeParseResult)} />
                      <SelectField label="Preferred work type" value={form.preferredWorkType} values={WORK_TYPES} onChange={(value) => updateForm({ preferredWorkType: value })} />
                      <div className="md:col-span-2">
                        <TextArea label="Career goal" value={form.careerGoal} onChange={(value) => updateForm({ careerGoal: value })} placeholder="What kind of role, internship, or company should this profile help you reach?" rows={3} />
                      </div>
                    </div>
                  </StepCard>
                )}

                {currentStep.id === "skills" && (
                  <StepCard
                    icon={Code2}
                    title="Skills and tech stack"
                    description="Select what you have used hands-on. AI can suggest missing role-fit signals."
                    action={
                      <button type="button" disabled={aiState === "loading"} onClick={() => void runAiAssist("skills")} className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--color-bg-primary)] px-3.5 text-[14px] font-medium text-[var(--color-accent-ink)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] transition-colors hover:bg-[var(--color-bg-subtle)] disabled:opacity-60">
                        {aiState === "loading" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Wand2 className="h-4 w-4" aria-hidden />}
                        Improve with AI
                      </button>
                    }
                  >
                    <div className="space-y-5">
                      {SKILL_GROUPS.map((group) => (
                        <div key={group.label}>
                          <div className="mb-2 text-[13px] font-medium text-[var(--color-text-primary)]">{group.label}</div>
                          <div className="flex flex-wrap gap-2">
                            {group.skills.map((skill) => (
                              <SkillChip key={skill} label={skill} active={form.skills.includes(skill)} onClick={() => toggleSkill(skill)} />
                            ))}
                          </div>
                        </div>
                      ))}
                      {resumeReviewActive && (
                        <FieldReviewBadge review={reviewStatusForField("skills", form.skills, resumeParseResult)} />
                      )}
                      <div className="flex gap-2">
                        <input
                          value={customSkill}
                          onChange={(event) => setCustomSkill(event.target.value)}
                          onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), addCustomSkill())}
                          placeholder="Add custom skill"
                          aria-label="Add custom skill"
                          name="customSkill"
                          className="min-w-0 flex-1 rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3.5 py-2.5 text-[15px] outline-none transition-[border-color,box-shadow] focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
                        />
                        <button type="button" onClick={addCustomSkill} className="inline-flex h-11 items-center gap-1.5 rounded-full bg-[var(--color-accent)] px-4 text-[15px] font-medium text-white transition-[transform,background-color] active:scale-[0.97]">
                          <Plus className="h-4 w-4" />
                          Add
                        </button>
                      </div>
                    </div>
                  </StepCard>
                )}

                {currentStep.id === "projects" && (
                  <StepCard
                    icon={FolderOpen}
                    title="Projects and evidence"
                    description="Give the assessment useful context without making the profile feel like a chat transcript."
                    action={
                      <button type="button" onClick={() => void runAiAssist("project")} className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--color-bg-primary)] px-3.5 text-[14px] font-medium text-[var(--color-accent-ink)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] transition-colors hover:bg-[var(--color-bg-subtle)] disabled:opacity-60">
                        {aiState === "loading" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Wand2 className="h-4 w-4" aria-hidden />}
                        Improve with AI
                      </button>
                    }
                  >
                    <div className="grid gap-4">
                      <TextArea label="Strongest technical project" value={form.projectSummary} onChange={(value) => updateForm({ projectSummary: value })} placeholder="What did you build, who used it, and why was it technically meaningful?" rows={3} />
                      <TextArea label="What you personally built" value={form.projectContribution} onChange={(value) => updateForm({ projectContribution: value })} placeholder="Mention specific components, APIs, database work, integrations, or debugging you handled." rows={3} />
                      <div className="grid gap-4 md:grid-cols-2">
                        <Field label="Project stack" value={form.projectStack} onChange={(value) => updateForm({ projectStack: value })} placeholder="React, FastAPI, PostgreSQL" review={reviewStatusForField("tech_stack", form.projectStack || form.skills, resumeParseResult)} />
                        <Field label="Portfolio link" value={form.portfolioUrl} onChange={(value) => updateForm({ portfolioUrl: value })} type="url" placeholder="https://…" review={reviewStatusForField("portfolio_url", form.portfolioUrl, resumeParseResult)} />
                      </div>
                      <TextArea label="Hardest technical challenge" value={form.hardestChallenge} onChange={(value) => updateForm({ hardestChallenge: value })} placeholder="What broke, what tradeoff did you make, or what design decision mattered?" rows={2} />
                      <div className="grid gap-4 md:grid-cols-2">
                        <Field label="LinkedIn" value={form.linkedinUrl} onChange={(value) => updateForm({ linkedinUrl: value })} type="url" placeholder="https://linkedin.com/in/…" review={reviewStatusForField("linkedin_url", form.linkedinUrl, resumeParseResult)} />
                        <Field label="Resume URL" value={form.resumeUrl} onChange={(value) => updateForm({ resumeUrl: value })} type="url" placeholder="https://…" />
                      </div>
                    </div>
                  </StepCard>
                )}

                {currentStep.id === "blueprint" && (
                  <StepCard
                    icon={Brain}
                    title="AI assessment blueprint"
                    description="This is how your profile will guide the RAG-backed assessment."
                    action={
                      <button type="button" onClick={() => void runAiAssist("blueprint")} className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--color-bg-primary)] px-3.5 text-[14px] font-medium text-[var(--color-accent-ink)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] transition-colors hover:bg-[var(--color-bg-subtle)] disabled:opacity-60">
                        {aiState === "loading" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Wand2 className="h-4 w-4" aria-hidden />}
                        Generate Blueprint
                      </button>
                    }
                  >
                    <div className="grid gap-4 md:grid-cols-2">
                      {focusItems.map((item) => (
                        <div key={item} className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
                          <div className="flex items-start gap-3">
                            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-accent-ink)]" />
                            <div>
                              <div className="font-bold text-[var(--color-text-primary)]">{item}</div>
                              <p className="mt-1 text-sm leading-6 text-[var(--color-text-secondary)]">
                                Retrieved questions and rubrics should prioritize evidence from your selected role, stack, and project.
                              </p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </StepCard>
                )}
              </motion.div>
              )}
            </div>

            {showBuilder && (
            <div className="shrink-0 border-t border-[var(--color-border)] bg-[var(--color-card)] p-4 md:p-5">
              {(profileError || profileNotice) && (
                <div
                  role={profileError ? "alert" : undefined}
                  className={cn(
                    "mb-3 rounded-[12px] border px-4 py-3 text-[13px] font-semibold",
                    profileError
                      ? "border-red-500/30 bg-red-500/10 text-red-500"
                      : "border-emerald-500/30 bg-emerald-500/10 text-[var(--color-verified)]"
                  )}
                >
                  {profileError ?? profileNotice}
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={goBack}
                  disabled={stepIndex === 0 || isSavingProfile}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--color-bg-secondary)] px-5 text-[15px] font-medium transition-[transform,background-color] duration-150 hover:bg-[var(--color-bg-subtle)] active:scale-[0.97] text-[var(--color-text-secondary)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </button>
                {currentStep.id === "blueprint" ? (
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveProfile("/dashboard/student")}
                      disabled={isSavingProfile}
                      className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--color-bg-secondary)] px-5 text-[15px] font-medium transition-[transform,background-color] duration-150 hover:bg-[var(--color-bg-subtle)] active:scale-[0.97] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-secondary)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isSavingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                      Save Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveProfile("/dashboard/student/interview/prep")}
                      disabled={isSavingProfile}
                      className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--color-accent)] px-5 text-[15px] font-medium text-white transition-[transform,background-color] duration-150 active:scale-[0.97] hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isSavingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                      Save & Start Assessment
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={goNext}
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--color-accent)] px-5 text-[15px] font-medium text-white transition-[transform,background-color] duration-150 active:scale-[0.97] hover:bg-[var(--color-accent-hover)]"
                  >
                    Next
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            )}
          </section>

          {showBuilder && (
          <aside className="hidden min-h-0 flex-col overflow-hidden rounded-card bg-[var(--color-bg-secondary)] lg:flex">
            <div className="p-5 pb-3">
              <div className="flex items-center gap-2">
                <h2 className="text-[17px] font-semibold">Live Talent Preview</h2>
              </div>
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-[var(--color-bg-subtle)]">
                <div className="h-full origin-left rounded-full bg-[var(--color-accent)] transition-transform duration-500 ease-out" style={{ transform: `scaleX(${completion / 100})` }} />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              <PreviewBlock label="Target Role" value={form.targetRole || "Not selected"} />
              <PreviewBlock label="Experience" value={form.experienceLevel || "Not set"} />
              <div className="mb-5">
                <div className="mb-2 text-[13px] text-[var(--color-text-secondary)]">Tech Stack</div>
                <div className="flex flex-wrap gap-2">
                  {form.skills.length ? form.skills.slice(0, 10).map((skill) => (
                    <span key={skill} className="inline-flex items-center gap-1 rounded-full bg-[var(--color-bg-primary)] px-3 py-1 text-[13px] text-[var(--color-text-primary)]">
                      {skill}
                      <button type="button" onClick={() => toggleSkill(skill)} aria-label={`Remove ${skill}`}>
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )) : <span className="text-sm text-[var(--color-text-muted)]">No skills selected</span>}
                </div>
              </div>
              <div className="mb-5">
                <div className="mb-2 text-[13px] text-[var(--color-text-secondary)]">Assessment Focus</div>
                <ul className="space-y-2">
                  {focusItems.slice(0, 5).map((item) => (
                    <li key={item} className="flex gap-2 text-sm text-[var(--color-text-secondary)]">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-verified)]" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mb-5 rounded-[14px] bg-[var(--color-bg-primary)] p-4">
                <div className="mb-2 text-[13px] text-[var(--color-text-secondary)]">Missing Fields</div>
                {missing.length ? (
                  <div className="flex flex-wrap gap-2">
                    {missing.slice(0, 6).map((field) => (
                      <span key={field} className="rounded-full bg-[var(--color-warning-light)] px-2.5 py-1 text-[11px] font-bold text-[var(--color-warning)]">
                        {field}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm font-semibold text-[var(--color-verified)]">Profile is ready to save.</p>
                )}
              </div>
              <AICopilotCard
                aiState={aiState}
                aiMessage={aiMessage}
                aiResponse={aiResponse}
                suggestions={suggestions}
                onApply={applyAISuggestions}
                onAddSkill={toggleSkill}
              />
              <RagDebugPanel
                title="Onboarding AI"
                summary="Provider and retrieved onboarding context returned by the backend."
                className="mt-4"
                metadata={{
                  provider_metadata: aiResponse?.provider_metadata,
                  retrieved_context_metadata: aiResponse?.retrieved_context_metadata,
                  fallback_notice: aiState === "fallback" ? aiMessage : null,
                }}
              />
            </div>
          </aside>
          )}
        </div>
      </main>
    </div>
  );
}

function StepCard({
  icon: Icon,
  title,
  description,
  action,
  children,
}: {
  icon: typeof GraduationCap;
  title: string;
  description: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-card bg-[var(--color-bg-secondary)] p-5 md:p-7">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="flex gap-3">
          <Icon className="mt-1 h-5 w-5 shrink-0 text-[var(--color-text-secondary)]" strokeWidth={1.75} aria-hidden />
          <div>
            <h2 className="text-title text-[var(--color-text-primary)]">{title}</h2>
            <p className="mt-1 max-w-2xl text-[15px] leading-6 text-[var(--color-text-secondary)]">{description}</p>
          </div>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

function ChoiceScreen({ onManual, onResume }: { onManual: () => void; onResume: () => void }) {
  return (
    <motion.div variants={fadeUp} initial="hidden" animate="visible" className="mx-auto flex h-full max-w-3xl items-center">
      <div className="w-full">
        <div className="mb-6">
          <h2 className="text-title text-[var(--color-text-primary)]">How do you want to start?</h2>
          <p className="mt-2 text-[15px] leading-6 text-[var(--color-text-secondary)]">
            Upload your resume to pre-fill the form, or enter your details manually.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <button
            type="button"
            onClick={onResume}
            className="rounded-tile bg-[var(--color-bg-secondary)] p-7 text-left transition-[transform,background-color] duration-150 hover:bg-[var(--color-bg-subtle)] active:scale-[0.98]"
          >
            <Upload className="mb-6 h-7 w-7 text-[var(--color-accent-ink)]" strokeWidth={1.5} />
            <div className="text-[21px] font-semibold tracking-[-0.01em] text-[var(--color-text-primary)]">Upload Resume</div>
            <p className="mt-2 text-[15px] leading-6 text-[var(--color-text-secondary)]">
              Extract profile fields from a PDF or DOCX, then review and edit before saving.
            </p>
          </button>
          <button
            type="button"
            onClick={onManual}
            className="rounded-tile bg-[var(--color-bg-secondary)] p-7 text-left transition-[transform,background-color] duration-150 hover:bg-[var(--color-bg-subtle)] active:scale-[0.98]"
          >
            <FileText className="mb-6 h-7 w-7 text-[var(--color-accent-ink)]" strokeWidth={1.5} />
            <div className="text-[21px] font-semibold tracking-[-0.01em] text-[var(--color-text-primary)]">Enter Details Manually</div>
            <p className="mt-2 text-[15px] leading-6 text-[var(--color-text-secondary)]">
              Continue with the existing onboarding form and fill each section yourself.
            </p>
          </button>
        </div>
      </div>
    </motion.div>
  );
}

function ResumeUploadScreen({
  file,
  state,
  error,
  onFileChange,
  onParse,
  onManual,
}: {
  file: File | null;
  state: "idle" | "loading" | "parsed" | "error";
  error: string | null;
  onFileChange: (file: File | null) => void;
  onParse: () => void;
  onManual: () => void;
}) {
  return (
    <motion.div variants={fadeUp} initial="hidden" animate="visible" className="mx-auto flex h-full max-w-3xl items-center">
      <div className="w-full rounded-tile bg-[var(--color-bg-secondary)] p-6 md:p-8">
        <div className="mb-6 flex items-start gap-3">
          <div>
            <h2 className="text-title text-[var(--color-text-primary)]">Upload Resume</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--color-text-secondary)]">PDF or DOCX, max 5MB</p>
          </div>
        </div>
        <label className="block rounded-card border border-dashed border-[var(--color-border)] bg-[var(--color-bg-primary)] p-5">
          <span className="mb-2 block text-[13px] font-medium text-[var(--color-text-primary)]">
            Resume file
          </span>
          <input
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            disabled={state === "loading"}
            onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
            className="block w-full text-sm text-[var(--color-text-secondary)] file:mr-4 file:rounded-full file:border-0 file:bg-[var(--color-accent)] file:px-4 file:py-2 file:text-sm file:font-medium file:text-[var(--color-text-inverse)]"
          />
          {file && <span className="mt-3 block text-sm font-semibold text-[var(--color-text-primary)]">{file.name}</span>}
        </label>
        {state === "loading" && (
          <div className="mt-4 flex items-center gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-4 py-3 text-sm font-semibold text-[var(--color-text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--color-accent-ink)]" />
            Reading resume and extracting profile...
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-control bg-rose-500/10 px-4 py-3 text-[14px] text-rose-700 dark:text-rose-300" role="alert">
            {error}
          </div>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onManual}
            disabled={state === "loading"}
            className="h-11 rounded-full bg-[var(--color-bg-secondary)] px-5 text-[15px] font-medium text-[var(--color-text-primary)] transition-[transform,background-color] duration-150 hover:bg-[var(--color-bg-subtle)] active:scale-[0.97] disabled:opacity-60"
          >
            Enter Details Manually
          </button>
          <button
            type="button"
            onClick={onParse}
            disabled={!file || state === "loading"}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--color-accent)] px-5 text-[15px] font-medium text-white transition-[transform,background-color] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {state === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Upload & Parse
          </button>
        </div>
      </div>
    </motion.div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  review,
  autoComplete,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: string;
  review?: FieldReviewStatus;
  autoComplete?: string;
  inputMode?: "text" | "decimal" | "numeric" | "url";
}) {
  return (
    <label className="block">
      <span className="mb-2 flex items-center gap-2 text-[13px] font-medium text-[var(--color-text-primary)]">
        {label}
        <FieldReviewBadge review={review} />
      </span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        inputMode={inputMode}
        spellCheck={type === "url" ? false : undefined}
        className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3.5 py-2.5 text-[15px] text-[var(--color-text-primary)] outline-none transition focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
      />
    </label>
  );
}

function TextArea({
  label,
  value,
  onChange,
  placeholder,
  rows,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  rows: number;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-[13px] font-medium text-[var(--color-text-primary)]">{label}</span>
      <textarea
        value={value}
        rows={rows}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full resize-none rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3.5 py-2.5 text-[15px] leading-6 text-[var(--color-text-primary)] outline-none transition focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  values,
  onChange,
  review,
}: {
  label: string;
  value: string;
  values: string[];
  onChange: (value: string) => void;
  review?: FieldReviewStatus;
}) {
  return (
    <label className="block">
      <span className="mb-2 flex items-center gap-2 text-[13px] font-medium text-[var(--color-text-primary)]">
        {label}
        <FieldReviewBadge review={review} />
      </span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3.5 py-2.5 text-[15px] text-[var(--color-text-primary)] outline-none transition focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
      >
        {values.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
    </label>
  );
}

function FieldReviewBadge({ review }: { review?: FieldReviewStatus }) {
  if (!review) return null;
  const toneClass =
    review.tone === "ok"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600"
      : review.tone === "missing"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-600"
        : "border-orange-500/30 bg-orange-500/10 text-orange-600";
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold normal-case tracking-normal", toneClass)}>
      {review.tone === "ok" ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
      {review.label}
    </span>
  );
}

function ExtractedInformation({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <div className="mt-4 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-bg-primary)] p-3">
      <div className="mb-2 text-[13px] text-[var(--color-text-secondary)]">
        Extracted Information
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => {
          const present = Boolean(row.value.trim());
          return (
            <div key={row.label} className="flex items-start gap-2 rounded-[10px] bg-[var(--color-bg-secondary)] px-3 py-2 text-sm">
              {present ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-verified)]" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              )}
              <div className="min-w-0">
                <div className="text-[13px] text-[var(--color-text-secondary)]">{row.label}</div>
                <div className={cn("truncate font-semibold", present ? "text-[var(--color-text-primary)]" : "text-amber-600")}>
                  {present ? row.value : `${row.label} missing`}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SkillChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "h-9 rounded-full px-3.5 text-[14px] font-medium transition-colors duration-150",
        active
          ? "bg-[var(--color-text-primary)] text-[var(--color-bg-primary)]"
          : "bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)] hover:bg-[var(--color-bg-subtle)]"
      )}
    >
      {label}
    </button>
  );
}

function PreviewBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="mb-5">
      <div className="text-[13px] text-[var(--color-text-secondary)]">{label}</div>
      <div className="mt-1 text-base font-bold text-[var(--color-text-primary)]">{value}</div>
    </div>
  );
}

function AICopilotCard({
  aiState,
  aiMessage,
  aiResponse,
  suggestions,
  onApply,
  onAddSkill,
}: {
  aiState: "idle" | "loading" | "fallback" | "error";
  aiMessage: string | null;
  aiResponse: OnboardingChatResponse | null;
  suggestions: string[];
  onApply: () => void;
  onAddSkill: (skill: string) => void;
}) {
  return (
    <div className="rounded-[14px] bg-[var(--color-bg-primary)] p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="text-[15px] font-semibold text-[var(--color-text-primary)]">Suggestions</div>
        </div>
        {aiResponse && (
          <span className="rounded-full bg-[var(--color-bg-primary)] px-2.5 py-1 text-[10px] font-bold text-[var(--color-text-muted)]">
            {providerLabel(aiResponse.provider_metadata)}
            {aiResponse.provider_metadata.fallback_used ? " fallback" : ""}
          </span>
        )}
      </div>
      <p className="mt-3 text-sm leading-6 text-[var(--color-text-secondary)]">
        {aiState === "loading"
          ? "AI analyzing your role, stack, and evidence..."
          : aiMessage || "Select your role and skills, then use AI to refine suggestions or generate your assessment blueprint."}
      </p>
      {suggestions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {suggestions.map((skill) => (
            <button
              key={skill}
              type="button"
              onClick={() => onAddSkill(skill)}
              className="rounded-full bg-[var(--color-bg-secondary)] px-2.5 py-1 text-[13px] font-medium text-[var(--color-accent-ink)]"
            >
              + {skill}
            </button>
          ))}
        </div>
      )}
      {aiResponse && (
        <button
          type="button"
          onClick={onApply}
          className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--color-accent)] px-3.5 text-[13px] font-medium text-white active:scale-[0.97] transition-transform"
        >
          <Check className="h-3.5 w-3.5" />
          Apply AI suggestions
        </button>
      )}
      {aiState === "error" && <p className="mt-2 text-xs font-semibold text-red-500">{aiMessage}</p>}
    </div>
  );
}
