// Preview-only 3-second hold editor for story profiles and post cards.
// Text editor matches the Reel Insights bottom-sheet style; image editor has
// an Upload button. All edits persist in localStorage only.
(function () {
  'use strict';

  var STORE = 'ig_hold_edits_v1';
  var OLD_STORE = 'ig_double_tap_edits_v1';
  var edits = {};

  // Disable Android's native text-selection / Copy popup on editable text.
  var noSelect = document.createElement('style');
  noSelect.textContent = [
    'article, article *,',
    'div.animate-fade-in, div.animate-fade-in * {',
    '  -webkit-user-select: none !important;',
    '  user-select: none !important;',
    '  -webkit-touch-callout: none !important;',
    '}'
  ].join('\n');
  (document.head || document.documentElement).appendChild(noSelect);
  try { edits = JSON.parse(localStorage.getItem(STORE) || localStorage.getItem(OLD_STORE) || '{}') || {}; } catch (e) { edits = {}; }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(edits)); } catch (e) {}
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function postArticle(el) {
    var a = el && el.closest ? el.closest('article') : null;
    if (!a || !a.querySelector('img[alt="Post"]')) return null;
    return a;
  }

  function postKey(article) {
    var img = article.querySelector('img[alt="Post"]');
    if (!img) return null;
    if (!img.dataset.origSrc) img.dataset.origSrc = img.getAttribute('src') || '';
    return img.dataset.origSrc;
  }

  function findTarget(el) {
    if (!el || !el.closest) return null;

    var storyImg = el.closest('img.h-\\[70px\\]');
    if (storyImg && storyImg.closest('button')) {
      var sname = storyImg.getAttribute('alt') || '';
      if (!storyImg.dataset.origSrc) storyImg.dataset.origSrc = storyImg.getAttribute('src') || '';
      return {
        kind: 'image', key: 'storyAvatar:' + sname,
        label: 'Story profile image · ' + sname,
        current: edits['storyAvatar:' + sname] || storyImg.dataset.origSrc
      };
    }
    var storyLabel = el.closest('span.w-\\[86px\\]');
    if (storyLabel && storyLabel.closest('button')) {
      var si = storyLabel.closest('button').querySelector('img.h-\\[70px\\]');
      var sn = si ? (si.getAttribute('alt') || '') : storyLabel.textContent.trim();
      return {
        kind: 'text', key: 'storyName:' + sn,
        label: 'Story profile name',
        current: edits['storyName:' + sn] != null ? edits['storyName:' + sn] : storyLabel.textContent.trim()
      };
    }

    var article = postArticle(el);
    if (!article) return null;
    var pk = postKey(article);
    if (!pk) return null;

    if (el.closest('img.h-\\[32px\\]') && article.contains(el.closest('img.h-\\[32px\\]'))) {
      var av = el.closest('img.h-\\[32px\\]');
      if (!av.dataset.origSrc) av.dataset.origSrc = av.getAttribute('src') || '';
      return {
        kind: 'image', key: 'postAvatar:' + pk,
        label: 'Post profile picture', current: edits['postAvatar:' + pk] || av.dataset.origSrc
      };
    }

    var userBtn = el.closest('button.text-\\[13px\\].font-semibold');
    if (userBtn && article.contains(userBtn)) {
      var uk = 'postUsername:' + pk;
      return {
        kind: 'text', key: uk, label: 'Post username',
        current: edits[uk] != null ? edits[uk] : userBtn.textContent.trim()
      };
    }

    var media = el.closest('div.relative.select-none');
    if (media && article.contains(media) && (el.tagName === 'IMG' || el.tagName === 'VIDEO' || el === media)) {
      var mi = media.querySelector('img[alt="Post"]');
      return {
        kind: 'image', key: 'postImage:' + pk,
        label: 'Post image', current: edits['postImage:' + pk] || (mi ? (mi.dataset.origSrc || mi.getAttribute('src')) : '')
      };
    }

    var span = el.closest('span.text-\\[13px\\].font-medium');
    if (span) {
      var row = span.closest('div.flex.items-center.gap-3.px-3');
      if (row && article.contains(row)) {
        var spans = Array.prototype.slice.call(row.querySelectorAll(':scope > button > span'));
        var idx = spans.indexOf(span);
        var fields = ['Likes', 'Comments', 'Reposts', 'Shares'];
        if (idx >= 0 && idx < fields.length) {
          var field = fields[idx];
          var fk = 'post' + field + ':' + pk;
          return {
            kind: 'text', key: fk, label: 'Post ' + field.toLowerCase(),
            current: edits[fk] != null ? edits[fk] : span.textContent.trim()
          };
        }
      }
    }

    var cap = el.closest('p.leading-\\[18px\\]');
    if (cap && article.contains(cap)) {
      return {
        kind: 'text', key: 'postTitle:' + pk, label: 'Post title / caption',
        current: edits['postTitle:' + pk] != null ? edits['postTitle:' + pk] : cap.textContent.trim()
      };
    }

    var commentsLine = el.closest('button.mt-1.text-\\[13px\\]');
    if (commentsLine && article.contains(commentsLine)) {
      var ck = 'postCommentsLine:' + pk;
      return {
        kind: 'text', key: ck, label: 'Comments link',
        current: edits[ck] != null ? edits[ck] : commentsLine.textContent.trim()
      };
    }

    var time = el.closest('p.mt-0\\.5.text-\\[10px\\]');
    if (time && article.contains(time)) {
      return {
        kind: 'text', key: 'postTime:' + pk, label: 'Post age',
        current: edits['postTime:' + pk] != null ? edits['postTime:' + pk] : time.textContent.trim()
      };
    }

    return null;
  }

  var applying = false;
  function applyOverrides() {
    if (applying) return;
    applying = true;
    try {
      document.querySelectorAll('img.h-\\[70px\\]').forEach(function (img) {
        var name = img.getAttribute('alt') || '';
        if (!img.dataset.origSrc) img.dataset.origSrc = img.getAttribute('src') || '';
        var v = edits['storyAvatar:' + name];
        if (v) {
          if (img.getAttribute('src') !== v) img.setAttribute('src', v);
          delete img.dataset.fallback;
        }
      });
      document.querySelectorAll('span.w-\\[86px\\]').forEach(function (span) {
        var btn = span.closest('button');
        var img = btn && btn.querySelector('img.h-\\[70px\\]');
        var name = img ? (img.getAttribute('alt') || '') : span.textContent.trim();
        var v = edits['storyName:' + name];
        if (v != null && span.textContent !== v) span.textContent = v;
      });

      document.querySelectorAll('article').forEach(function (article) {
        var main = article.querySelector('img[alt="Post"]');
        if (!main) return;
        if (!main.dataset.origSrc) main.dataset.origSrc = main.getAttribute('src') || '';
        var pk = main.dataset.origSrc;
        var k;

        k = 'postImage:' + pk;
        if (edits[k] && main.getAttribute('src') !== edits[k]) {
          main.setAttribute('src', edits[k]);
          main.style.opacity = '1';
        }
        var av = article.querySelector('img.h-\\[32px\\]');
        k = 'postAvatar:' + pk;
        if (av) {
          if (!av.dataset.origSrc) av.dataset.origSrc = av.getAttribute('src') || '';
          if (edits[k] && av.getAttribute('src') !== edits[k]) {
            av.setAttribute('src', edits[k]);
            delete av.dataset.fallback;
          }
        }
        var userBtn = article.querySelector('button.text-\\[13px\\].font-semibold');
        k = 'postUsername:' + pk;
        if (userBtn && edits[k] != null && userBtn.textContent !== edits[k]) userBtn.textContent = edits[k];

        var cap = article.querySelector('p.leading-\\[18px\\]');
        k = 'postTitle:' + pk;
        if (cap && edits[k] != null) {
          var parts = edits[k].trim().split(/\s+/);
          var user = parts.shift() || '';
          var rest = parts.join(' ');
          var want = '<span class="font-semibold">' + esc(user) + '</span> ' + esc(rest);
          if (cap.innerHTML !== want) cap.innerHTML = want;
        }
        var row = article.querySelector('div.flex.items-center.gap-3.px-3');
        if (row) {
          var fields = ['Likes', 'Comments', 'Reposts', 'Shares'];
          var spans = Array.prototype.slice.call(row.querySelectorAll(':scope > button > span'));
          spans.forEach(function (sp, idx) {
            k = 'post' + fields[idx] + ':' + pk;
            if (edits[k] != null && sp.textContent !== edits[k]) sp.textContent = edits[k];
          });
        }
        var commentsLine = article.querySelector('button.mt-1.text-\\[13px\\]');
        k = 'postCommentsLine:' + pk;
        if (commentsLine && edits[k] != null && commentsLine.textContent !== edits[k]) commentsLine.textContent = edits[k];

        var time = article.querySelector('p.mt-0\\.5.text-\\[10px\\]');
        k = 'postTime:' + pk;
        if (time && edits[k] != null && time.textContent !== edits[k]) time.textContent = edits[k];
      });
    } finally {
      applying = false;
    }
  }

  // ---- editors ----
  var modal = null;
  function closeModal() {
    if (modal && modal.parentNode) modal.parentNode.removeChild(modal);
    modal = null;
  }

  function addResetButton(parent, t) {
    if (edits[t.key] == null) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Reset to original';
    b.style.cssText = 'background:none;border:0;color:#8e8e8e;font-size:13px;padding:8px;cursor:pointer;text-decoration:underline';
    b.addEventListener('click', function () {
      delete edits[t.key];
      save();
      applyOverrides();
      closeModal();
    });
    parent.appendChild(b);
  }

  // Text editor: Reel Insights style bottom sheet (title / grey input / blue Done).
  function openTextEditor(t) {
    closeModal();
    modal = document.createElement('div');
    modal.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif';
    modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });

    var sheet = document.createElement('div');
    sheet.style.cssText = 'width:100%;background:#fff;border-radius:18px 18px 0 0;padding:20px 18px 26px;box-shadow:0 -8px 30px rgba(0,0,0,.18);box-sizing:border-box';
    var title = document.createElement('div');
    title.style.cssText = 'text-align:center;font-size:18px;font-weight:700;margin-bottom:18px';
    title.textContent = t.label.charAt(0).toUpperCase() + t.label.slice(1);
    sheet.appendChild(title);

    var input = document.createElement('input');
    input.type = 'text';
    input.value = t.current || '';
    input.style.cssText = 'width:100%;box-sizing:border-box;background:#f1f1f1;border:0;border-radius:12px;padding:14px 16px;font-size:17px;text-align:center;color:#111;outline:none;margin-bottom:14px';
    sheet.appendChild(input);

    function commit() {
      edits[t.key] = input.value;
      save();
      applyOverrides();
      closeModal();
    }
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); commit(); } });

    var done = document.createElement('button');
    done.type = 'button';
    done.textContent = 'Done';
    done.style.cssText = 'width:100%;border:0;border-radius:10px;background:#0095f6;color:#fff;font-size:16px;font-weight:700;padding:12px;cursor:pointer';
    done.addEventListener('click', commit);
    sheet.appendChild(done);

    var foot = document.createElement('div');
    foot.style.cssText = 'text-align:center;margin-top:4px';
    addResetButton(foot, t);
    sheet.appendChild(foot);

    modal.appendChild(sheet);
    document.body.appendChild(modal);
    setTimeout(function () { input.focus(); input.select(); }, 30);
  }

  // Image editor: centered card with preview + Upload new image button.
  function openImageEditor(t) {
    closeModal();
    modal = document.createElement('div');
    modal.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif';
    modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });

    var card = document.createElement('div');
    card.style.cssText = 'background:#fff;color:#111;border-radius:14px;width:100%;max-width:340px;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.3);box-sizing:border-box';
    var title = document.createElement('div');
    title.style.cssText = 'font-size:17px;font-weight:700;margin-bottom:12px';
    title.textContent = '✎ ' + t.label;
    card.appendChild(title);

    var prev = document.createElement('img');
    prev.src = t.current || '';
    prev.alt = 'preview';
    prev.style.cssText = 'width:100%;max-height:230px;object-fit:contain;border-radius:8px;background:#f5f5f5;margin-bottom:14px';
    card.appendChild(prev);

    var file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.style.cssText = 'display:none';
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        edits[t.key] = String(r.result);
        save();
        applyOverrides();
        closeModal();
      };
      r.readAsDataURL(f);
    });
    card.appendChild(file);

    var upload = document.createElement('button');
    upload.type = 'button';
    upload.textContent = 'Upload new image';
    upload.style.cssText = 'width:100%;border:0;border-radius:10px;background:#0095f6;color:#fff;font-size:15px;font-weight:700;padding:12px;cursor:pointer;margin-bottom:10px';
    upload.addEventListener('click', function () { file.click(); });
    card.appendChild(upload);

    var bar = document.createElement('div');
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px';
    var left = document.createElement('span');
    addResetButton(left, t);
    bar.appendChild(left);

    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    cancel.style.cssText = 'border:0;border-radius:8px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer;background:#eee;color:#333';
    cancel.addEventListener('click', closeModal);
    bar.appendChild(cancel);
    card.appendChild(bar);

    modal.appendChild(card);
    document.body.appendChild(modal);
  }

  function openEditor(t) {
    try { window.getSelection().removeAllRanges(); } catch (e) {}
    if (t.kind === 'image') openImageEditor(t);
    else openTextEditor(t);
  }

  // ---- 3-second hold detection ----
  var hold = null;
  var suppressUntil = 0;
  var HOLD_MS = 1500;

  function cancelHold() {
    if (hold) { clearTimeout(hold.timer); hold = null; }
  }

  document.addEventListener('pointerdown', function (e) {
    if (modal && modal.contains(e.target)) return;
    if (e.button != null && e.button !== 0) return;
    var t = findTarget(e.target);
    if (!t) { cancelHold(); return; }
    // Block React's own 1.5s long-press edit on these specific elements.
    e.stopPropagation();
    cancelHold();
    hold = {
      key: t.key, x: e.clientX, y: e.clientY,
      timer: setTimeout(function () {
        hold = null;
        suppressUntil = Date.now() + 900;
        openEditor(t);
      }, HOLD_MS)
    };
  }, true);

  document.addEventListener('pointermove', function (e) {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) cancelHold();
  }, true);

  document.addEventListener('pointerup', function () {
    if (hold) cancelHold();
    else if (suppressUntil > Date.now()) {
      // swallow the click that follows a completed hold
    }
  }, true);

  document.addEventListener('selectstart', function (e) {
    if (modal && modal.contains(e.target)) return;
    if (e.target && e.target.closest && (e.target.closest('article') || e.target.closest('div.animate-fade-in'))) {
      e.preventDefault();
    }
  }, true);

  document.addEventListener('pointercancel', cancelHold, true);
  document.addEventListener('touchmove', cancelHold, true);
  document.addEventListener('scroll', cancelHold, true);
  document.addEventListener('contextmenu', function (e) {
    if (hold || Date.now() < suppressUntil) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  document.addEventListener('click', function (e) {
    if (modal && modal.contains(e.target)) return;
    if (Date.now() < suppressUntil) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  var timer = null;
  var mo = new MutationObserver(function () {
    if (timer) return;
    timer = setTimeout(function () { timer = null; applyOverrides(); }, 40);
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyOverrides);
  } else {
    applyOverrides();
  }
})();
