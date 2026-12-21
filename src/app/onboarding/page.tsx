"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { ApiError } from "@/lib/api/errors";
import { useRouter } from "next/navigation";
import { RagDebugPanel } from "@/components/debug/rag-debug-panel";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Field as KitField, fieldControlClass } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { BrandLogo } from "@/components/brand-logo";
import { cn } from "@/lib/utils";
import { friendlyError } from "@/lib/ui/friendly-error";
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

const STEPS: Array<{ id: BuilderStep; label: string }> = [
  { id: "identity", label: "Identity" },
  { id: "role", label: "Target Role" },
  { id: "skills", label: "Skills" },
  { id: "projects", label: "Projects" },
  { id: "blueprint", label: "Blueprint" },
];

/** Service messages stay as they are; a network failure gets the plain "couldn't reach" line. */
function uiError(error: unknown, serviceMessage: (error: unknown) => string): string {
  if (!(error instanceof ApiError) && error instanceof Error && /failed to fetch|networkerror|load failed/i.test(error.message)) {
    return friendlyError(error);
  }
  return serviceMessage(error);
}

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
          setProfileError(uiError(error, profileErrorMessage));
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
      setResumeError(uiError(error, resumeParseErrorMessage));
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
        setAiMessage("Sample suggestions based on your selected role and stack.");
        return;
      }
      setAiState("error");
      setAiMessage(uiError(error, onboardingAIErrorMessage));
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
            await completeLocalProfile("Profile saved on this device. Opening your next step.", destination);
            return;
          } else {
            setProfileError(uiError(error, profileErrorMessage));
            return;
          }
        }
      }

      await updateCandidateProfile(profileUpdateFromForm(form, aiDraft, profile));
      completeProfile();
      setProfileNotice("Profile saved. Opening your next step.");
      await new Promise((resolve) => setTimeout(resolve, 500));
      router.push(destination);
    } catch (error) {
      if (canUseProfileDemoFallback(error)) {
        await completeLocalProfile("Profile saved on this device. Opening your next step.", destination);
      } else {
        setProfileError(uiError(error, profileErrorMessage));
      }
    } finally {
      setIsSavingProfile(false);
    }
  };

  const showBuilder = onboardingMode === "manual";

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] antialiased">
      <header className="relative z-20 flex h-12 shrink-0 items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-bg-primary)] px-4 md:px-8">
        <div className="flex items-center gap-3">
          <BrandLogo imageClassName="h-6" />
          <span className="hidden text-[13px] text-[var(--color-text-secondary)] sm:inline">Profile setup</span>
        </div>
        <div className="flex items-center gap-3">
          <NextVisitorButton className="h-[30px] w-auto rounded-[6px] px-3 text-[13px]" />
          <ThemeToggle />
        </div>
      </header>
      <IdleGuard />

      <main className="relative z-10 min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8 lg:overflow-hidden">
        <div className="mx-auto grid max-w-[1200px] gap-6 lg:h-full lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-8">
          <section className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
            <div className="shrink-0 pb-5">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] tabular-nums text-[var(--color-text-muted)]">
                    Step {showBuilder ? stepIndex + 2 : 1} of {STEPS.length + 1}
                  </p>
                  <h1 className="mt-1 text-large-title text-[var(--color-text-primary)]">Build your verified talent profile</h1>
                  {boothVisit?.path === "full" && (
                    <p className="mt-1.5 text-[13px] text-[var(--color-text-secondary)]">
                      Your profile stays anonymous until a recruiter sends you a bid.
                    </p>
                  )}
                </div>
                {showBuilder && (
                  <p className="text-[13px] text-[var(--color-text-secondary)]">
                    Profile completion <span className="font-medium tabular-nums text-[var(--color-text-primary)]">{completion}%</span>
                  </p>
                )}
              </div>
              <div className="mb-4 h-0.5 overflow-hidden bg-[var(--color-border-subtle)]" aria-hidden>
                <div
                  className="h-full origin-left bg-[var(--color-accent)] transition-transform duration-150 ease-[var(--ease-out)] motion-reduce:transition-none"
                  style={{ transform: `scaleX(${(showBuilder ? stepIndex + 2 : 1) / (STEPS.length + 1)})` }}
                />
              </div>
              {showBuilder && (
                <div className="flex gap-1 overflow-x-auto pb-1">
                  {STEPS.map((step, index) => {
                    const active = index === stepIndex;
                    const complete = index < stepIndex;
                    return (
                      <button
                        key={step.id}
                        type="button"
                        onClick={() => setStepIndex(index)}
                        aria-current={active ? "step" : undefined}
                        className={cn(
                          "flex h-[30px] shrink-0 items-center gap-1.5 rounded-[6px] px-3 text-[13px] font-medium transition-[background-color,color] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none",
                          active
                            ? "bg-[var(--color-bg-subtle)] text-[var(--color-text-primary)]"
                            : "text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
                        )}
                      >
                        {complete ? <Check className="h-3.5 w-3.5 text-[var(--color-text-muted)]" strokeWidth={2} aria-hidden /> : null}
                        {step.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pb-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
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
              <div key={currentStep.id}>
                {resumeReviewActive && (
                  <Panel className="mb-4">
                    <div className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-verified)]" strokeWidth={2} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-medium text-[var(--color-text-primary)]">
                          Resume imported successfully. Please review and complete any missing information before continuing.
                        </p>
                        <ExtractedInformation
                          rows={extractedInfoRows(form, resumeParseResult?.extracted_profile ?? null)}
                        />
                        {resumeWarnings.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {resumeWarnings.map((warning) => (
                              <Chip key={warning} className="h-auto min-h-5 max-w-full whitespace-normal py-0.5">
                                {warning}
                              </Chip>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </Panel>
                )}
                {currentStep.id === "identity" && (
                  <StepCard
                    title="Basic identity"
                    description="These are normal profile fields. No AI needed."
                  >
                    <div className="grid gap-4 md:grid-cols-2">
                      <Field label="Full name" autoComplete="name" value={form.fullName} onChange={(value) => updateForm({ fullName: value })} placeholder="e.g. Anas Malik" review={reviewStatusForField("full_name", form.fullName, resumeParseResult)} />
                      <Field label="University" value={form.university} onChange={(value) => updateForm({ university: value })} placeholder="e.g. FAST NUCES" review={reviewStatusForField("university", form.university, resumeParseResult)} />
                      <Field label="Degree" value={form.degree} onChange={(value) => updateForm({ degree: value })} placeholder="e.g. BS Computer Science" review={reviewStatusForField("degree", form.degree, resumeParseResult)} />
                      <Field label="Graduation year" value={form.graduationYear} onChange={(value) => updateForm({ graduationYear: value })} placeholder="2026" type="number" review={reviewStatusForField("graduation_year", form.graduationYear, resumeParseResult)} />
                      <Field label="GPA (required)" inputMode="decimal" value={form.gpa} onChange={(value) => updateForm({ gpa: value })} placeholder="3.5" type="number" review={reviewStatusForField("gpa", form.gpa, resumeParseResult)} />
                      <KitField label="GPA scale (required)" id="ob-gpa-scale">
                        <select
                          value={form.gpaScale}
                          onChange={(event) => updateForm({ gpaScale: event.target.value })}
                        >
                          {GPA_SCALES.map((scale) => (
                            <option key={scale} value={scale}>
                              Out of {scale}
                            </option>
                          ))}
                        </select>
                      </KitField>
                    </div>
                  </StepCard>
                )}

                {currentStep.id === "role" && (
                  <StepCard
                    title="Target role"
                    description="Choose the role family your assessment should calibrate around."
                  >
                    <div className="grid gap-3 md:grid-cols-2">
                      {ROLE_CARDS.map((item) => {
                        const selected = form.targetRole === item.role;
                        return (
                          <button
                            key={item.role}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => updateForm({ targetRole: item.role })}
                            className={cn(
                              "rounded-[8px] border p-3.5 text-left transition-[background-color,border-color] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none",
                              selected
                                ? "border-[var(--color-accent)] bg-[var(--color-bg-subtle)]"
                                : "border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-bg-subtle)]"
                            )}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="text-[14px] font-medium text-[var(--color-text-primary)]">{item.role}</div>
                              {selected && <Check className="h-4 w-4 shrink-0 text-[var(--color-accent-ink)]" strokeWidth={2} aria-hidden />}
                            </div>
                            <p className="mt-1 text-[13px] leading-5 text-[var(--color-text-secondary)]">{item.focus}</p>
                          </button>
                        );
                      })}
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
                    title="Skills and tech stack"
                    description="Select what you have used hands-on. AI can suggest missing role-fit signals."
                    action={
                      <Button variant="secondary" size="sm" loading={aiState === "loading"} onClick={() => void runAiAssist("skills")}>
                        Improve with AI
                      </Button>
                    }
                  >
                    <div className="space-y-5">
                      {SKILL_GROUPS.map((group) => (
                        <div key={group.label}>
                          <div className="mb-2 text-[13px] font-medium text-[var(--color-text-primary)]">{group.label}</div>
                          <div className="flex flex-wrap gap-1.5">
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
                          className={cn(fieldControlClass, "h-[30px] min-w-0 flex-1 text-[13px]")}
                        />
                        <Button variant="primary" onClick={addCustomSkill}>
                          Add
                        </Button>
                      </div>
                    </div>
                  </StepCard>
                )}

                {currentStep.id === "projects" && (
                  <StepCard
                    title="Projects and evidence"
                    description="Give the assessment useful context without making the profile feel like a chat transcript."
                    action={
                      <Button variant="secondary" size="sm" loading={aiState === "loading"} onClick={() => void runAiAssist("project")}>
                        Improve with AI
                      </Button>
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
                    title="AI assessment blueprint"
                    description="This is how your profile will guide the RAG-backed assessment."
                    action={
                      <Button variant="secondary" size="sm" loading={aiState === "loading"} onClick={() => void runAiAssist("blueprint")}>
                        Generate Blueprint
                      </Button>
                    }
                  >
                    <ul className="grid gap-x-6 md:grid-cols-2">
                      {focusItems.map((item) => (
                        <li key={item} className="flex items-start gap-2.5 border-b border-[var(--color-border-subtle)] py-3">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-text-muted)]" strokeWidth={2} aria-hidden />
                          <div className="min-w-0">
                            <div className="text-[14px] font-medium text-[var(--color-text-primary)]">{item}</div>
                            <p className="mt-0.5 text-[13px] leading-5 text-[var(--color-text-secondary)]">
                              Retrieved questions and rubrics should prioritize evidence from your selected role, stack, and project.
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </StepCard>
                )}
              </div>
              )}
            </div>

            {showBuilder && (
            <div className="shrink-0 border-t border-[var(--color-border)] bg-[var(--color-bg-primary)] pt-4">
              {(profileError || profileNotice) && (
                <div
                  role={profileError ? "alert" : undefined}
                  className="mb-3 flex items-start gap-2 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[13px] text-[var(--color-text-primary)]"
                >
                  {profileError ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-error)]" strokeWidth={1.75} aria-hidden />
                  ) : (
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-verified)]" strokeWidth={2} aria-hidden />
                  )}
                  <span className="min-w-0">{profileError ?? profileNotice}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <Button variant="secondary" onClick={goBack} disabled={stepIndex === 0 || isSavingProfile}>
                  <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
                  Back
                </Button>
                {currentStep.id === "blueprint" ? (
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="secondary" onClick={() => void handleSaveProfile("/dashboard/student")} loading={isSavingProfile}>
                      Save Profile
                    </Button>
                    <Button variant="primary" onClick={() => void handleSaveProfile("/dashboard/student/interview/prep")} loading={isSavingProfile}>
                      Save & Start Assessment
                    </Button>
                  </div>
                ) : (
                  <Button variant="primary" onClick={goNext}>
                    Next
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
                  </Button>
                )}
              </div>
            </div>
            )}
          </section>

          {showBuilder && (
          <aside className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-y-auto">
            <Panel title="Live Talent Preview" meta={`${completion}%`}>
              <div className="mb-4 h-0.5 overflow-hidden bg-[var(--color-border-subtle)]" aria-hidden>
                <div className="h-full origin-left bg-[var(--color-accent)] transition-transform duration-150 ease-[var(--ease-out)] motion-reduce:transition-none" style={{ transform: `scaleX(${completion / 100})` }} />
              </div>
              <PreviewBlock label="Target Role" value={form.targetRole || "Not selected"} />
              <PreviewBlock label="Experience" value={form.experienceLevel || "Not set"} />
              <div className="mb-4">
                <div className="mb-1.5 text-[12.5px] text-[var(--color-text-muted)]">Tech Stack</div>
                <div className="flex flex-wrap gap-1.5">
                  {form.skills.length ? form.skills.slice(0, 10).map((skill) => (
                    <Chip key={skill}>
                      {skill}
                      <button type="button" onClick={() => toggleSkill(skill)} aria-label={`Remove ${skill}`} className="-mr-0.5 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]">
                        <X className="h-3 w-3" aria-hidden />
                      </button>
                    </Chip>
                  )) : <span className="text-[13px] text-[var(--color-text-muted)]">No skills selected</span>}
                </div>
              </div>
              <div className="mb-4">
                <div className="mb-1.5 text-[12.5px] text-[var(--color-text-muted)]">Assessment Focus</div>
                <ul className="space-y-1.5">
                  {focusItems.slice(0, 5).map((item) => (
                    <li key={item} className="flex gap-2 text-[13px] text-[var(--color-text-secondary)]">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" strokeWidth={2} aria-hidden />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mb-4">
                <div className="mb-1.5 text-[12.5px] text-[var(--color-text-muted)]">Missing Fields</div>
                {missing.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {missing.slice(0, 6).map((field) => (
                      <Chip key={field} dot>
                        {field}
                      </Chip>
                    ))}
                  </div>
                ) : (
                  <p className="text-[13px] text-[var(--color-text-primary)]">Profile is ready to save.</p>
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
            </Panel>
          </aside>
          )}
        </div>
      </main>
    </div>
  );
}

function StepCard({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Panel>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-title text-[var(--color-text-primary)]">{title}</h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-5 text-[var(--color-text-secondary)]">{description}</p>
        </div>
        {action}
      </div>
      {children}
    </Panel>
  );
}

function ChoiceScreen({ onManual, onResume }: { onManual: () => void; onResume: () => void }) {
  const options = [
    {
      title: "Upload Resume",
      body: "Extract profile fields from a PDF or DOCX, then review and edit before saving.",
      onSelect: onResume,
    },
    {
      title: "Enter Details Manually",
      body: "Continue with the existing onboarding form and fill each section yourself.",
      onSelect: onManual,
    },
  ];
  return (
    <div className="max-w-2xl">
      <div className="mb-5">
        <h2 className="text-title text-[var(--color-text-primary)]">How do you want to start?</h2>
        <p className="mt-1 text-[13px] leading-5 text-[var(--color-text-secondary)]">
          Upload your resume to pre-fill the form, or enter your details manually.
        </p>
      </div>
      <div role="group" aria-label="How do you want to start?" className="flex flex-col gap-2">
        {options.map((option) => (
          <button
            key={option.title}
            type="button"
            onClick={option.onSelect}
            className="group flex items-start gap-3 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-left transition-[background-color,border-color] duration-150 ease-[var(--ease-out)] hover:bg-[var(--color-bg-subtle)] motion-reduce:transition-none"
          >
            <span
              aria-hidden
              className="mt-0.5 h-4 w-4 shrink-0 rounded-full border border-[var(--color-border-strong,var(--color-border))] bg-[var(--color-surface)] group-hover:border-[var(--color-accent)]"
            />
            <span className="min-w-0">
              <span className="block text-[14px] font-medium text-[var(--color-text-primary)]">{option.title}</span>
              <span className="mt-0.5 block text-[13px] leading-5 text-[var(--color-text-secondary)]">{option.body}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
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
    <div className="max-w-2xl">
      <Panel>
        <div className="mb-4">
          <h2 className="text-title text-[var(--color-text-primary)]">Upload Resume</h2>
          <p className="mt-1 text-[13px] leading-5 text-[var(--color-text-secondary)]">PDF or DOCX, max 5MB</p>
        </div>
        <label className="block rounded-[8px] border border-dashed border-[var(--color-border)] bg-[var(--color-bg-primary)] p-4">
          <span className="mb-2 block text-[13px] font-medium text-[var(--color-text-primary)]">
            Resume file
          </span>
          <input
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            disabled={state === "loading"}
            onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
            className="block w-full min-w-0 text-[13px] text-[var(--color-text-secondary)] file:mr-3 file:h-[30px] file:rounded-[6px] file:border file:border-[var(--color-border)] file:bg-[var(--color-surface)] file:px-3 file:text-[13px] file:font-medium file:text-[var(--color-text-primary)]"
          />
          {file && <span className="mt-3 block break-all text-[13px] font-medium text-[var(--color-text-primary)]">{file.name}</span>}
        </label>
        {state === "loading" && (
          <p role="status" className="mt-4 text-[13px] text-[var(--color-text-secondary)]">
            Reading resume and extracting profile.
          </p>
        )}
        {error && (
          <div role="alert" className="mt-4 flex items-start gap-2 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[13px] text-[var(--color-text-primary)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-error)]" strokeWidth={1.75} aria-hidden />
            <span className="min-w-0">{error}</span>
          </div>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onManual} disabled={state === "loading"}>
            Enter Details Manually
          </Button>
          <Button variant="primary" onClick={onParse} disabled={!file} loading={state === "loading"}>
            Upload & Parse
          </Button>
        </div>
      </Panel>
    </div>
  );
}

function fieldId(label: string): string {
  return `ob-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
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
    <KitField
      id={fieldId(label)}
      label={
        <>
          {label}
          <FieldReviewBadge review={review} />
        </>
      }
    >
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        inputMode={inputMode}
        spellCheck={type === "url" ? false : undefined}
      />
    </KitField>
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
    <KitField id={fieldId(label)} label={label}>
      <textarea
        value={value}
        rows={rows}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="resize-none"
      />
    </KitField>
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
    <KitField
      id={fieldId(label)}
      label={
        <>
          {label}
          <FieldReviewBadge review={review} />
        </>
      }
    >
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {values.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
    </KitField>
  );
}

/** Review state reads as a quiet note; colour sits on the glyph only. */
function FieldReviewBadge({ review }: { review?: FieldReviewStatus }) {
  if (!review) return null;
  return (
    <span className="ml-2 inline-flex items-center gap-1 text-[12px] font-normal text-[var(--color-text-secondary)]">
      {review.tone === "ok" ? (
        <Check className="h-3 w-3 text-[var(--color-verified)]" strokeWidth={2} aria-hidden />
      ) : (
        <AlertTriangle className="h-3 w-3 text-[var(--color-warning)]" strokeWidth={1.75} aria-hidden />
      )}
      {review.label}
    </span>
  );
}

function ExtractedInformation({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <div className="mt-3">
      <div className="mb-1.5 text-[12.5px] text-[var(--color-text-muted)]">Extracted Information</div>
      <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => {
          const present = Boolean(row.value.trim());
          return (
            <div key={row.label} className="flex min-w-0 items-start gap-2 border-b border-[var(--color-border-subtle)] py-2 text-[13px]">
              {present ? (
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-verified)]" strokeWidth={2} aria-hidden />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-warning)]" strokeWidth={1.75} aria-hidden />
              )}
              <div className="min-w-0">
                <div className="text-[12.5px] text-[var(--color-text-muted)]">{row.label}</div>
                <div className={cn("truncate", present ? "text-[var(--color-text-primary)]" : "text-[var(--color-text-secondary)]")}>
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
        "inline-flex h-[26px] items-center rounded-full border px-2.5 text-[13px] transition-[background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100",
        active
          ? "border-[var(--color-accent)] bg-[var(--color-bg-subtle)] font-medium text-[var(--color-text-primary)]"
          : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
      )}
    >
      {label}
    </button>
  );
}

function PreviewBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="mb-4">
      <div className="text-[12.5px] text-[var(--color-text-muted)]">{label}</div>
      <div className="mt-0.5 text-[14px] font-medium text-[var(--color-text-primary)]">{value}</div>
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
    <div className="border-t border-[var(--color-border-subtle)] pt-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-semibold text-[var(--color-text-primary)]">Suggestions</h3>
        {aiResponse && (
          <Chip>{aiResponse.provider_metadata.fallback_used ? "Sample" : providerLabel(aiResponse.provider_metadata)}</Chip>
        )}
      </div>
      <p className="mt-2 text-[13px] leading-5 text-[var(--color-text-secondary)]">
        {aiState === "loading"
          ? "Reading your role, stack, and evidence."
          : aiMessage || "Select your role and skills, then use AI to refine suggestions or generate your assessment blueprint."}
      </p>
      {suggestions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {suggestions.map((skill) => (
            <button
              key={skill}
              type="button"
              onClick={() => onAddSkill(skill)}
              className="inline-flex h-[26px] items-center rounded-full border border-[var(--color-border)] px-2.5 text-[13px] text-[var(--color-accent-ink)] transition-[background-color] duration-150 ease-[var(--ease-out)] hover:bg-[var(--color-bg-subtle)] active:scale-[0.98] motion-reduce:transition-none"
            >
              + {skill}
            </button>
          ))}
        </div>
      )}
      {aiResponse && (
        <Button variant="secondary" size="sm" onClick={onApply} className="mt-3">
          Apply AI suggestions
        </Button>
      )}
    </div>
  );
}
