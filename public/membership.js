const element = (tag, className = '', text = '') => { const node = document.createElement(tag); node.className = className; node.textContent = text; return node; };
function crown() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg'), path = document.createElementNS('http://www.w3.org/2000/svg','path');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true'); path.setAttribute('d','m3 6 5 4 4-7 4 7 5-4-2 12H5ZM6 21h12'); svg.append(path); return svg;
}
const GIFT_CODE = /^[A-Z0-9][A-Z0-9-]{3,63}$/;
export function readGiftInvite(href) {
  try { const value = new URL(href).searchParams.get('gift')?.trim().toUpperCase() || ''; return GIFT_CODE.test(value) ? value : ''; }
  catch { return ''; }
}
export function giftInviteUrl(code, origin) {
  if (typeof code !== 'string' || !GIFT_CODE.test(code)) throw new TypeError('Mã mời không hợp lệ.');
  const url = new URL('/', origin); url.searchParams.set('gift', code); return url.href;
}
let membershipInstance = 0;
export function effectiveMembershipTier(profile) {
  if (profile && Object.hasOwn(profile, 'verifiedTier')) profile = { tier: profile.verifiedTier, tierExpiresAt: profile.verifiedTierExpiresAt ?? null };
  const tier = ['free','gold','diamond'].includes(profile?.tier) ? profile.tier : profile?.tier === undefined && profile?.isGold === true ? 'gold' : 'free';
  const expires = profile?.tierExpiresAt ?? profile?.tier_expires_at ?? profile?.goldExpiresAt ?? profile?.gold_expires_at;
  if (expires != null && (!Number.isFinite(Date.parse(expires)) || Date.parse(expires) <= Date.now())) return 'free';
  return tier;
}
const effectiveTier = effectiveMembershipTier;
function expiryText(profile) {
  const tier = effectiveTier(profile), name = tier === 'diamond' ? 'Diamond' : 'Gold';
  if (tier === 'free') return 'Nhập mã quà tặng để kích hoạt Gold hoặc Diamond trên LocketQMST.';
  const expiry = Object.hasOwn(profile, 'verifiedTier') ? profile.verifiedTierExpiresAt : profile.tierExpiresAt ?? profile.tier_expires_at ?? profile.goldExpiresAt ?? profile.gold_expires_at;
  const date = expiry ? new Date(expiry) : null;
  return date && Number.isFinite(date.getTime()) ? name + ' có hiệu lực đến ' + new Intl.DateTimeFormat('vi-VN',{dateStyle:'long',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(date) + '.' : 'Bạn đang sở hữu ' + name + ' vĩnh viễn.';
}
/** Gold is read and redeemed through the application server. */
export function mountMembership({container,api,getSession,badges,onRedeemed = ()=>{},compact = false,navigate,openLogin} = {}) {
  if (!(container instanceof HTMLElement) || typeof api !== 'function' || typeof getSession !== 'function') throw new TypeError('Cần vùng hiển thị và phiên đăng nhập.');
  let revision = 0, destroyed = false, sessionKey = '', busy = false, loaded = false, expiryTimer;
  const instance = ++membershipInstance;
  let inviteCode = !compact ? readGiftInvite(globalThis.location?.href) : '', inviteBanner, inviteCopy, inviteAction;
  function clearInviteUrl() {
    try { const url = new URL(location.href); if (url.searchParams.get('gift')?.trim().toUpperCase() === inviteCode) { url.searchParams.delete('gift'); history.replaceState(history.state, '', url.pathname + url.search + url.hash); } } catch {}
  }
  function syncInvite() { if (!inviteAction) return; inviteAction.disabled = busy; inviteAction.textContent = busy ? 'Đang kiểm tra…' : sessionKey ? 'Kích hoạt quà tặng' : 'Đăng nhập để nhận quà'; }
  const section = element('section',`membership-card${compact ? ' membership-compact' : ''}`), heading = element('div','membership-heading'), mark = element('span','membership-mark'); mark.append(crown());
  const titles = element('div'); titles.append(element('h2','','Thành viên LocketQMST'),element('p','membership-subtitle','Đặc quyền dành cho những kết nối đáng quý.')); heading.append(mark,titles);
  const detail = element('p','membership-detail','Đăng nhập để quản lý thành viên.'), form = document.createElement('form'); form.className = 'membership-form';
  const label = element('label','','Nhập mã kích hoạt'), input = document.createElement('input'); input.name = 'giftcode'; input.type = 'text'; input.maxLength = 64; input.autocomplete = 'off'; input.autocapitalize = 'characters'; input.spellcheck = false; input.required = true; input.placeholder = 'Nhập mã quà tặng…'; input.id = `membership-code-${instance}`; label.htmlFor = input.id; input.setAttribute('aria-describedby',`membership-redeem-status-${instance}`);
  label.append(input); const submit = element('button','membership-submit','Kích hoạt'); submit.type = 'submit';
  const status = element('p','membership-status'); status.id = `membership-redeem-status-${instance}`; status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
  const retry = element('button','membership-retry','Thử tải lại'); retry.type = 'button'; retry.hidden = true;
  form.append(label,submit);
  const manage = element('button','membership-retry membership-manage','Quản lý thành viên'); manage.type = 'button'; manage.addEventListener('click',()=>{ if (typeof navigate === 'function') navigate('settings'); else window.dispatchEvent(new CustomEvent('luma:navigate',{detail:{page:'settings'}})); });
  const guide = element('a','membership-guide-link','Hướng dẫn quyền lợi Diamond và cách kiểm tra hạng'); guide.href = '/diamond.html';
  form.hidden = compact; manage.hidden = !compact;
  if (!compact) section.append(element('h2', 'membership-title', 'Gói thành viên & Giftcode VIP'));
  section.append(heading,detail,form,manage,status,retry,guide); container.replaceChildren(section);
  const currentSession = () => { const session = getSession(); const id = session?.user?.id || session?.user?.uid; return session?.authenticated === true && typeof id === 'string' && id && typeof session.csrfToken === 'string' && session.csrfToken ? `${id}|${session.csrfToken}` : ''; };
  const active = (version,key) => !destroyed && version === revision && currentSession() === key;
  function setBusy(value) { busy = value; input.disabled = submit.disabled = value || !sessionKey; section.setAttribute('aria-busy',String(value)); submit.textContent = value ? 'Đang kiểm tra…' : 'Kích hoạt'; syncInvite(); }
  function updateTierSummary(profile) {
    const tier = effectiveTier(profile), diamond = tier === 'diamond';
    section.classList.toggle('is-gold',tier !== 'free'); section.classList.toggle('is-diamond',diamond);
    titles.querySelector('h2').textContent = tier === 'free' ? 'Thành viên LocketQMST' : diamond ? 'Locket Diamond' : 'Locket Gold';
    section.dataset.membershipTier = tier;
    titles.querySelector('.membership-subtitle').textContent = tier === 'diamond'
      ? '2 khiên mỗi tháng · Mưa cảm xúc · Ghim 4 khoảnh khắc'
      : tier === 'gold' ? '1 khiên mỗi tháng · Mở khóa khung ảnh · Ghim 2 khoảnh khắc' : 'Thành viên cơ bản';
    clearTimeout(expiryTimer); expiryTimer = undefined;
    const expires = profile && Object.hasOwn(profile, 'verifiedTier') ? profile.verifiedTierExpiresAt : profile?.tierExpiresAt ?? profile?.tier_expires_at ?? profile?.goldExpiresAt ?? profile?.gold_expires_at;
    const expiryAt = expires == null ? NaN : Date.parse(expires);
    if (tier !== 'free' && Number.isFinite(expiryAt) && expiryAt > Date.now()) { expiryTimer = setTimeout(()=>{ updateTierSummary(profile); detail.textContent = expiryText(profile); badges?.refreshDecorations?.(); },Math.min(2_147_483_647,expiryAt-Date.now()+1)); expiryTimer?.unref?.(); }
    mark.querySelector('path').setAttribute('d',diamond ? 'm3 8 4-5h10l4 5-9 13Zm0 0h18M7 3l5 18 5-18M7 3l5 5 5-5' : 'm3 6 5 4 4-7 4 7 5-4-2 12H5ZM6 21h12');
  }
  function report(message,error = false) { status.textContent = message; status.classList.toggle('error',error); status.setAttribute('role',error ? 'alert' : 'status'); }
  async function refresh({force = false} = {}) {
    if (destroyed) return;
    const key = currentSession(); if (key === sessionKey && loaded && !force) return;
    if (key !== sessionKey) { if (!inviteCode) inviteBanner?.remove(); clearTimeout(expiryTimer); expiryTimer = undefined; revision++; sessionKey = key; loaded = false; busy = false; input.value = inviteCode; report(''); }
    if (!key) { revision++; busy = false; loaded = true; setBusy(false); detail.textContent = 'Đăng nhập tài khoản Locket để nhập mã kích hoạt.'; updateTierSummary({tier:'free'}); retry.hidden = true; return; }
    if (busy && !force) return;
    const version = ++revision; setBusy(true); retry.hidden = true;
    try { const profile = await api('/api/gold'); if (!active(version,key)) return; detail.textContent = expiryText(profile); updateTierSummary(profile); loaded = true; report(''); }
    catch(error) { if (!active(version,key)) return; report(error?.message || 'Chưa tải được gói thành viên. Hãy thử lại.',true); retry.hidden = false; }
    finally { if (active(version,key)) setBusy(false); }
  }
  async function redeemCode(event) {
    event?.preventDefault(); if (busy || !sessionKey) return;
    const code = input.value.trim().toUpperCase(); if (!GIFT_CODE.test(code)) { report('Nhập mã kích hoạt hợp lệ.',true); input.focus(); return; }
    const key = sessionKey, version = ++revision; setBusy(true); retry.hidden = true; report('Đang kích hoạt mã…');
    try {
      const result = await api('/api/gold/redeem',{code}); if (!active(version,key)) return;
      const profile = result.profile || result;
      if (effectiveTier(profile) === 'free') throw new Error('Chưa xác nhận được gói thành viên đã kích hoạt. Hãy tải lại trước khi nhập mã lần nữa.');
      updateTierSummary(profile); detail.textContent = expiryText(profile); input.value = ''; loaded = true;
      const tier = effectiveTier(profile); report(`Đã kích hoạt ${tier === 'diamond' ? 'Diamond' : tier === 'gold' ? 'Gold' : 'mã quà tặng'} thành công!`);
      if (inviteCode === code) {
        inviteCopy.textContent = `Đã nhận ${tier === 'diamond' ? 'Diamond' : 'Gold'}. ${expiryText(profile)}`;
        inviteAction.hidden = true; clearInviteUrl(); inviteCode = '';
      }
      window.dispatchEvent(new CustomEvent('luma:goldchanged',{detail:{profile}}));
      try { await onRedeemed(profile); } catch { /* Redemption succeeded; optional display refresh is separate. */ }
    } catch(error) { if (active(version,key)) { const message = error?.message || 'Chưa kích hoạt được mã. Hãy thử lại.'; report(message,true); if (inviteCode === code && inviteCopy) inviteCopy.textContent = message; } }
    finally { if (active(version,key)) setBusy(false); }
  }
  form.addEventListener('submit',redeemCode);
  if (inviteCode) {
    input.value = inviteCode;
    inviteBanner = element('aside','membership-invite'); inviteBanner.setAttribute('aria-label','Lời mời nhận quà tặng');
    inviteCopy = element('p','',`Bạn nhận được mã ${inviteCode}. Đăng nhập và bấm kích hoạt để nhận quyền thành viên.`); inviteCopy.setAttribute('role','status'); inviteCopy.setAttribute('aria-live','polite');
    const actions = element('div','membership-invite-actions'); inviteAction = element('button','membership-submit'); inviteAction.type = 'button';
    inviteAction.addEventListener('click',()=>{ if (!sessionKey) { if (typeof openLogin === 'function') openLogin(); else if (typeof navigate === 'function') navigate('settings'); return; } input.value = inviteCode; return redeemCode(); });
    const dismiss = element('button','membership-retry','Đóng'); dismiss.type = 'button'; dismiss.addEventListener('click',()=>{ clearInviteUrl(); inviteCode = ''; inviteBanner.remove(); });
    actions.append(inviteAction,dismiss); inviteBanner.append(inviteCopy,actions); document.body.append(inviteBanner); syncInvite();
  }
  retry.addEventListener('click',()=>refresh({force:true}));
  refresh();
  return {refresh,destroy(){destroyed = true; revision++; clearTimeout(expiryTimer); section.remove(); inviteBanner?.remove();}};
}
/** Announcements use text nodes so stored messages cannot inject markup. */
export function mountSystemBanner({container,api,initial} = {}) {
  const refreshInterval = 5 * 60_000;
  let lastRefreshAt = 0;
  let destroyed = false, revision = 0;
  const banner = element('aside','system-banner'); banner.hidden = true; banner.setAttribute('aria-label','Thông báo hệ thống');
  const viewport = element('span','system-banner-viewport');
  viewport.setAttribute('role','status');
  const toggle = element('button','system-banner-toggle');
  toggle.type = 'button';
  function setPaused(paused) {
    banner.dataset.paused = String(paused);
    toggle.title = paused ? 'Tiếp tục chạy thông báo' : 'Tạm dừng thông báo';
    toggle.setAttribute('aria-label',toggle.title);
  }
  setPaused(false);
  toggle.addEventListener('click', () => setPaused(banner.dataset.paused !== 'true'));
  banner.append(crown(),viewport,toggle);
  if (container instanceof HTMLElement) container.replaceChildren(banner); else document.body.prepend(banner);
  const request = api || (async path=>{ const response = await fetch(path,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(12_000)}); if (!response.ok) throw new Error(); return response.json(); });
  async function refresh(snapshot) {
    lastRefreshAt = Date.now();
    const version = ++revision;
    try {
      const result = snapshot || await request('/api/system-banner');
      if (destroyed || version !== revision) return;
      const message = result.enabled === true && typeof result.message === 'string' ? result.message.trim() : '';
      // Replacing unchanged text would restart the animation and announce it again on every poll.
      if (viewport.textContent !== message) {
        const text = element('span','system-banner-text',message);
        text.style.setProperty('--banner-reading-time', `${Array.from(message).length / 7}s`);
        viewport.replaceChildren(text);
      }
      banner.hidden = !message;
      document.body.classList.toggle('has-system-banner',!banner.hidden);
    }
    catch { /* Keep the last confirmed announcement while connection is unavailable. */ }
  }
  const onVisible = ()=>{if(document.visibilityState === 'visible' && Date.now() - lastRefreshAt >= refreshInterval) refresh();};
  const interval = setInterval(onVisible,refreshInterval);
  document.addEventListener('visibilitychange',onVisible); window.addEventListener('focus',onVisible); refresh(initial);
  return {refresh,destroy(){destroyed = true; revision++; clearInterval(interval); document.removeEventListener('visibilitychange',onVisible); window.removeEventListener('focus',onVisible); banner.remove(); document.body.classList.remove('has-system-banner');}};
}
