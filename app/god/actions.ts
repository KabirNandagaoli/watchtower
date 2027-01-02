"use server";

import { redirect } from "next/navigation";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { registerGodReadTool, revokeGodReadTool, setGodOperatingMode, type GodMode } from "@/lib/god-service";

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

export async function registerGodReadToolAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  try {
    await registerGodReadTool(context, String(formData.get("toolName") ?? ""));
  } catch {
    redirect("/god?error=tool-registration-failed");
  }
  redirect("/god?notice=tool-registered");
}

export async function revokeGodReadToolAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  try {
    await revokeGodReadTool(context, String(formData.get("toolName") ?? ""));
  } catch {
    redirect("/god?error=tool-revoke-failed");
  }
  redirect("/god?notice=tool-revoked");
}
