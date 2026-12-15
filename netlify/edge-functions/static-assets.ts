import type { Config, Context } from '@netlify/edge-functions';

// Hashed bundles from an older deploy no longer exist. Without this, the SPA fallback answers them
// with index.html, status 200 and the year-long immutable header, Cloudflare and the browser keep
// that HTML as the script, Safari refuses to run it and the page stays white. A real, uncached 404
// lets the page notice the failure (index.html reloads once) instead.
export default async (_req: Request, context: Context) => {
  const response = await context.next();
  if (response.status === 304) return response;
  if (response.ok && !(response.headers.get('content-type') ?? '').includes('text/html')) return response;
  return new Response('Not found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
};

export const config: Config = {
  path: '/_expo/static/*',
  method: ['GET', 'HEAD'],
};
