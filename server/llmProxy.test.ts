// @vitest-environment node

import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';

import { joinTarget, llmProxyMiddleware } from './llmProxy.ts';

const servers: Server[] = [];

function listen(server: Server): Promise<string> {
  servers.push(server);
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
});

/** A stand-in for llama.cpp: echoes what it received, as an SSE stream, with no CORS headers. */
async function fakeUpstream(): Promise<{ url: string; seen: { method?: string; url?: string; auth?: string; body?: string }[] }> {
  const seen: { method?: string; url?: string; auth?: string; body?: string }[] = [];
  const server = createServer((req: IncomingMessage, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"choices":[{"delta":{"content":"hel"}}]}\n\n');
      setTimeout(() => {
        res.write('data: {"choices":[{"delta":{"content":"lo"}}]}\n\n');
        res.end('data: [DONE]\n\n');
      }, 10);
    });
  });
  return { url: await listen(server), seen };
}

async function proxy(): Promise<string> {
  return listen(createServer((req, res) => llmProxyMiddleware(req, res, () => res.writeHead(404).end('next'))));
}

describe('joinTarget', () => {
  it('joins base and path without doubling slashes', () => {
    expect(joinTarget('http://10.0.0.10:8000/v1/', '/chat/completions')?.href).toBe('http://10.0.0.10:8000/v1/chat/completions');
    expect(joinTarget('http://host/v1', '/models?x=1')?.href).toBe('http://host/v1/models?x=1');
  });

  it('rejects non-http targets', () => {
    expect(joinTarget('file:///etc/passwd', '/x')).toBeNull();
    expect(joinTarget('not a url', '/x')).toBeNull();
  });
});

describe('llmProxyMiddleware', () => {
  it('forwards the request and streams the response back', async () => {
    const upstream = await fakeUpstream();
    const proxyUrl = await proxy();

    const response = await fetch(`${proxyUrl}/__llm/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-llm-base': `${upstream.url}/v1`, authorization: 'Bearer k' },
      body: '{"stream":true}',
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const text = await response.text();
    expect(text).toContain('"content":"hel"');
    expect(text).toContain('[DONE]');
    expect(upstream.seen).toEqual([{ method: 'POST', url: '/v1/chat/completions', auth: 'Bearer k', body: '{"stream":true}' }]);
  });

  it('passes other paths through to the next handler', async () => {
    const proxyUrl = await proxy();
    const response = await fetch(`${proxyUrl}/src/main.tsx`);
    expect(await response.text()).toBe('next');
  });

  it('rejects a missing target', async () => {
    const proxyUrl = await proxy();
    const response = await fetch(`${proxyUrl}/__llm/models`);
    expect(response.status).toBe(400);
  });

  it('answers 502 with a reason when the AI server is down', async () => {
    const proxyUrl = await proxy();
    const response = await fetch(`${proxyUrl}/__llm/models`, { headers: { 'x-llm-base': 'http://127.0.0.1:1/v1' } });
    expect(response.status).toBe(502);
    const json = (await response.json()) as { error: { message: string } };
    expect(json.error.message).toMatch(/Could not reach http:\/\/127\.0\.0\.1:1/);
  });
});
