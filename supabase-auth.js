// ReelLens Gateway — Supabase Auth client for individual admins (MFA-ready).
// Uses only public SUPABASE_URL + SUPABASE_ANON_KEY. No shared admin password.
// Tokens are tab-scoped in sessionStorage (never localStorage).
(function () {
  'use strict';

  var cfg = window.__REELLENS_CONFIG__ || {};
  var AUTH_URL = (cfg.SUPABASE_URL || '') + '/auth/v1';
  var ANON = cfg.SUPABASE_ANON_KEY || '';
  var KEY = 'reellens_admin_session';

  var session = null;

  function readStored() {
    try {
      var raw = sessionStorage.getItem(KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      return s && s.access_token && s.refresh_token ? s : null;
    } catch (e) { return null; }
  }

  function save(s) {
    session = s;
    try {
      if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
      else sessionStorage.removeItem(KEY);
    } catch (e) { /* ignore */ }
    return s;
  }

  function authFetch(path, opts) {
    var o = Object.assign({ cache: 'no-store' }, opts || {});
    var h = new Headers(o.headers || {});
    h.set('apikey', ANON);
    o.headers = h;
    return fetch(AUTH_URL + path, o);
  }

  async function parse(r) {
    var data = {};
    try { data = await r.json(); } catch (e) { /* ignore */ }
    if (!r.ok) throw new Error(data.error_description || data.msg || data.error || ('Auth failed (' + r.status + ')'));
    return data;
  }

  function getAccessToken() {
    if (session && session.expires_at && Date.now() < session.expires_at - 60_000) {
      return session.access_token;
    }
    return null;
  }

  async function refresh() {
    var stored = session || readStored();
    if (!stored || !stored.refresh_token) return null;
    var data = await parse(await authFetch('/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: stored.refresh_token }),
    }));
    return save({
      access_token: data.access_token,
      refresh_token: data.refresh_token || stored.refresh_token,
      expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      user: data.user,
    });
  }

  async function boot() {
    var stored = readStored();
    if (!stored) return null;
    session = stored;
    if (!getAccessToken()) {
      try { return await refresh(); } catch (e) { save(null); return null; }
    }
    return session;
  }

  async function signIn(email, password) {
    var data = await parse(await authFetch('/token?grant_type=password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password }),
    }));
    return save({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      user: data.user,
    });
  }

  async function getUser() {
    var token = await ensureToken();
    if (!token) return null;
    return await parse(await authFetch('/user', {
      headers: { Authorization: 'Bearer ' + token },
    }));
  }

  async function ensureToken() {
    if (getAccessToken()) return getAccessToken();
    var s = await refresh();
    return s ? s.access_token : null;
  }

  async function mfaChallenge() {
    var token = await ensureToken();
    if (!token) throw new Error('Admin login required.');
    var factors = await parse(await authFetch('/mfa/factors/list', {
      headers: { Authorization: 'Bearer ' + token },
    }));
    var factor = factors && factors[0];
    if (!factor) throw new Error('No MFA factor is enrolled for this admin account.');
    var challenge = await parse(await authFetch('/mfa/factors/' + encodeURIComponent(factor.id) + '/challenge', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}',
    }));
    return { factorId: factor.id, challengeId: challenge.id };
  }

  async function mfaVerify(code, challenge) {
    var token = await ensureToken();
    if (!token || !challenge) throw new Error('Start MFA verification first.');
    var data = await parse(await authFetch('/mfa/factors/' + encodeURIComponent(challenge.factorId) + '/verify', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ challenge_id: challenge.challengeId, code: String(code || '').trim() }),
    }));
    if (session) {
      session.access_token = data.access_token || session.access_token;
      session.refresh_token = data.refresh_token || session.refresh_token;
      session.user = data.user || session.user;
      save(session);
    }
    return data;
  }

  async function mfaEnroll() {
    var token = await ensureToken();
    if (!token) throw new Error('Admin login required.');
    return await parse(await authFetch('/mfa/factors/enroll', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ factor_type: 'totp', issuer: 'ReelLens' }),
    }));
  }

  async function recover(email) {
    return await parse(await authFetch('/recover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email,
        redirect_to: window.location.origin + '/admin.html',
      }),
    }));
  }

  async function changePassword(password) {
    var token = await ensureToken();
    if (!token) throw new Error('Admin login required.');
    return await parse(await authFetch('/user', {
      method: 'PUT',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: password }),
    }));
  }

  async function signOut() {
    var token = getAccessToken();
    if (token) {
      try {
        await authFetch('/logout', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token },
        });
      } catch (e) { /* still clear local state */ }
    }
    save(null);
  }

  window.__REELLENS_AUTH__ = {
    boot: boot,
    signIn: signIn,
    signOut: signOut,
    getUser: getUser,
    recover: recover,
    changePassword: changePassword,
    mfaEnroll: mfaEnroll,
    mfaChallenge: mfaChallenge,
    mfaVerify: mfaVerify,
    getAccessToken: getAccessToken,
  };
})();
