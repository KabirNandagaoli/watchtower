"use server";

import { redirect } from "next/navigation";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { setGodOperatingMode, type GodMode } from "@/lib/god-service";

export async function setGodOperatingModeAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  const mode = String(formData.get("mode") ?? "");
  if (mode !== "supervised" && mode !== "autonomous") redirect("/god?error=invalid-mode");
  try {
    await setGodOperatingMode(context, mode as GodMode);
  } catch {
    redirect("/god?error=mode-update-failed");
  }
  redirect("/god?notice=mode-updated");
}
