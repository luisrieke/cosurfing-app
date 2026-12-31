import type { Config, Context } from '@netlify/edge-functions';

// cosurfing.app/mcp: passes requests on to the MCP server (supabase/functions/mcp). Not a plain
// redirect rule, because Supabase would then only see Netlify's address and every caller would
// share one rate limit.
export default async (req: Request, context: Context) => {
  const headers = new Headers(req.headers);
  headers.delete('host');
  // Cloudflare sits in front of cosurfing.app, so there the connecting address is Cloudflare's.
  headers.set('x-cosurfing-client-ip', req.headers.get('cf-connecting-ip') ?? context.ip);
  return fetch(`${Netlify.env.get('EXPO_PUBLIC_SUPABASE_URL')}/functions/v1/mcp`, {
    method: req.method,
    headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer(),
  });
};

export const config: Config = { path: '/mcp' };
