const UID = /^[A-Za-z0-9_-]{1,128}$/;
const CACHE_TTL = 60_000;
const uid = person => {
  const value = typeof person === 'string' ? person : person?.id || person?.uid || person?.userId;
  return typeof value === 'string' && UID.test(value) ? value : '';
};
const badgeExpiry = row => row?.tier_expires_at ?? row?.gold_expires_at ?? null;
function profileTier(row) {
  if (!row || (row.is_gold !== undefined && row.is_gold !== true) || row.is_blocked === true) return 'free';
  const tier = row.tier === undefined && row.is_gold === true ? 'gold' : row.tier;
  if (tier !== 'gold' && tier !== 'diamond') return 'free';
  const expiry = badgeExpiry(row);
  if (row.tier_expires_at != null && row.gold_expires_at != null &&
      (typeof row.gold_expires_at !== 'string' || Date.parse(row.gold_expires_at) !== Date.parse(expiry))) return 'free';
  if (expiry !== null && (typeof expiry !== 'string' || !(Date.parse(expiry) > Date.now()))) return 'free';
  return 'gold';
}
const writeError = () => new Error('Chưa lưu được huy hiệu. Bạn hãy thử lại.');

/** Same-origin profile preferences; account tokens and Supabase keys never enter this module. */
export function createGoldBadges({ api, getSession, notify = () => {}, onChange = () => {} } = {}) {
  if (typeof api !== 'function' || typeof getSession !== 'function') throw new TypeError('Cần API và phiên đăng nhập cho huy hiệu.');
  const cache = new Map(), inflight = new Map(), versions = new Map(), toggles = new Set();
  let sessionKey = '', epoch = 0, saving, expiryTimer, ownStatus = { text: '', error: false, source: '' };
  const currentKey = () => {
    const session = getSession();
    const id = uid(session?.user);
    return session?.authenticated === true && id && session.csrfToken ? `${id}|${session.csrfToken}` : '';
  };
  const ownId = () => sessionKey ? uid(getSession()?.user) : '';
  function clear() {
    epoch++; clearTimeout(expiryTimer); expiryTimer = undefined; cache.clear(); inflight.clear(); versions.clear(); saving = undefined;
    ownStatus = { text: '', error: false, source: '' };
  }
  function syncSession() {
    const key = currentKey();
    if (key !== sessionKey) { sessionKey = key; clear(); }
  }
  const active = (revision, key) => revision === epoch && key === currentKey() && key === sessionKey;
  const tierFor = id => profileTier(cache.get(id)?.profile);
  const valueFor = id => tierFor(id) !== 'free' && cache.get(id)?.profile.show_gold_badge === true;
  function get(id) { syncSession(); return valueFor(uid(id)); }
  function getTier(id) { syncSession(); return tierFor(uid(id)); }
  function updateAvatar(node) {
    const id = node.dataset.goldUserId, tier = valueFor(id) ? tierFor(id) : 'free';
    node.dataset.membershipTier = tier;
    node.classList.toggle('has-gold-badge', tier !== 'free');
    node.classList.toggle('has-diamond-badge', false);
  }
  function badgeSvg(doc, size = 'sm') {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', `gold-name-badge membership-badge membership-badge-${size} membership-gold`); svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Huy hiệu Locket Gold'); svg.setAttribute('focusable', 'false');
    const disc = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
    disc.setAttribute('cx', '12'); disc.setAttribute('cy', '12'); disc.setAttribute('r', '11');
    disc.setAttribute('fill', '#ffce58'); disc.setAttribute('stroke', '#000'); disc.setAttribute('stroke-width', '2');
    const heart = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    heart.setAttribute('fill', '#000'); heart.setAttribute('stroke', 'none');
    heart.setAttribute('d', 'M12 18.2C10.2 16.8 5.7 13.6 5.7 9.9A3.5 3.5 0 0 1 12 7.8A3.5 3.5 0 0 1 18.3 9.9C18.3 13.6 13.8 16.8 12 18.2Z');
    svg.append(disc, heart); return svg;
  }
  function updateName(node) {
    const badges = [...node.children].filter(child => child.classList?.contains('gold-name-badge'));
    const id = node.dataset.goldUserId, tier = valueFor(id) ? tierFor(id) : 'free';
    node.dataset.membershipTier = tier;
    if (tier === 'free') { badges.forEach(badge => badge.remove()); return; }
    badges.slice(1).forEach(badge => badge.remove());
    if (badges[0]?.dataset.membershipTier !== tier) {
      badges.forEach(badge => badge.remove());
      const badge = badgeSvg(node.ownerDocument || globalThis.document, node.dataset.membershipSize === 'md' ? 'md' : 'sm'); badge.dataset.membershipTier = tier; node.append(badge);
    }
  }
  function updateMemberLabel(node) {
    const id = node.dataset.goldUserId, tier = valueFor(id) ? tierFor(id) : 'free';
    node.dataset.membershipTier = tier; node.hidden = tier === 'free';
    const children = [...node.children]; children.forEach(child => child.remove());
    node.textContent = '';
    if (tier !== 'free') {
      node.append(badgeSvg(node.ownerDocument || globalThis.document, 'md'));
      const copy = (node.ownerDocument || globalThis.document).createElement('span'); copy.textContent = 'Locket Gold Member'; node.append(copy);
    }
  }
  function createBadge(person, { size = 'md', label = false } = {}) {
    syncSession(); const id = uid(person);
    if (!valueFor(id)) return null;
    if (!label) {
      const node = globalThis.document.createElement('span'); node.className = 'gold-name membership-inline'; node.dataset.goldUserId = id; node.dataset.membershipSize = size === 'md' ? 'md' : 'sm'; updateName(node); return node;
    }
    const node = globalThis.document.createElement('span'); node.className = 'membership-label account-member-label'; node.dataset.goldUserId = id; updateMemberLabel(node); return node;
  }
  function refreshToggles() {
    const id = ownId(), loading = Boolean(id && inflight.has(id));
    for (const ref of toggles) {
      if (ref.section.isConnected) ref.wasConnected = true;
      if (ref.wasConnected && !ref.section.isConnected) { toggles.delete(ref); continue; }
      ref.input.checked = Boolean(id && valueFor(id));
      const tier = tierFor(id), member = tier !== 'free';
      ref.section.dataset.membershipTier = tier;
      ref.title.textContent = member ? 'Huy hiệu Locket Gold' : 'Huy hiệu thành viên';
      ref.description.textContent = member ? 'Hiển thị huy hiệu vàng bên cạnh tên và ảnh đại diện.' : 'Huy hiệu dành cho thành viên Gold.';
      ref.input.disabled = !id || loading || Boolean(saving) || !member;
      ref.section.setAttribute('aria-busy', String(loading || Boolean(saving)));
      ref.status.textContent = !id ? 'Đăng nhập để chọn huy hiệu.' : saving ? 'Đang lưu huy hiệu…'
        : loading ? 'Đang tải huy hiệu…' : ownStatus.text;
      ref.status.classList.toggle('error', Boolean(id && !saving && !loading && ownStatus.error));
      ref.status.setAttribute('role', id && !saving && !loading && ownStatus.error ? 'alert' : 'status');
    }
  }
  function refreshDecorations(root = globalThis.document) {
    syncSession();
    const nodes = [...(root?.querySelectorAll?.('[data-gold-user-id]') || [])];
    if (root?.dataset?.goldUserId !== undefined) nodes.unshift(root);
    for (const node of nodes) {
      if (node.classList.contains('gold-avatar')) updateAvatar(node);
      if (node.classList.contains('gold-name')) updateName(node);
      if (node.classList.contains('membership-label')) updateMemberLabel(node);
    }
    refreshToggles();
  }
  function scheduleExpiry() {
    clearTimeout(expiryTimer); expiryTimer = undefined;
    const now = Date.now();
    const next = [...cache.values()].map(entry => Date.parse(entry.profile.tier_expires_at)).filter(at => Number.isFinite(at) && at > now).sort((a, b) => a - b)[0];
    if (next) { expiryTimer = setTimeout(() => changed(), Math.min(2_147_483_647, Math.max(1, next - now + 1))); expiryTimer?.unref?.(); }
  }
  function changed() { refreshDecorations(); scheduleExpiry(); onChange(); }

  async function load(ids, { force = false } = {}) {
    syncSession();
    if (!sessionKey) { refreshDecorations(); return []; }
    const selected = [...new Set((Array.isArray(ids) ? ids : []).map(uid).filter(Boolean))];
    const revision = epoch, key = sessionKey, now = Date.now(), pending = new Set(), missing = [];
    for (const id of selected) {
      if (inflight.has(id)) pending.add(inflight.get(id));
      else if (!saving || saving.id !== id) {
        if (force || !cache.has(id) || cache.get(id).expiresAt <= now) missing.push(id);
      }
    }
    for (let offset = 0; offset < missing.length; offset += 100) {
      const chunk = missing.slice(offset, offset + 100);
      const snapshots = new Map(chunk.map(id => [id, versions.get(id) || 0]));
      let request;
      request = Promise.resolve().then(() => api(`/api/user-profiles?ids=${encodeURIComponent(chunk.join(','))}`))
        .then(result => {
          if (!active(revision, key)) return;
          const rows = Array.isArray(result) ? result : result?.profiles;
          if (!Array.isArray(rows)) throw new Error('Chưa tải được huy hiệu.');
          const returned = new Map();
          for (const row of rows) {
            if (!row || !chunk.includes(row.user_id) || returned.has(row.user_id) || typeof row.show_gold_badge !== 'boolean') throw new Error('Chưa tải được huy hiệu.');
            returned.set(row.user_id, { user_id: row.user_id, show_gold_badge: row.show_gold_badge, tier: profileTier(row), tier_expires_at: badgeExpiry(row) });
          }
          for (const id of chunk) if ((versions.get(id) || 0) === snapshots.get(id)) {
            cache.set(id, { profile: returned.get(id) || { user_id: id, show_gold_badge: false, tier: 'free', tier_expires_at: null }, expiresAt: Date.now() + CACHE_TTL });
          }
          if (chunk.includes(ownId()) && ownStatus.source === 'load') ownStatus = { text: '', error: false, source: '' };
          changed();
        }).catch(() => {
          if (!active(revision, key)) return;
          for (const id of chunk) if ((versions.get(id) || 0) === snapshots.get(id)) cache.delete(id);
          const id = ownId();
          if (chunk.includes(id) && (versions.get(id) || 0) === snapshots.get(id) && !saving) ownStatus = { text: 'Chưa tải được huy hiệu. Bạn có thể thử lại khi mở lại hồ sơ.', error: true, source: 'load' };
        }).finally(() => {
          if (!active(revision, key)) return;
          for (const id of chunk) if (inflight.get(id) === request) inflight.delete(id);
          refreshDecorations();
        });
      chunk.forEach(id => inflight.set(id, request)); pending.add(request);
    }
    refreshDecorations();
    await Promise.all(pending);
    if (!active(revision, key)) return [];
    return selected.map(user_id => ({ user_id, show_gold_badge: valueFor(user_id), tier: tierFor(user_id), tier_expires_at: cache.get(user_id)?.profile.tier_expires_at ?? null }));
  }

  function updateOwn(show) {
    syncSession();
    if (typeof show !== 'boolean') return Promise.reject(new TypeError('Trạng thái huy hiệu không hợp lệ.'));
    const id = ownId();
    if (!id) return Promise.reject(new Error('Đăng nhập để chọn huy hiệu.'));
    if (saving) return saving.show === show ? saving.promise : Promise.reject(new Error('Huy hiệu đang được lưu. Bạn hãy đợi một chút.'));
    if (show && cache.has(id) && tierFor(id) === 'free') return Promise.reject(new Error('Tài khoản cần Gold để bật huy hiệu.'));
    if (cache.has(id) && valueFor(id) === show) return Promise.resolve({ ...cache.get(id).profile, user_id: id, show_gold_badge: show });
    const revision = epoch, key = sessionKey;
    versions.set(id, (versions.get(id) || 0) + 1);
    ownStatus = { text: '', error: false, source: '' };
    const write = { id, show, promise: undefined };
    saving = write;
    write.promise = Promise.resolve().then(() => api('/api/profile-preferences', { show_gold_badge: show }))
      .then(result => {
        if (!active(revision, key)) return result;
        if (!result || result.user_id !== id || result.show_gold_badge !== show || show && profileTier(result) === 'free') throw writeError();
        cache.set(id, { profile: { user_id: id, show_gold_badge: show, tier: profileTier(result), tier_expires_at: badgeExpiry(result) }, expiresAt: Date.now() + CACHE_TTL });
        ownStatus = { text: show ? 'Đã bật huy hiệu.' : 'Đã tắt huy hiệu.', error: false, source: 'write' };
        changed(); notify(ownStatus.text); return { ...result, tier: profileTier(result) };
      }).catch(error => {
        if (active(revision, key)) {
          ownStatus = { text: error?.message || writeError().message, error: true, source: 'write' };
        }
        throw error;
      }).finally(() => {
        if (!active(revision, key)) return;
        if (saving === write) saving = undefined;
        refreshDecorations();
      });
    refreshDecorations(); return write.promise;
  }

  function decorateAvatar(node, person) {
    syncSession(); node.dataset.goldUserId = uid(person); node.classList.add('gold-avatar'); updateAvatar(node); return node;
  }
  function decorateName(node, person) {
    syncSession(); node.dataset.goldUserId = uid(person); node.classList.add('gold-name'); updateName(node); return node;
  }
  function createToggle() {
    syncSession();
    const doc = globalThis.document, section = doc.createElement('section'); section.className = 'gold-preference';
    const label = doc.createElement('label'); label.className = 'gold-preference-label';
    const input = doc.createElement('input'); input.type = 'checkbox'; input.className = 'gold-preference-checkbox';
    const copy = doc.createElement('span'); copy.className = 'gold-preference-copy';
    const title = doc.createElement('strong'); title.textContent = 'Huy hiệu Locket Gold';
    const description = doc.createElement('small'); description.textContent = 'Hiển thị huy hiệu vàng bên cạnh tên và ảnh đại diện.';
    copy.append(title, description); label.append(copy, input);
    const status = doc.createElement('p'); status.className = 'gold-preference-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    section.append(label, status); toggles.add({ section, input, status, title, description, wasConnected: false });
    input.addEventListener('change', async () => {
      const revision = epoch, key = sessionKey;
      try { await updateOwn(input.checked); } catch { /* Shared inline status retains the failure and saved value. */ }
      if (active(revision, key)) refreshDecorations();
    });
    refreshToggles();
    const id = ownId(); if (id) void load([id]);
    return section;
  }
  function reset() { sessionKey = currentKey(); clear(); refreshDecorations(); }
  syncSession();
  return { get, getTier, createBadge, load, updateOwn, reset, decorateAvatar, decorateName, createToggle, refreshDecorations };
}
