import { notFound } from "next/navigation";
import { appConfig } from "@/lib/config";
import { BoothStart } from "./booth-start";

export default function BoothPage() {
  // Booth screens exist only on the exhibition build.
  if (!appConfig.boothMode) notFound();
  return <BoothStart />;
}
