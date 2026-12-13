"use client";

import { useEffect, useState } from "react";
import { Building2, Save, Target } from "lucide-react";
import { Breadcrumbs } from "@/components/dashboard/breadcrumbs";
import { getCompanyProfile, recruiterMarketplaceErrorMessage, updateCompanyProfile } from "@/lib/api/recruiter-marketplace-service";
import type { CompanyProfileData } from "@/lib/api/types";

const EMPTY: CompanyProfileData = {
  company_name: "",
  recruiter_name: "",
  website: "",
  industry: "",
  company_size: "",
  role_title: "",
  preferred_roles: [],
  preferred_skills: [],
  min_verified_score: null,
};

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <label className="space-y-1 text-[12px] font-bold text-[var(--color-text-primary)]">
      {label}
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full rounded-[10px] border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2.5 text-[14px] font-medium outline-none focus:border-[var(--color-accent)]"
      />
    </label>
  );
}

export default function CompanySettingsPage() {
  const [form, setForm] = useState<CompanyProfileData>(EMPTY);
  const [roles, setRoles] = useState("");
  const [skills, setSkills] = useState("");
  const [minScore, setMinScore] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getCompanyProfile()
      .then((profile) => {
        setForm({ ...EMPTY, ...profile });
        setRoles((profile.preferred_roles ?? []).join(", "));
        setSkills((profile.preferred_skills ?? []).join(", "));
        setMinScore(profile.min_verified_score != null ? String(profile.min_verified_score) : "");
      })
      .catch(() => undefined);
  }, []);

  const set = (key: keyof CompanyProfileData) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const list = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      await updateCompanyProfile({
        company_name: form.company_name,
        recruiter_name: form.recruiter_name,
        website: form.website,
        industry: form.industry,
        company_size: form.company_size,
        role_title: form.role_title,
        preferred_roles: list(roles),
        preferred_skills: list(skills),
        min_verified_score: minScore ? Number(minScore) : null,
      });
      setMessage("Saved. Your recommendation feed now uses these preferences.");
    } catch (error) {
      setMessage(recruiterMarketplaceErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-[900px] px-4 py-8 md:px-8">
      <Breadcrumbs backHref="/dashboard/company" items={[{ label: "Company Dashboard", href: "/dashboard/company" }, { label: "Settings" }]} />
      <h1 className="text-[30px] font-bold text-[var(--color-text-primary)]">Company Settings</h1>
      <p className="mt-2 text-[15px] text-[var(--color-text-secondary)]">Shown to candidates on your bids. Hiring preferences shape your recommendation feed.</p>

      <section className="mt-6 rounded-[18px] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        <h2 className="mb-4 flex items-center gap-2 text-[16px] font-bold text-[var(--color-text-primary)]"><Building2 className="h-5 w-5 text-[var(--color-accent)]" /> Company profile</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Company name" value={form.company_name ?? ""} onChange={set("company_name")} />
          <Field label="Your name" value={form.recruiter_name ?? ""} onChange={set("recruiter_name")} />
          <Field label="Website" value={form.website ?? ""} onChange={set("website")} placeholder="https://" />
          <Field label="Industry" value={form.industry ?? ""} onChange={set("industry")} />
          <Field label="Company size" value={form.company_size ?? ""} onChange={set("company_size")} placeholder="11-50" />
          <Field label="Your role" value={form.role_title ?? ""} onChange={set("role_title")} />
        </div>
      </section>

      <section className="mt-6 rounded-[18px] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        <h2 className="mb-4 flex items-center gap-2 text-[16px] font-bold text-[var(--color-text-primary)]"><Target className="h-5 w-5 text-[var(--color-accent)]" /> Hiring preferences</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Roles you hire for (comma separated)" value={roles} onChange={setRoles} placeholder="Backend Developer, ML Engineer" />
          <Field label="Skills you look for (comma separated)" value={skills} onChange={setSkills} placeholder="FastAPI, PostgreSQL, RAG" />
          <Field label="Minimum verified score" value={minScore} onChange={(value) => setMinScore(value.replace(/[^0-9.]/g, ""))} placeholder="70" />
        </div>
      </section>

      <div className="mt-6 flex items-center gap-3">
        <button type="button" disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-[10px] bg-[var(--color-accent)] px-5 py-3 text-[14px] font-bold text-white disabled:opacity-60">
          <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save settings"}
        </button>
        {message && <p className="text-[13px] text-[var(--color-text-secondary)]">{message}</p>}
      </div>
    </main>
  );
}
