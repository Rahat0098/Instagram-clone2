// ReelLens Gateway — Cloudflare Pages advanced Functions worker (Free plan).
// Responsibilities:
//  * Defense-in-depth security headers on dynamic responses.
//  * Optional /api/* compatibility proxy to Supabase Edge Functions with
//    Cloudflare Rate Limiting binding and origin allowlist.
//  * SPA fallback for navigation requests.
// The React frontend normally calls Supabase Edge Functions directly via
// /supabase-adapter.js; this worker is a hardened fallback, never a fake API.

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-store',
};

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGIN || '')
    .split(',')
    .map(s => s.trim().replace(/\/+$/, ''))
    .filter(s => /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(s));
}

function cors(req, env) {
  const origin = req.headers.get('origin');
  const ok = origin && allowedOrigins(env).includes(origin);
  return {
    ...(ok ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' } : {}),
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, apikey, Content-Type, X-App-Session, X-Device-FP, X-Access-Key',
  };
}

function json(req, env, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SECURITY_HEADERS,
      ...cors(req, env),
    },
  });
}

function mapLegacyPath(pathname) {
  if (pathname === '/api/telegram') return null;
  if (pathname === '/api/tg-get-key') return { status: 403, body: { ok: false, error: 'Automatic key delivery is disabled.' } };
  if (pathname === '/api/register-payment-contact' || pathname === '/api/upload-media') {
    return { status: 501, body: { ok: false, error: 'Endpoint disabled in this deployment.' } };
  }
  if (pathname === '/api/admin-logs') return '/admin-api/logs';
  if (pathname.startsWith('/api/admin')) return '/admin-api' + pathname.slice('/api/admin'.length);
  if (pathname.startsWith('/api/')) return '/app-api' + pathname.slice('/api'.length);
  return undefined;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const origin = request.headers.get('origin');

    // Fail-closed origin check on API requests.
    if (pathname.startsWith('/api/')) {
      const list = allowedOrigins(env);
      if (list.length && origin && !list.includes(origin)) {
        return json(request, env, 403, { ok: false, error: 'Origin not allowed.' });
      }
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: { ...SECURITY_HEADERS, ...cors(request, env) } });
      }
      if (pathname === '/api/telegram') {
        return new Response(null, { status: 204, headers: { ...SECURITY_HEADERS, ...cors(request, env) } });
      }

      // Optional Cloudflare Free Rate Limiting binding.
      if (env.API_RATE_LIMIT) {
        const ip = request.headers.get('cf-connecting-ip') || 'unknown';
        const { success } = await env.API_RATE_LIMIT.limit({ key: `${ip}:${pathname}` });
        if (!success) return json(request, env, 429, { ok: false, error: 'Too many requests.' });
      }

      const mapped = mapLegacyPath(pathname);
      if (mapped && typeof mapped === 'object') {
        return json(request, env, mapped.status, mapped.body);
      }
      const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
      const anon = String(env.SUPABASE_ANON_KEY || '');
      if (!base || !anon) {
        return json(request, env, 503, { ok: false, error: 'Supabase Edge routing is not configured.' });
      }
      const target = new URL(base + '/functions/v1' + mapped + url.search);
      const headers = new Headers(request.headers);
      headers.set('apikey', anon);
      if (mapped.startsWith('/app-api/') && !headers.has('authorization')) {
        headers.set('Authorization', 'Bearer ' + anon);
      }
      headers.delete('host');
      const upstream = await fetch(new Request(target.toString(), {
        method: request.method,
        headers,
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer(),
        redirect: 'manual',
      }));
      const out = new Headers(upstream.headers);
      for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...cors(request, env) })) out.set(k, v);
      return new Response(upstream.body, { status: upstream.status, headers: out });
    }

    // Explicitly resolve branded pages because Cloudflare Pages ignores _redirects
    // when _worker.js is present (Advanced Mode).
    if (pathname === '/login' || pathname === '/login/' || pathname === '/admin' || pathname === '/admin/') {
      const cleanPath = pathname.startsWith('/admin') ? '/admin' : '/login';
      const htmlPath = cleanPath + '.html';
      let page = await env.ASSETS.fetch(new Request(new URL(cleanPath, url).toString(), request));
      if (page.status === 404) {
        page = await env.ASSETS.fetch(new Request(new URL(htmlPath, url).toString(), request));
      }
      if (page.status >= 200 && page.status < 300) {
        const out = new Headers(page.headers);
        for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.set(k, v);
        return new Response(page.body, { status: page.status, headers: out });
      }
    }

    const response = await env.ASSETS.fetch(request);
    // SPA fallback for navigation requests that missed static files.
    // Request '/' instead of '/index.html' to avoid Pages' 308 pretty-URL redirect.
    if (response.status === 404 && request.headers.get('accept')?.includes('text/html')) {
      const indexRequest = new Request(new URL('/', url).toString(), { method: 'GET', headers: request.headers });
      const index = await env.ASSETS.fetch(indexRequest);
      const out = new Headers(index.headers);
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.set(k, v);
      return new Response(index.body, { status: index.status, headers: out });
    }
    return response;
  },
};
