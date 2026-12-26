(() => {
  'use strict';
  if (window !== window.top || location.origin !== 'https://locketqmst.vercel.app' || window.__locketNativeInstalled) return;
  const native = window.webkit?.messageHandlers?.locketNative || window.LocketNative;
  if (!native?.postMessage) return;
  window.__locketNativeInstalled = true;
  // Native appearance is local to this view. Keep the site's saved preference
  // and the colours of images, canvases and exported media untouched.
  function installAppearance() {
    const root = document.documentElement;
    if (!root?.style) return;
    const light = {
      'color-scheme':'light', '--ds-bg':'#fffdf9', '--ds-surface':'#f3f1f2', '--ds-surface-solid':'#ffffff',
      '--ds-text':'#000000', '--ds-muted':'#555460', '--ds-muted-subtle':'#61616b',
      '--ds-border':'#dddce0', '--ds-border-strong':'#c8ab65', '--ds-gold':'#815200',
      '--ds-gold-hover':'#ffdd7d', '--gold-solid':'#ffd252', '--gold-text':'#815200',
      '--ds-gold-soft':'#fff3d5', '--ds-gold-soft-2':'#ffefbf', '--surface-input':'#efedf0',
      '--ds-control-hover':'#e9e6eb', '--ds-card-hover':'#ede9e5', '--error':'#b01241',
      '--ds-shadow':'0 6px 20px #3b2b1310', '--yellow':'#ffd252', '--text-on-gold':'#0b0b0e',
    };
    const originals = new Map();
    function paint(element, values) {
      if (!originals.has(element)) originals.set(element, new Map());
      const previous = originals.get(element);
      for (const [key, value] of Object.entries(values)) {
        if (!previous.has(key)) previous.set(key, [element.style.getPropertyValue(key),element.style.getPropertyPriority(key)]);
        element.style.setProperty(key, value, 'important');
      }
    }
    const controls = [
      ['#clip-dialog .clip-fields select, #settings-root .settings-utilities, #app-topbar, .mobile-dock',
        {background:'#fffdf9',color:'#000000','border-color':'#dddce0'}],
      ['.button.primary, .membership-submit, #publish-photo, .social-button.primary, .clip-primary',
        {background:'#ffd252',color:'#0b0b0e'}],
    ];
    function paintControls(container = document) {
      for (const [selector, colors] of controls) {
        if (container.matches?.(selector) && !originals.has(container)) paint(container,colors);
        for (const element of container.querySelectorAll(selector)) {
          if (!originals.has(element)) paint(element,colors);
        }
      }
    }
    function restoreControl(element, properties) {
      for (const [key,[value,priority]] of properties) {
        if (value) element.style.setProperty(key,value,priority);
        else element.style.removeProperty(key);
      }
    }
    // Large galleries and running camera timers frequently change text nodes.
    // Paint only controls in inserted subtrees and release detached controls.
    function updateControls(records) {
      let removed = false;
      for (const record of records) {
        if (record.removedNodes.length) removed = true;
        for (const node of record.addedNodes) if (node.nodeType === 1 && node.isConnected) paintControls(node);
      }
      if (removed) for (const [element, properties] of originals) if (!element.isConnected) {
        restoreControl(element,properties);
        originals.delete(element);
      }
    }
    let observer;
    window.__qmstSetLight = enabled => {
      observer?.disconnect();
      if (enabled === true) {
        paint(root,light);
        paintControls();
        observer = new MutationObserver(updateControls);
        observer.observe(root,{ childList:true,subtree:true });
      } else {
        for (const [element,properties] of originals) restoreControl(element,properties);
        originals.clear();
      }
    };
    window.__qmstSetLight(/*QMST_LIGHT*/false);
  }
  if (document.documentElement) installAppearance();
  else if (document.addEventListener) document.addEventListener('readystatechange',installAppearance,{once:true});
  // Studio already sits below the native status bar and return button. Let
  // announcements take their actual height, including when the text changes.
  function layoutAnnouncement() {
    const body = document.body;
    if (!body) return;
    let current, viewport, sizeObserver;
    const apply = () => {
      const banner = body.querySelector(':scope > .system-banner');
      const track = banner?.querySelector('.system-banner-viewport');
      if (banner !== current || track !== viewport) {
        sizeObserver?.disconnect();
        changes.disconnect();
        changes.observe(body, { childList:true });
        current = banner;
        viewport = track;
        if (!banner || !track) {
          body.style.removeProperty('--bar');
          return;
        }
        changes.observe(track, { childList:true });
        track.style.setProperty('mask-image', 'none');
        track.style.setProperty('overflow', 'visible');
        banner.style.setProperty('flex-shrink', '0');
        const toggle = banner.querySelector('.system-banner-toggle');
        if (toggle) toggle.style.setProperty('display', 'none');
        if (typeof ResizeObserver === 'function') {
          sizeObserver = new ResizeObserver(() => {
            if (current === banner) body.style.setProperty('--bar', banner.offsetHeight + 'px');
          });
          sizeObserver.observe(banner);
        }
      }
      const text = track?.querySelector('.system-banner-text');
      if (text) {
        text.style.setProperty('animation','none');
        text.style.setProperty('white-space','normal');
        text.style.setProperty('width','auto');
        text.style.setProperty('padding-inline-start','0');
        text.style.setProperty('overflow-wrap','anywhere');
      }
    };
    const changes = new MutationObserver(apply);
    changes.observe(body,{ childList:true });
    apply();
  }
  if (document.body) layoutAnnouncement();
  else document.addEventListener('DOMContentLoaded',layoutAnnouncement,{ once:true });

  // Use the existing Studio PTB controls. Leave permissions, choosing a
  // frame and starting any capture to the signed-in user.
  if (location.hash === '#camera' && location.search && new URLSearchParams(location.search).get('tool') === 'booth') {
    let pending;
    const observer = new MutationObserver(schedule);
    const timer = setTimeout(stop, 18000);
    function stop() {
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(pending);
      window.removeEventListener('pagehide', stop);
    }
    function schedule() {
      if (location.hash !== '#camera' || document.getElementById('decoration-dialog')?.open) return stop();
      if (pending !== undefined || !document.body?.classList.contains('connected')) return;
      pending = setTimeout(() => {
        pending = undefined;
        const body = document.body;
        if (location.hash !== '#camera' || body.dataset.hasPhoto === 'true' || document.getElementById('decoration-dialog')?.open) return stop();
        if (!body.classList.contains('connected') || body.dataset.page !== 'camera' || document.querySelector('#membership-root [aria-busy="true"]')) return;
        const mode = document.querySelector('button[data-mode="booth"]');
        if (!mode || mode.disabled) return;
        if (body.dataset.captureMode !== 'booth') mode.click();
        if (body.dataset.captureMode !== 'booth') return;
        const pick = document.getElementById('choose-booth-frame');
        if (!pick || pick.disabled) return;
        stop();
        pick.click();
      }, 0);
    }
    window.addEventListener('pagehide', stop, {once:true});
    observer.observe(document, {subtree:true, childList:true, attributes:true,
      attributeFilter:['class','disabled','open','aria-busy','data-tier','data-capture-mode','data-page']});
    schedule();
  }
  // Profile controls can mount while the page still has its provisional Free tier.
  // Leave all access checks and the actual video creation to the web editor.
  if (location.hash === '#profile' && new URLSearchParams(location.search).get('tool') === 'recap') {
    let pending;
    const observer = new MutationObserver(scheduleOpen);
    const timer = setTimeout(stop, 18000);
    function stop() {
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(pending);
      window.removeEventListener('pagehide', stop);
    }
    function scheduleOpen() {
      if (location.hash !== '#profile' || document.getElementById('clip-dialog')?.open) return stop();
      if (pending !== undefined || !document.getElementById('open-recap')) return;
      // Let both membership readers finish the bootstrap microtasks, then look
      // up the new button again because a tier change can replace the profile.
      pending = setTimeout(() => {
        pending = undefined;
        if (location.hash !== '#profile' || document.getElementById('clip-dialog')?.open) return stop();
        const button = document.getElementById('open-recap');
        if (!button || button.disabled || !button.getClientRects().length) return;
        if (document.querySelector('#membership-root [aria-busy="true"]')) return;
        stop();
        button.click();
      }, 0);
    }
    window.addEventListener('pagehide', stop, { once: true });
    observer.observe(document, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['hidden', 'class', 'disabled', 'aria-busy', 'data-tier', 'open'] });
    scheduleOpen();
  }
  const ios = Boolean(window.webkit?.messageHandlers?.locketNative);
  const post = value => native.postMessage(ios ? value : JSON.stringify(value));
  const maximumBytes = 128 * 1024 * 1024;
  const chunkBytes = 192 * 1024;
  let active = null;

  function showError(message) {
    window.alert(message);
  }

  window.__locketNativeResult = (id, error) => {
    if (!active || active.id !== id) return;
    const transfer = active;
    active = null;
    clearTimeout(transfer.timer);
    transfer.resolve();
    if (error) showError(String(error));
  };

  async function save(url, filename) {
    if (active) {
      showError('Một tệp đang được lưu. Bạn hãy hoàn tất trước khi tải tiếp.');
      return;
    }
    const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let complete;
    const completion = new Promise(resolve => { complete = resolve; });
    active = { id, resolve: complete };
    try {
      const parsed = new URL(url, location.href);
      if (!['blob:', 'data:'].includes(parsed.protocol) && parsed.origin !== location.origin) {
        throw new Error('Địa chỉ tải tệp không được hỗ trợ trong app.');
      }
      const response = await fetch(parsed.href, { credentials: 'same-origin' });
      if (!response.ok) throw new Error('Không tải được tệp. Bạn hãy thử lại.');
      const declared = Number(response.headers.get('content-length'));
      if (declared > maximumBytes) throw new Error('Tệp lớn hơn 128 MB. Bạn hãy tải bằng Safari hoặc Chrome.');
      const blob = await response.blob();
      if (blob.size > maximumBytes) throw new Error('Tệp lớn hơn 128 MB. Bạn hãy tải bằng Safari hoặc Chrome.');
      post({ type: 'begin', id, name: filename || 'locketqmst', mime: blob.type || 'application/octet-stream', size: blob.size });
      for (let offset = 0; offset < blob.size; offset += chunkBytes) {
        if (active?.id !== id) return;
        const bytes = new Uint8Array(await blob.slice(offset, offset + chunkBytes).arrayBuffer());
        let binary = '';
        for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
        post({ type: 'chunk', id, data: btoa(binary) });
        // Give the native receiver and the page a chance to process each chunk.
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      if (active?.id !== id) return;
      post({ type: 'end', id });
      if (active?.id === id) active.timer = setTimeout(() => {
        post({ type: 'cancel', id });
        window.__locketNativeResult(id, 'Chưa lưu được tệp. Bạn hãy thử tải lại.');
      }, 5 * 60 * 1000);
      await completion;
    } catch (error) {
      try { post({ type: 'cancel', id }); } catch { /* Native view may already be closed. */ }
      window.__locketNativeResult(id, error.message || 'Không lưu được tệp. Bạn hãy thử lại.');
    }
  }

  function intercept(anchor) {
    if (!anchor?.hasAttribute('download') || !anchor.href) return false;
    void save(anchor.href, anchor.download);
    return true;
  }

  // The photo exporter clicks detached anchors, so capture both paths.
  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (...args) {
    if (!intercept(this)) return originalClick.apply(this, args);
  };
  document.addEventListener('click', event => {
    const anchor = event.target?.closest?.('a[download]');
    if (intercept(anchor)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
})();
