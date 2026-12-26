(function () {
  'use strict';

  // Injected into the app shell before the app bundle.
  //  1. Logout goes straight to our /login (no flash of the old login screen).
  //  2. Invalid / deleted / expired keys show a liquid-glass lock popup instead
  //     of the captured app's own login screen.
  if (typeof window.fetch !== 'function') return;

  var nativeFetch = window.fetch.bind(window);
  var SESSION_KEY = 'darksidex_auth_session';
  var MANUAL_LOGOUT = 'darksidex_manual_logout';
  var blocked = false;
  var polling = false;
  var configPromise = null;

  function pathOf(input) {
    try {
      var raw = typeof input === 'string' ? input : input && input.url ? input.url : String(input);
      return new URL(raw, window.location.origin).pathname;
    } catch (e) {
      return '';
    }
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function readSession() {
    return window.__REELLENS_APP__ ? window.__REELLENS_APP__.getSession() : null;
  }

  function clearAuthState() {
    if (window.__REELLENS_APP__) window.__REELLENS_APP__.clearSession();
    try {
      localStorage.removeItem(SESSION_KEY);
      localStorage.setItem(MANUAL_LOGOUT, String(Date.now()));
    } catch (e) {
      // ignore
    }
  }

  function loadConfig() {
    if (!configPromise) {
      configPromise = nativeFetch('/api/app-config', { cache: 'no-store' })
        .then(function (r) {
          return r.ok ? r.json() : {};
        })
        .catch(function () {
          return {};
        });
    }
    return configPromise;
  }

  function telegramHref(value) {
    var raw = String(value || '').trim();
    if (!raw) return 'https://t.me/your_channel';
    if (/^https?:\/\//i.test(raw)) return raw;
    if (/^t\.me\//i.test(raw)) return 'https://' + raw;
    var handle = raw.replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '');
    return handle ? 'https://t.me/' + handle : 'https://t.me/your_channel';
  }

  function telegramHandle(href) {
    var m = String(href || '').match(/t\.me\/([A-Za-z0-9_]+)/i);
    return m ? '@' + m[1] : 'Telegram';
  }

  // ------------------------------------------------------------ popup styles
  function injectStyles() {
    if (document.getElementById('rlk-glass-style')) return;
    var style = document.createElement('style');
    style.id = 'rlk-glass-style';
    style.textContent = [
      'html.rlk-locked, html.rlk-locked body{overflow:hidden!important;}',
      '.rlk-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:22px;background:rgba(0,0,0,.74);backdrop-filter:blur(16px) saturate(.55);-webkit-backdrop-filter:blur(16px) saturate(.55);animation:rlkFade .22s ease both;}',
      '@keyframes rlkFade{from{opacity:0}to{opacity:1}}',
      '.rlk-glass{position:relative;width:min(100%,392px);padding:30px 24px 22px;border-radius:30px;overflow:hidden;text-align:center;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;background:radial-gradient(circle at 84% 3%,rgba(255,255,255,.85) 0 1px,transparent 4px),radial-gradient(circle at 10% 98%,rgba(255,255,255,.65) 0 1px,transparent 4px),linear-gradient(118deg,transparent 0 37%,rgba(255,255,255,.055) 46%,transparent 56%),radial-gradient(120% 80% at 12% 0%,rgba(255,255,255,.18),transparent 46%),radial-gradient(100% 70% at 100% 100%,rgba(255,255,255,.09),transparent 50%),linear-gradient(155deg,#3d3d3d 0%,#1a1a1a 30%,#080808 58%,#151515 82%,#292929 100%);border:1px solid rgba(255,255,255,.2);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),inset 0 -1px 0 rgba(255,255,255,.24),inset 1px 0 0 rgba(255,255,255,.1),0 40px 100px rgba(0,0,0,.88),0 0 0 1px rgba(255,255,255,.05);animation:rlkPop .32s cubic-bezier(.2,.85,.25,1) both;}',
      '.rlk-glass::before{content:"";position:absolute;inset:0;border-radius:inherit;padding:1.2px;pointer-events:none;background:linear-gradient(135deg,rgba(255,255,255,.95),rgba(255,255,255,.12) 20%,transparent 42%,transparent 62%,rgba(255,255,255,.14) 78%,rgba(255,255,255,.8));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;opacity:.72;}',
      '@keyframes rlkPop{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}',
      '.rlk-icon{width:66px;height:66px;margin:0 auto 18px;display:flex;align-items:center;justify-content:center;border-radius:22px;background:radial-gradient(120% 120% at 20% 0%,rgba(255,255,255,.28),rgba(255,255,255,.04) 55%),linear-gradient(155deg,#2e2e2e,#0a0a0a);border:1px solid rgba(255,255,255,.24);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),inset 0 -1px 0 rgba(255,255,255,.12),0 18px 36px rgba(0,0,0,.55);color:#fff;}',
      '.rlk-eyebrow{font-size:10.5px;font-weight:800;letter-spacing:2.2px;text-transform:uppercase;color:rgba(255,255,255,.48);margin-bottom:8px;}',
      '.rlk-title{margin:0;font-size:25px;line-height:1.16;font-weight:800;letter-spacing:-.5px;color:#fff;}',
      '.rlk-text{margin:12px auto 0;max-width:300px;font-size:13.5px;line-height:1.58;color:rgba(255,255,255,.66);}',
      '.rlk-line{height:1px;margin:20px 0 16px;background:linear-gradient(90deg,transparent,rgba(255,255,255,.2),transparent);}',
      '.rlk-btn{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;min-height:50px;padding:12px 16px;border-radius:17px;font-family:inherit;font-size:14px;font-weight:800;letter-spacing:.1px;text-decoration:none;cursor:pointer;transition:transform .16s ease,filter .16s ease,background .16s ease;}',
      '.rlk-btn:active{transform:scale(.985);}',
      '.rlk-btn-primary{color:#050505;border:1px solid rgba(255,255,255,.55);background:linear-gradient(145deg,#fff 0%,#e9e9e9 42%,#c9c9c9 58%,#fbfbfb 100%);box-shadow:inset 0 1px 0 #fff,inset 0 -1px 0 rgba(0,0,0,.2),0 14px 30px rgba(255,255,255,.13),0 12px 26px rgba(0,0,0,.5);}',
      '.rlk-btn-primary:hover{filter:brightness(1.04);transform:translateY(-1px);}',
      '.rlk-btn-ghost{margin-top:9px;color:rgba(255,255,255,.78);border:1px solid rgba(255,255,255,.16);background:linear-gradient(145deg,rgba(255,255,255,.11),rgba(255,255,255,.025));box-shadow:inset 0 1px 0 rgba(255,255,255,.22);}',
      '.rlk-btn-ghost:hover{background:linear-gradient(145deg,rgba(255,255,255,.17),rgba(255,255,255,.05));color:#fff;}',
      '.rlk-meta{margin-top:15px;display:flex;align-items:center;justify-content:center;gap:7px;font-size:11px;letter-spacing:.35px;color:rgba(255,255,255,.38);}',
      '.rlk-meta code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;letter-spacing:.7px;color:rgba(255,255,255,.6);}',
      '.rlk-spark{width:5px;height:5px;border-radius:50%;background:rgba(255,255,255,.55);box-shadow:0 0 8px rgba(255,255,255,.7);}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function blockCopy(data) {
    var code = String((data && data.code) || 'invalid_key');
    var reason = String((data && data.reason) || '');
    if (code === 'expired') {
      return {
        eyebrow: 'Access expired',
        title: 'Your key has expired',
        text: 'Your access key is no longer valid. Contact admin on Telegram to renew your key and continue using the app.'
      };
    }
    if (code === 'invalid_key') {
      return {
        eyebrow: 'Access removed',
        title: 'Your key has been deleted',
        text: 'This access key has been removed by the admin. Contact admin on Telegram to get a new key.'
      };
    }
    if (code === 'deactivated') {
      if (reason === 'paused') {
        return {
          eyebrow: 'Access paused',
          title: 'Your key is paused',
          text: 'This access key has been paused by the admin. Contact admin on Telegram to reactivate it.'
        };
      }
      if (reason === 'user_disabled') {
        return {
          eyebrow: 'Access disabled',
          title: 'Your account is disabled',
          text: 'Your user account has been disabled by the admin. Contact admin on Telegram for help.'
        };
      }
      return {
        eyebrow: 'Access revoked',
        title: 'Your key is no longer active',
        text: 'This access key has been deactivated by the admin. Contact admin on Telegram to get a new key.'
      };
    }
    if (code === 'device_limit' || code === 'device_not_bound' || code === 'invalid_device') {
      return {
        eyebrow: 'Device mismatch',
        title: 'Key is not active on this device',
        text: 'This access key is not registered on this device anymore. Contact admin on Telegram to reset your device.'
      };
    }
    return {
      eyebrow: 'Access blocked',
      title: 'Your key is no longer valid',
      text: 'This access key cannot be used right now. Contact admin on Telegram for a new key.'
    };
  }

  function telegramIcon() {
    return '<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M21.6 3.4 2.9 10.7c-1 .4-1 1.8.1 2.2l4.7 1.5 1.8 5.4c.3.9 1.5 1.1 2.1.4l2.5-2.7 4.7 3.5c.8.6 1.9.1 2.1-.9l3-14.6c.2-1.1-.9-2-2.3-1.5Zm-4.4 4.4-7.7 6.7c-.2.2-.3.4-.3.6l-.2 2.3-1.2-3.6 9.4-6Z"/></svg>';
  }

  function showBlocked(data) {
    if (blocked) return;
    blocked = true;
    var copy = blockCopy(data || {});
    var session = readSession();
    var fp = session ? session.deviceFingerprint : '';

    function render(cfg, mount) {
      injectStyles();
      var tg = telegramHref(cfg && cfg.telegram_support);
      var brand = (cfg && cfg.brand_name) || 'ReelLens';
      var overlay = document.createElement('div');
      overlay.className = 'rlk-overlay';
      overlay.id = 'rlk-block-overlay';
      overlay.innerHTML =
        '<div class="rlk-glass" role="dialog" aria-modal="true" aria-labelledby="rlk-title">' +
        '<div class="rlk-icon">' +
        '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<rect x="4" y="10.5" width="16" height="10.5" rx="2.6"></rect>' +
        '<path d="M8 10.5V7.8a4 4 0 0 1 7.6-1.7"></path>' +
        '<circle cx="12" cy="15.8" r="1.3" fill="currentColor" stroke="none"></circle>' +
        '</svg></div>' +
        '<div class="rlk-eyebrow">' + esc(copy.eyebrow) + '</div>' +
        '<h2 class="rlk-title" id="rlk-title">' + esc(copy.title) + '</h2>' +
        '<p class="rlk-text">' + esc(copy.text) + '</p>' +
        '<div class="rlk-line"></div>' +
        '<a class="rlk-btn rlk-btn-primary" href="' + esc(tg) + '" target="_blank" rel="noopener noreferrer">' +
        telegramIcon() + '<span>Contact ' + esc(telegramHandle(tg)) + '</span></a>' +
        '<button type="button" class="rlk-btn rlk-btn-ghost" id="rlk-login-btn">Back to login</button>' +
        '<div class="rlk-meta"><span class="rlk-spark"></span><span>' +
        esc(brand) + (fp ? ' · <code>' + esc(fp) + '</code>' : '') +
        '</span></div>' +
        '</div>';
      mount.appendChild(overlay);
      document.documentElement.classList.add('rlk-locked');
      var loginBtn = overlay.querySelector('#rlk-login-btn');
      if (loginBtn) {
        loginBtn.addEventListener('click', function () {
          var s = readSession();
          var done = function () {
            clearAuthState();
            try {
              window.location.replace('/login');
            } catch (e) {
              window.location.href = '/login';
            }
          };
          if (s) {
            try {
              // Opaque session header is attached by supabase-adapter.js.
              nativeFetch('/api/logout-device', {
                method: 'POST',
                keepalive: true
              }).catch(function () {}).then(done);
              setTimeout(done, 1200);
            } catch (e) {
              done();
            }
          } else {
            done();
          }
        });
      }
    }

    function mountWithConfig() {
      loadConfig().then(function (cfg) {
        if (document.body) {
          render(cfg, document.body);
        } else {
          document.addEventListener('DOMContentLoaded', function () {
            render(cfg, document.body);
          });
        }
      });
    }
    mountWithConfig();
  }

  // --------------------------------------------------------------- polling
  function pollStatus() {
    if (blocked || polling) return;
    var session = readSession();
    if (!session) return;
    polling = true;
    nativeFetch('/api/key-status', {
      method: 'POST',
      cache: 'no-store'
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; });
      })
      .then(function (data) {
        if (data && data.valid === false) showBlocked(data);
      })
      .catch(function () {
        // network hiccup: try again on the next tick
      })
      .then(function () {
        polling = false;
      });
  }

  setInterval(pollStatus, 2000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) pollStatus();
  });
  window.addEventListener('focus', pollStatus);
  window.addEventListener('online', pollStatus);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', pollStatus);
  } else {
    pollStatus();
  }

  // ------------------------------------------------------------ fetch hooks
  window.fetch = function (input, init) {
    var path = pathOf(input);

    if (path === '/api/logout-device') {
      var opts = {};
      try {
        opts = Object.assign({}, init || {});
      } catch (e) {
        opts = init || {};
      }
      opts.keepalive = true;
      // Never resolve: the app's logout handler waits for this fetch before
      // clearing state and reloading, which would briefly render the old
      // built-in login screen. We navigate to our own login page instead.
      nativeFetch(input, opts)
        .catch(function () {})
        .then(function () {
          clearAuthState();
          try {
            window.location.replace('/login');
          } catch (e) {
            window.location.href = '/login';
          }
        });
      return new Promise(function () {});
    }

    if (path === '/api/check-key-status') {
      return nativeFetch(input, init).then(function (res) {
        var clone;
        try {
          clone = res.clone();
        } catch (e) {
          return res;
        }
        return clone
          .json()
          .then(function (data) {
            if (data && data.valid === false) {
              showBlocked(data);
              // Keep the app waiting so it cannot swap to its old login UI.
              return new Promise(function () {});
            }
            return res;
          })
          .catch(function () {
            return res;
          });
      });
    }

    return nativeFetch(input, init);
  };
})();
