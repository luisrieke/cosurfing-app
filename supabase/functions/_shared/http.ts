// How the crawlers identify themselves, and their JSON responses. Re-exported by web.ts.

export const BOT_NAME = 'CosurfingBot';
export const USER_AGENT = `${BOT_NAME}/1.0 (+https://cosurfing.app; luis@cosurfing.app)`;

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
