export const VENICE_BASE_URL = "https://api.venice.ai/api/v1";
export const VENICE_DEFAULT_MODEL = "deepseek-v4-1-flash-1214";

export interface VeniceMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface VeniceChatCompletionRequest {
  model?: string;
  messages: VeniceMessage[];
  temperature?: number;
  max_tokens?: number;
}

export interface VeniceChatCompletionResponse {
  id: string;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: string;
      content: string;
    };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

export function createVeniceClient(options?: {
  apiKey?: string;
  baseUrl?: string;
  defaultModel?: string;
}) {
  const apiKey = options?.apiKey ?? process.env.VENICE_API_KEY;
  if (!apiKey) {
    throw new Error("Missing VENICE_API_KEY environment variable.");
  }

  const baseUrl = (options?.baseUrl ?? VENICE_BASE_URL).replace(/\/+$/, "");
  const defaultModel = options?.defaultModel ?? VENICE_DEFAULT_MODEL;

  return {
    async createChatCompletion(
      request: VeniceChatCompletionRequest,
    ): Promise<VeniceChatCompletionResponse> {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: request.model ?? defaultModel,
          messages: request.messages,
          ...(request.temperature !== undefined
            ? { temperature: request.temperature }
            : {}),
          ...(request.max_tokens !== undefined
            ? { max_tokens: request.max_tokens }
            : {}),
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `Venice API error (${response.status} ${response.statusText}): ${errorText}`,
        );
      }

      return (await response.json()) as VeniceChatCompletionResponse;
    },
  };
}
