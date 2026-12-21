"use client";

import { useEffect, useRef, useState } from "react";
import { getEvaluationReportBySession, getLatestEvaluationReport } from "@/lib/api/evaluation-service";
import type { EvaluationReportDetail } from "@/lib/api/types";

const AUTO_PUBLISH_POLL_MS = 2500;
const AUTO_PUBLISH_WAIT_MS = 60_000;

/**
 * Booth quick path: the backend publishes right after the report is ready, which can lag the
 * report itself (or fail quietly). While `waiting`, re-read the report for up to a minute and
 * call `onPublished` once it shows as published. Returns true when the minute ran out, so the
 * page can offer a manual publish instead.
 */
export function useAutoPublishPoll(
  waiting: boolean,
  onPublished: (report: EvaluationReportDetail) => void
): boolean {
  const [expired, setExpired] = useState(false);
  // Latest callback without restarting the poll on every render.
  const onPublishedRef = useRef(onPublished);
  useEffect(() => {
    onPublishedRef.current = onPublished;
  });

  useEffect(() => {
    if (!waiting) return;
    let cancelled = false;
    const startedAt = Date.now();
    const sessionId = new URLSearchParams(window.location.search).get("sessionId");
    const timer = window.setInterval(async () => {
      if (Date.now() - startedAt >= AUTO_PUBLISH_WAIT_MS) {
        window.clearInterval(timer);
        if (!cancelled) setExpired(true);
        return;
      }
      try {
        const latest = sessionId ? await getEvaluationReportBySession(sessionId) : await getLatestEvaluationReport();
        if (cancelled || !latest?.published) return;
        window.clearInterval(timer);
        onPublishedRef.current(latest);
      } catch {
        // Keep waiting; the next tick tries again.
      }
    }, AUTO_PUBLISH_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [waiting]);

  return expired;
}
