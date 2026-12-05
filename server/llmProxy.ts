/**
 * Dev-server proxy for the local AI.
 *
 * Most local inference servers (llama.cpp, llama-swap, vLLM, ...) do not send
 * CORS headers, so a page served from localhost:5173 cannot call them
 * directly. The browser instead calls `/__llm/<path>` on the Vite server and
 * names the real base URL in the `x-llm-base` header; this middleware forwards
 * the request and streams the response straight back, so token streaming
 * still works.
 *
 * It runs under both `vite` (dev) and `vite preview`. The Vite server binds to
 * localhost by default, so this is not reachable from other machines.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { Connect, Plugin } from 'vite';

export const PROXY_PREFIX = '/__llm';

const FORWARDED_REQUEST_HEADERS = ['content-type', 'authorization', 'accept'];
const FORWARDED_RESPONSE_HEADERS = ['content-type', 'cache-control'];

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function fail(res: ServerResponse, status: number, message: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ error: { message } }));
}

/** Join a base URL like `http://host:8000/v1` with a path like `/chat/completions`. */
export function joinTarget(base: string, path: string): URL | null {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const basePath = url.pathname.replace(/\/+$/, '');
  const [pathname, search = ''] = path.split('?');
  url.pathname = `${basePath}/${pathname.replace(/^\/+/, '')}`;
  url.search = search ? `?${search}` : '';
  return url;
}

export const llmProxyMiddleware: Connect.NextHandleFunction = (req, res, next) => {
  if (!req.url?.startsWith(`${PROXY_PREFIX}/`)) return next();

  void (async () => {
    const base = req.headers['x-llm-base'];
    const target = typeof base === 'string' ? joinTarget(base, req.url!.slice(PROXY_PREFIX.length)) : null;
    if (!target) {
      fail(res, 400, 'Missing or invalid x-llm-base header (expected an http:// or https:// URL).');
      return;
    }

    const headers: Record<string, string> = {};
    for (const name of FORWARDED_REQUEST_HEADERS) {
      const value = req.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }

    // Abort the upstream request if the browser goes away (e.g. the user hits
    // Stop), so the model stops generating instead of running to completion.
    const upstream = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) upstream.abort();
    });

    try {
      const method = req.method ?? 'GET';
      const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);
      const response = await fetch(target, { method, headers, body, signal: upstream.signal });

      res.statusCode = response.status;
      for (const name of FORWARDED_RESPONSE_HEADERS) {
        const value = response.headers.get(name);
        if (value) res.setHeader(name, value);
      }
      res.setHeader('x-accel-buffering', 'no');
      res.flushHeaders();

      if (!response.body) {
        res.end();
        return;
      }
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0])
        .on('error', () => res.end())
        .pipe(res);
    } catch (error) {
      if (upstream.signal.aborted) return;
      const reason = error instanceof Error ? (error.cause instanceof Error ? error.cause.message : error.message) : String(error);
      fail(res, 502, `Could not reach ${target.origin}: ${reason}`);
    }
  })();
};

export function llmProxy(): Plugin {
  return {
    name: 'gauntlet-llm-proxy',
    configureServer(server) {
      server.middlewares.use(llmProxyMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(llmProxyMiddleware);
    },
  };
}
