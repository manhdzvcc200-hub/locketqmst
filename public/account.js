import { sessionMembershipTier } from './membership.js';
import { prepareAvatarImage } from './avatar-image.js';

const text = value => typeof value === 'string' ? value : '';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const el = (tag, className = '', copy) => {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (copy !== undefined) result.textContent = copy;
  return result;
};
const button = (copy, className = 'account-button') => {
  const result = el('button', className, copy); result.type = 'button'; return result;
};
// Replacing either tab row resets its scroll. Reveal the current choice
// without moving focus or scrolling the whole page during a refresh.
function revealActiveTab(row) {
  if (!row.clientWidth || row.scrollWidth <= row.clientWidth) return;
  const selected = row.querySelector('[aria-selected="true"], [aria-pressed="true"]');
  if (!selected) return;
  const end = selected.getBoundingClientRect().right - row.getBoundingClientRect().right;
  if (end > 0) row.scrollLeft = end + 24;
}
const icon = (name, className = 'account-icon') => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const paths = {
    shield: 'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6Z',
    pin: 'm14 3 7 7-3 1-4 4v4l-9-9h4l4-4Zm-5 12-6 6',
    month: 'M3 6h18v15H3zM3 10h18M8 3v5m8-5v5',
    edit: 'M13 6 18 11M4 20l5-1L21 7l-4-4L5 15z',
  };
  if (paths[name]) {
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', paths[name]); svg.append(path); return svg;
  }
  if (name === 'eye') {
    svg.setAttribute('viewBox', '0 0 24 24');
    const outline = document.createElementNS('http://www.w3.org/2000/svg', 'path'); outline.setAttribute('d', 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z');
    const pupil = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); pupil.setAttribute('cx', '12'); pupil.setAttribute('cy', '12'); pupil.setAttribute('r', '3');
    svg.append(outline, pupil); return svg;
  }
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`); svg.append(use); return svg;
};
const https = value => {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; }
  catch { return ''; }
};
const imageUrl = value => typeof value === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value) ? value : https(value);
const unsupported = error => ['NOT_IMPLEMENTED', 'UNSUPPORTED', 'UNSUPPORTED_OPERATION', 'FEATURE_UNAVAILABLE'].includes(error?.code)
  || error?.status === 501;
const errorText = error => text(error?.message) || 'Chưa tải được dữ liệu từ Locket. Hãy thử lại sau.';

export function normalizeAccountProfile(raw = {}) {
  return {
    id: text(raw.id || raw.uid || raw.localId),
    name: text(raw.name || raw.displayName) || [raw.firstName || raw.first_name, raw.lastName || raw.last_name].filter(value => text(value).trim()).join(' ') || 'Tài khoản Locket',
    firstName: text(raw.firstName || raw.first_name), lastName: text(raw.lastName || raw.last_name),
    username: text(raw.username), avatar: https(raw.avatar || raw.avatarUrl || raw.profilePictureUrl || raw.profile_picture_url),
    birthdate: /^\d{4}-\d{2}-\d{2}$/.test(text(raw.birthdate)) ? raw.birthdate : '',
  };
}

export function normalizeNotification(raw) {
  if (!object(raw)) return null;
  const title = text(raw.title || raw.message || raw.text);
  const actor = object(raw.actor) ? normalizeAccountProfile(raw.actor) : null;
  const date = raw.createdAt || raw.created_at || raw.date;
  const parsed = date ? new Date(date) : null;
  return {
    id: text(raw.id || raw.uid), title, description: text(raw.description || raw.body), actor,
    actorId: text(raw.actorId || raw.userId || actor?.id),
    type: text(raw.type || raw.kind), momentId: text(raw.momentId),
    imageUrl: https(raw.imageUrl || raw.thumbnailUrl),
    createdAt: parsed && Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null,
    unread: raw.unread === true || raw.read === false,
  };
}

const ACCOUNT_CACHE_MS = 60_000;
const PROFILE_PAGE_SIZE = 18;
const inVietnam = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' });
const activityDate = value => value && Number.isFinite(+new Date(value)) ? inVietnam.format(new Date(value)) : '';
const postMonth = item => activityDate(item.createdAt).slice(0, 7);
const momentKey = post => text(post.id) || `${text(post.userId)}|${text(post.createdAt)}|${text(post.imageUrl)}|${text(post.videoUrl)}`;
/** Each page makes at most one history request. Reuse buffered posts first. */
export async function collectOwnMoments({ api, userId, posts = [], cursor = null, hasMore = true, seenCursors = [], target = PROFILE_PAGE_SIZE,
  isCurrent = () => true, onPage = () => {} } = {}) {
  const entries = new Map(posts.filter(post => post.userId === userId).map(post => [momentKey(post), post]));
  const seen = new Set(seenCursors);
  if (!hasMore || entries.size >= target) return { posts: [...entries.values()], cursor, hasMore, seenCursors: [...seen] };
  const requestKey = cursor || '<first>';
  if (seen.has(requestKey)) throw new Error('Locket trả lại mốc lịch sử đã tải. Hãy tải lại hồ sơ để tiếp tục.');
  const query = new URLSearchParams({ userId, limit: String(Math.min(PROFILE_PAGE_SIZE, Math.max(1, target - entries.size))) });
  if (cursor) query.set('cursor', cursor);
  const result = await api(`/api/history?${query}`);
  if (!isCurrent()) return null;
  if (!Array.isArray(result.moments)) throw new Error('Máy chủ trả về lịch sử chưa đúng định dạng.');
  for (const post of result.moments) if (object(post) && post.userId === userId) entries.set(momentKey(post), post);
  seen.add(requestKey);
  const next = text(result.cursor) || null;
  const more = result.hasMore === true && !!next && !seen.has(next);
  const snapshot = { posts: [...entries.values()].sort((a, b) => text(b.createdAt).localeCompare(text(a.createdAt))),
    cursor: next, hasMore: more, seenCursors: [...seen] };
  onPage(snapshot);
  if (result.hasMore === true && !next) throw new Error('Locket chưa trả mốc tải lịch sử tiếp theo. Những ảnh đã tải vẫn ở đây.');
  if (result.hasMore === true && seen.has(next)) throw new Error('Locket trả lại mốc lịch sử đã tải. Những ảnh đã tải vẫn ở đây.');
  return snapshot;
}

/** Supported read-only activity; this is not a native notification or push inbox. */
export function aggregateAccountActivity({ requests, conversations, selfId = '' } = {}) {
  const items = [];
  for (const raw of Array.isArray(requests?.incoming) ? requests.incoming : []) {
    if (!object(raw)) continue;
    const actor = normalizeAccountProfile(raw); if (!actor.id || actor.id === selfId) continue;
    items.push({ id: `friend:${actor.id}`, type: 'friend_request', actor, actorId: actor.id,
      title: `${actor.name} gửi lời mời kết bạn`, description: 'Xem lời mời trong mục Bạn bè.',
      createdAt: raw.createdAt || null, unread: true, page: 'friends', conversationId: '' });
  }
  for (const raw of Array.isArray(conversations?.conversations) ? conversations.conversations : []) {
    if (!object(raw) || (!Number.isInteger(raw.unreadCount) || raw.unreadCount < 1) && raw.isRead !== false) continue;
    const id = text(raw.id || raw.conversationId); if (!id) continue;
    const latest = object(raw.latestMessage) ? raw.latestMessage : {};
    if (latest.senderId && latest.senderId === selfId) continue;
    const unreadCount = Number.isInteger(raw.unreadCount) && raw.unreadCount > 0 ? raw.unreadCount : null;
    items.push({ id: `chat:${id}`, type: 'message', actor: null, actorId: text(raw.peerId || raw.userId),
      title: unreadCount ? `${unreadCount} tin nhắn chưa đọc` : 'Có hội thoại chưa đọc',
      description: text(latest.text || raw.lastMessage), createdAt: latest.createdAt || raw.updatedAt || null,
      unread: true, unreadCount, page: 'chat', conversationId: id });
  }
  return [...new Map(items.map(item => [item.id, item])).values()].sort((a, b) => text(b.createdAt).localeCompare(text(a.createdAt)));
}

export function normalizeMomentActivity(raw) {
  if (!object(raw) || !Number.isInteger(raw.viewCount ?? raw.count) || (raw.viewCount ?? raw.count) < 0
    || !Array.isArray(raw.viewers || raw.views) || !Array.isArray(raw.reactions)) throw new Error('Máy chủ trả về hoạt động chưa đúng định dạng.');
  const warnings = (Array.isArray(raw.warnings) ? raw.warnings : []).map(item => text(item?.message)).filter(Boolean);
  return { viewCount: raw.viewCount ?? raw.count, viewersLocked: raw.viewersLocked === true,
    viewers: raw.viewersLocked === true ? [] : (raw.viewers || raw.views).filter(object), reactions: raw.reactions.filter(object),
    reactionCount: warnings.length ? null : raw.reactions.length, warnings };
}

function dateLabel(value, withTime = false) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(date);
}

/** Real account data only. Writes occur solely from the explicit edit form. */
export function mountAccount({ profileMount, friendProfileMount, friendDirectoryMount, notificationsMount, api, getSession, getFriends = () => [],
  openLogin, notify = () => {}, navigate, badges, onRecap, onOpenNotification, getStreak = () => null, getShield = () => null, onMomentMenu = () => {} } = {}) {
  if (typeof api !== 'function' || typeof getSession !== 'function') throw new TypeError('Cần kết nối API và phiên đăng nhập cho trang tài khoản.');
  let epoch = 0; let sessionId = ''; let dialog; let profileVersion = 0; let openActivity;
  let profileRequest, notificationsRequest, capabilitiesRequest;
  let profileDataVersion = 0, activityVersion = 0, avatarUploadVersion = 0;
  const postCache = new Map(), publishedPosts = new Map(), deletedPosts = new Set();
  let postCards = new WeakMap();
  let postObserver, visitsRequest, visitsDialog;
  let visits = null, visitsLoadedAt = 0, invitations = [], reactions = new Map();
  let pinOwner, pinned = [], filterMonth = '';
  const tier = () => sessionMembershipTier(getSession());
  const pinLimit = () => tier() === 'gold' ? 4 : 0;
  let lastTier = tier();
  const state = {
    viewedProfile: null, inlineFriendProfile: false, profile: null, profileLoaded: false, profileLoadedAt: 0, profileBusy: false, profileError: '', capabilities: null,
    posts: [], postsLoaded: false, postsBusy: false, postsError: '', postsUnsupported: false, postCursor: null, postHasMore: false,
    postLimit: PROFILE_PAGE_SIZE, postSeenCursors: [], postAutoPaused: false,
    profileTab: 'posts', notifications: [], notificationSources: { requests: null, conversations: null }, notificationsLoaded: false, notificationsLoadedAt: 0, notificationsBusy: false,
    activityErrors: [], notificationFilter: 'all', notificationActions: new Set(), avatarBusy: false, avatarError: '',
  };
  const authenticated = () => getSession()?.authenticated === true;
  const canViewPeople = () => authenticated() && getSession()?.features?.momentViewers === true;
  let viewerAccess = canViewPeople();
  const sessionKey = () => authenticated() ? `${text(getSession()?.user?.id || getSession()?.user?.uid)}|${text(getSession()?.csrfToken)}` : '';
  const isCurrent = (revision, key) => revision === epoch && authenticated() && key === sessionKey();
  const currentProfile = () => state.viewedProfile || state.profile || normalizeAccountProfile(getSession()?.user);
  const ownProfile = () => !state.viewedProfile || state.viewedProfile.id === normalizeAccountProfile(getSession()?.user).id;
  const activeProfileMount = () => state.inlineFriendProfile && friendProfileMount ? friendProfileMount : profileMount;
  function setInlineFriendProfile(active) {
    if (friendDirectoryMount) friendDirectoryMount.hidden = active;
    if (friendProfileMount) friendProfileMount.hidden = !active;
  }
  const emitNavigate = page => {
    if (typeof navigate === 'function') navigate(page);
    else window.dispatchEvent(new CustomEvent('luma:navigate', { detail: { page } }));
  };
  function avatar(person, large = false) {
    const wrap = el('span', `account-avatar${large ? ' large' : ''}`);
    if (person?.avatar) {
      const image = el('img'); image.alt = ''; image.loading = 'lazy'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer'; image.src = person.avatar;
      image.addEventListener('error', () => { wrap.replaceChildren(document.createTextNode((person.name || '?').slice(0, 1).toUpperCase())); }, { once: true });
      wrap.append(image);
    } else wrap.textContent = (person?.name || '?').slice(0, 1).toUpperCase();
    return badges?.decorateAvatar(wrap, person) || wrap;
  }
  function avatarControl(person) {
    const wrap = el('span', 'account-avatar-picker');
    const control = button('', 'account-avatar-change'); control.setAttribute('aria-label', 'Đổi ảnh đại diện');
    control.setAttribute('aria-busy', String(state.avatarBusy)); control.disabled = state.avatarBusy;
    if (state.avatarBusy) control.setAttribute('aria-label', 'Đang cập nhật ảnh đại diện');
    control.append(avatar(person, true));
    const input = el('input'); input.type = 'file'; input.accept = 'image/*'; input.hidden = true;
    input.setAttribute('aria-label', 'Chọn ảnh đại diện mới');
    let pickerSession;
    control.addEventListener('click', () => { if (!state.avatarBusy) { pickerSession = sessionKey(); input.click(); } });
    input.addEventListener('change', () => {
      const file = input.files?.[0]; input.value = '';
      if (file && pickerSession === sessionKey()) uploadAvatar(file);
    });
    wrap.append(control, input); return wrap;
  }
  async function uploadAvatar(file) {
    checkSession();
    if (!authenticated() || state.avatarBusy || !ownProfile()) return;
    const revision = epoch, key = sessionKey(), version = ++avatarUploadVersion;
    const ownerId = normalizeAccountProfile(getSession()?.user).id;
    const active = () => isCurrent(revision, key) && version === avatarUploadVersion;
    state.avatarBusy = true; state.avatarError = ''; renderProfile();
    try {
      const image = await prepareAvatarImage(file);
      if (!active()) return;
      const result = await api('/api/locket/update-avatar', { image });
      if (!active()) return;
      const updated = object(result?.user) ? result.user : {};
      const returnedId = text(updated.id || updated.uid || updated.localId);
      const avatarUrl = https(result?.avatarUrl || updated.avatar || updated.avatarUrl || updated.profilePictureUrl || updated.profile_picture_url);
      if (result?.updated !== true || !avatarUrl || returnedId && returnedId !== ownerId) throw new Error('Chưa xác nhận được ảnh đại diện mới. Hãy tải lại hồ sơ để kiểm tra.');
      profileDataVersion++;
      state.profile = normalizeAccountProfile({ ...getSession().user, ...state.profile, ...updated, id: ownerId, avatar: avatarUrl });
      state.profileLoaded = true; state.profileLoadedAt = Date.now();
      getSession().user = { ...getSession().user, ...state.profile };
      window.dispatchEvent(new CustomEvent('luma:profileupdated', { detail: { user: { ...state.profile }, avatarChanged: true } }));
      const warning = [result.warning, result.sessionWarning].filter(value => typeof value === 'string' && value.trim()).join(' ');
      if (warning) { state.avatarError = warning; notify(warning, true); }
      else notify('Đã cập nhật ảnh đại diện.');
    } catch (error) {
      if (!active()) return;
      state.avatarError = errorText(error); notify(state.avatarError, true);
    } finally {
      if (active()) { state.avatarBusy = false; if (ownProfile()) renderProfile(); }
    }
  }
  function notice(copy, kind = '') {
    const node = el('p', `account-notice ${kind}`.trim(), copy);
    node.setAttribute('role', kind === 'error' ? 'alert' : 'status'); return node;
  }
  function empty(target, title, description, action, onAction, symbol = 'image') {
    const box = el('div', 'account-empty'); const mark = el('span', 'account-empty-symbol'); mark.append(icon(symbol));
    box.append(mark, el('h3', '', title), el('p', '', description));
    if (action) { const control = button(action, 'account-button primary'); control.addEventListener('click', onAction); box.append(control); }
    target.replaceChildren(box);
  }
  function checkSession() {
    const id = sessionKey();
    if (id !== sessionId) { reset(); sessionId = id; }
  }
  async function capabilities() {
    if (state.capabilities) return state.capabilities;
    if (capabilitiesRequest) return capabilitiesRequest;
    const revision = epoch, key = sessionKey();
    const request = (async () => {
      try {
        const status = await api('/api/status');
        if (!isCurrent(revision, key)) return {};
        state.capabilities = object(status.capabilities) ? status.capabilities : {};
        return state.capabilities;
      } catch { return {}; }
    })();
    capabilitiesRequest = request;
    try { return await request; } finally { if (capabilitiesRequest === request) capabilitiesRequest = undefined; }
  }

  function watchMorePosts(more) {
    const revision = epoch, key = sessionKey(), version = profileVersion;
    const request = () => {
      if (version === profileVersion && isCurrent(revision, key) && !state.postsBusy) void loadPosts(false);
    };
    more.addEventListener('click', request);
    if (state.profileTab !== 'posts' || state.postsBusy || state.postsError || state.postAutoPaused || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(entries => {
      if (observer !== postObserver || document.visibilityState === 'hidden' || !entries.some(entry => entry.isIntersecting)) return;
      if (document.body.dataset?.page && document.body.dataset.page !== (state.inlineFriendProfile ? 'friends' : 'profile')) return;
      request();
    }, { rootMargin: '0px 0px 300px 0px' });
    postObserver = observer;
    observer.observe(more);
  }

  // Store only stable moment IDs. URLs and personal gallery data stay in memory.
  function syncPins() {
    const id = authenticated() && normalizeAccountProfile(getSession()?.user).id;
    if (id === pinOwner) return;
    pinOwner = id; pinned = [];
    if (!id) return;
    try {
      const ids = JSON.parse(window.localStorage?.getItem(`luma.pins.v1.${id}`) || '[]');
      if (Array.isArray(ids)) pinned = [...new Set(ids.filter(id => text(id) && id.length <= 256))].slice(0, 4);
    } catch { /* Storage can be disabled on private browsing sessions. */ }
  }
  function setPins(ids) {
    pinned = ids;
    try { window.localStorage.setItem(`luma.pins.v1.${pinOwner}`, JSON.stringify(ids)); }
    catch { notify('Ghim chỉ được lưu trong phiên này.'); }
  }
  const isPinned = post => ownProfile() && pinned.slice(0, pinLimit()).includes(post.id);
  function togglePin(post) {
    if (!authenticated() || !ownProfile() || post.userId !== getSession()?.user?.id || !post.id || !pinLimit()) return;
    if (isPinned(post)) setPins(pinned.filter(id => id !== post.id));
    else if (pinned.length >= pinLimit()) return notify(`Bạn được ghim tối đa ${pinLimit()} khoảnh khắc. Hãy bỏ ghim một ảnh trước.`);
    else setPins([post.id, ...pinned]);
    renderProfile();
    if (globalThis.CSS?.escape) activeProfileMount()?.querySelector(`[data-pin-id="${CSS.escape(post.id)}"]`)?.focus({ preventScroll: true });
  }
  async function loadVisits(force = false) {
    if (!authenticated() || (!force && visits && Date.now() - visitsLoadedAt < ACCOUNT_CACHE_MS)) return;
    if (visitsRequest) return visitsRequest;
    const key = sessionKey(), revision = epoch, level = tier();
    const request = (async () => {
      try {
        const data = await api('/api/profile-views');
        if (!isCurrent(revision, key) || level !== tier() || !Number.isInteger(data?.count) || data.count < 0) return;
        visits = { count: data.count, viewers: level === 'gold' && Array.isArray(data.viewers) ? data.viewers.filter(user => text(user?.id)) : [] };
        visitsLoadedAt = Date.now();
        if (ownProfile()) renderProfile();
        if (state.notificationsLoaded) renderNotifications();
      } catch { /* Profile and history continue independently of optional activity. */ }
    })();
    visitsRequest = request;
    try { await request; } finally { if (visitsRequest === request) visitsRequest = undefined; }
  }
  function showVisits() {
    if (!authenticated() || !ownProfile()) return;
    visitsDialog?.close();
    const sheet = el('dialog', 'account-visits-dialog modal'); visitsDialog = sheet;
    sheet.setAttribute('aria-label', 'Ai đã xem hồ sơ');
    const heading = el('div', 'modal-close-row'), close = button('', 'account-icon-button');
    close.append(icon('close')); close.setAttribute('aria-label', 'Đóng'); close.addEventListener('click', () => sheet.close());
    heading.append(el('h2', '', 'Ai đã xem hồ sơ'), close); sheet.append(heading);
    if (!visits) {
      const retry = button('Tải lại');
      retry.addEventListener('click', async () => { retry.disabled = true; await loadVisits(true); if (sheet.open) showVisits(); });
      sheet.append(notice('Chưa tải được lượt xem hồ sơ.'), retry);
    } else {
      sheet.append(notice(`${visits.count} bạn đã xem trong 24 giờ qua trên LocketQMST. Số liệu được lưu tạm trên máy chủ.`));
      if (tier() === 'gold') {
        for (const visit of visits.viewers) {
          const person = activityPerson(visit), row = button('', 'account-visit-row');
          row.append(avatar(person), el('strong', '', person.name), el('small', '', dateLabel(visit.viewedAt, true)));
          row.addEventListener('click', () => { sheet.close(); openProfile(person); }); sheet.append(row);
        }
      } else {
        const upgrade = button('Kiểm tra tài khoản', 'account-button primary');
        upgrade.addEventListener('click', () => { sheet.close(); emitNavigate('settings'); });
        sheet.append(notice('Chưa xác nhận được quyền xem danh sách. Hãy kiểm tra lại tài khoản.'), upgrade);
      }
    }
    sheet.addEventListener('close', () => { sheet.remove(); if (visitsDialog === sheet) visitsDialog = undefined; }, { once: true });
    document.body.append(sheet); sheet.showModal(); close.focus();
  }
  function renderProfile() {
    postObserver?.disconnect(); postObserver = undefined;
    syncPins();
    if (profileMount) profileMount.dataset.own = String(authenticated() && ownProfile());
    const mount = activeProfileMount();
    if (!mount) return;
    const otherMount = mount === profileMount ? friendProfileMount : profileMount;
    otherMount?.replaceChildren();
    if (!authenticated()) {
      empty(mount, 'Góc nhỏ của bạn', 'Kết nối tài khoản Locket để xem hồ sơ và nhìn lại những khoảnh khắc bạn đã chia sẻ.', 'Kết nối Locket', openLogin, 'person'); return;
    }
    const person = currentProfile();
    const card = el('section', 'account-profile-card'); card.setAttribute('aria-label', ownProfile() ? 'Hồ sơ của bạn' : `Hồ sơ ${person.name}`);
    const main = el('div', 'account-profile-main');
    const heading = el('div', 'account-profile-heading');
    const title = el('div', 'account-profile-identity'), name = el('h2', '', person.name);
    badges?.decorateName(name, person); title.append(name);
    if (person.username) title.append(el('p', 'account-username', `@${person.username.replace(/^@/, '')}`));
    else title.append(el('p', 'account-username', ownProfile() ? 'Tài khoản Locket của bạn' : 'Bạn bè trên Locket'));
    const membership = badges?.createBadge?.(person.id, { size: 'md', label: true });
    if (membership) title.append(membership);
    const edit = button(state.profileBusy && !state.profileLoaded ? 'Đang tải hồ sơ…' : 'Chỉnh sửa hồ sơ', 'account-button account-edit-button');
    edit.dataset.accountEdit = '';
    edit.disabled = state.avatarBusy || state.capabilities?.profileEdit !== true;
    edit.title = state.avatarBusy ? 'Đợi ảnh đại diện cập nhật xong.' : edit.disabled ? 'Chỉnh sửa chỉ mở khi máy chủ xác nhận hỗ trợ.' : '';
    edit.addEventListener('click', openEditor);
    heading.append(title); main.append(ownProfile() ? avatarControl(person) : avatar(person, true), heading);
    if (ownProfile()) {
      const actions = el('div', 'account-profile-actions');
      const views = button('', 'account-button account-profile-visits');
      views.append(icon('eye'), el('span', '', `Ai đã xem hồ sơ${visits ? ` (${visits.count})` : ''}`));
      views.setAttribute('aria-haspopup', 'dialog'); views.addEventListener('click', showVisits);
      edit.prepend(icon('edit')); actions.append(views, edit); main.append(actions);
    }
    else {
      const links = el('div', 'account-friend-links');
      const back = button('Về bạn bè'); back.addEventListener('click', () => state.inlineFriendProfile ? closeInlineFriendProfile() : emitNavigate('friends'));
      const mine = button('Trang cá nhân của tôi'); mine.addEventListener('click', () => { showOwnProfile(); emitNavigate('profile'); });
      links.append(back, mine); main.append(links);
    }
    const stats = el('div', 'account-profile-stats');
    const streak = ownProfile() ? getStreak() : null;
    const values = [
      [String(state.posts.length) + (state.postHasMore ? '+' : ''), 'Khoảnh khắc', 'Số khoảnh khắc đã tải trong phiên này'],
      [ownProfile() ? String((getFriends() || []).length) : '—', 'Bạn bè', ownProfile() ? 'Bạn bè đã tải từ Locket' : 'Chưa có số bạn bè của hồ sơ này'],
      [streak && Number.isInteger(streak.currentCount) ? `${streak.currentCount} ngày` : '—', 'Chuỗi', streak?.isPartial ? 'Tính theo lịch sử đã tải' : 'Chuỗi ngày đăng ảnh'],
    ];
    if (ownProfile()) values.push([String(getShield()?.remaining ?? '—'), 'Khiên', 'Khiên bảo vệ chuỗi còn lại trong tháng']);
    for (const [index, [value, label, description]] of values.entries()) {
      const stat = el('div', 'account-profile-stat'); stat.setAttribute('title', description);
      stat.append(icon(['camera','users','flame','shield'][index]), el('strong', '', value), el('span', '', label)); stats.append(stat);
    }
    if (ownProfile() && state.capabilities && state.capabilities.profileEdit !== true) {
      const unavailable = el('p', 'account-edit-unavailable', 'Kết nối này chưa hỗ trợ chỉnh sửa hồ sơ.');
      unavailable.id = 'account-edit-unavailable'; edit.setAttribute('aria-describedby', unavailable.id); main.append(unavailable);
    }
    card.append(main);
    if (ownProfile()) {
      const shortcuts = el('nav', 'account-profile-shortcuts');
      shortcuts.setAttribute('aria-label', 'Lối tắt hồ sơ');
      for (const [label, symbol, page] of [['Chuỗi', 'flame', 'streak'], ['Cài đặt', 'settings', 'settings']]) {
        const shortcut = button('', 'account-profile-shortcut');
        shortcut.append(icon(symbol), el('span', '', label));
        shortcut.addEventListener('click', () => emitNavigate(page));
        shortcuts.append(shortcut);
      }
      if (onRecap) {
        const recap = button('', 'account-profile-shortcut');
        recap.id = 'open-recap';
        recap.setAttribute('aria-haspopup', 'dialog');
        recap.setAttribute('aria-controls', 'clip-dialog');
        recap.append(icon('film'), el('span', '', 'Recap'));
        recap.addEventListener('click', () => onRecap(state.profileTab === 'month' ? filterMonth : ''));
        shortcuts.prepend(recap);
      }
      const utility = el('a', 'account-profile-shortcut');
      utility.href = 'https://qmstore.vercel.app';
      utility.target = '_blank'; utility.rel = 'noopener noreferrer';
      utility.append(icon('sparkle'), el('span', '', 'Tiện ích'));
      utility.setAttribute('aria-label', 'Mở Tiện ích Tăng Tương Tác MXH');
      shortcuts.append(utility);
      card.append(shortcuts);
    }
    if (ownProfile() && state.avatarError) {
      const error = notice(state.avatarError, 'error'); error.className += ' account-avatar-error'; card.append(error);
    }
    heading.append(stats);
    const content = el('section', 'account-post-section');
    const tabs = el('div', 'account-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Nội dung hồ sơ');
    const posts = state.posts.slice(0, state.postLimit);
    const filters = [['posts', `Tất cả (${posts.length}${state.postHasMore ? '+' : ''})`, 'grid']];
    if (ownProfile()) filters.push(['pinned', `Được ghim (${Math.min(pinned.length, pinLimit())})`, 'pin']);
    filters.push(['month', 'Theo tháng', 'month'], ['memories', 'Kỷ niệm', 'heart']);
    const tabButtons = filters.map(([key, label, symbol]) => {
      const tab = button('', 'account-tab'); tab.append(icon(symbol), document.createTextNode(label)); return [tab, key];
    });
    tabButtons.forEach(([control, key], index) => {
      control.setAttribute('role', 'tab'); control.setAttribute('aria-selected', String(state.profileTab === key));
      control.id = `account-tab-${key}`; control.setAttribute('aria-controls', 'account-post-panel');
      control.tabIndex = state.profileTab === key ? 0 : -1;
      control.addEventListener('click', () => { state.profileTab = key; renderProfile(); activeProfileMount()?.querySelector(`[data-account-tab="${key}"]`)?.focus(); });
      control.dataset.accountTab = key;
      control.addEventListener('keydown', event => {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
          event.preventDefault(); const next = tabButtons[event.key === 'Home' ? 0 : event.key === 'End' ? tabButtons.length - 1 : (index + (event.key === 'ArrowLeft' ? -1 : 1) + tabButtons.length) % tabButtons.length]; state.profileTab = next[1]; renderProfile();
          activeProfileMount()?.querySelector(`[data-account-tab="${next[1]}"]`)?.focus();
        }
      }); tabs.append(control);
    });
    const toolbar = el('div', 'account-gallery-toolbar'); toolbar.append(tabs); content.append(toolbar);
    const months = [...new Set(posts.map(postMonth).filter(Boolean))].sort().reverse();
    if (!months.includes(filterMonth)) filterMonth = months[0] || '';
    if (months.length) {
      const picker = el('select', 'account-month-select'); picker.setAttribute('aria-label', 'Xem ảnh theo tháng');
      if (state.profileTab !== 'month') { const all = el('option', '', 'Chọn tháng'); all.value = ''; all.disabled = true; picker.append(all); }
      for (const month of months) {
        const option = el('option', '', `Tháng ${Number(month.slice(5))}, ${month.slice(0, 4)}`);
        option.value = month; picker.append(option);
      }
      picker.value = state.profileTab === 'month' ? filterMonth : '';
      picker.addEventListener('change', () => { filterMonth = picker.value; state.profileTab = 'month'; renderProfile(); mount.querySelector('.account-month-select')?.focus(); });
      toolbar.append(picker);
    }
    const panel = el('div', 'account-post-panel'); panel.id = 'account-post-panel'; panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', `account-tab-${state.profileTab}`); panel.tabIndex = 0;
    panel.setAttribute('aria-busy', String(state.profileTab === 'posts' && state.postsBusy));
    if (state.postsBusy && !state.postsLoaded && !state.posts.length) {
      panel.append(notice(`Đang tải khoảnh khắc${ownProfile() ? ' của bạn' : ` của ${person.name}`}…`, 'loading'));
      const skeleton = el('div', 'account-post-grid account-post-skeleton'); skeleton.setAttribute('aria-hidden', 'true');
      for (let index = 0; index < 6; index++) skeleton.append(el('div', 'account-post-placeholder'));
      panel.append(skeleton);
    }
    else if (state.postsUnsupported) empty(panel, 'Chưa tải được lịch sử bài đăng', 'Máy chủ hiện chưa hỗ trợ đọc lịch sử cho bản tích hợp này.');
    else if (state.postsError && !state.posts.length) empty(panel, 'Chưa tải được bài đăng', state.postsError, 'Thử lại', () => loadPosts(true));
    else {
      if (state.postsError) panel.append(notice(state.postsError, 'error'));
      if (state.posts.length) {
        let visible = posts;
        if (state.profileTab === 'pinned') {
          visible = posts.filter(isPinned);
          panel.append(notice(pinLimit() ? `Ghim tối đa ${pinLimit()} ảnh trên thiết bị này.` : 'Đăng nhập để ghim khoảnh khắc.'));
          const missing = pinned.slice(0, pinLimit()).filter(id => !posts.some(post => post.id === id));
          if (missing.length) {
            const clear = button(`Bỏ ghim ${missing.length} ảnh chưa tải`);
            clear.addEventListener('click', () => { setPins(pinned.filter(id => !missing.includes(id))); renderProfile(); }); panel.append(clear);
          }
        } else if (state.profileTab === 'month') visible = posts.filter(post => postMonth(post) === filterMonth);
        else if (state.profileTab === 'memories') {
          const today = activityDate(Date.now());
          visible = posts.filter(post => { const day = activityDate(post.createdAt); return day && day < today && day.slice(8) === today.slice(8); });
          panel.append(notice('Cùng ngày này trong những tháng trước.'));
        } else if (ownProfile()) visible = [...posts.filter(isPinned), ...posts.filter(post => !isPinned(post))];
        if (visible.length) {
          const grid = el('div', 'account-post-grid');
          for (const post of visible) grid.append(postCard(post));
          panel.append(grid);
        } else panel.append(notice('Chưa có ảnh phù hợp trong lịch sử đã tải.'));
      } else empty(panel, 'Chưa có bài đăng để hiển thị',
        state.postHasMore ? 'Bạn có thể bấm Xem tiếp để tải phần lịch sử kế tiếp.' : ownProfile() ? 'Những khoảnh khắc bạn chia sẻ sẽ xuất hiện ở đây.' : 'Locket chưa trả về khoảnh khắc nào của người bạn này.',
        ownProfile() ? 'Tạo khoảnh khắc' : undefined, () => emitNavigate('camera'));
      if (state.postHasMore || state.posts.length > state.postLimit) {
        const more = button(state.postsBusy ? 'Đang tải…' : `Xem tiếp ${PROFILE_PAGE_SIZE} ảnh`, 'account-button account-load-more');
        more.disabled = state.postsBusy; panel.append(more); watchMorePosts(more);
      }
    }
    content.append(panel); mount.replaceChildren(card);
    if (state.profileError) {
      const recovery = el('div', 'account-profile-recovery'); recovery.append(notice(state.profileError, 'error'));
      const retry = button('Tải lại hồ sơ'); retry.addEventListener('click', () => loadProfile(true)); recovery.append(retry); mount.append(recovery);
    }
    mount.append(content);
    revealActiveTab(tabs);
  }

  function postCard(post) {
    const cached = postCards.get(post);
    const pinState = String(isPinned(post));
    if (cached && cached.dataset.pinned === pinState && cached.dataset.level === tier()) return cached;
    const article = el('article', 'account-post'); const media = button('', 'account-post-media');
    const imageSource = imageUrl(post.imageUrl || post.thumbnail_url); const videoUrl = https(post.videoUrl || post.video_url);
    media.setAttribute('aria-label', `Xem ${videoUrl ? 'video' : 'khoảnh khắc'}${text(post.caption) ? `: ${post.caption}` : post.createdAt ? ` ngày ${dateLabel(post.createdAt)}` : ' đã đăng'}`);
    media.addEventListener('click', () => openPost(post));
    if (imageSource) {
      const image = el('img'); image.alt = text(post.caption) || 'Ảnh đã đăng trên Locket';
      image.loading = 'lazy'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer'; image.src = imageSource;
      image.addEventListener('error', () => { image.remove(); media.prepend(icon('image', 'account-media-fallback')); }, { once: true }); media.append(image);
    } else media.append(icon(videoUrl ? 'film' : 'image', 'account-media-fallback'));
    if (videoUrl) { const badge = el('span', 'account-video-badge'); badge.append(icon('film')); media.append(badge); }
    article.append(media);
    if (text(post.caption) || post.createdAt) {
      const body = el('div', 'account-post-copy');
      if (text(post.caption)) body.append(el('p', '', post.caption));
      if (post.createdAt && dateLabel(post.createdAt)) { const time = el('time', '', dateLabel(post.createdAt)); time.dateTime = post.createdAt; body.append(time); }
      article.append(body);
    }
    article.dataset.pinned = pinState; article.dataset.level = tier();
    if (post.userId === normalizeAccountProfile(getSession()?.user).id) {
      if (post.id && pinLimit()) {
        const pin = button('', 'account-pin');
        pin.dataset.pinId = post.id; pin.setAttribute('aria-pressed', pinState);
        pin.title = isPinned(post) ? 'Bỏ ghim khoảnh khắc' : 'Ghim khoảnh khắc';
        pin.setAttribute('aria-label', pin.title); pin.append(icon('pin'));
        if (isPinned(post)) pin.append(el('span', '', 'Ghim'));
        pin.addEventListener('click', () => togglePin(post)); article.append(pin);
      }
      onMomentMenu(article, post);
    }
    postCards.set(post, article);
    return article;
  }

  function openPost(post) {
    dialog?.close(); dialog?.remove(); openActivity = undefined;
    const viewer = el('dialog', 'account-post-dialog'); dialog = viewer;
    const ownPost = post.userId === normalizeAccountProfile(getSession()?.user).id;
    const owner = ownPost ? normalizeAccountProfile(getSession()?.user) : currentProfile();
    viewer.setAttribute('aria-label', `Khoảnh khắc của ${owner.name}`);
    const close = button('', 'account-icon-button account-viewer-close'); close.setAttribute('aria-label', 'Đóng khoảnh khắc');
    close.append(icon('close')); close.addEventListener('click', () => viewer.close());
    const media = el('div', 'account-viewer-media');
    const videoUrl = https(post.videoUrl || post.video_url); const imageSource = imageUrl(post.imageUrl || post.thumbnail_url);
    if (videoUrl) {
      const video = el('video'); video.src = videoUrl; video.controls = true; video.playsInline = true; video.preload = 'metadata';
      if (imageSource) video.poster = imageSource; video.setAttribute('aria-label', text(post.caption) || 'Video của bạn'); media.append(video);
    } else if (imageSource) {
      const image = el('img'); image.src = imageSource; image.alt = text(post.caption) || 'Khoảnh khắc đã đăng trên Locket'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer'; media.append(image);
    } else media.append(el('p', 'account-unavailable-media', 'Ảnh chưa sẵn sàng.'));
    if (text(post.caption)) media.append(el('p', 'account-viewer-caption', post.caption));
    viewer.dataset.momentId = post.id;
    viewer.append(close, media);
    if (dateLabel(post.createdAt)) {
      const copy = el('div', 'account-viewer-copy');
      if (dateLabel(post.createdAt)) { const time = el('time', '', dateLabel(post.createdAt, true)); time.dateTime = post.createdAt; copy.append(time); }
      viewer.append(copy);
    }
    if (ownPost) onMomentMenu(viewer, post);
    viewer.addEventListener('close', () => { viewer.querySelector('video')?.pause(); viewer.remove(); if (dialog === viewer) { dialog = undefined; openActivity = undefined; } }, { once: true });
    const activity = el('section', 'account-viewer-activity'); activity.setAttribute('aria-label', 'Hoạt động của khoảnh khắc');
    viewer.append(activity);
    openActivity = { post, viewer, target: activity, version: 0 };
    document.body.append(viewer); viewer.showModal(); close.focus();
    loadPostActivity(post, viewer, activity);
  }

  function activityPerson(raw) {
    const userId = text(raw.userId || raw.uid || raw.id);
    const known = (getFriends() || []).find(friend => (friend.id || friend.uid) === userId);
    const self = normalizeAccountProfile(getSession()?.user);
    const remote = normalizeAccountProfile({ ...raw, name: raw.name || raw.fullName || raw.full_name, id: userId });
    const person = normalizeAccountProfile(known || (userId === self.id ? self : remote));
    if (/^(Tài khoản Locket|Bạn Locket)$/i.test(person.name)) person.name = remote.name;
    person.id = userId; person.avatar ||= remote.avatar; person.username ||= remote.username;
    if (/^(Tài khoản Locket|Bạn Locket)$/i.test(person.name)) person.name = person.username ? `@${person.username.replace(/^@/, '')}` : 'Chưa tải được tên';
    return person;
  }
  function viewerStrip(result, viewer, active) {
    const trigger = button('', 'account-viewers-trigger');
    trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-expanded', 'false');
    trigger.append(icon('eye'), el('span', '', `${result.viewCount} người đã xem`));
    const previews = el('span', 'account-viewers-avatars'); previews.setAttribute('aria-hidden', 'true');
    const people = result.viewers.map(entry => ({ entry, person: activityPerson(entry) }));
    for (const { person } of people.filter(item => item.person.avatar).slice(0, 3)) previews.append(avatar(person));
    trigger.append(previews);
    let listDialog;
    viewer.addEventListener('close', () => listDialog?.close(), { once: true });
    trigger.addEventListener('click', () => {
      if (!active() || !canViewPeople() || result.viewersLocked || listDialog?.open) return;
      const currentList = el('dialog', 'account-viewers-dialog'); listDialog = currentList;
      currentList.setAttribute('aria-label', 'Người đã xem khoảnh khắc');
      const header = el('header', 'account-viewers-heading');
      const close = button('', 'account-icon-button'); close.setAttribute('aria-label', 'Đóng danh sách người xem'); close.append(icon('close'));
      close.addEventListener('click', () => currentList.close());
      header.append(el('h2', '', `${result.viewCount} người đã xem`), close); currentList.append(header);
      const list = el('div', 'account-viewers-list'); list.setAttribute('role', 'list');
      for (const { entry, person } of people) {
        const row = el('div', 'account-activity-person'); row.setAttribute('role', 'listitem');
        const copy = el('span'), name = el('strong', '', person.name); badges?.decorateName(name, person); copy.append(name);
        if (person.username) copy.append(el('small', '', `@${person.username.replace(/^@/, '')}`));
        const when = dateLabel(entry.viewedAt, true);
        if (when) { const time = el('time', '', when); time.dateTime = entry.viewedAt; copy.append(time); }
        else copy.append(el('small', '', 'Locket chưa trả thời gian xem'));
        row.append(avatar(person), copy); list.append(row);
      }
      if (!people.length) list.append(notice(result.viewCount ? 'Locket chưa trả danh sách người xem.' : 'Chưa có ai xem khoảnh khắc này.'));
      if (people.length && result.viewCount > people.length) list.append(notice('Danh sách người xem Locket trả về chưa đầy đủ.'));
      for (const warning of result.warnings) list.append(notice(warning));
      currentList.append(list);
      currentList.addEventListener('close', () => {
        currentList.remove(); if (listDialog === currentList) listDialog = undefined; trigger.setAttribute('aria-expanded', 'false');
        if (active()) trigger.focus();
      }, { once: true });
      viewer.append(currentList); currentList.showModal(); trigger.setAttribute('aria-expanded', 'true'); close.focus();
    });
    return trigger;
  }
  async function loadPostActivity(post, viewer, target) {
    if (!post.id) { target.replaceChildren(notice('Khoảnh khắc này chưa có mã để tải hoạt động.')); return; }
    const revision = epoch, key = sessionKey(), activity = openActivity;
    const version = activity ? ++activity.version : 0;
    const active = () => isCurrent(revision, key) && dialog === viewer && viewer.open && openActivity === activity && activity?.version === version;
    target.replaceChildren(notice('Đang tải hoạt động…', 'loading'));
    try {
      const result = normalizeMomentActivity(await api(`/api/moment-activity?${new URLSearchParams({ momentId: post.id })}`));
      if (!active()) return;
      if (!canViewPeople()) { result.viewers = []; result.viewersLocked = true; }
      target.replaceChildren();
      const selfId = normalizeAccountProfile(getSession()?.user).id;
      if (selfId && post.userId === selfId) target.append(result.viewersLocked
        ? notice(`${result.viewCount} người đã xem · Đăng nhập để xem ai đã xem ảnh.`)
        : viewerStrip(result, viewer, active));
      const summary = el('div', 'account-activity-summary');
      summary.append(el('strong', '', result.reactionCount === null ? 'Cảm xúc chưa đầy đủ' : `${result.reactionCount} cảm xúc`));
      target.append(summary);
      for (const warning of result.warnings) target.append(notice(warning));
      badges?.load([...result.reactions, ...result.viewers].map(item => item.userId || item.uid || item.id));
      for (const [title, entries, reaction] of [['Cảm xúc', result.reactions, true]]) {
        const section = el('section', 'account-activity-section'); section.append(el('h3', '', title));
        if (!entries.length) section.append(el('p', 'account-notice', result.warnings.length ? 'Chưa tải được danh sách cảm xúc.' : 'Chưa có cảm xúc được trả về.'));
        for (const entry of entries) {
          const person = activityPerson(entry), row = el('div', 'account-activity-person');
          const copy = el('span'), name = el('strong', '', person.name); badges?.decorateName(name, person); copy.append(name);
          const when = dateLabel(entry.createdAt, true); if (when) copy.append(el('small', '', when));
          row.append(avatar(person), copy);
          if (reaction && text(entry.reaction)) row.append(el('span', 'account-activity-reaction', entry.reaction));
          section.append(row);
        }
        target.append(section);
      }
    } catch (error) {
      if (!active()) return;
      target.replaceChildren(notice(errorText(error), 'error'));
      const retry = button('Thử tải lại hoạt động'); retry.addEventListener('click', () => loadPostActivity(post, viewer, target)); target.append(retry);
    }
  }

  function refreshMembership() {
    if (lastTier !== tier()) {
      lastTier = tier(); visitsDialog?.close(); visits = null; visitsLoadedAt = 0; visitsRequest = undefined;
      if (state.profileLoaded) renderProfile();
      if (state.notificationsLoaded) renderNotifications();
      if (authenticated() && ['profile','notifications'].includes(document.body.dataset?.page)) void loadVisits(true);
    }
    const allowed = canViewPeople();
    if (viewerAccess === allowed) return;
    viewerAccess = allowed;
    if (!openActivity || !dialog?.open) return;
    const { post, viewer, target } = openActivity;
    const list = viewer.querySelector('.account-viewers-dialog'); list?.close(); list?.remove();
    // Remove previously rendered identities before starting a fresh request.
    target.replaceChildren(notice(allowed ? 'Đang tải hoạt động…' : 'Đăng nhập để xem ai đã xem ảnh.'));
    void loadPostActivity(post, viewer, target);
  }

  async function loadProfile(force = false) {
    if (!authenticated()) return;
    if (!ownProfile()) { await capabilities(); return; }
    if (profileRequest) return profileRequest;
    if (state.profileLoaded && !force && Date.now() - state.profileLoadedAt < ACCOUNT_CACHE_MS) return;
    const revision = epoch, key = sessionKey(), dataVersion = profileDataVersion;
    const request = (async () => {
      state.profileBusy = true; state.profileError = ''; if (!state.profileLoaded) renderProfile();
      const results = await Promise.allSettled([api('/api/profile'), capabilities()]);
      if (!isCurrent(revision, key)) return;
      if (dataVersion !== profileDataVersion) { state.profileBusy = false; return; }
      if (results[0].status === 'fulfilled') {
        state.profile = normalizeAccountProfile(results[0].value.user || results[0].value);
        state.profileLoadedAt = Date.now();
        getSession().user = { ...getSession().user, ...state.profile };
        window.dispatchEvent(new CustomEvent('luma:profileupdated', { detail: { user: { ...state.profile } } }));
      } else state.profileError = errorText(results[0].reason);
      state.profileLoaded = true; state.profileBusy = false; renderProfile();
    })();
    profileRequest = request;
    try { return await request; } finally { if (profileRequest === request) profileRequest = undefined; }
  }

  async function loadPosts(force = false) {
    if (!authenticated() || state.postsBusy) return;
    const person = currentProfile(); if (!person.id) return;
    const revision = epoch, key = sessionKey(), version = profileVersion;
    const current = () => isCurrent(revision, key) && version === profileVersion && person.id === currentProfile().id;
    state.postsBusy = true; state.postsError = ''; state.postsUnsupported = false;
    const previousCount = force ? 0 : Math.min(state.posts.length, state.postLimit);
    if (force) { state.postCursor = null; state.postHasMore = false; state.postLimit = PROFILE_PAGE_SIZE; state.postSeenCursors = []; }
    else if (state.postsLoaded) state.postLimit = previousCount + PROFILE_PAGE_SIZE;
    renderProfile();
    try {
      await collectOwnMoments({ api, userId: person.id, posts: force ? [] : state.posts, cursor: state.postCursor,
        hasMore: force || !state.postsLoaded || state.postHasMore, seenCursors: state.postSeenCursors, target: state.postLimit, isCurrent: current,
        onPage: page => { if (current()) Object.assign(state, { posts: [...new Map([...publishedPosts.values()].filter(post => post.userId === person.id).concat(page.posts).filter(post => !deletedPosts.has(post.id)).map(post => [momentKey(post), post])).values()].sort((a, b) => text(b.createdAt).localeCompare(text(a.createdAt))), postCursor: page.cursor, postHasMore: page.hasMore, postSeenCursors: page.seenCursors }); } });
    } catch (error) {
      if (!current()) return;
      state.postsUnsupported = unsupported(error); state.postsError = state.postsUnsupported ? '' : errorText(error);
    } finally {
      if (current()) {
        // Leave the manual button available when a page contains only duplicates.
        state.postAutoPaused = state.posts.length <= previousCount;
        state.postsLoaded = true; state.postsBusy = false; renderProfile();
      }
    }
  }

  function openEditor() {
    if (!authenticated()) return openLogin();
    if (!ownProfile() || state.avatarBusy || state.capabilities?.profileEdit !== true) return;
    dialog?.remove(); const editor = el('dialog', 'account-edit-dialog'); dialog = editor;
    editor.setAttribute('aria-labelledby', 'account-edit-title'); editor.setAttribute('aria-describedby', 'account-edit-description');
    const form = el('form', 'account-edit-form');
    const heading = el('div', 'account-edit-heading'); const title = el('h2', '', 'Góc nhỏ của bạn'); title.id = 'account-edit-title'; heading.append(title);
    const close = button('', 'account-icon-button'); close.setAttribute('aria-label', 'Đóng chỉnh sửa hồ sơ'); close.append(icon('close'));
    close.addEventListener('click', () => editor.close()); heading.append(close);
    const description = el('p', 'account-editor-description', 'Chỉnh sửa thông tin hồ sơ Locket của bạn. Thay đổi chỉ được gửi khi bạn bấm lưu.'); description.id = 'account-edit-description';
    form.append(heading, description);
    const person = currentProfile();
    const fields = {};
    for (const [name, label, type, value, max] of [
      ['firstName', 'Tên', 'text', person.firstName, 100], ['lastName', 'Họ', 'text', person.lastName, 100],
      ['birthdate', 'Ngày sinh', 'date', person.birthdate, undefined],
    ]) {
      const field = el('label', 'account-editor-field'); field.append(el('span', '', label));
      const input = el('input'); input.type = type; input.name = name; input.value = value;
      input.id = `account-edit-${name}`; field.htmlFor = input.id;
      if (name === 'firstName') input.autocomplete = 'given-name';
      if (name === 'lastName') input.autocomplete = 'family-name';
      if (max) input.maxLength = max;
      if (type === 'date') input.max = new Date().toISOString().slice(0, 10);
      if (name === 'firstName') input.required = true;
      fields[name] = input; field.append(input); form.append(field);
    }
    form.append(el('p', 'account-editor-description', 'Để trống ngày sinh nếu bạn muốn giữ nguyên thông tin hiện có.'));
    if (person.username) form.append(el('p', 'account-editor-description', `Tên người dùng: @${person.username.replace(/^@/, '')} · chưa hỗ trợ thay đổi tên người dùng.`));
    const status = notice(''); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
    const save = button('Lưu thay đổi', 'account-button primary'); save.type = 'submit';
    const cancel = button('Hủy', 'account-button'); cancel.addEventListener('click', () => editor.close());
    const actions = el('div', 'account-editor-actions'); actions.append(cancel, save);
    form.append(status, actions); editor.append(form); document.body.append(editor);
    let saving = false;
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (saving) return;
      status.classList.remove('error'); status.setAttribute('role', 'status');
      const firstName = fields.firstName.value.trim(); const lastName = fields.lastName.value.trim();
      if (!firstName) { status.textContent = 'Bạn hãy nhập tên.'; return; }
      const payload = {};
      if (firstName !== person.firstName) payload.firstName = firstName;
      if (lastName !== person.lastName) payload.lastName = lastName;
      if (fields.birthdate.value && fields.birthdate.value !== person.birthdate) payload.birthdate = fields.birthdate.value;
      if (!Object.keys(payload).length) { status.textContent = 'Bạn chưa thay đổi thông tin hồ sơ.'; return; }
      saving = true; save.disabled = true; close.disabled = true; cancel.disabled = true; save.textContent = 'Đang lưu…';
      form.setAttribute('aria-busy', 'true'); Object.values(fields).forEach(input => { input.disabled = true; }); status.textContent = 'Đang lưu hồ sơ lên Locket…';
      const revision = epoch;
      try {
        const result = await api('/api/profile', payload);
        if (revision !== epoch) return;
        if (!result.updated || !object(result.user)) throw new Error('Chưa nhận được xác nhận cập nhật hồ sơ. Hãy tải lại hồ sơ trước khi thử lại.');
        profileDataVersion++; state.profile = normalizeAccountProfile(result.user); state.profileLoaded = true; state.profileLoadedAt = Date.now(); getSession().user = { ...getSession().user, ...state.profile };
        window.dispatchEvent(new CustomEvent('luma:profileupdated', { detail: { user: { ...state.profile } } }));
        editor.close(); renderProfile(); notify('Đã cập nhật hồ sơ Locket.');
      } catch (error) { if (revision === epoch) { status.setAttribute('role', 'alert'); status.textContent = errorText(error); status.classList.add('error'); } }
      finally {
        saving = false; save.disabled = false; close.disabled = false; cancel.disabled = false; save.textContent = 'Lưu thay đổi';
        form.setAttribute('aria-busy', 'false'); Object.values(fields).forEach(input => { input.disabled = false; });
      }
    });
    editor.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
    editor.addEventListener('close', () => { editor.remove(); if (dialog === editor) dialog = undefined; profileMount?.querySelector('[data-account-edit]')?.focus(); }, { once: true });
    editor.showModal(); fields.firstName.focus();
  }

  async function acceptNotification(item) {
    if (!authenticated() || state.notificationActions.has(item.actorId)) return;
    const revision = epoch, key = sessionKey(); state.notificationActions.add(item.actorId); renderNotifications();
    try {
      await api('/api/friend-action', { userId: item.actorId, action: 'accept' });
      if (!isCurrent(revision, key)) return;
      invalidateNotifications();
      if (state.notificationSources.requests) state.notificationSources.requests = { ...state.notificationSources.requests,
        incoming: state.notificationSources.requests.incoming.filter(entry => text(entry.id || entry.uid || entry.localId) !== item.actorId) };
      state.notifications = state.notifications.filter(entry => entry.id !== item.id);
      notify('Đã chấp nhận lời mời kết bạn.');
      window.dispatchEvent(new CustomEvent('luma:friends-changed'));
    } catch (error) { if (isCurrent(revision, key)) notify(errorText(error), true); }
    finally { if (isCurrent(revision, key)) { state.notificationActions.delete(item.actorId); renderNotifications(); } }
  }

  function replyToInvite(id, action) {
    if (!authenticated() || !invitations.some(invite => invite.id === id)) return;
    window.dispatchEvent(new CustomEvent('luma:coop-action', { detail: { id, action } }));
  }
  window.addEventListener?.('luma:coop-invites', event => {
    if (!authenticated() || !Array.isArray(event.detail?.invites)) return;
    invitations = event.detail.invites.filter(invite => text(invite?.id) && text(invite?.authorId));
    renderNotifications();
  });
  function rememberReactions(moment, items) {
    if (!authenticated() || moment?.userId !== getSession().user?.id || !moment.id || deletedPosts.has(moment.id)) return;
    reactions.set(moment.id, items.filter(item => item.userId && item.userId !== moment.userId).map(item => {
      const actor = activityPerson(item);
      return { type: 'reaction', actorId: item.userId, actor, createdAt: item.createdAt,
        title: `${actor.name} đã thả ${item.reaction || 'cảm xúc'} vào khoảnh khắc của bạn`, imageUrl: https(moment.imageUrl), moment };
    }));
    if (reactions.size > 30) reactions.delete(reactions.keys().next().value);
  }
  window.addEventListener?.('luma:moment-reactions', event => {
    if (!Array.isArray(event.detail?.items)) return;
    rememberReactions(event.detail.moment, event.detail.items);
    if (document.body.dataset?.page === 'notifications') renderNotifications();
  });
  // Reuse visible feed data first. Only open the last three posts on explicit request.
  let checkingReactions = false;
  async function recentReactions() {
    if (!authenticated() || checkingReactions) return;
    const revision = epoch, key = sessionKey(), userId = getSession().user.id;
    checkingReactions = true; renderNotifications();
    try {
      let posts = (ownProfile() ? state.posts : postCache.get(userId)?.posts) || [];
      if (!posts.length) posts = (await api(`/api/history?userId=${encodeURIComponent(userId)}&limit=3`))?.moments || [];
      if (!isCurrent(revision, key)) return;
      const results = await Promise.allSettled(posts.filter(post => post.userId === userId && post.id).slice(0, 3).map(async post => {
        const data = await api(`/api/moment-activity?momentId=${encodeURIComponent(post.id)}`);
        if (isCurrent(revision, key) && Array.isArray(data?.reactions) && (!data.momentId || data.momentId === post.id)) rememberReactions(post, data.reactions);
      }));
      if (isCurrent(revision, key) && results.some(result => result.status === 'rejected')) notify('Chưa tải được hết cảm xúc gần đây.', true);
    } catch (error) { if (isCurrent(revision, key)) notify(errorText(error), true); }
    finally { if (isCurrent(revision, key)) { checkingReactions = false; renderNotifications(); } }
  }
  function activityRail() {
    const rail = el('aside', 'account-activity-rail');
    rail.append(el('h2', '', 'Hoạt động nổi bật'));
    const board = el('section', 'account-activity-card'), waiting = el('section', 'account-activity-card');
    board.append(el('h3', '', 'Bảng xếp hạng chuỗi'));
    const streak = getStreak();
    for (const friend of (streak?.friends || []).slice(0, 4)) {
      const row = button('', 'account-visit-row'), name = el('strong', '', friend.name || friend.username || 'Bạn bè Locket');
      badges?.decorateName(name, friend);
      row.append(avatar(friend), name, el('small', '', `${friend.currentCount} ngày`));
      row.addEventListener('click', () => openProfile(friend)); board.append(row);
    }
    const more = button('Xem chuỗi ngày', 'account-button'); more.addEventListener('click', () => emitNavigate('streak')); board.append(more);
    waiting.append(el('h3', '', 'Thử thách đang chờ'));
    for (const invite of invitations.slice(0, 3)) {
      const row = button('', 'account-visit-row'), friend = activityPerson({ id: invite.authorId });
      row.append(avatar(friend), el('strong', '', friend.name), el('small', '', 'Tham gia'));
      row.addEventListener('click', () => replyToInvite(invite.id, 'join')); waiting.append(row);
    }
    if (streak?.status === 'pending_today') {
      const camera = button('Chụp ảnh giữ chuỗi', 'account-button primary'); camera.addEventListener('click', () => emitNavigate('camera')); waiting.append(camera);
    } else if (!invitations.length) waiting.append(notice('Chưa có lời mời chụp chung.'));
    rail.append(board, waiting); return rail;
  }
  function renderNotifications() {
    const count = authenticated() ? state.notifications.filter(item => item.unread).length + invitations.length : 0;
    globalThis.window?.dispatchEvent?.(new CustomEvent('luma:notifications-count', { detail: { count } }));
    if (!notificationsMount) return;
    if (!authenticated()) { empty(notificationsMount, 'Những điều mới từ bạn bè', 'Kết nối tài khoản Locket để kiểm tra hoạt động từ tài khoản của bạn.', 'Kết nối Locket', openLogin, 'bell'); return; }
    notificationsMount.replaceChildren();
    const toolbar = el('div', 'account-activity-toolbar');
    const filters = el('div', 'account-notification-filters'); filters.setAttribute('role', 'group'); filters.setAttribute('aria-label', 'Lọc thông báo');
    for (const [key, label] of [['all', 'Tất cả'], ['reaction', 'Cảm xúc ❤️'], ['visit', 'Lượt xem hồ sơ 👀'], ['streak', 'Chuỗi & Khung đôi 🔥'], ['invite', 'Mời chụp 📷']]) {
      const control = button(label, 'account-filter-pill'); control.setAttribute('aria-pressed', String(key === state.notificationFilter));
      control.dataset.filter = key;
      control.addEventListener('click', () => {
        state.notificationFilter = key;
        if (key === 'reaction' && !reactions.size) void recentReactions();
        else renderNotifications();
        notificationsMount.querySelector(`[data-filter="${key}"]`)?.focus({ preventScroll: true });
      }); filters.append(control);
    }
    const refresh = button('', 'icon-button account-notification-refresh');
    refresh.append(icon('rotate'));
    refresh.setAttribute('aria-label', state.notificationsBusy ? 'Đang tải thông báo' : 'Tải lại thông báo');
    refresh.title = state.notificationsBusy ? 'Đang tải thông báo' : 'Tải lại thông báo';
    refresh.disabled = state.notificationsBusy;
    refresh.addEventListener('click', () => {
      void loadVisits(true); void loadNotifications(true);
      if (state.notificationFilter === 'reaction') void recentReactions();
    });
    toolbar.append(filters); notificationsMount.append(toolbar);
    revealActiveTab(filters);
    const refreshSlot = document.querySelector?.('#notifications-refresh-slot');
    if (refreshSlot) refreshSlot.replaceChildren(refresh);
    else toolbar.append(refresh);
    for (const message of state.activityErrors) notificationsMount.append(notice(message, 'error'));
    if (state.notificationsBusy && !state.notificationsLoaded) {
      const status = el('p', 'sr-only', 'Đang kiểm tra hoạt động mới…'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
      const skeletons = el('div', 'account-notification-skeleton-list'); skeletons.setAttribute('aria-hidden', 'true');
      for (let index = 0; index < 5; index++) {
        const row = el('div', 'account-notification-skeleton');
        const avatar = el('span', 'account-notification-skeleton-avatar');
        const copy = el('span', 'account-notification-skeleton-copy');
        copy.append(el('span', 'account-notification-skeleton-title'), el('span', 'account-notification-skeleton-detail'));
        row.append(avatar, copy); skeletons.append(row);
      }
      notificationsMount.append(status, skeletons); return;
    }
    const layout = el('div', 'account-activity-layout'), content = el('div', 'account-activity-content');
    layout.append(content, activityRail()); notificationsMount.append(layout);
    const items = [...state.notifications, ...[...reactions.values()].flat()];
    for (const invite of invitations) {
      const actor = activityPerson({ id: invite.authorId });
      items.push({ type: 'invite', id: invite.id, actor, actorId: actor.id, createdAt: invite.createdAt, title: `${actor.name} mời bạn chụp chung Khung bạn thân`, description: invite.caption, imageUrl: imageUrl(invite.imageUrl) });
    }
    if (tier() === 'gold') for (const visit of visits?.viewers || []) {
      const actor = activityPerson(visit);
      items.push({ type: 'visit', actor, actorId: actor.id, createdAt: visit.viewedAt, title: `${actor.name} đã xem hồ sơ của bạn` });
    }
    if (visits?.count && !items.some(item => item.type === 'visit')) {
      items.push({ type: 'visit', title: `${visits.count} bạn đã xem hồ sơ gần đây`, page: 'profile' });
    }
    const streak = getStreak();
    if (streak?.status === 'active_today') {
      items.push({ type: 'streak', title: `Bạn đã giữ chuỗi ${streak.currentCount} ngày liên tục`, page: 'streak', day: streak.today });
    }
    const dayKey = item => item.day || activityDate(item.createdAt);
    const visible = items.filter(item => state.notificationFilter === 'all' || item.type === state.notificationFilter || state.notificationFilter === 'streak' && item.type === 'invite')
      .sort((a, b) => dayKey(b).localeCompare(dayKey(a)) || text(b.createdAt).localeCompare(text(a.createdAt)));
    if (checkingReactions && state.notificationFilter === 'reaction') { content.append(notice('Đang tải cảm xúc gần đây…', 'loading')); return; }
    if (!visible.length) {
      const placeholder = el('div');
      empty(placeholder, state.activityErrors.length ? 'Chưa có đủ dữ liệu hoạt động' : 'Chưa có thông báo mới',
        state.activityErrors.length ? 'Hãy tải lại để kiểm tra những mục chưa kết nối được.' : state.notificationFilter === 'reaction' ? 'Chưa thấy cảm xúc trong những khoảnh khắc gần đây.' : 'Hoạt động mới của bạn bè sẽ xuất hiện tại đây.', undefined, undefined, 'bell');
      content.append(placeholder);
    } else {
      const list = el('div', 'account-notifications');
      const today = activityDate(Date.now()), yesterday = activityDate(Date.now() - 86_400_000);
      let previous = null;
      for (const item of visible) {
        const day = dayKey(item), period = day === today ? 'Hôm nay' : day === yesterday ? 'Hôm qua' : day ? 'Trước đó' : 'Hoạt động khác';
        if (period !== previous) list.append(el('h3', 'account-activity-period', period));
        previous = period;
        const known = (getFriends() || []).find(friend => (friend.id || friend.uid) === item.actorId);
        const actor = known ? normalizeAccountProfile(known) : item.actor || { id: item.actorId, name: 'Locket' };
        const row = el('article', `account-notification${item.unread ? ' unread' : ''}`);
        const open = button('', 'account-notification-open'); open.setAttribute('aria-label', item.title);
        open.append(item.type === 'streak' ? icon('flame') : avatar(actor));
        const copy = el('span', 'account-notification-copy');
        const title = el('p', '', item.type === 'message' && actor?.name ? `${actor.name} · ${item.title}` : item.title);
        badges?.decorateName(title, actor); copy.append(title);
        if (item.description && item.type !== 'friend_request') copy.append(el('span', '', item.description));
        if (item.createdAt && dateLabel(item.createdAt)) { const time = el('time', '', dateLabel(item.createdAt, true)); time.dateTime = item.createdAt; copy.append(time); }
        open.append(copy);
        if (item.imageUrl) {
          const image = el('img', 'account-activity-thumb'); image.alt = ''; image.loading = 'lazy'; image.referrerPolicy = 'no-referrer'; image.src = item.imageUrl; open.append(image);
        }
        const go = () => {
          if (item.type === 'visit') {
            if (item.actor) return openProfile(item.actor);
            showOwnProfile(); return emitNavigate('profile');
          }
          if (item.type === 'invite') return replyToInvite(item.id, 'join');
          if (item.type === 'reaction') return openPost(item.moment);
          return onOpenNotification ? onOpenNotification(item) : emitNavigate(item.page);
        };
        open.addEventListener('click', go); row.append(open);
        const actions = el('div', 'account-notification-actions');
        if (item.type === 'friend_request') {
          const accept = button(state.notificationActions.has(item.actorId) ? 'Đang xử lý…' : 'Chấp nhận', 'account-button primary'); accept.disabled = state.notificationActions.has(item.actorId);
          accept.addEventListener('click', () => acceptNotification(item)); actions.append(accept);
        }
        if (item.type === 'invite') {
          const join = button('Hưởng ứng', 'account-button primary'), decline = button('Từ chối');
          join.addEventListener('click', go); decline.addEventListener('click', () => replyToInvite(item.id, 'decline')); actions.append(join, decline);
        } else if (item.type === 'visit') {
          const view = button('Xem hồ sơ', 'account-button'); view.addEventListener('click', go); actions.append(view);
        }
        if (actions.children.length) row.append(actions);
        list.append(row);
      }
      content.append(list);
    }
  }

  async function loadNotifications(force = false) {
    if (!authenticated()) return;
    if (notificationsRequest) {
      const pending = notificationsRequest;
      await pending;
      if (authenticated() && state.notificationsLoadedAt === 0) return loadNotifications(true);
      return;
    }
    if (state.notificationsLoaded && !force && Date.now() - state.notificationsLoadedAt < ACCOUNT_CACHE_MS) return;
    const revision = epoch, key = sessionKey(), version = activityVersion;
    let invalidated = false;
    const request = (async () => {
      state.notificationsBusy = true; state.activityErrors = [];
      renderNotifications();
      const results = await Promise.allSettled([api('/api/friend-requests'), api('/api/conversations')]);
      if (!isCurrent(revision, key)) return;
      if (version !== activityVersion) {
        state.notificationsBusy = false; state.notificationsLoadedAt = 0; renderNotifications();
        invalidated = true;
        return;
      }
      for (const [index, label, field] of [[0, 'Lời mời kết bạn', 'requests'], [1, 'Tin nhắn', 'conversations']]) {
        const result = results[index];
        if (result.status === 'fulfilled') {
          const data = result.value;
          const valid = Array.isArray(index === 0 ? data?.incoming : data?.conversations);
          if (!valid) state.activityErrors.push(`${label}: dữ liệu chưa đúng định dạng.`);
          else state.notificationSources[field] = data;
          for (const warning of Array.isArray(data?.warnings) ? data.warnings : []) if (text(warning?.message)) state.activityErrors.push(`${label}: ${warning.message}`);
        } else state.activityErrors.push(`${label}: ${errorText(result.reason)}`);
      }
      state.notifications = aggregateAccountActivity({ ...state.notificationSources, selfId: normalizeAccountProfile(getSession()?.user).id });
      badges?.load(state.notifications.map(item => item.actorId));
      state.notificationsLoaded = true; state.notificationsLoadedAt = Date.now(); state.notificationsBusy = false; renderNotifications();
    })();
    notificationsRequest = request;
    try { await request; } finally { if (notificationsRequest === request) notificationsRequest = undefined; }
    if (invalidated && isCurrent(revision, key)) return loadNotifications(true);
  }

  function resetPosts() {
    filterMonth = ''; visitsDialog?.close();
    postObserver?.disconnect(); postObserver = undefined;
    const person = currentProfile();
    if (person.id && state.postsLoaded) postCache.set(person.id, { posts: state.posts, postsLoaded: true, postCursor: state.postCursor,
      postHasMore: state.postHasMore, postLimit: state.postLimit, postSeenCursors: state.postSeenCursors,
      postAutoPaused: state.postAutoPaused, postsUnsupported: state.postsUnsupported });
    profileVersion++; dialog?.close(); dialog?.remove(); dialog = undefined;
    Object.assign(state, { posts: [], postsLoaded: false, postsBusy: false, postsError: '', postsUnsupported: false,
      postCursor: null, postHasMore: false, postLimit: PROFILE_PAGE_SIZE, postSeenCursors: [], postAutoPaused: false, profileTab: 'posts', profileError: '' });
  }
  function restorePosts() {
    const cached = postCache.get(currentProfile().id);
    if (cached) Object.assign(state, cached);
  }
  function showOwnProfile() {
    checkSession();
    if (!state.viewedProfile) return;
    resetPosts(); state.viewedProfile = null; state.inlineFriendProfile = false; setInlineFriendProfile(false); restorePosts(); renderProfile();
  }
  function closeInlineFriendProfile() {
    if (!state.inlineFriendProfile) return;
    resetPosts(); state.viewedProfile = null; state.inlineFriendProfile = false; setInlineFriendProfile(false); restorePosts(); renderProfile(); emitNavigate('friends');
  }
  function openProfile(raw, { inline = window.location?.hash === '#friends' } = {}) {
    checkSession();
    if (!authenticated()) return openLogin();
    const person = normalizeAccountProfile(raw);
    if (!person.id) { notify('Chưa có thông tin để mở hồ sơ này.', true); return; }
    badges?.load([person.id], { force: true });
    if (person.id === normalizeAccountProfile(getSession()?.user).id) showOwnProfile();
    else {
      const changed = person.id !== state.viewedProfile?.id;
      if (changed) {
        resetPosts();
        if ((getFriends() || []).some(friend => (friend.id || friend.uid) === person.id)) {
          void api('/api/profile-views', { userId: person.id }).catch(() => {});
        }
      }
      state.viewedProfile = person; if (changed) restorePosts(); state.inlineFriendProfile = !!(inline && friendProfileMount);
      setInlineFriendProfile(state.inlineFriendProfile); renderProfile();
    }
    emitNavigate(state.inlineFriendProfile ? 'friends' : 'profile');
    if (state.inlineFriendProfile) refresh('profile');
  }
  function reset() {
    checkingReactions = false;
    lastTier = tier();
    visits = null; visitsLoadedAt = 0; visitsRequest = undefined; invitations = []; reactions.clear();
    epoch++; avatarUploadVersion++; resetPosts(); postCache.clear(); publishedPosts.clear(); deletedPosts.clear(); postCards = new WeakMap();
    profileRequest = notificationsRequest = capabilitiesRequest = undefined;
    Object.assign(state, { viewedProfile: null, inlineFriendProfile: false, profile: null, profileLoaded: false, profileLoadedAt: 0, profileBusy: false, capabilities: null,
      notifications: [], notificationSources: { requests: null, conversations: null }, notificationsLoaded: false, notificationsLoadedAt: 0, notificationsBusy: false, activityErrors: [], notificationFilter: 'all', notificationActions: new Set(), avatarBusy: false, avatarError: '' });
    setInlineFriendProfile(false);
    renderProfile(); renderNotifications();
  }
  async function refresh(page, { force = false } = {}) {
    checkSession();
    if (page === 'profile') {
      if (ownProfile()) void loadVisits(force);
      if (!state.postsLoaded || !activeProfileMount()?.children.length) renderProfile(); if (!authenticated()) return;
      badges?.load([currentProfile().id], { force });
      const version = profileVersion;
      await loadProfile(force);
      if (version === profileVersion && authenticated() && (!state.postsLoaded || force)) await loadPosts(force);
    } else if (page === 'notifications') {
      if (!state.notificationsLoaded || !notificationsMount?.children.length) renderNotifications();
      if (authenticated()) { void loadVisits(force); await loadNotifications(force); }
    }
  }
  function addOwnMoment(post) {
    checkSession();
    const id = normalizeAccountProfile(getSession()?.user).id;
    if (!authenticated() || !object(post) || post.userId !== id || deletedPosts.has(post.id)) return;
    publishedPosts.set(momentKey(post), post);
    const cached = ownProfile() ? state : postCache.get(id);
    if (!cached) return;
    cached.posts = [post, ...cached.posts.filter(entry => momentKey(entry) !== momentKey(post))];
    if (ownProfile()) {
      try { renderProfile(); } catch { /* A view failure must not turn a confirmed upload into a failed write. The cached post remains available. */ }
    }
  }
  function removeOwnMoment(momentId) {
    checkSession();
    if (!authenticated() || !momentId) return;
    deletedPosts.add(momentId);
    if (pinned.includes(momentId)) setPins(pinned.filter(id => id !== momentId));
    reactions.delete(momentId);
    for (const [key, post] of publishedPosts) if (post.id === momentId) publishedPosts.delete(key);
    state.posts = state.posts.filter(post => post.id !== momentId);
    for (const cached of postCache.values()) cached.posts = cached.posts.filter(post => post.id !== momentId);
    if (dialog?.dataset.momentId === momentId) { dialog.close(); dialog?.remove(); dialog = undefined; }
    try { renderProfile(); } catch { /* A confirmed Locket deletion remains committed if this view cannot render. */ }
  }
  function invalidateNotifications() { activityVersion++; state.notificationsLoadedAt = 0; }
  window.addEventListener?.('luma:friends-changed', invalidateNotifications);
  let inboxCount;
  window.addEventListener?.('luma:inbox-count', event => {
    const count = event.detail?.count;
    if (inboxCount !== undefined && count !== inboxCount) invalidateNotifications();
    inboxCount = count;
  });
  window.addEventListener?.('luma:streak', () => {
    if (ownProfile()) renderProfile();
    if (state.notificationsLoaded && document.body.dataset?.page === 'notifications') renderNotifications();
  });
  renderProfile(); renderNotifications();
  return { refresh, refreshMembership, reset, addOwnMoment, removeOwnMoment, openProfile, openMoment: openPost, showOwnProfile, closeInlineFriendProfile, isViewingFriendInline: () => state.inlineFriendProfile };
}
