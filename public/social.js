import { sessionMembershipTier } from './membership.js';
import { normalizeMomentActivity } from './account.js';
export { normalizeMomentActivity };

const $ = selector => document.querySelector(selector);
const REACTIONS = [['❤️', 'Yêu thích'], ['😂', 'Vui quá'], ['🥹', 'Xúc động'], ['😍', 'Đáng yêu'], ['🔥', 'Tuyệt quá'], ['✨', 'Lấp lánh']];
const QUICK_REACTIONS = [['❤️', 'Yêu thích'], ['🔥', 'Tuyệt quá'], ['😂', 'Vui quá'], ['😍', 'Đáng yêu'], ['👍', 'Thích'], ['🥰', 'Thương quá']];
const EXTRA_REACTIONS = ['😊', '🫶', '🤩', '😘', '👏', '💯', '🥳', '😭', '😮', '😎', '🤗', '🙏', '💖', '🌈', '🌻', '🐱', '🦋', '🍀'];
const emojiSegments = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
/** One emoji grapheme, including modifiers, flags and joined families; no prose. */
export function normalizeReactionEmoji(value) {
  if (typeof value !== 'string') return '';
  const clean = value.trim();
  if (!clean || [...clean].length > 20 || !/(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3)/u.test(clean)
    || !/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\uFE0E\uFE0F\u200D\u20E3\u{E0020}-\u{E007F}]|[0-9#*])+$/u.test(clean)) return '';
  if (emojiSegments && [...emojiSegments.segment(clean)].length !== 1) return '';
  if (!emojiSegments && !/^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?)*)$/u.test(clean)) return '';
  return clean;
}
const vietnamDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' });

export function vietnamDayKey(date = new Date()) {
  const parts = Object.fromEntries(vietnamDate.formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
function dailyRank(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  hash = Math.imul(hash ^ hash >>> 16, 2246822507);
  hash = Math.imul(hash ^ hash >>> 13, 3266489909);
  return (hash ^ hash >>> 16) >>> 0;
}
/** Daily presentation order; the caller's friends array and person objects stay untouched. */
export function orderFriendsForDay(friends, { accountId = '', date = new Date() } = {}) {
  if (!Array.isArray(friends)) return [];
  const seed = JSON.stringify([vietnamDayKey(date), String(accountId)]);
  return friends.map((friend, index) => {
    const id = String(friend?.id || friend?.uid || friend?.username || `friend-${index}`);
    return { friend, id, rank: dailyRank(JSON.stringify([seed, id])) };
  }).sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(item => item.friend);
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(text, className = 'social-button') { const node = el('button', className, text); node.type = 'button'; return node; }
function icon(name) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('class', 'icon'); node.setAttribute('aria-hidden', 'true'); node.setAttribute('focusable', 'false');
  const custom = {
    smile: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM8 14q4 5 8 0M9 9v1m6-1v1',
    mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3',
    phone: 'M5 3h3l2 5-3 2c1 3 4 6 7 7l2-3 5 2v3a2 2 0 0 1-2 2C10 21 3 14 3 5a2 2 0 0 1 2-2Z',
  };
  if (custom[name]) {
    node.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', custom[name]); node.append(path); return node;
  }
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', `#i-${name}`); node.append(use); return node;
}
function safeUrl(value) { try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; } }
export function meaningfulName(value) {
  return typeof value === 'string' && !/^(?:Bạn Locket|Bạn bè Locket|Tài khoản Locket|Đang tải hồ sơ…|Chưa tải được tên)$/i.test(value.trim()) ? value.trim() : '';
}
/** Partial friend refreshes must not replace a real identity with an API placeholder. */
export function resolveSocialIdentity(raw = {}, friends = []) {
  const id = raw.id || raw.uid || raw.userId;
  const known = Array.isArray(friends) ? friends.find(friend => (friend.id || friend.uid || friend.userId) === id) : friends.get(id);
  const username = known?.username?.trim() || raw.username?.trim() || '';
  const name = meaningfulName(known?.name) || meaningfulName(raw.name) || username || 'Bạn Locket';
  return { ...raw, ...(known || {}), id: id || known?.id || known?.uid, name, username,
    avatar: known?.avatar || known?.avatarUrl || raw.avatar || raw.avatarUrl };
}
function dateText(value, withTime = false) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(date);
}
function isoWeek(date = new Date()) {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  utc.setUTCDate(utc.getUTCDate() + 4 - (utc.getUTCDay() || 7));
  const start = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return { year: utc.getUTCFullYear(), week: Math.ceil((((utc - start) / 86400000) + 1) / 7) };
}

/** Account UI only. Every network mutation requires a direct user action. */
export function mountSocial({ api, getSession, getFriends, openLogin, navigate, openProfile, notify = () => {}, onFriendsChanged = () => {}, onMomentDeleted = () => {}, badges } = {}) {
  const friendRoot = $('#friend-tools');
  const chatRoot = $('#chat-root');
  const rollcallRoot = $('#rollcall-root');
  const state = {
    friendTab: 'search', searchTerm: '', searchResult: null, searchError: '', searching: false, filter: '',
    requests: null, requestError: '', requestsLoading: false, actionBusy: new Set(), requested: new Set(), accepted: new Set(),
    conversations: null, conversationsLoaded: false, conversationError: '', conversationsLoading: false,
    selected: null, messages: [], messageCursor: null, messageHasMore: false, messagesLoading: false,
    messageError: '', draft: '', replyMoment: null, sending: false, messageVersion: 0, conversationFilter: '',
    rollcall: null, rollcallError: '', rollcallLoading: false, rollcallVersion: 0, ...isoWeek(),
  };
  let sessionEpoch = 0;
  const momentControls = new Map();
  let quickReplyId = 0, localMessageId = 0, conversationRevision = 0;
  const localMessages = new Map();
  const momentReactions = new Map();
  const thumbnails = new Map();
  let voiceSheet, rain;
  const tier = () => sessionMembershipTier(getSession());
  const deletedMomentIds = new Set(), momentMenuTargets = new Map();
  const momentActivities = new Map(), activityQueue = [], activityTargets = new Map(), reactionFlights = new Set();
  let activeActivityReads = 0;
  const auth = () => !!getSession()?.authenticated;
  const canViewMomentViewers = () => auth() && getSession()?.features?.momentViewers === true;
  let viewerAccess = canViewMomentViewers();
  const ownsMoment = moment => {
    const session = getSession(), selfId = session?.user?.id || session?.user?.uid;
    return !!(session?.authenticated && selfId && moment.userId === selfId);
  };
  const sessionKey = () => { const session = getSession(); return session?.authenticated ? `${session.user?.id || session.user?.uid || ''}|${session.csrfToken || ''}` : ''; };
  const errorText = error => error?.message || 'Chưa thể tải từ Locket. Bạn thử lại sau nhé.';
  const friends = () => Array.isArray(getFriends?.()) ? getFriends() : [];
  const findFriend = id => friends().find(friend => (friend.id || friend.uid) === id);
  const identity = raw => resolveSocialIdentity(raw, friends());
  function avatar(raw, small = false) {
    const person = identity(raw);
    const wrap = el('span', `social-avatar${small ? ' small' : ''}`);
    const url = safeUrl(person.avatar);
    if (url) { const img = el('img'); img.src = url; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer'; img.addEventListener('error', () => { wrap.textContent = person.name.slice(0, 1).toUpperCase(); }, { once: true }); wrap.append(img); }
    else wrap.textContent = person.name.slice(0, 1).toUpperCase();
    return badges?.decorateAvatar(wrap, person) || wrap;
  }
  function personRow(raw, actions = []) {
    const person = identity(raw);
    const row = el('div', 'social-person-row'); const copy = el('span', 'social-person-copy');
    const name = el('strong', '', person.name); badges?.decorateName(name, person); copy.append(name);
    if (person.username) copy.append(el('small', '', `@${person.username.replace(/^@/, '')}`));
    else if (raw.createdAt) copy.append(el('small', '', dateText(raw.createdAt)));
    if (person.id && openProfile) {
      const profile = button('', 'social-profile-link profile-link');
      profile.setAttribute('aria-label', `Xem trang cá nhân của ${person.name}`);
      profile.append(avatar(person), copy);
      profile.addEventListener('click', () => openProfile(person));
      row.append(profile, ...actions);
    } else row.append(avatar(person), copy, ...actions);
    return row;
  }
  function empty(target, title, description, actionText, action) {
    const box = el('div', 'social-empty');
    const mark = el('span', 'social-empty-symbol'); mark.append(icon('chat'));
    box.append(mark, el('h3', '', title), el('p', '', description));
    if (actionText) { const btn = button(actionText); btn.addEventListener('click', action); box.append(btn); }
    target.replaceChildren(box);
  }
  function loading(target, text) { const node = el('p', 'social-notice social-loading', text); node.setAttribute('role', 'status'); target.replaceChildren(node); }
  function notice(text, kind = '') { const node = el('p', `social-notice ${kind}`.trim(), text); node.setAttribute('role', kind === 'error' ? 'alert' : 'status'); return node; }

  async function friendAction(person, action) {
    const userId = person.id || person.uid;
    if (!auth()) return openLogin();
    if (state.actionBusy.has(userId)) return;
    const epoch = sessionEpoch;
    state.actionBusy.add(userId); renderFriendTools();
    try {
      await api('/api/friend-action', { userId, action });
      if (epoch !== sessionEpoch) return;
      if (action === 'request') state.requested.add(userId);
      if (action === 'accept') { state.accepted.add(userId); onFriendsChanged(); }
      notify(action === 'accept' ? 'Đã chấp nhận lời mời kết bạn.' : 'Đã gửi lời mời kết bạn.');
      if (state.requests && action === 'accept') state.requests.incoming = (state.requests.incoming || []).filter(item => (item.id || item.uid) !== userId);
      if (state.requests && action === 'request' && !(state.requests.outgoing || []).some(item => (item.id || item.uid) === userId)) state.requests.outgoing = [...(state.requests.outgoing || []), person];
    } catch (error) { if (epoch === sessionEpoch) notify(errorText(error), true); }
    finally { if (epoch === sessionEpoch) { state.actionBusy.delete(userId); renderFriendTools(); } }
  }
  function requestButton(person, action) {
    const id = person.id || person.uid;
    const isFriend = !!findFriend(id) || state.accepted.has(id);
    const sent = state.requested.has(id) || (state.requests?.outgoing || []).some(item => (item.id || item.uid) === id);
    const self = id === getSession()?.user?.id;
    const btn = button(isFriend ? 'Đã là bạn' : sent ? 'Đã gửi lời mời' : self ? 'Là bạn' : action === 'accept' ? 'Chấp nhận' : 'Kết bạn', action === 'accept' || action === 'request' ? 'social-button primary' : 'social-button');
    btn.id = `social-friend-action-${action}-${encodeURIComponent(id || '')}`;
    btn.disabled = !id || isFriend || sent || self || state.actionBusy.has(id);
    if (state.actionBusy.has(id)) btn.textContent = 'Đang xử lý…';
    btn.addEventListener('click', () => friendAction(person, action)); return btn;
  }
  async function loadRequests() {
    if (!auth() || state.requestsLoading) return;
    const epoch = sessionEpoch;
    state.requestsLoading = true; state.requestError = ''; renderFriendTools();
    try { const result = await api('/api/friend-requests'); if (epoch === sessionEpoch) { state.requests = result; badges?.load([...(result.incoming || []), ...(result.outgoing || [])].map(item => item.id || item.uid)); } }
    catch (error) { if (epoch === sessionEpoch) state.requestError = errorText(error); }
    finally { if (epoch === sessionEpoch) { state.requestsLoading = false; renderFriendTools(); } }
  }
  async function searchFriend() {
    if (!auth()) return openLogin();
    if (state.searching) return;
    const clean = state.searchTerm.trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9_.]{1,40}$/.test(clean)) { state.searchError = 'Nhập tên người dùng Locket, ví dụ @tenban.'; renderFriendTools(); return; }
    state.searching = true; state.searchError = ''; state.searchResult = null; renderFriendTools();
    const epoch = sessionEpoch;
    try { const result = await api(`/api/friend-search?username=${encodeURIComponent(clean)}`); if (epoch === sessionEpoch) { state.searchResult = result.user; badges?.load([result.user?.id || result.user?.uid]); } }
    catch (error) { if (epoch === sessionEpoch) state.searchError = errorText(error); }
    finally { if (epoch === sessionEpoch) { state.searching = false; renderFriendTools(); } }
  }
  function renderFriendTools() {
    if (!friendRoot) return;
    if (!auth()) { friendRoot.replaceChildren(); return; }
    const activeId = friendRoot.contains(document.activeElement) ? document.activeElement.id : '';
    const selection = activeId ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : [];
    const filter = el('label', 'social-local-filter'); filter.htmlFor = 'social-local-search';
    filter.append(el('span', '', 'Tìm trong bạn bè'));
    const localInput = el('input'); localInput.id = 'social-local-search'; localInput.type = 'search'; localInput.placeholder = 'Tìm tên hoặc tên người dùng…'; localInput.value = state.filter;
    localInput.setAttribute('aria-controls', 'friends-content'); localInput.autocomplete = 'off';
    const friendsHeading = el('div', 'social-friends-heading'); const friendCount = el('span', 'social-friend-count'); friendCount.setAttribute('role', 'status');
    const updateCount = () => {
      const query = state.filter.toLocaleLowerCase('vi');
      const count = friends().filter(person => `${person.name || ''} ${person.username || ''}`.toLocaleLowerCase('vi').includes(query)).length;
      friendCount.textContent = query ? `${count} / ${friends().length}` : String(friends().length);
      friendCount.setAttribute('aria-label', query ? `${count} trong ${friends().length} bạn bè khớp tìm kiếm` : `${count} bạn bè`);
    };
    updateCount(); friendsHeading.append(el('h2', '', 'Bạn bè của bạn'), friendCount);
    localInput.addEventListener('input', () => { state.filter = localInput.value; updateCount(); window.dispatchEvent(new CustomEvent('luma:friend-filter', { detail: { query: state.filter } })); }); filter.append(localInput);
    const box = el('section', 'social-friend-tools'); box.setAttribute('aria-label', 'Tìm và kết nối bạn bè');
    const heading = el('div', 'social-connect-heading'); const headingCopy = el('div');
    headingCopy.append(el('h2', '', 'Thêm bạn mới'));
    heading.append(icon('users'), headingCopy); box.append(heading);
    const tabs = el('div', 'social-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Kết nối bạn bè');
    const tabOptions = [['search', 'Tìm bạn'], ['incoming', 'Lời mời đến'], ['outgoing', 'Đã gửi']];
    for (const [index, [key, label]] of tabOptions.entries()) {
      const tab = button(label); tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', String(state.friendTab === key));
      const count = key === 'incoming' ? state.requests?.incoming?.filter(person => !state.accepted.has(person.id || person.uid)).length : key === 'outgoing' ? state.requests?.outgoing?.length : 0;
      if (count) { tab.append(el('span', 'social-tab-count', count)); tab.setAttribute('aria-label', `${label}, ${count}`); }
      tab.id = `social-friends-tab-${key}`; tab.setAttribute('aria-controls', 'social-friends-panel'); tab.tabIndex = state.friendTab === key ? 0 : -1;
      tab.addEventListener('click', () => { state.friendTab = key; renderFriendTools(); if (key !== 'search' && !state.requests) loadRequests(); }); tabs.append(tab);
      tab.addEventListener('keydown', event => {
        const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        const position = event.key === 'Home' ? 0 : event.key === 'End' ? tabOptions.length - 1 : offset ? (index + offset + tabOptions.length) % tabOptions.length : -1;
        if (position === -1) return;
        event.preventDefault(); const next = tabOptions[position][0]; state.friendTab = next; renderFriendTools();
        $(`#social-friends-tab-${next}`)?.focus(); if (next !== 'search' && !state.requests) loadRequests();
      });
    }
    box.append(tabs); const panel = el('div', 'social-friend-panel'); panel.id = 'social-friends-panel'; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', `social-friends-tab-${state.friendTab}`);
    if (state.friendTab === 'search') {
      const form = el('form', 'social-search-form'); const label = el('label', '', 'Tên người dùng trên Locket'); label.htmlFor = 'social-username'; form.setAttribute('aria-busy', String(state.searching));
      const row = el('div', 'social-input-row'); const input = el('input'); input.id = 'social-username'; input.type = 'text'; input.autocomplete = 'off'; input.placeholder = '@tenban'; input.maxLength = 41; input.value = state.searchTerm;
      input.autocapitalize = 'none'; input.spellcheck = false; input.setAttribute('aria-describedby', state.searchError ? 'social-search-error social-search-help' : 'social-search-help'); input.setAttribute('aria-invalid', String(!!state.searchError));
      input.addEventListener('input', () => { state.searchTerm = input.value; }); input.disabled = state.searching;
      const submit = button(state.searching ? 'Đang tìm…' : 'Tìm bạn', 'social-button primary'); submit.id = 'social-search-submit'; submit.type = 'submit'; submit.disabled = state.searching;
      row.append(input, submit); form.append(label, row); form.addEventListener('submit', event => { event.preventDefault(); searchFriend(); }); panel.append(form);
      if (state.searchError) { const error = notice(state.searchError, 'error'); error.id = 'social-search-error'; panel.append(error); }
      if (state.searchResult) panel.append(personRow(state.searchResult, [requestButton(state.searchResult, 'request')]));
      const help = el('p', 'social-help', 'Dùng đúng tên người dùng từ hồ sơ Locket của bạn bè.'); help.id = 'social-search-help'; panel.append(help);
    } else if (state.requestsLoading) loading(panel, 'Đang tải lời mời…');
    else if (state.requestError) empty(panel, 'Chưa tải được lời mời.', state.requestError, 'Thử lại', loadRequests);
    else if (!state.requests) empty(panel, 'Lời mời kết nối.', 'Tải lời mời từ tài khoản Locket của bạn.', 'Tải lời mời', loadRequests);
    else {
      const incoming = state.friendTab === 'incoming';
      const list = (incoming ? state.requests.incoming : state.requests.outgoing) || [];
      const visible = incoming ? list.filter(person => !state.accepted.has(person.id || person.uid)) : list;
      if (!visible.length) empty(panel, incoming ? 'Chưa có lời mời mới.' : 'Chưa có lời mời đã gửi.', incoming ? 'Khi có ai muốn kết nối, lời mời sẽ xuất hiện ở đây.' : 'Bạn có thể tìm một người bạn bằng tên Locket.');
      else for (const person of visible) panel.append(personRow(person, incoming ? [requestButton(person, 'accept')] : [el('span', 'social-pending', 'Đang chờ')]));
      if (visible.length) panel.append(el('p', 'social-help', incoming ? 'Chấp nhận để bắt đầu chia sẻ khoảnh khắc với nhau. Các thao tác lời mời khác có trong ứng dụng Locket.' : 'Lời mời đang chờ phản hồi. Bạn có thể hủy lời mời trong ứng dụng Locket.'));
      for (const warning of state.requests.warnings || []) panel.append(notice(warning.message));
      const reload = button('Tải lại lời mời', 'social-text-button'); reload.addEventListener('click', loadRequests); panel.append(reload);
    }
    box.append(panel);
    panel.setAttribute('aria-busy', String(state.requestsLoading || state.searching));
    friendRoot.replaceChildren(box, friendsHeading, filter);
    if (activeId) { const next = document.getElementById(activeId); if (next && friendRoot.contains(next) && !next.disabled) { next.focus({ preventScroll: true }); if (selection[0] != null && typeof next.setSelectionRange === 'function') next.setSelectionRange(...selection); } }
  }

  function uniqueMessages(messages) {
    const ids = new Set(), tokens = new Set();
    return messages.filter(message => {
      if ((message.id && ids.has(message.id)) || (message.clientToken && tokens.has(message.clientToken))) return false;
      if (message.id) ids.add(message.id); if (message.clientToken) tokens.add(message.clientToken);
      return true;
    });
  }
  function selectedReceiver() { return state.selected?.peerId || state.selected?.userId; }
  function mergeLocalMessages(messages, receiverId) {
    const local = localMessages.get(receiverId) || [];
    const remaining = local.filter(item => !messages.some(remote => (remote.id && remote.id === item.id) || (remote.clientToken && remote.clientToken === item.clientToken)));
    localMessages.set(receiverId, remaining);
    return uniqueMessages([...messages, ...remaining]);
  }
  function addLocalMessage(receiverId, text, momentId) {
    const message = { id: `local-${++localMessageId}`, localId: localMessageId, senderId: getSession()?.user?.id,
      receiverId, isMe: true, text, momentId: momentId || null, createdAt: new Date().toISOString(), pending: true };
    localMessages.set(receiverId, [...(localMessages.get(receiverId) || []), message]);
    if (selectedReceiver() === receiverId) state.messages = [...state.messages, message];
    return message;
  }
  function finishLocalMessage(message, result) {
    if (!result?.sent || !result.conversationId) throw new Error('Chưa xác nhận được lời nhắn. Hãy kiểm tra Locket trước khi gửi lại.');
    const confirmed = { ...message, ...result.message, id: result.message?.id || result.id || message.id,
      createdAt: result.message?.createdAt || message.createdAt, pending: false, conversationId: result.conversationId };
    const replace = list => list.map(item => item.localId === message.localId ? confirmed : item);
    localMessages.set(message.receiverId, replace(localMessages.get(message.receiverId) || []));
    if (selectedReceiver() === message.receiverId) {
      state.messages = uniqueMessages(replace(state.messages));
      state.selected = { ...state.selected, id: result.conversationId, conversationId: result.conversationId };
    }
    const existing = (state.conversations || []).find(item => !item.isGroup && (item.peerId || item.userId) === message.receiverId);
    // A slower acknowledgement must not move an older reply ahead of a newer one.
    if (!existing?.localMessageId || existing.localMessageId <= message.localId) {
      const conversation = { ...existing, id: result.conversationId, conversationId: result.conversationId,
        peerId: message.receiverId, isGroup: false, lastMessage: message.text, updatedAt: confirmed.createdAt,
        unreadCount: existing?.unreadCount || 0, localMessageId: message.localId, localRevision: ++conversationRevision };
      state.conversations = [conversation, ...(state.conversations || []).filter(item => item !== existing)];
    }
  }
  function removeLocalMessage(message) {
    localMessages.set(message.receiverId, (localMessages.get(message.receiverId) || []).filter(item => item.localId !== message.localId));
    if (selectedReceiver() === message.receiverId) state.messages = state.messages.filter(item => item.localId !== message.localId);
  }
  function conversationPerson(conversation) {
    return conversation.isGroup ? { name: 'Hội thoại nhóm' } : identity({ id: conversation.peerId || conversation.userId });
  }
  async function loadConversations({ force = false } = {}) {
    if (!auth() || state.conversationsLoading || (state.conversationsLoaded && !force)) return;
    state.conversationsLoading = true; state.conversationError = ''; renderChat();
    const epoch = sessionEpoch, revision = conversationRevision;
    try {
      const result = await api('/api/conversations');
      if (epoch === sessionEpoch) {
        const newer = (state.conversations || []).filter(item => item.localRevision > revision);
        state.conversationsLoaded = true;
        state.conversations = [...newer, ...(result.conversations || []).filter(item => !newer.some(local => local.id === item.id || (!item.isGroup && (local.peerId || local.userId) === (item.peerId || item.userId))))];
        badges?.load(state.conversations.filter(item => !item.isGroup).map(item => item.peerId || item.userId));
      }
    }
    catch (error) { if (epoch === sessionEpoch) state.conversationError = errorText(error); }
    finally { if (epoch === sessionEpoch) { state.conversationsLoading = false; renderChat(); } }
  }
  function selectConversation(conversation) {
    if (state.sending) return;
    state.selected = conversation; state.messages = [...(localMessages.get(conversation?.peerId || conversation?.userId) || [])]; state.messageCursor = null; state.messageHasMore = false; state.messageError = ''; state.messagesLoading = false; state.replyMoment = null; state.draft = ''; state.messageVersion++;
    renderChat();
    $('#social-thread-title')?.focus({ preventScroll: true });
    if (conversation?.id || conversation?.conversationId) loadMessages();
  }
  async function loadMessages({ older = false } = {}) {
    if (!auth() || state.messagesLoading || !state.selected) return;
    const conversationId = state.selected.id || state.selected.conversationId;
    if (!conversationId) return;
    const version = ++state.messageVersion;
    state.messagesLoading = true; state.messageError = ''; renderChat();
    const list = $('.social-message-list'); const oldHeight = list?.scrollHeight || 0;
    try {
      const query = new URLSearchParams({ conversationId }); if (older && state.messageCursor) query.set('cursor', state.messageCursor);
      const data = await api(`/api/messages?${query}`);
      if (version !== state.messageVersion) return;
      badges?.load([getSession()?.user?.id, state.selected?.peerId || state.selected?.userId, ...(data.messages || []).map(item => item.senderId)]);
      if (older) state.messages = uniqueMessages([...(data.messages || []), ...state.messages]);
      else state.messages = mergeLocalMessages(data.messages || [], selectedReceiver());
      state.messageCursor = data.cursor || null; state.messageHasMore = !!data.hasMore && !!state.messageCursor;
    } catch (error) { if (version === state.messageVersion) state.messageError = errorText(error); }
    finally {
      if (version === state.messageVersion) {
        state.messagesLoading = false; renderChat();
        const current = $('.social-message-list'); if (current) current.scrollTop = older ? current.scrollHeight - oldHeight : current.scrollHeight;
      }
    }
  }
  async function sendMessage() {
    if (!auth()) return openLogin();
    if (!state.selected || state.sending) return;
    const receiverId = state.selected.peerId || state.selected.userId;
    const text = state.draft.trim();
    if (!receiverId || (!text && !state.replyMoment)) return;
    const draft = state.draft, replyMoment = state.replyMoment, epoch = sessionEpoch;
    const message = addLocalMessage(receiverId, text, replyMoment?.id);
    state.draft = ''; state.replyMoment = null; state.sending = true; state.messageError = ''; renderChat();
    const list = $('.social-message-list'); if (list) list.scrollTop = list.scrollHeight;
    try {
      const result = await api('/api/message', { receiverId, text, ...(replyMoment ? { momentId: replyMoment.id } : {}) });
      if (epoch !== sessionEpoch) return;
      finishLocalMessage(message, result);
    } catch (error) {
      if (epoch === sessionEpoch) {
        removeLocalMessage(message); state.messageError = errorText(error);
        if (selectedReceiver() === receiverId && !state.draft) { state.draft = draft; state.replyMoment = replyMoment; }
      }
    } finally { if (epoch === sessionEpoch) { state.sending = false; renderChat(); $('#social-message-text')?.focus({ preventScroll: true }); } }
  }

  function messagePhoto(id, source) {
    const url = safeUrl(source) || thumbnails.get(id);
    if (!url || deletedMomentIds.has(id)) return null;
    const image = el('img', 'social-reply-thumbnail');
    image.alt = 'Ảnh Locket được trả lời'; image.loading = 'lazy'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer'; image.src = url;
    image.addEventListener('error', () => image.remove(), { once: true }); return image;
  }
  function chatTool(symbol, title) {
    const control = button('', 'social-chat-tool'); control.append(icon(symbol));
    control.title = title; control.setAttribute('aria-label', title); return control;
  }
  function chatAvatar(person, conversation) {
    const wrap = el('span', 'social-presence'); wrap.append(avatar(person, true));
    if (person.online === true || conversation?.online === true) {
      const dot = el('i', 'social-online'); dot.setAttribute('role', 'img'); dot.setAttribute('aria-label', 'Đang hoạt động'); wrap.append(dot);
    }
    return wrap;
  }
  // The Locket chat endpoint accepts text and moment IDs only. Audio stays
  // on this device unless the user explicitly opens the system share sheet.
  function voiceNote() {
    if (!auth() || voiceSheet?.open) return;
    const sheet = el('dialog', 'modal social-voice-note'); voiceSheet = sheet;
    sheet.setAttribute('aria-label', 'Ghi âm');
    const head = el('div', 'modal-close-row'), close = chatTool('close', 'Đóng ghi âm');
    close.addEventListener('click', () => sheet.close()); head.append(el('h2', '', 'Ghi âm'), close);
    const info = notice('Ghi tối đa 60 giây. Locket chỉ nhận tin nhắn chữ và ảnh. Bạn có thể nghe lại, lưu hoặc chia sẻ bản ghi qua ứng dụng khác.');
    const record = button('Bắt đầu ghi', 'social-button primary'), output = el('div', 'social-voice-preview');
    let recorder, stream, url, timeout;
    const stop = () => {
      clearTimeout(timeout);
      if (recorder?.state === 'recording') recorder.stop();
      stream?.getTracks().forEach(track => track.stop());
    };
    sheet.addEventListener('close', () => { stop(); if (url) URL.revokeObjectURL(url); sheet.remove(); if (voiceSheet === sheet) voiceSheet = undefined; }, { once: true });
    record.addEventListener('click', async () => {
      if (recorder?.state === 'recording') { stop(); return; }
      record.disabled = true;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!sheet.open) { stop(); return; }
        recorder = new MediaRecorder(stream);
        const pieces = [];
        recorder.ondataavailable = e => { if (e.data.size) pieces.push(e.data); };
        recorder.onstop = () => {
          clearTimeout(timeout); stream.getTracks().forEach(track => track.stop());
          if (!sheet.open) return;
          record.disabled = false; record.textContent = 'Ghi lại';
          if (!pieces.length) { info.textContent = 'Không có âm thanh. Hãy thử ghi lại.'; return; }
          if (url) URL.revokeObjectURL(url);
          const type = pieces[0].type.split(';')[0], file = new File(pieces, `loi-nhan.${type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'}`, { type });
          url = URL.createObjectURL(file);
          const audio = el('audio'), download = el('a', 'social-button', 'Lưu bản ghi');
          audio.controls = true; audio.src = url; download.href = url; download.download = file.name;
          info.textContent = 'Bản ghi trên thiết bị. Đóng cửa sổ để xóa.'; output.replaceChildren(audio, download);
          if (navigator.canShare?.({ files: [file] })) {
            const share = button('Chia sẻ'); share.addEventListener('click', () => navigator.share({ files: [file] }).catch(error => {
              if (error.name !== 'AbortError') info.textContent = 'Không chia sẻ được. Bạn có thể lưu bản ghi.';
            })); output.append(share);
          }
        };
        recorder.start(); record.disabled = false; record.textContent = 'Dừng ghi'; info.textContent = 'Đang ghi âm…';
        output.replaceChildren(); timeout = setTimeout(stop, 60_000);
      } catch { stop(); record.disabled = false; info.textContent = 'Không mở được micro. Kiểm tra quyền ghi âm và trình duyệt.'; }
    });
    sheet.append(head, info, output, record); document.body.append(sheet); sheet.showModal();
  }
  function renderChat() {
    const unread = auth() ? (state.conversations || []).reduce((count, item) => count + (Number.isInteger(item.unreadCount) && item.unreadCount > 0 ? item.unreadCount : 0), 0) : 0;
    globalThis.window?.dispatchEvent?.(new CustomEvent('luma:inbox-count', { detail: { count: unread } }));
    if (!chatRoot) return;
    if (!auth()) return empty(chatRoot, 'Một lời gửi riêng.', 'Kết nối Locket để mở hội thoại và gửi tin nhắn đến bạn bè.', 'Kết nối tài khoản', openLogin);
    const activeId = chatRoot.contains(document.activeElement) ? document.activeElement.id : '';
    const selection = activeId ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : [];
    const previousScroll = $('.social-message-list')?.scrollTop || 0;
    const layout = el('div', `social-chat-layout${state.selected ? ' has-selection' : ''}`);
    const sidebar = el('section', 'social-chat-sidebar'); sidebar.setAttribute('aria-label', 'Danh sách hội thoại');
    const sidebarHeading = el('div', 'social-chat-sidebar-heading'); sidebarHeading.append(el('h2', '', 'Trò chuyện'), icon('chat')); sidebar.append(sidebarHeading);
    const searchLabel = el('label', 'social-conversation-search'); searchLabel.append(el('span', 'sr-only', 'Tìm cuộc trò chuyện'));
    const searchInput = el('input'); searchInput.id = 'social-conversation-search'; searchInput.type = 'search'; searchInput.placeholder = 'Tìm cuộc trò chuyện…'; searchInput.value = state.conversationFilter; searchInput.autocomplete = 'off';
    searchInput.addEventListener('input', () => { state.conversationFilter = searchInput.value; renderChat(); }); searchLabel.append(searchInput); sidebar.append(searchLabel);
    const start = el('label', 'social-new-chat'); start.append(el('span', '', 'Bắt đầu với một người bạn'));
    const select = el('select'); select.id = 'social-chat-person'; select.setAttribute('aria-label', 'Chọn bạn để nhắn tin'); const placeholder = el('option', '', friends().length ? 'Chọn bạn bè…' : 'Chưa có bạn bè'); placeholder.value = ''; select.append(placeholder);
    for (const person of friends()) { const option = el('option', '', person.name || person.username || 'Bạn Locket'); option.value = person.id || person.uid; select.append(option); }
    select.disabled = state.sending || !friends().length;
    select.addEventListener('change', () => {
      const existing = (state.conversations || []).find(item => item.peerId === select.value && !item.isGroup);
      if (select.value) selectConversation(existing || { peerId: select.value, isGroup: false });
    }); start.append(select); sidebar.append(start);
    if (!friends().length) sidebar.append(el('p', 'social-chat-friends-note', 'Kết nối với bạn bè để bắt đầu cuộc trò chuyện.'));
    const conversationList = el('div', 'social-conversation-list'); conversationList.setAttribute('aria-busy', String(state.conversationsLoading));
    if (state.conversationsLoading && !state.conversations) loading(conversationList, 'Đang tải hội thoại…');
    else if (state.conversationError) empty(conversationList, 'Chưa mở được hội thoại.', state.conversationError, 'Thử lại', () => loadConversations({ force: true }));
    else if (!state.conversations?.length) empty(conversationList, 'Chưa có hội thoại.', friends().length ? 'Chọn một người bạn ở trên để gửi lời chào đầu tiên.' : 'Hội thoại sẽ xuất hiện ở đây khi Locket trả về tin nhắn của bạn.');
    else for (const conversation of state.conversations.filter(item => { const person = conversationPerson(item); return `${person.name || ''} ${person.username || ''} ${item.lastMessage || ''}`.toLocaleLowerCase('vi').includes(state.conversationFilter.trim().toLocaleLowerCase('vi')); })) {
      const person = conversationPerson(conversation);
      const item = button('', 'social-conversation');
      item.id = `social-conversation-${conversation.id || conversation.conversationId}`;
      const selected = !!state.selected && (state.selected.id || state.selected.conversationId) === (conversation.id || conversation.conversationId);
      item.classList.toggle('selected', selected); if (selected) item.setAttribute('aria-current', 'true');
      const copy = el('span', 'social-conversation-copy'), name = el('strong', '', person.name); badges?.decorateName(name, person);
      copy.append(name, el('small', '', conversation.isGroup ? 'Hội thoại nhóm · Mở bằng Locket' : conversation.lastMessage || 'Mở hội thoại'));
      item.append(chatAvatar(person, conversation), copy);
      const meta = el('span', 'social-conversation-meta');
      if (conversation.typing === true || person.typing === true) meta.append(el('small', 'social-chat-typing', 'Đang nhắn…'));
      else if (conversation.updatedAt) { const time = el('time', '', dateText(conversation.updatedAt)); time.dateTime = conversation.updatedAt; meta.append(time); }
      if (conversation.unreadCount) { const count = el('span', 'social-unread', conversation.unreadCount > 99 ? '99+' : conversation.unreadCount); count.setAttribute('aria-label', `${conversation.unreadCount} tin chưa đọc`); meta.append(count); }
      item.append(meta);
      if (conversation.isGroup) { item.disabled = true; item.title = 'Tin nhắn nhóm chưa được hỗ trợ trong bản này.'; }
      else item.disabled = state.sending;
      item.addEventListener('click', () => selectConversation(conversation)); conversationList.append(item);
    }
    if (!conversationList.children.length && state.conversationFilter) conversationList.append(notice('Không tìm thấy cuộc trò chuyện.'));
    sidebar.append(conversationList); layout.append(sidebar);
    const thread = el('section', 'social-thread'); thread.setAttribute('aria-label', 'Nội dung tin nhắn');
    if (!state.selected) empty(thread, 'Nói một câu, gần hơn một chút.', 'Chọn một hội thoại hoặc bắt đầu với bạn bè. Tin nhắn được tải khi bạn mở hội thoại.');
    else {
      const peer = identity({ id: state.selected.peerId || state.selected.userId });
      const header = el('div', 'social-thread-heading');
      const back = button('', 'social-chat-back'); back.append(icon('chevron')); back.setAttribute('aria-label', 'Về danh sách hội thoại'); back.disabled = state.sending;
      back.addEventListener('click', () => { state.selected = null; state.messageVersion++; state.messagesLoading = false; renderChat(); $('#social-chat-person')?.focus({ preventScroll: true }); });
      const peerCopy = el('div', 'social-thread-person'); const title = el('h2', '', peer.name); title.id = 'social-thread-title'; title.tabIndex = -1; peerCopy.append(title);
      badges?.decorateName(title, peer);
      const preview = button('Xem khoảnh khắc', 'social-peer-preview');
      preview.addEventListener('click', () => openProfile?.(peer)); peerCopy.append(preview);
      const call = chatTool('phone', `Gọi cho ${peer.name}`);
      const phone = String(peer.phoneNumber || peer.phone || '').replace(/[\s()-]/g, '');
      if (/^\+?\d{8,15}$/.test(phone)) call.addEventListener('click', () => { window.location.href = 'tel:' + phone; });
      else {
        call.title = 'Locket chưa cung cấp số điện thoại để gọi.';
        call.setAttribute('aria-disabled', 'true'); call.addEventListener('click', () => notify(call.title));
      }
      header.append(back, chatAvatar(peer, state.selected), peerCopy, call);
      const reload = button('', 'social-text-button social-thread-refresh'); reload.append(icon('rotate')); reload.setAttribute('aria-label', 'Tải lại tin nhắn'); reload.title = 'Tải lại tin nhắn'; reload.disabled = state.messagesLoading || state.sending || !(state.selected.id || state.selected.conversationId);
      reload.addEventListener('click', () => loadMessages()); header.append(reload); thread.append(header);
      const messages = el('div', 'social-message-list'); messages.setAttribute('role', 'log'); messages.setAttribute('aria-label', `Tin nhắn với ${peer.name}`); messages.setAttribute('aria-busy', String(state.messagesLoading)); messages.tabIndex = 0;
      if (state.messageHasMore) { const more = button(state.messagesLoading ? 'Đang tải…' : 'Tin nhắn trước đó', 'social-older'); more.disabled = state.messagesLoading; more.addEventListener('click', () => loadMessages({ older: true })); messages.append(more); }
      if (state.messagesLoading && !state.messages.length) messages.append(notice('Đang tải tin nhắn…'));
      else if (!state.messages.length && !state.messageError) messages.append(el('p', 'social-thread-empty', 'Một lời chào cũng đủ để bắt đầu.'));
      for (const message of state.messages) {
        const isMe = message.isMe || message.senderId === getSession()?.user?.id;
        const wrap = el('div', `social-message${isMe ? ' mine' : ''}`);
        const sender = isMe ? getSession().user : identity({ id: message.senderId || peer.id });
        const senderName = el('span', 'social-message-sender', sender.name); badges?.decorateName(senderName, sender);
        const senderFace = avatar(sender, true); senderFace.classList.add('social-message-avatar');
        wrap.append(senderFace, senderName);
        const bubble = el('div', 'social-message-bubble');
        if (message.momentId) {
          const reply = el('span', 'social-message-reply', 'Trả lời một khoảnh khắc');
          const image = messagePhoto(message.momentId, message.momentImageUrl || message.thumbnailUrl);
          if (image) reply.append(image);
          bubble.append(reply);
        }
        if (message.text) bubble.append(el('p', '', message.text));
        const time = el('time', '', message.pending ? 'Đang gửi…' : dateText(message.createdAt, true)); if (message.createdAt) time.dateTime = message.createdAt;
        wrap.append(bubble, time);
        if (message.reactions?.length) wrap.append(el('span', 'social-message-reactions', message.reactions.map(item => item.reaction).join(' ')));
        messages.append(wrap);
      }
      thread.append(messages);
      if (state.messageError) { const error = notice(state.messageError, 'error'); error.id = 'social-message-error'; thread.append(error); }
      if (state.replyMoment) {
        const reply = el('div', 'social-reply-context'); reply.append(el('span', '', 'Đang trả lời khoảnh khắc đã chọn'));
        const remove = button('Bỏ', 'social-text-button'); remove.disabled = state.sending; remove.addEventListener('click', () => { state.replyMoment = null; renderChat(); }); reply.append(remove); thread.append(reply);
      }
      const form = el('form', 'social-composer'); form.setAttribute('aria-busy', String(state.sending)); const field = el('div', 'social-compose-field'); const label = el('label', 'social-composer-label', 'Tin nhắn của bạn'); label.htmlFor = 'social-message-text';
      const input = el('textarea'); input.id = 'social-message-text'; input.rows = 1; input.maxLength = 4000; input.placeholder = 'Viết một lời nhắn…'; input.value = state.draft; input.disabled = state.sending; input.setAttribute('aria-describedby', state.messageError ? 'social-message-error social-chat-note' : 'social-chat-note');
      const submit = button(state.sending ? 'Đang gửi…' : 'Gửi', 'social-button primary'); submit.id = 'social-send-message'; submit.append(icon('arrow')); submit.type = 'submit'; submit.disabled = state.sending || (!state.draft.trim() && !state.replyMoment);
      input.addEventListener('input', () => { state.draft = input.value; submit.disabled = !state.draft.trim() && !state.replyMoment; });
      input.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) { event.preventDefault(); sendMessage(); } });
      const sendPhoto = button('', 'social-send-photo'); sendPhoto.append(icon('camera')); sendPhoto.setAttribute('aria-label', `Chụp hoặc chọn ảnh gửi riêng cho ${peer.name}`); sendPhoto.title = 'Chọn ảnh gửi qua Locket'; sendPhoto.disabled = state.sending || !peer.id;
      sendPhoto.addEventListener('click', () => { if (!peer.id || state.sending) return; window.dispatchEvent(new CustomEvent('luma:camera-recipient', { detail: { userId: peer.id, name: peer.name } })); navigate?.('camera'); });
      const voice = chatTool('mic', 'Ghi âm trên thiết bị'); voice.addEventListener('click', voiceNote);
      const smile = chatTool('smile', 'Chèn biểu tượng cảm xúc'), palette = el('div', 'social-composer-emojis');
      smile.disabled = voice.disabled = state.sending;
      palette.hidden = true; smile.setAttribute('aria-expanded', 'false');
      const togglePalette = open => { palette.hidden = !open; smile.setAttribute('aria-expanded', String(open)); };
      for (const emoji of [...QUICK_REACTIONS.map(([entry]) => entry), ...EXTRA_REACTIONS]) {
        const pick = button(emoji, 'social-chat-tool');
        pick.addEventListener('click', () => {
          const start = input.selectionStart ?? input.value.length, end = input.selectionEnd ?? start;
          if (input.value.length - (end - start) + emoji.length > input.maxLength) return;
          input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
          state.draft = input.value; submit.disabled = false; togglePalette(false); input.focus(); input.setSelectionRange?.(start + emoji.length, start + emoji.length);
        });
        palette.append(pick);
      }
      smile.addEventListener('click', () => togglePalette(palette.hidden));
      form.addEventListener('keydown', event => { if (event.key === 'Escape' && !palette.hidden) { togglePalette(false); smile.focus(); } });
      field.append(label, input); form.append(field, sendPhoto, voice, smile, submit, palette); form.addEventListener('submit', event => { event.preventDefault(); sendMessage(); }); thread.append(form);
      const note = el('p', 'social-chat-note', 'Ctrl/⌘ + Enter để gửi. Chọn tải lại để cập nhật tin nhắn.'); note.id = 'social-chat-note'; thread.append(note);
    }
    layout.append(thread); chatRoot.replaceChildren(layout);
    const currentList = $('.social-message-list'); if (currentList) currentList.scrollTop = previousScroll;
    if (activeId) { const next = document.getElementById(activeId); if (next && chatRoot.contains(next) && !next.disabled) { next.focus({ preventScroll: true }); if (selection[0] != null && typeof next.setSelectionRange === 'function') next.setSelectionRange(...selection); } }
  }

  async function loadRollcall() {
    if (!auth() || state.rollcallLoading) return;
    const version = ++state.rollcallVersion;
    state.rollcallLoading = true; state.rollcallError = ''; renderRollcall();
    try {
      const result = await api(`/api/rollcall?year=${state.year}&week=${state.week}`);
      if (version === state.rollcallVersion) state.rollcall = { ...result, posts: (result.posts || []).filter(moment => !deletedMomentIds.has(moment.id)) };
    } catch (error) { if (version === state.rollcallVersion) state.rollcallError = errorText(error); }
    finally { if (version === state.rollcallVersion) { state.rollcallLoading = false; renderRollcall(); } }
  }
  function rollcallCard(moment) {
    const card = el('article', 'social-rollcall-card'); const imageUrl = safeUrl(moment.imageUrl), videoUrl = safeUrl(moment.videoUrl);
    const media = el('div', 'moment-media-wrap social-rollcall-media-wrap');
    if (videoUrl) { const video = el('video', 'social-rollcall-media'); video.src = videoUrl; if (imageUrl) video.poster = imageUrl; video.controls = true; video.playsInline = true; video.preload = 'metadata'; video.setAttribute('aria-label', moment.caption || 'Video Rollcall'); media.append(video); }
    else if (imageUrl) { const image = el('img', 'social-rollcall-media'); image.src = imageUrl; image.alt = moment.caption || 'Ảnh Rollcall'; image.loading = 'lazy'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer'; media.append(image); }
    else media.append(el('div', 'social-rollcall-no-media', 'Khoảnh khắc Rollcall'));
    card.append(media);
    const author = ownsMoment(moment)
      ? meaningfulName(moment.userName) || 'Bạn'
      : identity({ id: moment.userId, name: moment.userName }).name;
    const body = el('div', 'social-rollcall-copy');
    body.append(el('strong', '', author), el('time', '', dateText(moment.createdAt)));
    if (moment.caption) body.append(el('p', '', moment.caption)); card.append(body); enhanceMoment(card, moment); return card;
  }
  function renderRollcall() {
    if (!rollcallRoot) return;
    const previous = rollcallRoot.querySelectorAll('.social-rollcall-card');
    if (!auth()) {
      for (const card of previous) releaseMoment(card);
      return empty(rollcallRoot, 'Hẹn nhau trong một tuần.', 'Kết nối Locket để xem Rollcall cùng bạn bè.', 'Kết nối tài khoản', openLogin);
    }
    const controls = el('form', 'social-rollcall-controls');
    for (const [key, labelText, min, max] of [['year', 'Năm', 2020, 2100], ['week', 'Tuần', 1, 53]]) {
      const label = el('label'); label.append(el('span', '', labelText)); const input = el('input'); input.type = 'number'; input.min = min; input.max = max; input.required = true; input.value = state[key]; input.disabled = state.rollcallLoading;
      input.addEventListener('input', () => { state[key] = Number(input.value); }); label.append(input); controls.append(label);
    }
    const submit = button(state.rollcallLoading ? 'Đang tải…' : 'Xem Rollcall', 'social-button primary'); submit.type = 'submit'; submit.disabled = state.rollcallLoading; controls.append(submit);
    controls.addEventListener('submit', event => { event.preventDefault(); loadRollcall(); });
    const content = el('div', 'social-rollcall-grid');
    if (state.rollcallLoading) loading(content, 'Đang mở những khoảnh khắc trong tuần…');
    else if (state.rollcallError) empty(content, 'Tuần này chưa mở được.', state.rollcallError, 'Thử lại', loadRollcall);
    else if (!state.rollcall) empty(content, 'Mỗi tuần, một lần gần nhau.', 'Chọn tuần và nhấn Xem Rollcall để tải dữ liệu từ Locket.');
    else if (!state.rollcall.posts?.length) empty(content, 'Một tuần còn để ngỏ.', 'Locket chưa trả về Rollcall cho tuần đã chọn.');
    else content.replaceChildren(...state.rollcall.posts.map(rollcallCard));
    rollcallRoot.replaceChildren(controls, content);
    for (const card of previous) releaseMoment(card);
  }

  function eyeIcon() {
    const svg = el('span', 'social-view-eye'); svg.setAttribute('aria-hidden', 'true');
    const eye = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); eye.setAttribute('viewBox', '0 0 24 24');
    const outline = document.createElementNS('http://www.w3.org/2000/svg', 'path'); outline.setAttribute('d', 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z');
    const pupil = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); pupil.setAttribute('cx', '12'); pupil.setAttribute('cy', '12'); pupil.setAttribute('r', '3');
    eye.append(outline, pupil); svg.append(eye); return svg;
  }
  function activityState(moment) {
    if (!momentActivities.has(moment.id)) momentActivities.set(moment.id, { moment, data: null, error: '', loadedAt: 0, listeners: new Set(), promise: null });
    return momentActivities.get(moment.id);
  }
  function pruneActivity(id) {
    const current = momentActivities.get(id);
    if (current && !current.listeners.size && !current.promise && !(activityDialog.open && activityMomentId === id)) momentActivities.delete(id);
  }
  function protectActivity(data, locked = data.viewersLocked === true) {
    const viewersLocked = !canViewMomentViewers() || locked;
    return { ...data, viewers: viewersLocked ? [] : data.viewers, viewersLocked };
  }
  function pumpActivity() {
    while (activeActivityReads < 2 && activityQueue.length) {
      const job = activityQueue.shift();
      if (job.epoch !== sessionEpoch || job.key !== sessionKey() || deletedMomentIds.has(job.moment.id)) { job.resolve(null); continue; }
      if (!job.current.listeners.size && !(activityDialog.open && activityMomentId === job.moment.id)) {
        job.current.promise = null; pruneActivity(job.moment.id); job.resolve(null); continue;
      }
      activeActivityReads++;
      void (async () => {
        try {
          const raw = await api(`/api/moment-activity?momentId=${encodeURIComponent(job.moment.id)}`);
          if (job.epoch !== sessionEpoch || job.key !== sessionKey() || deletedMomentIds.has(job.moment.id)) return job.resolve(null);
          if (raw?.momentId && raw.momentId !== job.moment.id) throw new Error('Hoạt động không khớp khoảnh khắc đã chọn.');
          const data = protectActivity(normalizeMomentActivity(raw), raw?.viewersLocked === true);
          job.current.data = data; job.current.error = ''; job.current.loadedAt = Date.now();
          window.dispatchEvent(new CustomEvent('luma:moment-reactions', { detail: { moment: job.moment, items: data.reactions } }));
          badges?.load([...data.viewers, ...data.reactions].map(item => item.userId || item.uid).filter(Boolean));
          job.resolve(data);
        } catch (error) {
          if (job.epoch === sessionEpoch && job.key === sessionKey() && !deletedMomentIds.has(job.moment.id)) { job.current.error = errorText(error); job.resolve(null); }
          else job.resolve(null);
        } finally {
          if (job.epoch === sessionEpoch && job.key === sessionKey() && !deletedMomentIds.has(job.moment.id)) {
            job.current.promise = null; job.current.listeners.forEach(render => render(job.current));
            pruneActivity(job.moment.id);
          }
          activeActivityReads--; pumpActivity();
        }
      })();
    }
  }
  function loadActivity(moment, { force = false } = {}) {
    if (!ownsMoment(moment) || deletedMomentIds.has(moment.id)) return Promise.resolve(null);
    const current = activityState(moment);
    if (current.promise) return current.promise;
    if (!force && current.data && Date.now() - current.loadedAt < 30_000) return Promise.resolve(current.data);
    let resolve;
    current.promise = new Promise(done => { resolve = done; });
    activityQueue.push({ moment, current, resolve, epoch: sessionEpoch, key: sessionKey() }); pumpActivity();
    return current.promise;
  }
  const activityObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      // A gallery can expose many photos at once. Load activity only for visible list rows.
      if (entry.target.closest?.('#feed-content.is-gallery')) continue;
      const moment = activityTargets.get(entry.target); activityObserver.unobserve(entry.target); activityTargets.delete(entry.target);
      if (moment) void loadActivity(moment);
    }
  }, { rootMargin: '150px 0px' }) : null;
  function viewerIdentity(raw) {
    const id = raw.userId || raw.uid || raw.id, self = getSession()?.user;
    const person = resolveSocialIdentity({ ...raw, id }, [...friends(), ...(self ? [self] : [])]);
    if (!person.name || /^bạn locket$/i.test(person.name)) person.name = 'Chưa tải được tên';
    return person;
  }
  function realViewerAvatar(person) {
    const url = safeUrl(person.avatar);
    if (!url) return null;
    const image = el('img', 'social-viewer-avatar'); image.alt = person.name; image.loading = 'lazy'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer'; image.src = url;
    return image;
  }
  function viewerStrip(moment, card) {
    const strip = button('', 'social-viewer-strip'); strip.setAttribute('aria-haspopup', 'dialog'); strip.setAttribute('aria-controls', 'social-activity-dialog');
    const renderStrip = current => {
      const locked = !canViewMomentViewers() || current.data?.viewersLocked === true;
      const label = current.data ? `${current.data.viewCount} người đã xem${locked ? ' · Gold' : ''}` : current.error ? 'Chưa tải được lượt xem · Thử lại' : locked ? 'Người đã xem · Gold' : 'Đang tải lượt xem…';
      strip.replaceChildren(eyeIcon(), el('span', 'social-viewer-count', label)); strip.setAttribute('aria-label', label + (locked ? '. Gold để xem danh sách người xem. Mở lượt xem và cảm xúc.' : '. Xem chi tiết lượt xem và cảm xúc.'));
      strip.classList.toggle('is-gold-locked', locked);
      if (current.data && !locked) {
        const previews = el('span', 'social-viewer-previews'); previews.setAttribute('aria-hidden', 'true');
        let shown = 0;
        for (const viewer of current.data.viewers) {
          if (!(viewer.userId || viewer.uid || viewer.id)) continue;
          const image = realViewerAvatar(viewerIdentity(viewer));
          if (!image) continue;
          previews.append(image);
          if (++shown === 3) break;
        }
        strip.append(previews);
        if (current.data.warnings.length) strip.append(el('span', 'social-viewer-warning', 'Một phần dữ liệu chưa tải được'));
      }
      strip.classList.toggle('error', !!current.error); strip.title = current.error || '';
    };
    registerMomentControl(card, () => {
      if (!ownsMoment(moment)) strip.remove(); else renderStrip({ data: null, error: '' });
    }, activityState(moment), renderStrip);
    strip.addEventListener('click', () => openActivity(moment, strip));
    // The strip disappears in grid view and becomes observable again on return to the list.
    if (activityObserver) { activityTargets.set(strip, moment); activityObserver.observe(strip); } else void loadActivity(moment);
    return strip;
  }
  const activityDialog = el('dialog', 'social-activity-dialog'); activityDialog.id = 'social-activity-dialog';
  const activityHeader = el('div', 'social-activity-heading'); const activityTitle = el('h2', '', 'Người đã xem'); activityTitle.id = 'social-activity-title'; activityHeader.append(activityTitle); activityDialog.setAttribute('aria-labelledby', activityTitle.id);
  const activityClose = button('', 'social-dialog-close'); activityClose.append(icon('close')); activityClose.setAttribute('aria-label', 'Đóng chi tiết lượt xem'); activityClose.addEventListener('click', () => activityDialog.close()); activityHeader.append(activityClose);
  const activityBody = el('div', 'social-activity-body'); activityDialog.append(activityHeader, activityBody); document.body.append(activityDialog);
  activityDialog.addEventListener('click', event => { if (event.target === activityDialog) { const rect = activityDialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) activityDialog.close(); } });
  let activityVersion = 0, activityTrigger, activityMomentId = null;
  activityDialog.addEventListener('close', () => {
    activityVersion++; activityBody.replaceChildren(); activityTrigger?.focus({ preventScroll: true }); activityTrigger = null;
    pruneActivity(activityMomentId); activityMomentId = null;
  });
  function renderActivityData(data) {
      const locked = !canViewMomentViewers() || data.viewersLocked === true;
      activityTitle.textContent = locked ? 'Lượt xem và cảm xúc' : `Người đã xem (${data.viewCount})`;
      const viewers = el('section', 'social-activity-section social-viewers-section'); viewers.append(el('h3', '', locked ? 'Danh sách người xem · Gold' : `${data.viewCount} người đã xem`));
      if (locked) viewers.append(notice('Đăng nhập để xem ai đã xem ảnh của bạn.', 'social-viewers-locked'));
      for (const viewer of locked ? [] : data.viewers) {
        const person = viewerIdentity(viewer), row = el('div', 'social-viewer-row');
        const image = realViewerAvatar(person); if (image) row.append(image); else { const missing = el('span', 'social-viewer-avatar social-viewer-avatar-missing'); missing.setAttribute('aria-hidden', 'true'); missing.append(icon('person')); row.append(missing); }
        const copy = el('span', 'social-viewer-copy'); const name = el('strong', '', person.name); badges?.decorateName(name, person); copy.append(name);
        if (person.username) copy.append(el('small', '', `@${person.username.replace(/^@/, '')}`)); row.append(copy);
        const viewedAt = viewer.viewedAt || viewer.viewed_at; const timestamp = dateText(viewedAt, true);
        if (timestamp) { const time = el('time', '', timestamp); time.dateTime = viewedAt; row.append(time); }
        else row.append(el('small', 'social-viewer-time-missing', 'Chưa có thời gian xem'));
        viewers.append(row);
      }
      if (!locked && !data.viewers.length) viewers.append(el('p', 'social-help', data.viewCount === 0 ? 'Chưa có ai xem khoảnh khắc này.' : 'Locket chưa trả về danh sách người xem.'));
      else if (!locked && data.viewers.length < data.viewCount) viewers.append(notice('Locket chưa trả về đầy đủ danh sách người xem.'));
      const reactions = el('section', 'social-activity-section'); reactions.append(el('h3', '', 'Cảm xúc'));
      for (const reaction of data.reactions || []) reactions.append(personRow({ id: reaction.userId, createdAt: reaction.createdAt }, [el('span', 'social-activity-emoji', reaction.reaction)]));
      if (!data.reactions?.length) reactions.append(el('p', 'social-help', data.reactionCount === null ? 'Chưa tải được đầy đủ cảm xúc.' : 'Chưa có cảm xúc được trả về.'));
      activityBody.replaceChildren(viewers, reactions);
      for (const warning of data.warnings) activityBody.append(notice(warning));
  }
  function refreshMembership() {
    const allowed = canViewMomentViewers();
    if (allowed === viewerAccess) return;
    viewerAccess = allowed;
    for (const current of momentActivities.values()) {
      if (current.data) current.data = allowed ? null : protectActivity(current.data);
      current.loadedAt = 0;
      current.listeners.forEach(render => render(current));
      if (allowed && ownsMoment(current.moment)) void loadActivity(current.moment, { force: true });
    }
    const current = momentActivities.get(activityMomentId);
    if (activityDialog.open && current?.data) renderActivityData(current.data);
    else if (activityDialog.open) { activityVersion++; activityDialog.close(); }
  }
  async function openActivity(moment, trigger) {
    if (!auth()) return openLogin();
    if (!ownsMoment(moment) || deletedMomentIds.has(moment.id)) return;
    const version = ++activityVersion, epoch = sessionEpoch, key = sessionKey(); activityTrigger = trigger; activityMomentId = moment.id;
    activityTitle.textContent = 'Người đã xem'; loading(activityBody, 'Đang tải lượt xem và cảm xúc…');
    if (!activityDialog.open) activityDialog.showModal(); activityClose.focus({ preventScroll: true });
    const data = await loadActivity(moment, { force: true });
    if (version !== activityVersion || epoch !== sessionEpoch || key !== sessionKey() || !activityDialog.open) return;
    if (data) renderActivityData(protectActivity(data));
    else empty(activityBody, 'Chưa tải được lượt xem.', activityState(moment).error || 'Locket chưa trả về thông tin lượt xem.', 'Thử lại', () => openActivity(moment, trigger));
  }

  // Native dialogs escape card overflow and provide keyboard focus containment.
  const reactionDialog = el('dialog', 'social-reaction-dialog'); reactionDialog.id = 'social-reaction-dialog'; reactionDialog.setAttribute('aria-labelledby', 'social-reaction-title'); reactionDialog.setAttribute('aria-describedby', 'social-reaction-hint');
  const reactionHeader = el('div', 'social-reaction-heading'); const reactionTitle = el('h2', '', 'Gửi một cảm xúc'); reactionTitle.id = 'social-reaction-title';
  const reactionClose = button('', 'social-dialog-close'); reactionClose.append(icon('close')); reactionClose.setAttribute('aria-label', 'Đóng chọn cảm xúc'); reactionClose.addEventListener('click', () => reactionDialog.close()); reactionHeader.append(reactionTitle, reactionClose);
  const reactionHint = el('p', 'social-reaction-hint', 'Chọn cảm xúc bạn muốn gửi cho khoảnh khắc này.'); reactionHint.id = 'social-reaction-hint';
  const reactionChoices = el('div', 'social-reaction-options'); reactionChoices.setAttribute('role', 'group'); reactionChoices.setAttribute('aria-label', 'Chọn cảm xúc');
  const reactionStatus = notice(''); reactionStatus.classList.add('social-reaction-status');
  reactionStatus.id = 'social-reaction-status';
  const customReaction = el('form', 'social-custom-reaction'), customLabel = el('label', '', 'Emoji từ bàn phím của bạn'); customLabel.htmlFor = 'social-custom-emoji';
  const customRow = el('div', 'social-custom-reaction-row'), customInput = el('input', 'social-custom-emoji'); customInput.id = 'social-custom-emoji'; customInput.type = 'text'; customInput.maxLength = 64; customInput.autocomplete = 'off'; customInput.spellcheck = false; customInput.placeholder = 'Nhập hoặc dán một emoji…'; customInput.setAttribute('aria-describedby', reactionStatus.id);
  const customSubmit = button('Gửi', 'social-button primary'); customSubmit.type = 'submit'; customRow.append(customInput, customSubmit); customReaction.append(customLabel, customRow);
  reactionDialog.append(reactionHeader, reactionHint, customReaction, reactionChoices, reactionStatus); document.body.append(reactionDialog);
  let reactionTarget = null;
  reactionDialog.addEventListener('click', event => {
    if (event.target !== reactionDialog) return;
    const rect = reactionDialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) reactionDialog.close();
  });
  reactionDialog.addEventListener('close', () => { const trigger = reactionTarget?.trigger; reactionTarget = null; customInput.value = ''; trigger?.focus({ preventScroll: true }); });
  function reactionState(moment) {
    if (!momentReactions.has(moment.id)) momentReactions.set(moment.id, { reaction: '', pending: false, error: '', listeners: new Set() });
    return momentReactions.get(moment.id);
  }
  function flyReaction(card, reaction) {
    const media = card?.querySelector('.moment-media-wrap');
    if (!media || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement?.dataset?.lumaMotion === 'reduce') return;
    if (tier() === 'gold') {
      rain?.remove();
      const layer = el('div', 'social-emoji-rain'); rain = layer; layer.setAttribute('aria-hidden', 'true');
      for (let index = 0; index < 26; index++) {
        const particle = el('span', '', reaction);
        particle.style.setProperty('--rain-x', `${(index + Math.random()) * 100 / 26}%`);
        particle.style.setProperty('--rain-delay', `${Math.round(Math.random() * 400)}ms`);
        layer.append(particle);
      }
      document.body.append(layer);
      const cleanup = setTimeout(() => { layer.remove(); if (rain === layer) rain = undefined; }, 1_800);
      cleanup?.unref?.(); return;
    }
    const floating = el('span', 'social-reaction-flight', reaction); floating.setAttribute('aria-hidden', 'true'); media.append(floating); reactionFlights.add(floating);
    floating.addEventListener('animationend', () => { floating.remove(); reactionFlights.delete(floating); }, { once: true });
    const cleanup = setTimeout(() => { floating.remove(); reactionFlights.delete(floating); }, 1_400); cleanup?.unref?.();
  }
  async function sendReaction(moment, reaction, card) {
    const current = reactionState(moment);
    if (current.pending) return;
    reaction = normalizeReactionEmoji(reaction);
    if (!reaction) return;
    if (tier() === 'free' && reaction !== '❤️') return notify('Đăng nhập để dùng tất cả cảm xúc.');
    const previous = current.reaction, epoch = sessionEpoch, key = sessionKey();
    const update = () => current.listeners.forEach(render => render(current));
    current.reaction = reaction; current.pending = true; current.error = ''; update();
    try {
      const result = await api('/api/reaction', { momentId: moment.id, reaction });
      if (epoch !== sessionEpoch || key !== sessionKey()) return;
      if (!result?.reacted || result.momentId !== moment.id) throw new Error('Chưa xác nhận được cảm xúc. Hãy kiểm tra Locket trước khi gửi lại.');
      current.pending = false; update();
      try { flyReaction(card, reaction); } catch { /* Keep a confirmed reaction even if animation fails. */ }
    } catch (error) {
      if (epoch !== sessionEpoch || key !== sessionKey()) return;
      current.reaction = previous; current.pending = false; current.error = errorText(error); update();
      notify(current.error, true);
    }
  }
  for (const [reaction, label] of REACTIONS) {
    const choose = button('', 'social-reaction-option'); const emoji = el('span', 'social-reaction-emoji', reaction); emoji.setAttribute('aria-hidden', 'true');
    choose.append(emoji, el('span', '', label)); choose.setAttribute('aria-label', `Gửi cảm xúc ${label.toLocaleLowerCase('vi')}`);
    choose.addEventListener('click', () => {
      if (!reactionTarget) return;
      if (!auth()) { reactionDialog.close(); openLogin(); return; }
      const { moment, card } = reactionTarget;
      if (reactionState(moment).pending) return;
      reactionDialog.close();
      void sendReaction(moment, reaction, card);
    }); reactionChoices.append(choose);
  }
  for (const reaction of EXTRA_REACTIONS) {
    const choose = button(reaction, 'social-reaction-option social-extra-reaction'); choose.setAttribute('aria-label', `Gửi cảm xúc ${reaction}`);
    choose.addEventListener('click', () => { if (!reactionTarget) return; const { moment, card } = reactionTarget; reactionDialog.close(); if (!auth()) return openLogin(); void sendReaction(moment, reaction, card); }); reactionChoices.append(choose);
  }
  customReaction.addEventListener('submit', event => {
    event.preventDefault(); if (!reactionTarget) return;
    if (!auth()) { reactionDialog.close(); return openLogin(); }
    const reaction = normalizeReactionEmoji(customInput.value);
    if (!reaction) { reactionStatus.textContent = 'Chọn đúng một emoji, có thể kèm màu da hoặc emoji ghép.'; reactionStatus.classList.add('error'); customInput.setAttribute('aria-invalid', 'true'); customInput.focus(); return; }
    const { moment, card } = reactionTarget; if (reactionState(moment).pending) return;
    reactionDialog.close(); void sendReaction(moment, reaction, card);
  });
  customInput.addEventListener('input', () => { customInput.setAttribute('aria-invalid', 'false'); reactionStatus.textContent = ''; reactionStatus.classList.remove('error'); });
  function openReactions(moment, trigger, card) {
    if (!auth()) return openLogin();
    if (tier() === 'free') return notify('Đăng nhập để chọn thêm cảm xúc.');
    if (reactionState(moment).pending) return;
    reactionTarget = { moment, trigger, card }; reactionStatus.textContent = ''; reactionStatus.classList.remove('error'); customInput.value = ''; customInput.setAttribute('aria-invalid', 'false');
    if (!reactionDialog.open) reactionDialog.showModal();
    customInput.focus({ preventScroll: true });
  }
  function replyToMoment(moment) {
    if (!auth()) return openLogin();
    if (!moment.userId || moment.userId === getSession()?.user?.id) return;
    const existing = (state.conversations || []).find(item => item.peerId === moment.userId && !item.isGroup);
    selectConversation(existing || { peerId: moment.userId, isGroup: false });
    state.replyMoment = { id: moment.id }; renderChat();
    if (typeof navigate === 'function') navigate('chat');
    else window.dispatchEvent(new CustomEvent('luma:navigate', { detail: { page: 'chat' } }));
    requestAnimationFrame(() => $('#social-message-text')?.focus({ preventScroll: true }));
    loadConversations();
  }
  function quickReactions(moment, card) {
    const group = el('div', 'social-quick-reactions'); group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Gửi cảm xúc nhanh');
    const status = notice(''); status.classList.add('social-quick-reaction-status');
    const choices = [];
    for (const [reaction, label] of QUICK_REACTIONS) {
      const choose = button('', 'social-moment-button social-quick-reaction');
      const emoji = el('span', '', reaction); emoji.setAttribute('aria-hidden', 'true'); choose.append(emoji);
      choose.setAttribute('aria-label', `Gửi cảm xúc ${label.toLocaleLowerCase('vi')}`); choose.setAttribute('aria-pressed', 'false');
      choose.addEventListener('click', () => { if (!auth()) return openLogin(); void sendReaction(moment, reaction, card); });
      choices.push(choose); group.append(choose);
    }
    const renderReaction = current => {
      group.setAttribute('aria-busy', String(current.pending));
      choices.forEach((choice, index) => { choice.disabled = current.pending; choice.setAttribute('aria-pressed', String(QUICK_REACTIONS[index][0] === current.reaction)); });
      status.classList.toggle('error', !!current.error); status.setAttribute('role', current.error ? 'alert' : 'status');
      status.textContent = current.error || (current.pending ? 'Đang gửi cảm xúc…' : current.reaction ? `Đã gửi ${current.reaction}` : '');
    };
    registerMomentControl(card, () => renderReaction({ reaction: '', pending: false, error: '' }), reactionState(moment), renderReaction);
    return { group, status };
  }
  function quickReply(moment, card) {
    const form = el('form', 'social-quick-reply');
    const field = el('label', 'social-quick-reply-field'); field.append(el('span', 'sr-only', 'Trả lời khoảnh khắc'));
    const input = el('input', 'social-quick-reply-input'); input.type = 'text'; input.maxLength = 4000; input.placeholder = 'Phản hồi nhanh…'; input.autocomplete = 'off';
    const status = notice(''); status.classList.add('social-quick-reply-status'); status.id = `social-quick-reply-status-${++quickReplyId}`; input.setAttribute('aria-describedby', status.id);
    const submit = button('', 'social-button primary social-quick-reply-send'); submit.type = 'submit'; submit.append(icon('arrow')); submit.setAttribute('aria-label', 'Gửi trả lời khoảnh khắc'); submit.disabled = true;
    const echo = el('p', 'social-quick-reply-message'); echo.hidden = true;
    let busy = false;
    const setBusy = value => { busy = value; form.setAttribute('aria-busy', String(value)); input.disabled = value; submit.disabled = value || !input.value.trim(); };
    input.addEventListener('input', () => { submit.disabled = busy || !input.value.trim(); });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!auth()) return openLogin();
      const text = input.value.trim();
      if (busy || !text || !moment.userId || moment.userId === getSession()?.user?.id) return;
      const epoch = sessionEpoch, draft = input.value, previousEcho = { text: echo.textContent, hidden: echo.hidden };
      const message = addLocalMessage(moment.userId, text, moment.id);
      input.value = ''; echo.textContent = text; echo.hidden = false;
      setBusy(true); status.classList.remove('error'); status.setAttribute('role', 'status'); status.textContent = 'Đang gửi lời nhắn…'; renderChat();
      try {
        const result = await api('/api/message', { receiverId: moment.userId, text, momentId: moment.id });
        if (epoch !== sessionEpoch) return;
        finishLocalMessage(message, result);
        status.textContent = 'Đã gửi lời nhắn.';
      } catch (error) {
        if (epoch === sessionEpoch) { removeLocalMessage(message); input.value = draft; echo.textContent = previousEcho.text; echo.hidden = previousEcho.hidden; status.classList.add('error'); status.setAttribute('role', 'alert'); status.textContent = errorText(error); }
      } finally { if (epoch === sessionEpoch) { setBusy(false); renderChat(); input.focus({ preventScroll: true }); } }
    });
    field.append(input); form.append(field, submit, echo, status);
    registerMomentControl(card, () => { input.value = ''; echo.textContent = ''; echo.hidden = true; setBusy(false); status.textContent = ''; status.classList.remove('error'); });
    return form;
  }
  const momentMenuDialog = el('dialog', 'social-moment-menu-dialog'); momentMenuDialog.id = 'social-moment-menu-dialog';
  momentMenuDialog.setAttribute('aria-labelledby', 'social-moment-menu-title');
  momentMenuDialog.setAttribute('aria-describedby', 'social-moment-menu-description');
  const momentMenuHeading = el('div', 'social-moment-menu-heading');
  const momentMenuTitle = el('h2', '', 'Khoảnh khắc của bạn'); momentMenuTitle.id = 'social-moment-menu-title';
  const momentMenuClose = button('', 'social-dialog-close'); momentMenuClose.append(icon('close')); momentMenuClose.setAttribute('aria-label', 'Đóng tùy chọn khoảnh khắc');
  momentMenuHeading.append(momentMenuTitle, momentMenuClose);
  const momentMenuDescription = el('p', 'social-moment-menu-description'); momentMenuDescription.id = 'social-moment-menu-description';
  const momentMenuActions = el('div', 'social-moment-menu-actions');
  const momentMenuDelete = button('Xóa khoảnh khắc', 'social-moment-delete');
  const momentMenuCancel = button('Đóng', 'social-moment-keep');
  const momentMenuStatus = el('p', 'social-moment-delete-status'); momentMenuStatus.setAttribute('role', 'status'); momentMenuStatus.setAttribute('aria-live', 'polite');
  momentMenuActions.append(momentMenuCancel, momentMenuDelete);
  momentMenuDialog.append(momentMenuHeading, momentMenuDescription, momentMenuActions, momentMenuStatus); document.body.append(momentMenuDialog);
  let momentMenuTarget = null, momentDeletePending = false, momentMenuConfirming = false;
  function closeMomentMenu() { if (!momentDeletePending) momentMenuDialog.close(); }
  function setMomentDeletePending(pending) {
    momentDeletePending = pending; momentMenuDialog.setAttribute('aria-busy', String(pending));
    momentMenuDelete.disabled = pending; momentMenuCancel.disabled = pending; momentMenuClose.disabled = pending;
    for (const entry of momentMenuTargets.values()) entry.trigger.disabled = pending && entry.moment.id === momentMenuTarget?.moment.id;
  }
  momentMenuClose.addEventListener('click', closeMomentMenu); momentMenuCancel.addEventListener('click', closeMomentMenu);
  momentMenuDialog.addEventListener('cancel', event => { if (momentDeletePending) event.preventDefault(); });
  momentMenuDialog.addEventListener('close', () => {
    const previous = momentMenuTarget; momentMenuTarget = null; momentMenuConfirming = false;
    if (previous) { previous.trigger.setAttribute('aria-expanded', 'false'); if (!deletedMomentIds.has(previous.moment.id)) previous.trigger.focus({ preventScroll: true }); }
    momentMenuStatus.textContent = '';
  });
  momentMenuDialog.addEventListener('click', event => {
    if (event.target !== momentMenuDialog || momentDeletePending) return;
    const rect = momentMenuDialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeMomentMenu();
  });
  function removeConfirmedMoment(momentId) {
    thumbnails.delete(momentId);
    deletedMomentIds.add(momentId); momentActivities.delete(momentId); momentReactions.delete(momentId);
    for (let index = activityQueue.length - 1; index >= 0; index--) if (activityQueue[index].moment.id === momentId) activityQueue.splice(index, 1)[0].resolve(null);
    for (const [card, entry] of momentMenuTargets) if (entry.moment.id === momentId) {
      releaseMoment(card); card.remove();
    }
    if (state.rollcall?.posts) state.rollcall.posts = state.rollcall.posts.filter(moment => moment.id !== momentId);
    if (state.replyMoment?.id === momentId) state.replyMoment = null;
    if (activityMomentId === momentId) { activityVersion++; activityTrigger = null; activityDialog.close(); activityMomentId = null; }
    if (reactionTarget?.moment.id === momentId) { reactionDialog.close(); reactionTarget = null; }
    let viewNeedsRefresh = false;
    try { renderRollcall(); } catch { viewNeedsRefresh = true; }
    try { onMomentDeleted(momentId); } catch { viewNeedsRefresh = true; }
    if (viewNeedsRefresh) notify('Khoảnh khắc đã được xóa. Tải lại trang để cập nhật danh sách.', true);
  }
  momentMenuDelete.addEventListener('click', async () => {
    const target = momentMenuTarget;
    if (!target || momentDeletePending) return;
    if (target.epoch !== sessionEpoch || target.key !== sessionKey() || !ownsMoment(target.moment)) { momentMenuDialog.close(); return; }
    if (!momentMenuConfirming) {
      momentMenuConfirming = true; momentMenuTitle.textContent = 'Xóa khoảnh khắc này?';
      momentMenuDescription.textContent = 'Khoảnh khắc sẽ bị xóa khỏi Locket và lịch sử của bạn bè. Thao tác này không thể hoàn tác. Ảnh đã tải hoặc lưu trước đó có thể vẫn còn trên thiết bị khác.';
      momentMenuDelete.textContent = 'Xóa khỏi Locket'; momentMenuCancel.textContent = 'Giữ lại'; momentMenuCancel.focus({ preventScroll: true }); return;
    }
    setMomentDeletePending(true); momentMenuDelete.textContent = 'Đang xóa…'; momentMenuStatus.setAttribute('role', 'status'); momentMenuStatus.textContent = 'Đang chờ Locket xác nhận xóa khoảnh khắc…';
    try {
      const result = await api('/api/locket/delete-moment', { momentId: target.moment.id });
      if (target.epoch !== sessionEpoch || target.key !== sessionKey()) return;
      if (result?.deleted !== true || result.momentId !== target.moment.id) throw new Error('Chưa xác nhận được khoảnh khắc đã xóa. Hãy kiểm tra Locket trước khi thử lại.');
      removeConfirmedMoment(target.moment.id); setMomentDeletePending(false); momentMenuDialog.close(); notify('Đã xóa khoảnh khắc khỏi Locket.');
    } catch (error) {
      if (target.epoch !== sessionEpoch || target.key !== sessionKey()) return;
      momentMenuStatus.setAttribute('role', 'alert'); momentMenuStatus.textContent = `${error?.status ? `Lỗi ${error.status} · ` : ''}${errorText(error)}`;
    } finally {
      if (momentMenuTarget === target) {
        setMomentDeletePending(false); momentMenuDelete.textContent = 'Xóa khỏi Locket';
        if (target.epoch !== sessionEpoch || target.key !== sessionKey()) momentMenuDialog.close();
      }
    }
  });
  function enhanceMomentMenu(card, moment) {
    if (!card || typeof moment?.id !== 'string' || !moment.id || momentMenuTargets.has(card)) return;
    if (deletedMomentIds.has(moment.id)) { card.remove(); return; }
    if (!ownsMoment(moment)) return;
    const trigger = button('', 'social-moment-menu-trigger'); trigger.append(icon('more'));
    trigger.setAttribute('aria-label', 'Tùy chọn khoảnh khắc của bạn'); trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-controls', momentMenuDialog.id); trigger.setAttribute('aria-expanded', 'false');
    trigger.addEventListener('click', event => {
      event.stopPropagation?.();
      if (!ownsMoment(moment) || deletedMomentIds.has(moment.id) || momentDeletePending) return;
      momentMenuTarget = { moment, trigger, epoch: sessionEpoch, key: sessionKey() }; momentMenuConfirming = false;
      momentMenuTitle.textContent = 'Khoảnh khắc của bạn'; momentMenuDescription.textContent = 'Quản lý khoảnh khắc đã đăng trên Locket.';
      momentMenuStatus.textContent = ''; momentMenuStatus.setAttribute('role', 'status'); momentMenuDelete.textContent = 'Xóa khoảnh khắc'; momentMenuCancel.textContent = 'Đóng';
      trigger.setAttribute('aria-expanded', 'true'); if (!momentMenuDialog.open) momentMenuDialog.showModal(); momentMenuDelete.focus({ preventScroll: true });
    });
    card.classList.add('social-has-moment-menu'); (card.querySelector('.moment-meta') || card).append(trigger);
    momentMenuTargets.set(card, { moment, trigger });
  }
  function registerMomentControl(card, resetControl, current, render) {
    momentControls.get(card).controls.push({ resetControl, current, render });
    if (current) { current.listeners.add(render); render(current); }
  }
  // A moment can appear in both Feed and Rollcall. Retire only the evicted card.
  function releaseMoment(card) {
    const strip = card.querySelector('.social-viewer-strip');
    if (activityTargets.delete(strip)) activityObserver?.unobserve(strip);
    momentMenuTargets.delete(card);
    const entry = momentControls.get(card);
    if (!entry) return;
    for (const { current, render } of entry.controls) current?.listeners.delete(render);
    momentControls.delete(card);
    pruneActivity(entry.id);
    const reactions = momentReactions.get(entry.id);
    if (reactions && !reactions.listeners.size && !reactions.pending && !reactions.reaction && !reactions.error) momentReactions.delete(entry.id);
  }
  function enhanceMoment(card, moment) {
    if (!card || card.dataset.socialEnhanced || !moment?.id) return;
    if (deletedMomentIds.has(moment.id)) { card.remove(); return; }
    enhanceMomentMenu(card, moment);
    const preview = safeUrl(moment.imageUrl || moment.thumbnail_url);
    if (preview) {
      thumbnails.set(moment.id, preview);
      if (thumbnails.size > 200) thumbnails.delete(thumbnails.keys().next().value);
    }
    card.dataset.socialEnhanced = 'true';
    momentControls.set(card, { id: moment.id, controls: [] });
    const isFeed = card.classList.contains('moment');
    const row = el('div', 'social-moment-actions');
    if (ownsMoment(moment)) card.append(viewerStrip(moment, card));
    const quick = quickReactions(moment, card);
    if (quick) row.append(quick.group);
    const picker = button('😊+', 'social-moment-button social-reaction-trigger'); picker.setAttribute('aria-label', 'Chọn emoji khác cho khoảnh khắc'); picker.setAttribute('aria-haspopup', 'dialog'); picker.setAttribute('aria-controls', reactionDialog.id); picker.addEventListener('click', () => openReactions(moment, picker, card)); quick.group.append(picker);
    const resetPicker = () => { picker.textContent = '😊+'; picker.setAttribute('aria-label', 'Chọn emoji khác cho khoảnh khắc'); };
    const renderPicker = current => {
      resetPicker();
      if (current.reaction) picker.setAttribute('aria-label', `${current.pending ? 'Đang gửi' : 'Đã gửi'} cảm xúc ${current.reaction}. Chọn để gửi cảm xúc khác.`);
      picker.disabled = current.pending;
    };
    registerMomentControl(card, () => { resetPicker(); picker.disabled = false; }, reactionState(moment), renderPicker);
    if (!isFeed && moment.userId && moment.userId !== getSession()?.user?.id) { const reply = button('', 'social-moment-button'); reply.append(icon('chat'), el('span', '', 'Trả lời')); reply.addEventListener('click', () => replyToMoment(moment)); row.append(reply); }
    card.append(row);
    if (quick) card.append(quick.status);
    if (isFeed && moment.userId && moment.userId !== getSession()?.user?.id) card.append(quickReply(moment, card));
  }

  function render() { refreshMembership(); renderFriendTools(); renderChat(); renderRollcall(); }
  function refresh(page) {
    render();
    if (!auth()) return;
    if (page === 'chat' || page === 'friends') badges?.load(friends().map(item => item.id || item.uid), { force: true });
    if (page === 'chat') loadConversations();
    if (page === 'friends' && state.friendTab !== 'search' && !state.requests) loadRequests();
    if (page === 'rollcall' && !state.rollcall && !state.rollcallLoading) loadRollcall();
  }
  function reset() {
    thumbnails.clear(); voiceSheet?.close(); rain?.remove(); rain = undefined;
    setMomentDeletePending(false); momentMenuTarget = null; momentMenuDialog.close();
    for (const [card, entry] of momentMenuTargets) { entry.trigger.remove(); card.classList.remove('social-has-moment-menu'); }
    momentMenuTargets.clear(); deletedMomentIds.clear();
    sessionEpoch++; localMessages.clear(); momentReactions.clear(); momentActivities.clear();
    activityObserver?.disconnect(); activityTargets.clear(); activityQueue.splice(0).forEach(job => job.resolve(null));
    reactionFlights.forEach(node => node.remove()); reactionFlights.clear();
    for (const { controls } of momentControls.values()) for (const { resetControl } of controls) resetControl();
    momentControls.clear();
    activityVersion++; activityDialog.close();
    reactionDialog.close(); reactionTarget = null;
    state.requests = null; state.requestError = ''; state.requestsLoading = false; state.searching = false; state.searchResult = null; state.searchError = ''; state.searchTerm = ''; state.filter = ''; state.actionBusy.clear(); state.requested.clear(); state.accepted.clear();
    state.conversations = null; state.conversationsLoaded = false; state.conversationError = ''; state.conversationsLoading = false; state.selected = null; state.messages = []; state.messageCursor = null; state.messageHasMore = false; state.messageError = ''; state.messagesLoading = false; state.messageVersion++; state.draft = ''; state.replyMoment = null; state.sending = false; state.conversationFilter = '';
    state.rollcall = null; state.rollcallError = ''; state.rollcallLoading = false; state.rollcallVersion++;
    render();
  }
  $('#refresh-chat')?.addEventListener('click', () => { if (state.selected?.id) loadMessages(); loadConversations({ force: true }); });
  async function openNotification(item) {
    if (!auth()) return openLogin();
    if (item.type === 'friend_request') {
      state.friendTab = 'incoming'; navigate?.('friends'); renderFriendTools(); await loadRequests(); return;
    }
    if (item.conversationId) {
      const epoch = sessionEpoch;
      navigate?.('chat'); await loadConversations();
      if (epoch !== sessionEpoch) return;
      const conversation = (state.conversations || []).find(entry => (entry.id || entry.conversationId) === item.conversationId);
      if (conversation && !conversation.isGroup) selectConversation(conversation);
      else if (item.actorId) selectConversation({ id: item.conversationId, peerId: item.actorId });
    } else navigate?.(item.page);
  }
  render();
  return { refresh, render, refreshMembership, enhanceMoment, enhanceMomentMenu, releaseMoment, reset, openNotification };
}
