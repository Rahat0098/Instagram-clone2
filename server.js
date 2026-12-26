// Local preview server for the cleaned Instagram-clone website.
// Serves public/ assets and lightweight demo API responses. Does not touch the repo.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 8787);
const ROOT = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.mp4': 'video/mp4',
};

function send(res, status, body, type) {
  res.writeHead(status, {
    'Content-Type': type || 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, PATCH, PUT, DELETE',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function json(res, status, obj) {
  send(res, status, JSON.stringify(obj));
}

const FUTURE = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString();

// Remote /__l5e/assets-v1/* paths baked into the original bundle are mapped to
// local assets so the wordmark and pinned story avatars render in this preview.
const LEGACY_ASSETS = {
  '/__l5e/assets-v1/c92c8765-c77a-4d9d-a69d-992e0f29c436/ig-wordmark.png': 'ig-wordmark.svg',
  '/__l5e/assets-v1/bd6459d3-8935-45d0-b05c-04d5304029c5/imangadzhi.jpg': 'thumbnails/thumb-1.png',
  '/__l5e/assets-v1/c5e2517a-0a35-4139-a671-823de7979cca/mambafx.jpg': 'thumbnails/thumb-4.png',
  '/__l5e/assets-v1/ac7aa320-064c-4c2c-88da-a7a42d9dac66/whop.jpg': 'thumbnails/thumb-5.png',
  '/__l5e/assets-v1/f4acc308-02a1-4d88-ac3f-a06f643ba5f1/brezscales.jpg': 'thumbnails/thumb-6.png',
};

const THUMBS = ['/thumbnails/thumb-1.png', '/thumbnails/thumb-4.png', '/thumbnails/thumb-5.png', '/thumbnails/thumb-6.png'];
const DEMO_ACCOUNTS = [
  'leomessi', 'cristiano', 'virat.kohli', 'lelepons', 'mostlysane',
  'jannatzubair29', 'anushkasen0408', 'bhuvan.bam22', 'avneetkaur_13', 'theclips.agency',
].map((name, idx) => ({
  profile: {
    username: name,
    fullName: name.replace(/[._]/g, ' '),
    avatarUrl: idx % 3 === 0 ? '/profile-pic.png' : THUMBS[idx % THUMBS.length],
    isVerified: idx < 4,
  },
  posts: Array.from({ length: 6 }, (_, i) => ({
    id: `${name}_${i}`,
    thumbnail: THUMBS[(idx + i) % THUMBS.length],
    caption: `${name} — post #${i + 1}`,
    likes: 1200 + idx * 340 + i * 97,
    comments: 24 + i * 7,
    takenAt: Math.floor(Date.now() / 1000) - (idx * 13 + i) * 3600,
  })),
  reels: [],
}));

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const p = url.pathname;

  if (req.method === 'OPTIONS') return send(res, 204, '');

  // Demo API responses (both direct /api/* and Supabase-adapter rewritten paths).
  if (p === '/api/telegram' || p.endsWith('/app-api/telegram')) return send(res, 204, '');
  if (p === '/api/app-config' || p.endsWith('/app-api/app-config')) {
    return json(res, 200, {
      brand_name: 'ReelLens',
      brand_tagline: 'Private reel insights & analytics',
      brand_logo_url: '/brand-logo.svg',
      telegram_support: '',
    });
  }
  if (/check-key-status|key-status$/.test(p)) {
    return json(res, 200, { valid: true, expires_at: FUTURE, ok: true });
  }
  if (/instagram-scraper$/.test(p)) {
    return json(res, 200, { ok: true, accounts: DEMO_ACCOUNTS });
  }
  if (/admin-api\/me$/.test(p)) {
    return json(res, 200, { ok: true, user: { email: 'preview@local', role: 'admin' } });
  }
  if (p.startsWith('/api/') || p.startsWith('/functions/v1/') || p.startsWith('/auth/v1/')) {
    return json(res, 200, { ok: true, items: [], users: [], keys: [], devices: [], logs: [], settings: {}, overview: {} });
  }

  if (LEGACY_ASSETS[p]) {
    const local = path.join(ROOT, LEGACY_ASSETS[p]);
    return fs.readFile(local, (err, data) => {
      if (err) return send(res, 404, 'Not found', 'text/plain');
      send(res, 200, data, MIME[path.extname(local).toLowerCase()] || 'application/octet-stream');
    });
  }

  // Explicit branded page routes (mirrors _worker.js / _redirects).
  let file = p === '/' ? '/index.html' : p;
  if (file === '/login' || file === '/login/') file = '/login.html';
  if (file === '/admin' || file === '/admin/') file = '/admin.html';

  const full = path.join(ROOT, path.normalize(file).replace(/^(\.\.[\/\\])+/, ''));
  if (!full.startsWith(ROOT)) return send(res, 403, 'Forbidden', 'text/plain');

  fs.readFile(full, (err, data) => {
    if (!err && fs.statSync(full).isFile()) {
      return send(res, 200, data, MIME[path.extname(full).toLowerCase()] || 'application/octet-stream');
    }
    // SPA fallback
    fs.readFile(path.join(ROOT, 'index.html'), (e2, html) => {
      if (e2) return send(res, 404, 'Not found', 'text/plain');
      send(res, 200, html, 'text/html; charset=utf-8');
    });
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview running at http://127.0.0.1:${PORT}/`);
});
