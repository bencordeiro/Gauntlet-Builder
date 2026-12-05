/**
 * Minimal client for an OpenAI-compatible chat endpoint (llama.cpp, vLLM,
 * LM Studio, Ollama's /v1, ...). Streams tokens and keeps the model's
 * reasoning separate from its answer, whether the server sends reasoning as
 * `reasoning_content` deltas or inline `<think>` tags.
 */

import type { Settings } from './types';

export const PROXY_PREFIX = '/__llm';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamHandlers {
  /** Called with the full answer so far (reasoning removed). */
  onContent: (text: string) => void;
  /** Called with the full reasoning so far. */
  onReasoning?: (text: string) => void;
}

export class LlmError extends Error {}

function request(settings: Settings, path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  if (settings.apiKey.trim()) headers.set('authorization', `Bearer ${settings.apiKey.trim()}`);
  const base = settings.baseUrl.trim().replace(/\/+$/, '');

  if (settings.useProxy) {
    headers.set('x-llm-base', base);
    return fetch(`${PROXY_PREFIX}${path}`, { ...init, headers });
  }
  return fetch(`${base}${path}`, { ...init, headers });
}

async function describeFailure(response: Response): Promise<string> {
  let detail = '';
  try {
    const text = await response.text();
    try {
      const json = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      detail = (typeof json.error === 'string' ? json.error : json.error?.message) ?? json.message ?? text;
    } catch {
      detail = text;
    }
  } catch {
    // body unreadable; status alone will have to do
  }
  detail = detail.trim().slice(0, 400);
  return `The AI server answered ${response.status}${response.statusText ? ` ${response.statusText}` : ''}${detail ? `: ${detail}` : '.'}`;
}

function networkError(settings: Settings, error: unknown): LlmError {
  const where = settings.baseUrl.trim() || '(no URL set)';
  const hint = settings.useProxy
    ? 'Check the server is running and the URL in Settings is right.'
    : 'Check the server is running, and that it allows browser requests (CORS), or turn on "Route through the dev server" in Settings.';
  const reason = error instanceof Error ? ` (${error.message})` : '';
  return new LlmError(`Could not reach the AI at ${where}.${reason} ${hint}`);
}

/**
 * Splits raw model text into answer and reasoning, handling `<think>` blocks,
 * including one that is still open while streaming.
 */
export function splitThinking(raw: string): { content: string; reasoning: string } {
  if (!raw.includes('<think>') && !raw.includes('</think>')) return { content: raw, reasoning: '' };

  let content = '';
  let reasoning = '';
  let rest = raw;

  // Some templates open the think block in the prompt, so the output starts
  // mid-reasoning and only the closing tag appears.
  const firstOpen = rest.indexOf('<think>');
  const firstClose = rest.indexOf('</think>');
  if (firstClose !== -1 && (firstOpen === -1 || firstClose < firstOpen)) {
    reasoning += rest.slice(0, firstClose);
    rest = rest.slice(firstClose + '</think>'.length);
  }

  while (rest.length > 0) {
    const open = rest.indexOf('<think>');
    if (open === -1) {
      content += rest;
      break;
    }
    content += rest.slice(0, open);
    const afterOpen = rest.slice(open + '<think>'.length);
    const close = afterOpen.indexOf('</think>');
    if (close === -1) {
      reasoning += afterOpen;
      break;
    }
    reasoning += afterOpen.slice(0, close);
    rest = afterOpen.slice(close + '</think>'.length);
  }

  return { content: content.replace(/^\s+/, ''), reasoning: reasoning.trim() };
}

/** Removes a code fence wrapped around the whole answer, which some models add. */
export function unwrapFence(text: string): string {
  const trimmed = text.trim();
  const match = /^```[\w-]*\n([\s\S]*?)\n```$/.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

interface Delta {
  content?: string | null;
  reasoning_content?: string | null;
  reasoning?: string | null;
}

interface ChunkShape {
  choices?: { delta?: Delta; message?: Delta; text?: string }[];
  error?: { message?: string } | string;
}

/**
 * Streams a chat completion. Resolves with the final answer (reasoning removed,
 * surrounding fence stripped). Rejects with LlmError on failure, or with an
 * AbortError if `signal` is aborted.
 */
export async function streamChat(
  settings: Settings,
  messages: ChatMessage[],
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<string> {
  const body: Record<string, unknown> = {
    model: settings.model.trim() || undefined,
    messages,
    stream: true,
    temperature: settings.temperature,
  };
  if (settings.maxTokens > 0) body.max_tokens = settings.maxTokens;

  let response: Response;
  try {
    response = await request(settings, '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw networkError(settings, error);
  }

  if (!response.ok) throw new LlmError(await describeFailure(response));

  let rawContent = '';
  let reasoningDeltas = '';
  let lastReasoning = '';

  const emit = () => {
    const split = splitThinking(rawContent);
    const reasoning = [reasoningDeltas.trim(), split.reasoning].filter(Boolean).join('\n\n');
    if (reasoning !== lastReasoning) {
      lastReasoning = reasoning;
      handlers.onReasoning?.(reasoning);
    }
    handlers.onContent(split.content);
  };

  const absorb = (chunk: ChunkShape) => {
    if (chunk.error) {
      const message = typeof chunk.error === 'string' ? chunk.error : chunk.error.message;
      throw new LlmError(`The AI server reported an error: ${message ?? 'unknown error'}`);
    }
    const choice = chunk.choices?.[0];
    if (!choice) return;
    const part = choice.delta ?? choice.message;
    const reasoning = part?.reasoning_content ?? part?.reasoning;
    if (reasoning) reasoningDeltas += reasoning;
    if (part?.content) rawContent += part.content;
    else if (typeof choice.text === 'string') rawContent += choice.text;
  };

  const contentType = response.headers.get('content-type') ?? '';

  // Some servers ignore `stream: true` and answer with plain JSON.
  if (!contentType.includes('text/event-stream') || !response.body) {
    const text = await response.text();
    try {
      absorb(JSON.parse(text) as ChunkShape);
    } catch (error) {
      if (error instanceof LlmError) throw error;
      throw new LlmError('The AI server sent a response that is not valid JSON or a stream.');
    }
    emit();
  } else {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let done = false;

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return; // comments (": keep-alive"), event names, blanks
      const data = trimmed.slice(5).trim();
      if (data === '[DONE]') {
        done = true;
        return;
      }
      try {
        absorb(JSON.parse(data) as ChunkShape);
      } catch (error) {
        if (error instanceof LlmError) throw error;
        // A malformed line is skipped rather than failing the whole answer.
      }
    };

    while (!done) {
      const { value, done: streamDone } = await reader.read();
      if (streamDone) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        handleLine(line);
        if (done) break;
      }
      emit();
    }
    buffer += decoder.decode();
    if (buffer) handleLine(buffer);
    if (done) await reader.cancel().catch(() => undefined);
    emit();
  }

  const answer = unwrapFence(splitThinking(rawContent).content);
  if (!answer) {
    throw new LlmError(
      reasoningDeltas || splitThinking(rawContent).reasoning
        ? 'The model only produced reasoning and no answer. It may have hit its token limit; try raising "Max tokens" in Settings.'
        : 'The model returned an empty answer.',
    );
  }
  return answer;
}

/** Lists model ids from the server's /models endpoint. */
export async function listModels(settings: Settings, signal?: AbortSignal): Promise<string[]> {
  let response: Response;
  try {
    response = await request(settings, '/models', { method: 'GET', signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw networkError(settings, error);
  }
  if (!response.ok) throw new LlmError(await describeFailure(response));
  const json = (await response.json().catch(() => null)) as { data?: { id?: unknown }[]; models?: { id?: unknown; name?: unknown }[] } | null;
  const list = json?.data ?? json?.models ?? [];
  const ids = list
    .map((m) => (typeof m.id === 'string' ? m.id : typeof (m as { name?: unknown }).name === 'string' ? (m as { name: string }).name : ''))
    .filter(Boolean);
  return [...new Set(ids)];
}
