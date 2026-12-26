(function () {
  'use strict';

  var SESSION_KEY = 'darksidex_auth_session';
  var DEVICE_KEY = 'darksidex_device_id';
  var form = document.getElementById('keyForm');
  var input = document.getElementById('keyInput');
  var submitBtn = document.getElementById('submitBtn');
  var btnLabel = submitBtn.querySelector('.btn-label');
  var errorBox = document.getElementById('formError');
  var deviceFpEl = document.getElementById('deviceFp');
  var copyFpBtn = document.getElementById('copyFpBtn');
  var brandLogo = document.getElementById('brandLogo');
  var brandTitle = document.getElementById('brandTitle');
  var brandTagline = document.getElementById('brandTagline');
  var footerBrand = document.getElementById('footerBrand');
  var telegramBtn = document.getElementById('telegramBtn');
  var telegramLabel = document.getElementById('telegramLabel');
  var telegramSub = document.getElementById('telegramSub');

  function readCookie(name) {
    try {
      var m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]+)'));
      return m ? decodeURIComponent(m[1]) : null;
    } catch (e) {
      return null;
    }
  }

  function saveDevice(fp) {
    try {
      localStorage.setItem(DEVICE_KEY, fp);
    } catch (e) {
      // ignore
    }
    try {
      document.cookie = DEVICE_KEY + '=' + encodeURIComponent(fp) + '; path=/; max-age=315360000; SameSite=Lax';
    } catch (e) {
      // ignore
    }
  }

  // Same fingerprint algorithm as the app bundle so the login page and the
  // interior app agree on the device binding.
  function computeDeviceFingerprint() {
    try {
      var stored = localStorage.getItem(DEVICE_KEY);
      if (stored) {
        saveDevice(stored);
        return stored;
      }
    } catch (e) {
      // ignore
    }
    var fromCookie = readCookie(DEVICE_KEY);
    if (fromCookie) {
      saveDevice(fromCookie);
      return fromCookie;
    }
    var fp = 'DX-UNKNOWN0';
    try {
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.textBaseline = 'top';
        ctx.font = '14px Arial';
        ctx.fillText('fingerprint', 2, 2);
      }
      var canvasData = canvas.toDataURL().slice(-50);
      var parts = [
        navigator.userAgent,
        navigator.language,
        screen.width + 'x' + screen.height,
        String(screen.colorDepth),
        String(new Date().getTimezoneOffset()),
        navigator.hardwareConcurrency ? String(navigator.hardwareConcurrency) : '0',
        navigator.deviceMemory ? String(navigator.deviceMemory) : '0',
        navigator.platform || '',
        canvasData,
      ];
      var hash = 0;
      var joined = parts.join('|');
      for (var i = 0; i < joined.length; i++) {
        hash = (hash << 5) - hash + joined.charCodeAt(i);
        hash |= 0;
      }
      fp = 'DX-' + Math.abs(hash).toString(36).toUpperCase().padStart(8, '0');
    } catch (e) {
      // fallback keeps valid DX-XXXXXXXX format
      fp = 'DX-' + Math.random().toString(36).slice(2, 10).toUpperCase().padStart(8, '0');
    }
    saveDevice(fp);
    return fp;
  }

  function normalizeKey(raw) {
    var s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    var groups = [];
    for (var i = 0; i < s.length; i += 4) groups.push(s.slice(i, i + 4));
    return groups.join('-');
  }

  function keyDigits(raw) {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function showError(message, ok) {
    if (!message) {
      errorBox.hidden = true;
      errorBox.textContent = '';
      errorBox.classList.remove('is-ok');
      return;
    }
    errorBox.hidden = false;
    errorBox.textContent = message;
    errorBox.classList.toggle('is-ok', !!ok);
  }

  function setLoading(loading) {
    submitBtn.disabled = loading;
    submitBtn.classList.toggle('is-loading', loading);
    btnLabel.textContent = loading ? 'Verifying…' : 'Unlock App';
    input.readOnly = loading;
  }

  function safeNext() {
    try {
      var params = new URLSearchParams(location.search);
      var next = params.get('next') || '/';
      if (next.charAt(0) !== '/' || next.charAt(1) === '/' || next.indexOf('\\') !== -1) return '/';
      return next;
    } catch (e) {
      return '/';
    }
  }

  // ---------------------------------------------------------------- config
  function applyConfig(cfg) {
    cfg = cfg || {};
    var brand = cfg.brand_name || 'ReelLens';
    brandTitle.textContent = brand;
    brandTagline.textContent = cfg.brand_tagline || 'Private reel insights & analytics';
    footerBrand.textContent = brand;
    document.title = 'Access Key · ' + brand;
    if (cfg.logo_url) {
      brandLogo.src = cfg.logo_url;
      brandLogo.onerror = function () {
        brandLogo.onerror = null;
        brandLogo.src = '/brand-logo.svg';
      };
    }
    var tg = cfg.telegram_support || 'https://t.me/your_channel';
    telegramBtn.href = tg;
    var handleMatch = tg.match(/t\.me\/([A-Za-z0-9_]+)/i);
    if (handleMatch) {
      telegramLabel.textContent = 'Get a key on Telegram';
      telegramSub.textContent = 'Message / follow @' + handleMatch[1] + ' to get your personal key.';
    } else {
      telegramLabel.textContent = 'Get a key on Telegram';
      telegramSub.textContent = 'Contact admin on Telegram to get your personal key.';
    }
  }

  function loadConfig() {
    fetch('/api/app-config', { cache: 'no-store' })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (cfg) {
        if (cfg) applyConfig(cfg);
      })
      .catch(function () {
        // keep built-in defaults
      });
  }

  // --------------------------------------------------------------- wiring
  var fp = computeDeviceFingerprint();
  deviceFpEl.textContent = fp;

  copyFpBtn.addEventListener('click', function () {
    var done = function () {
      var old = copyFpBtn.getAttribute('aria-label');
      copyFpBtn.setAttribute('aria-label', 'Copied');
      copyFpBtn.title = 'Copied!';
      setTimeout(function () {
        copyFpBtn.setAttribute('aria-label', old || 'Copy device ID');
        copyFpBtn.title = 'Copy device ID';
      }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(fp).then(done).catch(done);
    } else {
      done();
    }
  });

  input.addEventListener('input', function () {
    var start = input.selectionStart;
    var before = input.value;
    var formatted = normalizeKey(before);
    if (formatted !== before) {
      input.value = formatted;
      var pos = Math.min(formatted.length, Math.max(0, (start || formatted.length) + (formatted.length - before.length)));
      try {
        input.setSelectionRange(pos, pos);
      } catch (e) {
        // ignore
      }
    }
    input.classList.remove('is-error');
    if (!errorBox.hidden) showError('');
  });

  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit ? form.requestSubmit() : submitBtn.click();
    }
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var digits = keyDigits(input.value);
    if (digits.length !== 12) {
      input.classList.add('is-error');
      showError('Please enter the full 12-character access key (XXXX-XXXX-XXXX).');
      input.focus();
      return;
    }
    var key = normalizeKey(digits);
    input.value = key;
    showError('');
    setLoading(true);

    fetch('/api/check-key-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ key: key, deviceFingerprint: fp }),
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          return { res: res, data: data };
        });
      })
      .then(function (result) {
        var res = result.res;
        var data = result.data || {};
        if (res.ok && data.valid === true) {
          try {
            // Store ONLY the opaque session token + hint; never the plaintext key.
            window.__REELLENS_APP__.setSession({
              token: data.session_token,
              keyHint: data.key_hint || '',
              deviceFingerprint: fp,
              loginAt: new Date().toISOString(),
            });
            saveDevice(fp);
          } catch (e) {
            // ignore storage errors; server cookie still works
          }
          showError('Key verified! Opening app…', true);
          btnLabel.textContent = 'Opening…';
          setTimeout(function () {
            location.replace(safeNext());
          }, 280);
          return;
        }
        var message = data.error || 'Login failed. Please try again.';
        if (data.code === 'device_limit') {
          message =
            'This key is already active on another device. Ask admin to reset the device or contact us on Telegram.';
        } else if (data.code === 'expired') {
          message = 'This access key has expired. Contact admin on Telegram to renew it.';
        } else if (data.code === 'deactivated') {
          message = 'This access key has been deactivated. Contact admin on Telegram.';
        }
        showError(message);
        input.classList.add('is-error');
        setLoading(false);
        input.focus();
      })
      .catch(function () {
        showError('Could not reach the server. Check your connection and try again.');
        input.classList.add('is-error');
        setLoading(false);
      });
  });

  loadConfig();
  setTimeout(function () {
    try {
      input.focus({ preventScroll: true });
    } catch (e) {
      input.focus();
    }
  }, 140);
})();
