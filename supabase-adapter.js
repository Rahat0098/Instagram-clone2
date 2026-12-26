// ReelLens Gateway — Supabase Edge Function adapter (Phase 4)
// Loaded BEFORE the React bundle and login/admin scripts.
// - Removes legacy plaintext key / shared admin token artifacts from localStorage.
// - Rewrites legacy /api/* fetches to Supabase Edge Functions.
// - Holds ONLY the opaque app session token (never the plaintext license key).
(function () {
  'use strict';

  var cfg = window.__REELLENS_CONFIG__ || {};
  var BASE = (cfg.SUPABASE_URL || '') + '/functions/v1';
  var ANON = cfg.SUPABASE_ANON_KEY || '';
  var APP_SESSION_STORAGE = 'reellens_app_session';

  // Purge legacy plaintext key and old shared-admin artifacts on every load.
  try {
    ['darksidex_auth_session', 'darksidex_logged_out_keys', 'darksidex_manual_logout',
     'reellens_admin_token', 'admin_token'].forEach(function (k) {
      localStorage.removeItem(k);
    });
  } catch (e) { /* ignore */ }

  var memorySession = null;
  var LEGACY_SESSION_KEY = 'darksidex_auth_session';

  // Compatibility shim for the captured React bundle: it checks
  // localStorage['darksidex_auth_session'] for {key, deviceFingerprint}.
  // We return an in-memory, non-sensitive view derived from the opaque
  // session token and NEVER persist a plaintext key to localStorage again.
  var nativeGetItem = Storage.prototype.getItem;
  var nativeSetItem = Storage.prototype.setItem;
  var nativeRemoveItem = Storage.prototype.removeItem;

  Storage.prototype.getItem = function (key) {
    if (key === LEGACY_SESSION_KEY && memorySession) {
      return JSON.stringify({
        key: memorySession.keyHint ? '••••-••••-' + memorySession.keyHint : 'SESSION',
        deviceFingerprint: memorySession.deviceFingerprint,
        loginAt: memorySession.loginAt,
      });
    }
    return nativeGetItem.call(this, key);
  };
  Storage.prototype.setItem = function (key, value) {
    if (key === LEGACY_SESSION_KEY) {
      // Discard any plaintext key write; the opaque session is captured from
      // the /check-key-status response by the fetch wrapper below.
      return;
    }
    return nativeSetItem.call(this, key, value);
  };
  Storage.prototype.removeItem = function (key) {
    if (key === LEGACY_SESSION_KEY) {
      memorySession = null;
      try { sessionStorage.removeItem(APP_SESSION_STORAGE); } catch (e) { /* ignore */ }
    }
    return nativeRemoveItem.call(this, key);
  };

  function getSession() {
    if (memorySession) return memorySession;
    try {
      var raw = sessionStorage.getItem(APP_SESSION_STORAGE);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (s && /^[0-9a-f]{64}$/.test(s.token || '')) {
        memorySession = s;
        return s;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function setSession(s) {
    memorySession = s && /^[0-9a-f]{64}$/.test(s.token || '') ? {
      token: s.token,
      keyHint: s.keyHint || '',
      deviceFingerprint: s.deviceFingerprint || '',
      loginAt: s.loginAt || new Date().toISOString(),
    } : null;
    try {
      if (memorySession) sessionStorage.setItem(APP_SESSION_STORAGE, JSON.stringify(memorySession));
      else sessionStorage.removeItem(APP_SESSION_STORAGE);
    } catch (e) { /* ignore */ }
    return memorySession;
  }

  function clearSession() {
    memorySession = null;
    try { sessionStorage.removeItem(APP_SESSION_STORAGE); } catch (e) { /* ignore */ }
  }

  function disabledResponse(status, code, message) {
    return Promise.resolve(new Response(JSON.stringify({ ok: false, code: code, error: message }), {
      status: status,
      headers: { 'Content-Type': 'application/json' },
    }));
  }

  function pathOf(input) {
    try {
      var raw = typeof input === 'string' ? input : input && input.url ? input.url : String(input);
      return new URL(raw, window.location.origin).pathname;
    } catch (e) {
      return '';
    }
  }

  function rewrite(rawPath, init) {
    var qIdx = rawPath.indexOf('?');
    var path = qIdx === -1 ? rawPath : rawPath.slice(0, qIdx);
    var search = qIdx === -1 ? '' : rawPath.slice(qIdx);
    var nativeInit = Object.assign({}, init || {});
    var headers = new Headers(nativeInit.headers || {});
    headers.set('apikey', ANON);
    nativeInit.credentials = 'omit';
    nativeInit.cache = 'no-store';

    if (path === '/api/telegram') return null; // 204 no-op, never contact old operator
    if (path === '/api/tg-get-key') return disabledResponse(403, 'disabled', 'Automatic key delivery is disabled.');
    if (path === '/api/register-payment-contact') return disabledResponse(501, 'disabled', 'Payment contact registration is disabled.');
    if (path === '/api/upload-media') return disabledResponse(501, 'disabled', 'Media upload is disabled.');

    var target = BASE;
    if (path.indexOf('/api/admin') === 0) {
      target += '/admin-api';
      target += path === '/api/admin-logs' ? '/logs' : path.slice('/api/admin'.length);
      var adminAuth = window.__REELLENS_AUTH__ && window.__REELLENS_AUTH__.getAccessToken();
      if (adminAuth) headers.set('Authorization', 'Bearer ' + adminAuth);
      nativeInit.headers = headers;
      return new URL(target + search).toString();
    }

    var s = getSession();
    // The React bundle re-checks its in-memory legacy session; resolve using
    // the opaque token instead of ever resending a plaintext license key.
    var routePath = (path === '/api/check-key-status' && s) ? '/api/key-status' : path;
    target += '/app-api' + routePath.replace(/^\/api/, '');
    // Send the public anon key as Bearer JWT as well so app-api works whether
    // deployed with verify_jwt=false (recommended) or Supabase's default true.
    if (ANON && !headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + ANON);
    if (routePath !== '/api/check-key-status' && s) headers.set('X-App-Session', s.token);
    nativeInit.headers = headers;
    return new URL(target + search).toString();
  }

  var nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var raw = typeof input === 'string' ? input : input && input.url ? input.url : String(input);
    var pathname;
    var search = '';
    try {
      var u = new URL(raw, window.location.origin);
      pathname = u.pathname;
      search = u.search;
    } catch (e) {
      return nativeFetch(input, init);
    }
    if (pathname.indexOf('/api/') !== 0) return nativeFetch(input, init);
    if (pathname === '/api/telegram') {
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    var result = rewrite(pathname + search, init);
    if (result && typeof result.then === 'function') return result;
    if (!result) return Promise.resolve(new Response(null, { status: 404 }));
    var method = (init && init.method) || (typeof input === 'object' && input && input.method) || 'GET';
    return nativeFetch(result, Object.assign({}, init, { method: method }));
  };

  window.__REELLENS_APP__ = {
    config: cfg,
    apiBase: BASE,
    getSession: getSession,
    setSession: setSession,
    clearSession: clearSession,
    // Restore the tab session NOW, before the app bundle's boot gate reads
    // localStorage['darksidex_auth_session']. Without this the gate sees no
    // session (memorySession is still null on a fresh page load) and bounces
    // the user back to the key screen even though /check-key-status succeeded.
    boot: getSession(),
    purgeLegacy: function () {
      try {
        ['darksidex_auth_session', 'darksidex_logged_out_keys', 'darksidex_manual_logout']
          .forEach(function (k) { localStorage.removeItem(k); });
      } catch (e) { /* ignore */ }
    },
  };
})();
