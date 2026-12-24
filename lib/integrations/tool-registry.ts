import "server-only";
import type { ToolAdapter } from "@/lib/integrations/tool-adapter";

const genericToolAdapter: ToolAdapter = {
  id: "custom",
  name: "Custom external tool",
  validateConfiguration(configuration) {
    if (!configuration || typeof configuration !== "object" || Array.isArray(configuration)) return { valid: false, message: "Configuration must be an object." };
    return { valid: true };
  },
};

export const toolAdapters: Record<string, ToolAdapter> = { custom: genericToolAdapter };
