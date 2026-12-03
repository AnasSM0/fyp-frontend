"use client";

import { useState } from "react";
import { AnimatedCounter } from "@/components/ui/animated-counter";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { GlassBar } from "@/components/ui/glass-bar";
import { PageTitle } from "@/components/ui/page-title";
import { Reveal } from "@/components/ui/reveal";
import { Section } from "@/components/ui/section";
import { SegmentedControl } from "@/components/ui/segmented-control";

type Status = "pending" | "accepted" | "declined";

export function KitShowcase() {
  const [status, setStatus] = useState<Status>("pending");
  const [email, setEmail] = useState("not-an-email");

  return (
    <div className="min-h-screen bg-[var(--color-bg-secondary)]">
      <GlassBar className="sticky top-0 z-10 flex h-12 items-center px-5 md:px-10">
        <span className="text-[15px] font-semibold">UI kit</span>
      </GlassBar>
      <main className="mx-auto flex max-w-[960px] flex-col gap-8 px-5 py-10 md:px-10">
        <PageTitle
          title="Shared components"
          description="Every demo screen is built from these pieces. This page exists only in development and has a deliberately long description so wrapping can be checked at phone width."
          actions={<Button variant="secondary" size="sm">Secondary action</Button>}
        />

        <Card>
          <h2 className="text-title">Buttons</h2>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button>Start as Student</Button>
            <Button variant="secondary">Start as Recruiter</Button>
            <Button variant="plain" href="/">Learn more</Button>
            <Button size="sm">Small</Button>
            <Button size="lg">Large</Button>
            <Button loading>Saving</Button>
            <Button disabled>Disabled</Button>
          </div>
        </Card>

        <Card tone="mist">
          <h2 className="text-title">Fields</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Email address" id="kit-email" error={email.includes("@") ? undefined : "Enter a valid email"}>
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
            </Field>
            <Field label="Target role" id="kit-role" hint="Used to pick interview questions">
              <select defaultValue="backend">
                <option value="backend">Backend Developer</option>
                <option value="frontend">Frontend Developer</option>
              </select>
            </Field>
            <Field label="Message to candidate" id="kit-message" className="md:col-span-2">
              <textarea placeholder="Tell the candidate why their evidence stood out" />
            </Field>
          </div>
        </Card>

        <Card>
          <h2 className="text-title">Segmented control</h2>
          <div className="mt-4">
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
          </div>
        </Card>
      </main>

      <Section tone="black">
        <Reveal>
          <p className="text-center text-headline">
            <AnimatedCounter value={82} />
          </p>
          <p className="mt-2 text-center text-intro text-[#A1A1A6]">Section on black with a reveal</p>
        </Reveal>
      </Section>
    </div>
  );
}
