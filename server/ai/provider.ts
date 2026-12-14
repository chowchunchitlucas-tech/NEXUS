import { GoogleGenAI, ThinkingLevel, type Content } from '@google/genai';

export type AIProviderId = 'gemini' | 'openai' | 'anthropic';

export interface GroundedSource {
  title: string;
  url: string;
  publisher: string;
  publishedAt: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AIStreamParams {
  prompt: string;
  systemInstruction: string;
  history?: ChatTurn[];
  useSearch?: boolean;
  thinkingLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
  model?: string;
  signal?: AbortSignal;
}

export interface AIGenerateResult {
  text: string;
  sources: GroundedSource[];
  model: string;
  latencyMs: number;
}

export interface AIStreamChunk {
  type: 'chunk' | 'sources' | 'done' | 'error';
  text?: string;
  sources?: GroundedSource[];
  message?: string;
  latencyMs?: number;
  model?: string;
}

export interface AIProvider {
  readonly id: AIProviderId;
  readonly defaultModel: string;
  generate(params: AIStreamParams): Promise<AIGenerateResult>;
  stream(params: AIStreamParams): AsyncGenerator<AIStreamChunk, void, unknown>;
}

// Fast responsive Gemini default; gemini-4-hydrogen is used for deep reasoning when explicitly requested
export const FAST_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEEP_GEMINI_MODEL = process.env.NEXUS_AI_MODEL || 'gemini-4-hydrogen';

function toThinkingLevel(model: string, level?: 'LOW' | 'MEDIUM' | 'HIGH'): ThinkingLevel | undefined {
  if (model === FAST_GEMINI_MODEL) return undefined;
  if (level === 'LOW') return ThinkingLevel.LOW;
  if (level === 'MEDIUM') return ThinkingLevel.MEDIUM;
  if (level === 'HIGH') return ThinkingLevel.HIGH;
  return undefined;
}

function extractSourcesFromCandidate(candidate: unknown): GroundedSource[] {
  const c = candidate as {
    groundingMetadata?: {
      groundingChunks?: Array<{
        web?: { uri?: string; title?: string };
      }>;
    };
  } | undefined;
  const chunks = c?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];

  const seen = new Set<string>();
  const sources: GroundedSource[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri?.trim();
    if (!uri || (!uri.startsWith('https://') && !uri.startsWith('http://'))) continue;
    if (seen.has(uri)) continue;
    seen.add(uri);
    let hostname = '';
    try {
      hostname = new URL(uri).hostname.replace(/^www\./, '');
    } catch {
      hostname = 'Web Source';
    }
    sources.push({
      title: (chunk.web?.title || hostname).slice(0, 300),
      url: uri.slice(0, 1000),
      publisher: hostname.slice(0, 120),
      publishedAt: '',
    });
    if (sources.length >= 15) break;
  }
  return sources;
}

function buildContents(prompt: string, history?: ChatTurn[]): Content[] {
  const contents: Content[] = [];
  if (Array.isArray(history)) {
    const bounded = history.slice(-12);
    for (const turn of bounded) {
      if (!turn?.content?.trim()) continue;
      contents.push({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.content.slice(0, 12000) }],
      });
    }
  }
  contents.push({
    role: 'user',
    parts: [{ text: prompt }],
  });
  return contents;
}

function isQuotaOrRateError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

class GeminiAIProvider implements AIProvider {
  readonly id: AIProviderId = 'gemini';
  readonly defaultModel: string = FAST_GEMINI_MODEL;
  private client: GoogleGenAI | null = null;

  private getClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured in the server environment.');
    }
    if (!this.client) {
      this.client = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    }
    return this.client;
  }

  async generate(params: AIStreamParams): Promise<AIGenerateResult> {
    const startedAt = Date.now();
    const client = this.getClient();
    const requestedModel = params.model || this.defaultModel;

    const run = async (model: string, useSearch: boolean) => {
      const thinkingLevel = toThinkingLevel(model, params.thinkingLevel);
      const response = await client.models.generateContent({
        model,
        contents: buildContents(params.prompt, params.history),
        config: {
          systemInstruction: params.systemInstruction,
          ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      });
      return {
        text: response.text ?? '',
        sources: extractSourcesFromCandidate(response.candidates?.[0]),
        model,
        latencyMs: Date.now() - startedAt,
      };
    };

    try {
      return await run(requestedModel, Boolean(params.useSearch));
    } catch (err) {
      if (isQuotaOrRateError(err) && (params.useSearch || requestedModel !== FAST_GEMINI_MODEL)) {
        return await run(FAST_GEMINI_MODEL, false);
      }
      throw err;
    }
  }

  async *stream(params: AIStreamParams): AsyncGenerator<AIStreamChunk, void, unknown> {
    const startedAt = Date.now();
    const client = this.getClient();
    const requestedModel = params.model || this.defaultModel;

    const executeStream = async function* (model: string, useSearch: boolean) {
      const thinkingLevel = toThinkingLevel(model, params.thinkingLevel);
      const streamResp = await client.models.generateContentStream({
        model,
        contents: buildContents(params.prompt, params.history),
        config: {
          systemInstruction: params.systemInstruction,
          ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      });

      const collectedSources = new Map<string, GroundedSource>();
      for await (const chunk of streamResp) {
        if (params.signal?.aborted) return;
        const text = chunk.text;
        if (text) {
          yield { type: 'chunk' as const, text };
        }
        const chunkSources = extractSourcesFromCandidate(chunk.candidates?.[0]);
        for (const s of chunkSources) {
          if (!collectedSources.has(s.url) && collectedSources.size < 15) {
            collectedSources.set(s.url, s);
          }
        }
      }

      if (collectedSources.size > 0) {
        yield { type: 'sources' as const, sources: Array.from(collectedSources.values()) };
      }

      yield {
        type: 'done' as const,
        model,
        latencyMs: Date.now() - startedAt,
      };
    };

    let emittedAny = false;
    try {
      for await (const ev of executeStream(requestedModel, Boolean(params.useSearch))) {
        if (ev.type === 'chunk') emittedAny = true;
        yield ev;
      }
    } catch (err) {
      if (!emittedAny && isQuotaOrRateError(err) && (params.useSearch || requestedModel !== FAST_GEMINI_MODEL)) {
        for await (const ev of executeStream(FAST_GEMINI_MODEL, false)) {
          yield ev;
        }
        return;
      }
      throw err;
    }
  }
}

const geminiProvider = new GeminiAIProvider();

export function getAIProvider(providerId: AIProviderId = 'gemini'): AIProvider {
  if (providerId === 'gemini') {
    return geminiProvider;
  }
  throw new Error(`AI provider "${providerId}" is not configured yet. Gemini is active.`);
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY')) {
    return { status: 503, message: 'AI service key is not configured in server secrets.' };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return { status: 429, message: 'AI rate or quota limit reached. Please wait a moment and try again.' };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return { status: 403, message: 'AI provider rejected the configured API key. Verify Settings > Secrets.' };
  }
  if (msg.includes('404') || msg.includes('NOT_FOUND')) {
    return { status: 502, message: 'Configured AI model is unavailable.' };
  }
  return { status: 500, message: 'AI service encountered an unexpected error. Please retry.' };
}
