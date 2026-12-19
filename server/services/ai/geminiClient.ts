import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

const DEFAULT_MODEL = 'gemini-helium';

export function getGeminiModel(): string {
  const configured = process.env['GEMINI_MODEL']?.trim();
  if (!configured) return DEFAULT_MODEL;
  // Guard against deprecated legacy identifiers
  const banned = ['gemini-1.5', 'gemini-pro', 'gemini-2.0'];
  if (banned.some((b) => configured.toLowerCase().startsWith(b))) {
    return DEFAULT_MODEL;
  }
  return configured;
}

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runStructuredGemini<T>(params: {
  systemInstruction: string;
  userPrompt: string;
  jsonSchema: Record<string, unknown>;
  zodSchema: z.ZodType<T>;
  maxRetries?: number;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
}): Promise<{ data: T; model: string }> {
  const ai = getClient();
  const model = getGeminiModel();
  const maxRetries = params.maxRetries ?? 2;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: params.systemInstruction,
        input: params.userPrompt,
        store: false,
        generation_config: params.thinkingLevel
          ? { thinking_level: params.thinkingLevel }
          : undefined,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.jsonSchema,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty response.');
      }

      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      const parsedJson = JSON.parse(cleaned);
      const validated = params.zodSchema.parse(parsedJson);
      return { data: validated, model };
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      const isAuthError =
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('GEMINI_API_KEY is not configured');

      if (isAuthError || attempt === maxRetries) {
        break;
      }
      await sleep(600 * Math.pow(2, attempt));
    }
  }

  console.error('Gemini structured call failed:', lastError instanceof Error ? lastError.message : lastError);
  throw new Error(
    lastError instanceof Error && lastError.message.includes('GEMINI_API_KEY')
      ? 'AI service is not configured. Please check server secrets.'
      : 'AI analysis could not be completed. Please retry shortly.',
    { cause: lastError },
  );
}
