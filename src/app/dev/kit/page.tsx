import { notFound } from "next/navigation";
import { appConfig } from "@/lib/config";
import { KitShowcase } from "./kit-showcase";

/** Development-only showcase of the shared UI kit. Returns 404 unless dev tools are on. */
export default function KitPage() {
  if (!appConfig.devToolsEnabled) notFound();
  return <KitShowcase />;
}
