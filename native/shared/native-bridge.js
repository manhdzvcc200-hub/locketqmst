(() => {
  'use strict';
  if (window !== window.top || location.origin !== 'https://locketqmst.vercel.app' || window.__locketNativeInstalled) return;
  const native = window.webkit?.messageHandlers?.locketNative || window.LocketNative;
  if (!native?.postMessage) return;
  window.__locketNativeInstalled = true;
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
