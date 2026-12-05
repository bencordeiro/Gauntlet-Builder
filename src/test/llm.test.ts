import { describe, expect, it, vi } from 'vitest';

import { listModels, LlmError, splitThinking, streamChat, unwrapFence } from '../lib/llm';
import { DEFAULT_SETTINGS } from '../lib/storage';
import type { Settings } from '../lib/types';

const settings: Settings = { ...DEFAULT_SETTINGS, baseUrl: 'http://ai.local:8000/v1/', model: 'test-model' };

/** A streaming SSE response that delivers `chunks` as separate network reads. */
function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const delta = (d: Record<string, string>) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: d }] })}\n\n`;

describe('splitThinking', () => {
  it('leaves plain text alone', () => {
    expect(splitThinking('# Gauntlet Loop: X')).toEqual({ content: '# Gauntlet Loop: X', reasoning: '' });
  });

  it('separates a closed think block', () => {
    expect(splitThinking('<think>plan it</think>\n\n# Out')).toEqual({ content: '# Out', reasoning: 'plan it' });
  });

  it('treats an unclosed think block as reasoning in progress', () => {
    expect(splitThinking('<think>still going')).toEqual({ content: '', reasoning: 'still going' });
  });

  it('handles output that starts mid-reasoning with only a closing tag', () => {
    expect(splitThinking('opened by template</think># Out')).toEqual({ content: '# Out', reasoning: 'opened by template' });
  });
});

describe('unwrapFence', () => {
  it('removes a fence wrapped around the whole answer', () => {
    expect(unwrapFence('```markdown\n# Title\n\nBody\n```')).toBe('# Title\n\nBody');
  });

  it('keeps fences that are only part of the answer', () => {
    const text = '# Title\n\n```\nROUND 1\n```\n\nMore';
    expect(unwrapFence(text)).toBe(text);
  });
});

describe('streamChat', () => {
  it('streams content and reasoning separately, across split network reads', async () => {
    const first = delta({ reasoning_content: 'Think' });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      sseResponse([
        ': keep-alive\n\n',
        first.slice(0, 20),
        first.slice(20),
        delta({ reasoning_content: 'ing.' }),
        delta({ content: '# Gauntlet' }),
        delta({ content: ' Loop: Test' }),
        'data: [DONE]\n\n',
      ]),
    );

    const contents: string[] = [];
    const reasonings: string[] = [];
    const answer = await streamChat(settings, [{ role: 'user', content: 'hi' }], {
      onContent: (t) => contents.push(t),
      onReasoning: (t) => reasonings.push(t),
    });

    expect(answer).toBe('# Gauntlet Loop: Test');
    expect(contents.at(-1)).toBe('# Gauntlet Loop: Test');
    expect(reasonings.at(-1)).toBe('Thinking.');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/__llm/chat/completions');
    const headers = new Headers(init?.headers);
    expect(headers.get('x-llm-base')).toBe('http://ai.local:8000/v1');
    expect(headers.get('authorization')).toBeNull();
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ model: 'test-model', stream: true, temperature: 0.3 });
    expect(body).not.toHaveProperty('max_tokens');
  });

  it('calls the server directly, with the API key, when the proxy is off', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(sseResponse([delta({ content: 'ok' })]));
    await streamChat({ ...settings, useProxy: false, apiKey: 'sk-1', maxTokens: 4096 }, [], { onContent: () => {} });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://ai.local:8000/v1/chat/completions');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer sk-1');
    expect(JSON.parse(String(init?.body)).max_tokens).toBe(4096);
  });

  it('accepts a plain JSON reply from servers that ignore streaming', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ choices: [{ message: { content: '<think>hmm</think># Done' } }] }),
    );
    await expect(streamChat(settings, [], { onContent: () => {} })).resolves.toBe('# Done');
  });

  it('reports the server error message on a failed status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ error: { message: 'model not found' } }, { status: 404, statusText: 'Not Found' }),
    );
    await expect(streamChat(settings, [], { onContent: () => {} })).rejects.toThrow(
      'The AI server answered 404 Not Found: model not found',
    );
  });

  it('explains an unreachable server', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(streamChat(settings, [], { onContent: () => {} })).rejects.toThrow(
      /Could not reach the AI at http:\/\/ai\.local:8000\/v1\//,
    );
  });

  it('fails clearly when the model only reasons and never answers', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(sseResponse([delta({ reasoning_content: 'hmm' }), 'data: [DONE]\n\n']));
    const run = streamChat(settings, [], { onContent: () => {} });
    await expect(run).rejects.toBeInstanceOf(LlmError);
    await expect(run).rejects.toThrow(/only produced reasoning/);
  });

  it('surfaces an error sent inside the stream', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(sseResponse([`data: ${JSON.stringify({ error: { message: 'context overflow' } })}\n\n`]));
    await expect(streamChat(settings, [], { onContent: () => {} })).rejects.toThrow(/context overflow/);
  });
});

describe('listModels', () => {
  it('reads OpenAI-style model lists', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'a' }, { id: 'b' }, { id: 'a' }] }));
    await expect(listModels(settings)).resolves.toEqual(['a', 'b']);
  });
});
