import { auth } from '../firebase/client';
import type { GroundedSource } from '../types/nexus';

export interface StreamCallbacks {
  onChunk: (text: string) => void;
  onSources?: (sources: GroundedSource[]) => void;
  onDone?: (meta: { latencyMs?: number; model?: string }) => void;
  onError: (message: string) => void;
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Proceed without token if unavailable
    }
  }
  return headers;
}


export async function postAIJson<TResponse>(
  endpoint: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<TResponse> {
  const headers = await getBearerHeaders();
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  const data = (await res.json().catch(() => ({}))) as TResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function streamAISSE(
  endpoint: string,
  payload: Record<string, unknown>,
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      callbacks.onError(errBody.error || `AI request failed (${res.status})`);
      return;
    }

    if (!res.body) {
      callbacks.onError('Streaming response unavailable.');
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';

      for (const part of parts) {
        const lines = part.split('\n');
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const jsonText = line.slice(6).trim();
          if (!jsonText) continue;
          try {
            const event = JSON.parse(jsonText) as {
              type: 'chunk' | 'sources' | 'done' | 'error';
              text?: string;
              sources?: GroundedSource[];
              message?: string;
              latencyMs?: number;
              model?: string;
            };
            if (event.type === 'chunk' && event.text) {
              callbacks.onChunk(event.text);
            } else if (event.type === 'sources' && event.sources) {
              callbacks.onSources?.(event.sources);
            } else if (event.type === 'done') {
              callbacks.onDone?.({ latencyMs: event.latencyMs, model: event.model });
            } else if (event.type === 'error') {
              callbacks.onError(event.message || 'AI streaming failed.');
            }
          } catch {
            // Ignore malformed SSE fragment
          }
        }
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      callbacks.onDone?.({});
      return;
    }
    callbacks.onError(err instanceof Error ? err.message : 'Unable to reach NEXUS AI.');
  }
}
