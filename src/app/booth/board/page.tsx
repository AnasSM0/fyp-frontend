import { notFound } from "next/navigation";
import { appConfig } from "@/lib/config";
import { BoothBoard } from "./booth-board";

export default function BoothBoardPage() {
  // The big-screen board exists only on the exhibition build.
  if (!appConfig.boothMode) notFound();
  return <BoothBoard />;
}
