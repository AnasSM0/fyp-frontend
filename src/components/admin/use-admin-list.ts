"use client";

import { useEffect, useState } from "react";
import { adminErrorMessage } from "@/lib/api/admin-service";

/** Loads one admin list endpoint and exposes rows, error and loading state. */
export function useAdminList<T>(load: () => Promise<{ items: T[] }>, deps: unknown[] = []) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    load()
      .then((result) => {
        if (!cancelled) setRows(result.items);
      })
      .catch((requestError) => {
        if (!cancelled) setError(adminErrorMessage(requestError));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { rows, error, loading: rows === null && error === null };
}
