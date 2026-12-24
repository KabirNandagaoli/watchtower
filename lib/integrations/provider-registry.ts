import "server-only";
import { OpenAIProviderAdapter } from "@/lib/integrations/openai-adapter";
import type { ProviderAdapter } from "@/lib/integrations/provider-adapter";

export const providerAdapters: Record<string, ProviderAdapter> = {
  openai: new OpenAIProviderAdapter(),
};
