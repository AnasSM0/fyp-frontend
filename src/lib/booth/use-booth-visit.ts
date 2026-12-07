"use client";

import { useEffect, useState } from "react";
import { appConfig } from "@/lib/config";
import { BoothVisit, getBoothVisit } from "./visit";

/**
 * The booth visit while booth mode is on, otherwise null. It is null on the server and on the
 * first client render, so server and client markup agree; the visit appears right after mount.
 */
export function useBoothVisit(): BoothVisit | null {
  const [visit, setVisit] = useState<BoothVisit | null>(null);
  useEffect(() => {
    setVisit(appConfig.boothMode ? getBoothVisit() : null);
  }, []);
  return visit;
}
