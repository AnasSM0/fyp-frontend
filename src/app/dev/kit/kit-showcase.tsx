"use client";

import { useRef, useState } from "react";
import { ActivityTimeline } from "@/components/ui/activity-timeline";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Field } from "@/components/ui/field";
import { Kbd } from "@/components/ui/kbd";
import { ListGroup, ListRow } from "@/components/ui/list";
import { MarkTicks } from "@/components/ui/mark-ticks";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { PropertyList } from "@/components/ui/property-list";
import { ScoreBand } from "@/components/ui/score-band";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { StatusGlyph, StatusLabel, type GlyphStatus } from "@/components/ui/status-glyph";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { useShortcut } from "@/components/ui/use-shortcut";

type Status = "pending" | "accepted" | "declined";

const GLYPHS: GlyphStatus[] = ["published", "draft", "pending", "declined", "error"];

export function KitShowcase() {
  const [status, setStatus] = useState<Status>("pending");
  const [email, setEmail] = useState("not-an-email");
  const [selectedRow, setSelectedRow] = useState("HU-0482");
  const searchRef = useRef<HTMLInputElement>(null);
  useShortcut("/", () => searchRef.current?.focus());

  return (
    <div className="min-h-screen bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]">
      <PageHeader
        crumbs={[{ label: "Dev", href: "/" }, { label: "UI kit" }]}
        idLabel="HU-0482"
        sample
        actions={<ThemeToggle />}
      />
      <main className="mx-auto flex max-w-[960px] flex-col gap-4 px-4 py-6 md:px-8">
        <p className="max-w-[60ch] text-[14px] text-[var(--color-text-secondary)]">
          Every screen is built from these pieces. This page exists only in development and has a deliberately long description so wrapping can be checked at phone width.
        </p>

        <Panel title="Buttons">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Start as Student</Button>
            <Button variant="secondary">Start as Recruiter</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Delete request</Button>
            <Button variant="plain" href="/">Learn more</Button>
            <Button size="sm">Small</Button>
            <Button size="lg">Large</Button>
            <Button kbd="Enter">Accept</Button>
            <Button variant="secondary" kbd="D">Decline</Button>
            <Button loading>Saving</Button>
            <Button disabled>Disabled</Button>
            <Kbd>Ctrl K</Kbd>
          </div>
        </Panel>

        <Panel title="Fields">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex items-end gap-2 md:col-span-2">
              <Field label="Search the kit" id="kit-search" className="flex-1">
                <input ref={searchRef} type="search" placeholder="Search" />
              </Field>
              <span className="pb-1.5">
                <Kbd>/</Kbd>
              </span>
            </div>
            <Field label="Email address" id="kit-email" error={email.includes("@") ? undefined : "Enter a valid email"}>
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
            </Field>
            <Field label="Target role" id="kit-role" hint="Used to pick interview questions">
              <select defaultValue="backend">
                <option value="backend">Backend Developer</option>
                <option value="frontend">Frontend Developer</option>
              </select>
            </Field>
            <Field label="Password" id="kit-password" size="lg">
              <input type="password" autoComplete="new-password" />
            </Field>
            <Field label="Message to candidate" id="kit-message" className="md:col-span-2">
              <textarea placeholder="Tell the candidate why their evidence stood out" />
            </Field>
          </div>
        </Panel>

        <Panel title="Segmented control">
          <SegmentedControl<Status>
            ariaLabel="Request status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "pending", label: "Pending (3)" },
              { value: "accepted", label: "Accepted (2)" },
              { value: "declined", label: "Declined (1)" },
            ]}
          />
        </Panel>

        <Panel title="Status glyphs, ticks and score band">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-4">
              {GLYPHS.map((glyph) => (
                <StatusGlyph key={glyph} status={glyph} />
              ))}
              <StatusLabel status="published">Published</StatusLabel>
              <StatusLabel status="pending">Invite sent</StatusLabel>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[13px] tabular-nums">
              <MarkTicks score={79} />
              <span>79/100</span>
              <MarkTicks score={null} />
              <span className="text-[var(--color-text-secondary)]">Not marked yet</span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <ScoreBand score={79} />
              <ScoreBand score={92} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Chip>REST</Chip>
              <Chip dot>Written</Chip>
              <Chip>PostgreSQL</Chip>
            </div>
          </div>
        </Panel>

        <Panel title="List" meta="3 candidates" flush actions={<Button variant="ghost" size="sm">Filter</Button>}>
          <ListGroup status="published" label="Published" count={2}>
            {["HU-0482", "HU-0391"].map((id) => (
              <ListRow
                key={id}
                selected={selectedRow === id}
                onSelect={() => setSelectedRow(id)}
                actions={<Button variant="secondary" size="sm">Invite to Interview</Button>}
              >
                <StatusGlyph status="published" decorative />
                <span className="font-mono text-[12px] text-[var(--color-text-muted)]">{id}</span>
                <span className="min-w-0 flex-1 truncate">Backend Developer</span>
                <MarkTicks score={id === "HU-0482" ? 82 : 71} />
              </ListRow>
            ))}
          </ListGroup>
          <ListGroup status="pending" label="Waiting" count={1}>
            <ListRow href="/">
              <StatusGlyph status="pending" decorative />
              <span className="font-mono text-[12px] text-[var(--color-text-muted)]">HU-0274</span>
              <span className="min-w-0 flex-1 truncate">Data Engineer</span>
            </ListRow>
          </ListGroup>
        </Panel>

        <div className="grid gap-4 md:grid-cols-2">
          <Panel title="Properties">
            <PropertyList
              items={[
                { label: "Role", value: "Backend Developer" },
                { label: "Level", value: "Mid" },
                { label: "Skills", value: "REST, PostgreSQL, Python, FastAPI, Redis, Docker, Kubernetes" },
              ]}
            />
          </Panel>
          <Panel title="Activity">
            <ActivityTimeline
              items={[
                { id: "a", title: "Interview request sent", time: "2h ago", accent: true },
                { id: "b", title: "Profile published", time: "Yesterday" },
                { id: "c", title: "Interview completed", time: "3 days ago" },
              ]}
            />
          </Panel>
        </div>

        <Panel title="States" flush>
          <EmptyState title="No requests yet. Publish your profile so recruiters can find you." action={<Button size="sm">Publish Profile</Button>} />
          <ErrorState message="Couldn't reach HirdUp. Check the backend is running, then retry." onRetry={() => undefined} />
          <SkeletonRows rows={3} />
        </Panel>
      </main>
    </div>
  );
}
