import test from 'node:test';
import assert from 'node:assert/strict';
import { mountSocial, normalizeReactionEmoji } from '../public/social.js';

class Element {
  constructor(tag) {
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.tagName = tag; this.children = []; this.className = ''; this.dataset = {}; this.attrs = {}; this.listeners = {};
    this.textContent = ''; this.value = ''; this.disabled = false; this.open = false;
    const change = (name, on) => { const names = new Set(this.className.split(' ').filter(Boolean)); on ? names.add(name) : names.delete(name); this.className = [...names].join(' '); };
    this.classList = { add: name => change(name, true), remove: name => change(name, false), contains: name => this.className.split(' ').includes(name), toggle: (name, value) => change(name, value) };
  }
  append(...children) { children.forEach(child => { child.parentNode = this; }); this.children.push(...children); }
  replaceChildren(...children) { this.textContent = ''; this.children.forEach(child => { child.parentNode = null; }); this.children = []; this.append(...children); }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this); this.parentNode = null; }
  setAttribute(name, value) { this.attrs[name] = value; }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
  emit(name, detail = {}) { for (const callback of this.listeners[name] || []) callback({ target: this, preventDefault() {}, ...detail }); }
  click() { if (!this.disabled) this.emit('click'); }
  querySelectorAll(selector) { return walk(this).filter(node => selector.startsWith('#') ? node.id === selector.slice(1) : selector.startsWith('.') ? node.classList.contains(selector.slice(1)) : node.tagName === selector); }
  contains(node) { return walk(this).includes(node); }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  showModal() { this.open = true; }
  close() { if (this.open) { this.open = false; this.emit('close'); } }
  focus() { document.activeElement = this; }
}
const walk = root => root.children.flatMap(child => [child, ...walk(child)]);
const copy = node => node.textContent + node.children.map(copy).join('');
const tick = async () => { for (let index = 0; index < 10; index++) await Promise.resolve(); };
function harness(handler = async () => ({}), { chat = false, rollcall = false, friends = [], reducedMotion = false, momentUserId = 'friend', features = { momentViewers: true } } = {}) {
  const body = new Element('body');
  const chatRoot = new Element('div'); chatRoot.id = 'chat-root'; if (chat) body.append(chatRoot);
  const rollcallRoot = new Element('div'); rollcallRoot.id = 'rollcall-root'; if (rollcall) body.append(rollcallRoot);
  globalThis.document = { body, querySelector: selector => body.querySelector(selector), getElementById: id => body.querySelector(`#${id}`), createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag) };
  const session = { authenticated: true, csrfToken: 'session', user: { id: 'me' }, membershipTier: 'gold', features }, calls = [], logins = [], events = [], deleted = [], notices = [];
  globalThis.window = { dispatchEvent: event => events.push(event), matchMedia: () => ({ matches: reducedMotion }) };
  let activityObserver;
  globalThis.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; this.targets = new Set(); activityObserver = this; }
    observe(node) { this.targets.add(node); }
    unobserve(node) { this.targets.delete(node); }
    disconnect() { this.targets.clear(); }
  };
  const app = mountSocial({ api: async (path, payload) => { calls.push({ path, payload }); return handler(path, payload); },
    getSession: () => session, getFriends: () => chat ? [{ id: 'friend', name: 'An' }, ...friends] : friends, openLogin: () => logins.push(true), onMomentDeleted: momentId => deleted.push(momentId), notify: (...args) => notices.push(args) });
  const card = new Element('article'); card.className = 'moment';
  const media = new Element('div'); media.className = 'moment-media-wrap'; card.append(media);
  app.enhanceMoment(card, { id: 'moment', userId: momentUserId });
  return { app, card, body, chatRoot, rollcallRoot, session, calls, logins, events, deleted, notices,
    reveal: (...nodes) => activityObserver.callback(nodes.map(card => ({ target: card.querySelector('.social-viewer-strip') || card, isIntersecting: true }))) };
}

test('feed quick actions render without writes, keep the existing picker, and require login', async () => {
  const h = harness();
  const chips = h.card.querySelectorAll('.social-quick-reaction');
  assert.deepEqual(chips.map(copy), ['❤️', '🔥', '😂', '😍', '👍', '🥰']);
  assert.equal(copy(h.card.querySelector('.social-reaction-trigger')), '😊+');
  assert.equal(h.calls.length, 0);
  h.card.querySelector('.social-reaction-trigger').click();
  assert.equal(h.body.querySelector('.social-reaction-dialog').open, true);
  h.session.authenticated = false;
  chips[0].click();
  const form = h.card.querySelector('.social-quick-reply'); form.querySelector('.social-quick-reply-input').value = 'Xin chào'; form.emit('submit');
  await tick();
  assert.equal(h.calls.length, 0); assert.equal(h.logins.length, 2);
});

test('Free reactions are limited to the heart, including after a membership change', async () => {
  const h = harness(async () => ({ reacted: true, momentId: 'moment' }));
  h.session.verifiedMembershipTier = 'free';
  h.card.querySelector('.social-reaction-trigger').click();
  assert.equal(h.body.querySelector('.social-reaction-dialog').open, false);
  const chips = h.card.querySelectorAll('.social-quick-reaction');
  chips[1].click();
  assert.equal(h.calls.length, 0);
  chips[0].click(); await tick();
  assert.equal(h.calls[0].payload.reaction, '❤️');
});

test('quick reactions select immediately, block duplicate writes and retain confirmation', async () => {
  let settle;
  const h = harness(() => new Promise(resolve => { settle = resolve; }));
  const chips = h.card.querySelectorAll('.social-quick-reaction');
  chips[0].click(); chips[1].click();
  assert.equal(h.calls.length, 1); assert.equal(chips[0].attrs['aria-pressed'], 'true');
  assert.equal(chips.every(chip => chip.disabled), true);
  assert.deepEqual(h.calls[0], { path: '/api/reaction', payload: { momentId: 'moment', reaction: '❤️' } });
  settle({ reacted: true, momentId: 'moment', reaction: '❤️' }); await tick();
  assert.equal(chips[0].attrs['aria-pressed'], 'true'); assert.equal(chips[1].attrs['aria-pressed'], 'false');
  assert.equal(copy(h.card.querySelector('.social-quick-reaction-status')), 'Đã gửi ❤️');
  assert.equal(chips.some(chip => chip.disabled), false);
});

test('denied and unconfirmed quick reactions retain error feedback without claiming success', async () => {
  for (const result of [new Error('Không có quyền gửi'), {}]) {
    const h = harness(async () => { if (result instanceof Error) throw result; return result; });
    const chip = h.card.querySelector('.social-quick-reaction'); chip.click(); await tick();
    assert.equal(chip.attrs['aria-pressed'], 'false');
    const status = h.card.querySelector('.social-quick-reaction-status');
    assert.equal(status.attrs.role, 'alert'); assert.equal(copy(status).includes('Đã gửi'), false);
    assert.equal(h.calls.length, 1);
  }
});

test('inline replies send the selected moment once and preserve the draft on errors', async () => {
  let settle, reject;
  const h = harness(() => new Promise((resolve, fail) => { settle = resolve; reject = fail; }));
  const form = h.card.querySelector('.social-quick-reply'), input = form.querySelector('.social-quick-reply-input');
  const submit = form.querySelector('.social-quick-reply-send');
  assert.equal(submit.disabled, true);
  input.value = '  Xin chào  '; input.emit('input'); assert.equal(submit.disabled, false);
  form.emit('submit'); form.emit('submit');
  assert.equal(h.calls.length, 1); assert.equal(input.disabled, true); assert.equal(input.value, '');
  assert.equal(copy(form.querySelector('.social-quick-reply-message')), 'Xin chào');
  assert.equal(form.querySelector('.social-quick-reply-message').hidden, false);
  assert.deepEqual(h.calls[0], { path: '/api/message', payload: { receiverId: 'friend', text: 'Xin chào', momentId: 'moment' } });
  reject(new Error('Locket chưa cho phép')); await tick();
  assert.equal(input.value, '  Xin chào  '); assert.equal(input.disabled, false);
  assert.equal(form.querySelector('.social-quick-reply-message').hidden, true);
  assert.equal(form.querySelector('.social-quick-reply-status').attrs.role, 'alert');
  form.emit('submit'); settle({ sent: true, conversationId: 'conversation' }); await tick();
  assert.equal(h.calls.length, 2); assert.equal(input.value, ''); assert.equal(submit.disabled, true);
  assert.equal(copy(form.querySelector('.social-quick-reply-status')), 'Đã gửi lời nhắn.');
});

test('own moments omit inline reply; reset clears drafts and ignores late private responses', async () => {
  let settle;
  const h = harness(() => new Promise(resolve => { settle = resolve; }));
  const own = new Element('article'); own.className = 'moment'; h.app.enhanceMoment(own, { id: 'own', userId: 'me' });
  assert.equal(own.querySelector('.social-quick-reply'), undefined);
  const input = h.card.querySelector('.social-quick-reply-input'); input.value = 'Lời nhắn riêng';
  h.card.querySelector('.social-quick-reply').emit('submit');
  h.session.authenticated = false; h.app.reset();
  assert.equal(input.value, '');
  settle({ sent: true, conversationId: 'old-account-conversation' }); await tick();
  assert.equal(copy(h.card.querySelector('.social-quick-reply-status')), '');
});

test('inbox badge counts actual unread messages and clears on session reset', async () => {
  const h = harness(async path => path === '/api/conversations' ? { conversations: [{ id: 'one', unreadCount: 2 }, { id: 'two', unreadCount: 3 }, { id: 'bad', unreadCount: -4 }] } : {});
  h.app.refresh('chat'); await tick();
  const counts = () => h.events.filter(event => event.type === 'luma:inbox-count').map(event => event.detail.count);
  assert.equal(counts().at(-1), 5);
  h.app.reset(); assert.equal(counts().at(-1), 0);
});


test('reaction picker keeps its discoverable label while every copy updates and rolls back selection', async () => {
  const pending = [];
  const h = harness(() => new Promise((resolve, reject) => pending.push({ resolve, reject })));
  const second = new Element('article'); second.className = 'moment'; h.app.enhanceMoment(second, { id: 'moment', userId: 'friend' });
  const chip = h.card.querySelector('.social-quick-reaction'); chip.click();
  assert.equal(second.querySelector('.social-quick-reaction').attrs['aria-pressed'], 'true');
  pending[0].resolve({ reacted: true, momentId: 'moment', reaction: '❤️' }); await tick();
  assert.equal(copy(h.card.querySelector('.social-reaction-trigger')), '😊+');
  assert.match(h.card.querySelector('.social-reaction-trigger').attrs['aria-label'], /Đã gửi cảm xúc ❤️/);
  h.card.querySelector('.social-reaction-trigger').click();
  const dialog = h.body.querySelector('.social-reaction-dialog'); dialog.querySelectorAll('.social-reaction-option')[4].click();
  assert.equal(dialog.open, false);
  assert.equal(copy(h.card.querySelector('.social-reaction-trigger')), '😊+');
  assert.match(h.card.querySelector('.social-reaction-trigger').attrs['aria-label'], /Đang gửi cảm xúc 🔥/);
  assert.equal(h.card.querySelector('.social-reaction-trigger').disabled, true);
  assert.equal(second.querySelectorAll('.social-quick-reaction')[1].attrs['aria-pressed'], 'true');
  pending[1].reject(new Error('Bị từ chối')); await tick();
  assert.equal(chip.attrs['aria-pressed'], 'true');
  assert.equal(second.querySelectorAll('.social-quick-reaction')[1].attrs['aria-pressed'], 'false');
  assert.equal(copy(h.card.querySelector('.social-reaction-trigger')), '😊+');
  assert.match(h.card.querySelector('.social-reaction-trigger').attrs['aria-label'], /Đã gửi cảm xúc ❤️/);
  assert.equal(h.card.querySelector('.social-reaction-trigger').disabled, false);
});

test('quick replies appear immediately in the open chat and reconcile by server token without refetching', async () => {
  let finish;
  const h = harness((path) => path === '/api/message' ? new Promise(resolve => { finish = resolve; })
    : path.startsWith('/api/messages?') ? { messages: [{ id: 'server-message', clientToken: 'token', text: 'Xin chào', senderId: 'me', createdAt: '2026-12-12T00:00:00Z' }] }
    : { conversations: [] }, { chat: true });
  const select = h.chatRoot.querySelector('#social-chat-person'); select.value = 'friend'; select.emit('change');
  const form = h.card.querySelector('.social-quick-reply'), input = form.querySelector('.social-quick-reply-input');
  input.value = 'Xin chào'; form.emit('submit');
  assert.equal(h.chatRoot.querySelectorAll('.social-message').length, 1);
  assert.equal(copy(h.chatRoot.querySelector('.social-message')).includes('Đang gửi…'), true);
  finish({ sent: true, conversationId: 'conversation', message: { id: null, clientToken: 'token', text: 'Xin chào', senderId: 'me', createdAt: null } }); await tick();
  assert.equal(h.chatRoot.querySelectorAll('.social-message').length, 1);
  assert.equal(h.calls.length, 1);
  assert.equal(copy(h.chatRoot.querySelector('.social-message')).includes('Đang gửi…'), false);
  h.chatRoot.querySelector('.social-thread-refresh').click(); await tick();
  assert.equal(h.chatRoot.querySelectorAll('.social-message').length, 1);
  assert.equal(h.calls.filter(call => call.path === '/api/message').length, 1);
});

test('chat sends show a pending bubble immediately and restore only the failed message and draft', async () => {
  let reject;
  const h = harness(() => new Promise((_, fail) => { reject = fail; }), { chat: true });
  let select = h.chatRoot.querySelector('#social-chat-person'); select.value = 'friend'; select.emit('change');
  let input = h.chatRoot.querySelector('#social-message-text'); input.value = 'Nhắn ngay'; input.emit('input');
  h.chatRoot.querySelector('.social-composer').emit('submit');
  assert.equal(h.chatRoot.querySelectorAll('.social-message').length, 1);
  assert.equal(h.chatRoot.querySelector('#social-message-text').value, '');
  reject(new Error('Không gửi được')); await tick();
  assert.equal(h.chatRoot.querySelectorAll('.social-message').length, 0);
  assert.equal(h.chatRoot.querySelector('#social-message-text').value, 'Nhắn ngay');
  assert.equal(copy(h.chatRoot.querySelector('#social-message-error')), 'Không gửi được');
});


test('out-of-order reply confirmations and an older inbox response preserve the newest message', async () => {
  const messages = []; let inbox;
  const h = harness(path => path === '/api/conversations' ? new Promise(resolve => { inbox = resolve; })
    : new Promise(resolve => messages.push(resolve)), { chat: true });
  h.app.refresh('chat');
  const second = new Element('article'); second.className = 'moment'; h.app.enhanceMoment(second, { id: 'second', userId: 'friend' });
  for (const [card, text] of [[h.card, 'Tin đầu'], [second, 'Tin mới nhất']]) {
    const input = card.querySelector('.social-quick-reply-input'); input.value = text; card.querySelector('.social-quick-reply').emit('submit');
  }
  messages[1]({ sent: true, conversationId: 'conversation', message: { id: 'new' } }); await tick();
  messages[0]({ sent: true, conversationId: 'conversation', message: { id: 'old' } }); await tick();
  inbox({ conversations: [{ id: 'conversation', peerId: 'friend', lastMessage: 'Dữ liệu cũ' }] }); await tick();
  assert.equal(copy(h.chatRoot.querySelector('.social-conversation-copy')).includes('Tin mới nhất'), true);
  assert.equal(h.chatRoot.querySelectorAll('.social-conversation').length, 1);
});

test('a late reaction rejection cannot restore a private selection after reset', async () => {
  let fail;
  const h = harness(() => new Promise((_, reject) => { fail = reject; }));
  const chip = h.card.querySelector('.social-quick-reaction'); chip.click();
  h.session.authenticated = false; h.app.reset();
  fail(new Error('Lỗi cũ')); await tick();
  assert.equal(chip.attrs['aria-pressed'], 'false');
  assert.equal(copy(h.card.querySelector('.social-quick-reaction-status')), '');
});


test('a quick reply before the inbox was opened does not mark its partial summary as a loaded inbox', async () => {
  const h = harness(async path => path === '/api/message' ? { sent: true, conversationId: 'replied-conversation' }
    : { conversations: [{ id: 'replied-conversation', peerId: 'friend', lastMessage: 'Tin vừa gửi' }, { id: 'other-conversation', peerId: 'other', lastMessage: 'Một hội thoại khác' }] }, { chat: true });
  const input = h.card.querySelector('.social-quick-reply-input'); input.value = 'Tin vừa gửi'; h.card.querySelector('.social-quick-reply').emit('submit'); await tick();
  assert.equal(h.calls.length, 1);
  h.app.refresh('chat'); await tick();
  assert.equal(h.calls.filter(call => call.path === '/api/conversations').length, 1);
  assert.equal(h.chatRoot.querySelectorAll('.social-conversation').length, 2);
  h.app.refresh('chat'); await tick();
  assert.equal(h.calls.filter(call => call.path === '/api/conversations').length, 1);
});

test('emoji input accepts one joined grapheme, flags and modifiers while rejecting prose and multiple emoji', () => {
  for (const emoji of ['❤️', '👨‍👩‍👧‍👦', '👩🏽‍🚀', '🇻🇳', '1️⃣', '👍🏽', '🫶']) assert.equal(normalizeReactionEmoji(` ${emoji} `),emoji);
  for (const value of ['', 'hello', 'abc😊', '😊😊', '<script>', '👍\n🔥', '123', '\u200d', 'a'.repeat(64)]) assert.equal(normalizeReactionEmoji(value),'');
});

test('custom emoji picker focuses a real text field and sends only validated emoji once', async () => {
  let finish;
  const h = harness(() => new Promise(resolve => {finish = resolve;}));
  h.card.querySelector('.social-reaction-trigger').click();
  const dialog = h.body.querySelector('.social-reaction-dialog'), input = dialog.querySelector('.social-custom-emoji'), form = dialog.querySelector('.social-custom-reaction');
  assert.equal(document.activeElement,input);
  assert.ok(dialog.querySelectorAll('.social-reaction-option').length > 6);
  input.value = 'Hello'; form.emit('submit');
  assert.equal(h.calls.length,0); assert.equal(input.attrs['aria-invalid'],'true'); assert.equal(dialog.open,true);
  input.value = '👩🏽‍🚀'; input.emit('input'); form.emit('submit'); form.emit('submit');
  assert.equal(dialog.open,false); assert.equal(h.calls.length,1);
  assert.deepEqual(h.calls[0],{path:'/api/reaction',payload:{momentId:'moment',reaction:'👩🏽‍🚀'}});
  assert.equal(h.body.querySelectorAll('.social-emoji-rain').length,0,'pending writes cannot animate success');
  finish({reacted:true,momentId:'moment',reaction:'👩🏽‍🚀'}); await tick();
  assert.equal(h.body.querySelectorAll('.social-emoji-rain').length,1);
  const rain = h.body.querySelector('.social-emoji-rain');
  assert.equal(rain.children.length, 26);
  assert.ok(rain.children.every(particle => particle.textContent === '👩🏽‍🚀'));
});

test('reaction animation requires confirmation, respects reduced motion and clears on reset', async () => {
  for (const result of [new Error('Denied'), {}, {reacted:true,momentId:'wrong-moment'}]) {
    const h = harness(async()=>{if(result instanceof Error) throw result; return result;});
    h.card.querySelector('.social-quick-reaction').click(); await tick();
    assert.equal(h.body.querySelectorAll('.social-emoji-rain').length,0);
  }
  const quiet=harness(async()=>({reacted:true,momentId:'moment'}),{reducedMotion:true});
  quiet.card.querySelector('.social-quick-reaction').click(); await tick();
  assert.equal(quiet.body.querySelectorAll('.social-emoji-rain').length,0);
  const visible=harness(async()=>({reacted:true,momentId:'moment'}));
  visible.card.querySelector('.social-quick-reaction').click(); await tick();
  assert.equal(visible.body.querySelectorAll('.social-emoji-rain').length,1);
  visible.app.reset(); assert.equal(visible.body.querySelectorAll('.social-emoji-rain').length,0);
  const free = harness(async()=>({reacted:true,momentId:'moment'}));
  free.session.verifiedMembershipTier = 'free';
  free.card.querySelector('.social-quick-reaction').click(); await tick();
  assert.equal(free.card.querySelectorAll('.social-reaction-flight').length, 1);
  assert.equal(free.body.querySelectorAll('.social-emoji-rain').length, 0);
  free.app.reset(); assert.equal(free.card.querySelectorAll('.social-reaction-flight').length, 0);
});

test('viewer strips load only visible cards, share reads and show actual count with at most three real avatars', async () => {
  let finish;
  const h=harness(()=>new Promise(resolve=>{finish=resolve;}),{momentUserId:'me',friends:[
    {id:'a',name:'An',avatar:'https://example.test/an.jpg'}, {id:'b',name:'Bình',avatar:'https://example.test/binh.jpg'},
    {id:'c',name:'Chi',avatar:'https://example.test/chi.jpg'}, {id:'d',name:'Duy',avatar:'https://example.test/duy.jpg'},
  ]});
  const second=new Element('article'); second.className='moment'; h.app.enhanceMoment(second,{id:'moment',userId:'me'});
  assert.equal(h.calls.length,0); assert.equal(copy(h.card.querySelector('.social-viewer-strip')).includes('0 người'),false);
  h.reveal(h.card,second);
  assert.equal(h.calls.length,1);
  finish({momentId:'moment',count:5,viewers:['a','b','c','d'].map(userId=>({userId,viewedAt:'2026-12-12T01:00:00Z'})),reactions:[]}); await tick();
  for(const card of [h.card,second]) {
    assert.equal(copy(card.querySelector('.social-viewer-count')),'5 người đã xem');
    assert.equal(card.querySelectorAll('.social-viewer-avatar').length,3);
    assert.deepEqual(card.querySelectorAll('.social-viewer-avatar').map(img=>img.src),['https://example.test/an.jpg','https://example.test/binh.jpg','https://example.test/chi.jpg']);
  }
});

test('viewer previews stop creating images after three real avatars, skipping missing ones', async () => {
  const viewers = Array.from({ length: 60 }, (_, i) => ({ userId: 'friend-' + i,
    avatar: i % 2 ? 'https://example.test/' + i + '.jpg' : '' }));
  const h = harness(async () => ({ count: viewers.length, viewers, reactions: [] }), { momentUserId: 'me' });
  const create = document.createElement;
  let images = 0;
  document.createElement = tag => { if (tag === 'img') images++; return create(tag); };
  h.reveal(h.card); await tick();
  assert.equal(images, 3);
  assert.deepEqual(h.card.querySelectorAll('.social-viewer-avatar').map(img => img.src),
    [1, 3, 5].map(i => 'https://example.test/' + i + '.jpg'));
});

test('evicting a Feed card releases its observers and controls but preserves a shared Rollcall card', async () => {
  const h = harness(async path => path.startsWith('/api/moment-activity')
    ? { count: 2, viewers: [], reactions: [] }
    : { reacted: true, momentId: 'moment' }, { momentUserId: 'me' });
  const second = new Element('article'); second.className = 'social-rollcall-card';
  h.app.enhanceMoment(second, { id: 'moment', userId: 'me' });
  h.app.releaseMoment(h.card);
  h.reveal(h.card); await tick();
  assert.equal(h.calls.length, 0);
  h.reveal(second); await tick();
  assert.equal(copy(second.querySelector('.social-viewer-count')), '2 người đã xem');
  assert.equal(copy(h.card.querySelector('.social-viewer-count')), 'Đang tải lượt xem…');
  second.querySelector('.social-quick-reaction').click(); await tick();
  assert.equal(second.querySelector('.social-quick-reaction').attrs['aria-pressed'], 'true');
  assert.equal(h.card.querySelector('.social-quick-reaction').attrs['aria-pressed'], 'false');
  h.app.reset();
  assert.equal(second.querySelector('.social-quick-reaction').attrs['aria-pressed'], 'false');
});

test('old activity reads finish without updating released cards or loading an evicted queue entry', async () => {
  const pending = [];
  const h = harness(() => new Promise(resolve => pending.push(resolve)), { momentUserId: 'me' });
  const cards = [h.card];
  for (const id of ['second', 'third']) {
    const card = new Element('article'); card.className = 'moment';
    h.app.enhanceMoment(card, { id, userId: 'me' }); cards.push(card);
  }
  h.reveal(...cards);
  assert.equal(h.calls.length, 2);
  for (const card of cards) h.app.releaseMoment(card);
  for (const finish of pending) finish({ count: 1, viewers: [], reactions: [] });
  await tick();
  assert.equal(h.calls.length, 2);
  for (const card of cards) assert.equal(copy(card.querySelector('.social-viewer-count')), 'Đang tải lượt xem…');
  h.session.features.momentViewers = false; h.app.refreshMembership();
  h.session.features.momentViewers = true; h.app.refreshMembership();
  assert.equal(h.calls.length, 2, 'no discarded activity data should reload on upgrade');
});

test('viewer popup renders actual identities and timestamps, preserves partial warnings and never fabricates missing avatars', async () => {
  const h=harness(async()=>({count:3,viewers:[{userId:'a',viewedAt:'2026-12-12T01:00:00Z'},{userId:'unknown',viewedAt:null}],reactions:[],warnings:[{message:'Đã tải lượt xem nhưng chưa tải được cảm xúc.'}]}),
    {momentUserId:'me',friends:[{id:'a',name:'An Nguyễn',username:'an',avatar:'https://example.test/an.jpg'}]});
  h.card.querySelector('.social-viewer-strip').click(); await tick();
  const dialog=h.body.querySelector('.social-activity-dialog'), rows=dialog.querySelectorAll('.social-viewer-row');
  assert.equal(dialog.open,true); assert.equal(rows.length,2); assert.ok(copy(dialog).includes('Người đã xem (3)'));
  assert.ok(copy(rows[0]).includes('An Nguyễn')); assert.equal(rows[0].querySelector('time')?.dateTime,'2026-12-12T01:00:00Z');
  assert.ok(copy(rows[1]).includes('Chưa tải được tên')); assert.ok(copy(rows[1]).includes('Chưa có thời gian xem'));
  assert.equal(rows[1].querySelectorAll('img').length,0);
  assert.ok(copy(dialog).includes('chưa trả về đầy đủ')); assert.ok(copy(dialog).includes('chưa tải được cảm xúc'));
  assert.ok(copy(h.card.querySelector('.social-viewer-strip')).includes('Một phần dữ liệu chưa tải được'));
});

test('Free and unverified memberships hide viewer identities while preserving counts and reactions', async () => {
  for (const features of [{ momentViewers: false }, null, {}]) {
    const h = harness(async () => ({ count: 8, viewers: [{ userId: 'private', name: 'Tên riêng', avatar: 'https://example.test/private.jpg' }],
      reactions: [{ userId: 'reaction-person', reaction: '❤️' }] }), { momentUserId: 'me', features,
      friends: [{ id: 'reaction-person', name: 'Người thả cảm xúc' }] });
    const strip = h.card.querySelector('.social-viewer-strip');
    assert.ok(copy(strip).includes('Gold'));
    strip.click(); await tick();
    const dialog = h.body.querySelector('.social-activity-dialog');
    assert.equal(dialog.open, true);
    assert.ok(copy(strip).includes('8 người đã xem · Gold'));
    assert.ok(copy(dialog).includes('Đăng nhập để xem ai đã xem ảnh'));
    assert.ok(copy(dialog).includes('Người thả cảm xúc'));
    assert.ok(copy(dialog).includes('❤️'));
    assert.equal(dialog.querySelectorAll('.social-viewer-row').length, 0);
    assert.equal(h.card.querySelectorAll('.social-viewer-avatar').length, 0);
    assert.equal(copy(dialog).includes('Tên riêng'), false);
  }
});

test('the activity response can revoke viewer access even before the session membership refresh', async () => {
  const h = harness(async () => ({ count: 1, viewersLocked: true, viewers: [{ userId: 'private', name: 'Tên riêng' }], reactions: [] }), { momentUserId: 'me' });
  h.card.querySelector('.social-viewer-strip').click(); await tick();
  const dialog = h.body.querySelector('.social-activity-dialog');
  assert.ok(copy(dialog).includes('Đăng nhập để xem ai đã xem ảnh'));
  assert.equal(dialog.querySelectorAll('.social-viewer-row').length, 0);
  assert.ok(copy(h.card.querySelector('.social-viewer-strip')).includes('Gold'));
});

test('membership downgrade clears displayed and cached viewers and an upgrade reloads them', async () => {
  const h = harness(async () => ({ count: 1, viewers: [{ userId: 'private', name: 'Tên riêng', avatar: 'https://example.test/private.jpg' }], reactions: [] }), { momentUserId: 'me' });
  h.card.querySelector('.social-viewer-strip').click(); await tick();
  const dialog = h.body.querySelector('.social-activity-dialog');
  assert.equal(dialog.querySelectorAll('.social-viewer-row').length, 1);
  assert.equal(h.card.querySelectorAll('.social-viewer-avatar').length, 1);
  h.session.features.momentViewers = false; h.app.refreshMembership();
  assert.equal(dialog.querySelectorAll('.social-viewer-row').length, 0);
  assert.equal(h.card.querySelectorAll('.social-viewer-avatar').length, 0);
  assert.ok(copy(dialog).includes('Đăng nhập để xem ai đã xem ảnh'));
  const reads = h.calls.length;
  h.session.features.momentViewers = true; h.app.refreshMembership(); await tick();
  assert.equal(h.calls.length, reads + 1);
  assert.equal(h.card.querySelectorAll('.social-viewer-avatar').length, 1);
});

test('a viewer response started under Gold cannot restore private identities after downgrade', async () => {
  let finish;
  const h = harness(() => new Promise(resolve => { finish = resolve; }), { momentUserId: 'me' });
  h.card.querySelector('.social-viewer-strip').click();
  h.session.features.momentViewers = false; h.app.refreshMembership();
  finish({ count: 1, viewers: [{ userId: 'private', name: 'Tên riêng', avatar: 'https://example.test/private.jpg' }], reactions: [] }); await tick();
  assert.equal(h.card.querySelectorAll('.social-viewer-avatar').length, 0);
  assert.ok(copy(h.card.querySelector('.social-viewer-strip')).includes('Gold'));
  assert.equal(copy(h.body.querySelector('.social-activity-dialog')).includes('Tên riêng'), false);
});

test('unavailable and malformed viewer counts stay unknown and offer retry instead of a fabricated zero', async () => {
  for(const reply of [new Error('Không có quyền xem'),{viewers:[],reactions:[]}]) {
    const h=harness(async()=>{if(reply instanceof Error) throw reply; return reply;},{momentUserId:'me'});
    h.card.querySelector('.social-viewer-strip').click(); await tick();
    assert.equal(copy(h.card.querySelector('.social-viewer-count')).includes('0 người'),false);
    assert.ok(copy(h.card.querySelector('.social-viewer-count')).includes('Thử lại'));
    const dialog=h.body.querySelector('.social-activity-dialog'); assert.ok(copy(dialog).includes('Thử lại')); assert.equal(dialog.querySelectorAll('.social-viewer-row').length,0);
  }
});

test('activity readers have bounded concurrency and ignore closed or previous-account responses', async () => {
  const pending=[];
  const h=harness(()=>new Promise(resolve=>pending.push(resolve)),{momentUserId:'me'});
  const cards=[h.card];
  for(const id of ['second','third']) {const card=new Element('article'); card.className='social-rollcall-card'; h.app.enhanceMoment(card,{id,userId:'me'}); cards.push(card);}
  h.reveal(...cards); assert.equal(h.calls.length,2);
  cards[0].querySelector('.social-viewer-strip').click(); assert.equal(h.calls.length,2);
  const dialog=h.body.querySelector('.social-activity-dialog'); dialog.close();
  pending[0]({count:1,viewers:[{userId:'private-old-user'}],reactions:[]}); await tick();
  assert.equal(dialog.open,false); assert.equal(copy(dialog).includes('private-old-user'),false); assert.equal(h.calls.length,3);
  h.session.csrfToken='next-account'; h.session.user.id='other'; h.app.reset();
  pending[1]({count:19,viewers:[],reactions:[]}); pending[2]({count:29,viewers:[],reactions:[]}); await tick();
  assert.equal(copy(cards[1]).includes('19 người'),false); assert.equal(copy(cards[2]).includes('29 người'),false);
  assert.equal(copy(dialog).includes('19'),false);
});


test('viewer counts and identities appear only on the authenticated owner moments in feed and Rollcall', async () => {
  const h = harness(async()=>({count:3,viewers:[{userId:'private-viewer'}],reactions:[]}));
  assert.equal(h.card.querySelector('.social-viewer-strip'), undefined);
  const foreignRollcall = new Element('article'); foreignRollcall.className = 'social-rollcall-card';
  h.app.enhanceMoment(foreignRollcall, {id:'foreign-rollcall',userId:'friend'});
  assert.equal(foreignRollcall.querySelector('.social-viewer-strip'), undefined);
  const unknown = new Element('article'); unknown.className = 'moment';
  h.app.enhanceMoment(unknown, {id:'unknown-owner'});
  assert.equal(unknown.querySelector('.social-viewer-strip'), undefined);
  h.reveal(h.card, foreignRollcall, unknown); await tick();
  assert.equal(h.calls.length, 0, 'other people viewer lists are never requested by the feed');
  assert.equal(h.card.querySelectorAll('.social-quick-reaction').length, 6);
  assert.ok(h.card.querySelector('.social-quick-reply'));
  const own = new Element('article'); own.className = 'moment';
  h.app.enhanceMoment(own, {id:'my-photo',userId:'me'});
  assert.ok(own.querySelector('.social-viewer-strip'));
  h.reveal(own); await tick();
  assert.equal(h.calls[0].path, '/api/moment-activity?momentId=my-photo');
  assert.equal(copy(own.querySelector('.social-viewer-count')), '3 người đã xem');
  h.session.user.id = 'another-account'; h.app.reset();
  assert.equal(own.querySelector('.social-viewer-strip'), undefined);
});


function confirmOwnMoment(h, card = h.card) {
  card.querySelector('.social-moment-menu-trigger').click();
  const dialog = h.body.querySelector('.social-moment-menu-dialog');
  dialog.querySelector('.social-moment-delete').click();
  return dialog;
}

function ownViewer(h, userId = 'me') {
  const viewer = new Element('dialog'); viewer.className = 'account-post-dialog';
  h.body.append(viewer); h.app.enhanceMomentMenu(viewer, { id: 'moment', userId });
  return viewer;
}

test('the full viewer gets a three-dot menu only for the signed-in owner', () => {
  const h = harness();
  assert.equal(ownViewer(h, 'friend').querySelector('.social-moment-menu-trigger'), undefined);
  const viewer = ownViewer(h), trigger = viewer.querySelector('.social-moment-menu-trigger');
  assert.ok(trigger); trigger.click();
  const dialog = h.body.querySelector('.social-moment-menu-dialog');
  assert.equal(dialog.open, true); assert.equal(h.calls.length, 0);
  assert.equal(copy(dialog.querySelector('.social-moment-delete')), 'Xóa khoảnh khắc');
});

test('only owned photos get a header menu and deletion requires a separate explicit confirmation', async () => {
  const friend = harness(); assert.equal(friend.card.querySelector('.social-moment-menu-trigger'), undefined);
  const h = harness(async () => ({ deleted: true, momentId: 'moment' }), { momentUserId: 'me' }); h.body.append(h.card);
  const trigger = h.card.querySelector('.social-moment-menu-trigger');
  assert.equal(trigger.attrs['aria-haspopup'], 'dialog'); assert.equal(h.calls.length, 0);
  trigger.click(); const dialog = h.body.querySelector('.social-moment-menu-dialog');
  assert.equal(dialog.open, true); assert.equal(h.calls.length, 0);
  dialog.querySelector('.social-moment-delete').click();
  assert.match(copy(dialog), /khỏi Locket và lịch sử của bạn bè/); assert.match(copy(dialog), /không thể hoàn tác/);
  assert.equal(document.activeElement, dialog.querySelector('.social-moment-keep'));
  assert.equal(h.calls.length, 0); dialog.querySelector('.social-moment-keep').click();
  assert.equal(dialog.open, false); assert.equal(document.activeElement, trigger); assert.equal(h.card.parentNode, h.body);
  confirmOwnMoment(h).querySelector('.social-moment-delete').click(); await tick();
  assert.deepEqual(h.calls, [{ path: '/api/locket/delete-moment', payload: { momentId: 'moment' } }]);
  assert.deepEqual(h.deleted, ['moment']); assert.equal(h.card.parentNode, null); assert.equal(dialog.open, false);
});

test('confirmed deletion removes all matching Feed, profile and Rollcall cards exactly once', async () => {
  let finish;
  const h = harness(() => new Promise(resolve => { finish = resolve; }), { momentUserId: 'me' }); h.body.append(h.card);
  const second = new Element('article'); second.className = 'moment'; const header = new Element('header'); header.className = 'moment-meta'; second.append(header);
  h.body.append(second); h.app.enhanceMoment(second, { id: 'moment', userId: 'me' });
  assert.ok(header.querySelector('.social-moment-menu-trigger'));
  const profile = new Element('div'); h.body.append(profile); h.app.enhanceMomentMenu(profile, { id: 'moment', userId: 'me' });
  h.app.enhanceMomentMenu(profile, { id: 'moment', userId: 'me' });
  assert.equal(profile.querySelectorAll('.social-moment-menu-trigger').length, 1);
  assert.equal(profile.querySelectorAll('.social-quick-reaction').length, 0);
  const dialog = confirmOwnMoment(h); dialog.querySelector('.social-moment-delete').click(); dialog.querySelector('.social-moment-delete').click();
  assert.equal(h.calls.length, 1); assert.equal(dialog.attrs['aria-busy'], 'true');
  assert.equal(second.querySelector('.social-moment-menu-trigger').disabled, true);
  assert.equal(h.card.parentNode, h.body); assert.equal(h.deleted.length, 0);
  let prevented = false; dialog.emit('cancel', { preventDefault() { prevented = true; } }); assert.equal(prevented, true);
  finish({ deleted: true, momentId: 'moment' }); await tick();
  for (const card of [h.card, second, profile]) assert.equal(card.parentNode, null);
  assert.deepEqual(h.deleted, ['moment']);
  const stale = new Element('article'); h.body.append(stale); h.app.enhanceMoment(stale, { id: 'moment', userId: 'me' });
  assert.equal(stale.parentNode, null, 'a stale cached moment cannot reappear after confirmed deletion');
});

test('failed or unconfirmed deletion retains the photo and actionable errors without automatic retries', async () => {
  for (const result of [Object.assign(new Error('Locket chưa cho phép xóa'), { status: 403 }), { deleted: false, momentId: 'moment' }, { deleted: true }, { deleted: true, momentId: 'wrong' }]) {
    const h = harness(async () => { if (result instanceof Error) throw result; return result; }, { momentUserId: 'me' }); h.body.append(h.card);
    const dialog = confirmOwnMoment(h); dialog.querySelector('.social-moment-delete').click(); await tick();
    assert.equal(h.calls.length, 1); assert.equal(h.card.parentNode, h.body); assert.equal(dialog.open, true);
    assert.equal(dialog.querySelector('.social-moment-delete-status').attrs.role, 'alert');
    assert.ok(copy(dialog.querySelector('.social-moment-delete-status'))); assert.equal(h.deleted.length, 0);
    if (result.status) assert.match(copy(dialog.querySelector('.social-moment-delete-status')), /403/);
    assert.equal(dialog.querySelector('.social-moment-delete').disabled, false);
    dialog.querySelector('.social-moment-keep').click(); assert.equal(dialog.open, false);
  }
});

test('a session change or reset closes deletion UI and ignores late previous-account success and failure', async () => {
  for (const failed of [false, true]) {
    let finish, reject;
    const h = harness(() => new Promise((resolve, fail) => { finish = resolve; reject = fail; }), { momentUserId: 'me' }); h.body.append(h.card);
    const dialog = confirmOwnMoment(h); dialog.querySelector('.social-moment-delete').click();
    h.session.csrfToken = 'different'; h.session.user.id = 'another-account'; h.app.reset();
    assert.equal(dialog.open, false); assert.equal(h.card.querySelector('.social-moment-menu-trigger'), undefined);
    if (failed) reject(new Error('Old account failed')); else finish({ deleted: true, momentId: 'moment' }); await tick();
    assert.equal(h.card.parentNode, h.body); assert.equal(h.deleted.length, 0); assert.equal(h.notices.length, 0);
  }
  const h = harness(async () => ({ deleted: true, momentId: 'moment' }), { momentUserId: 'me' });
  const dialog = confirmOwnMoment(h); h.session.user.id = 'another-account'; dialog.querySelector('.social-moment-delete').click();
  assert.equal(h.calls.length, 0); assert.equal(dialog.open, false);
});

test('late viewer reads and stale Rollcall responses cannot restore a confirmed deleted moment', async () => {
  let viewers, rollcall;
  const h = harness(path => path.startsWith('/api/moment-activity') ? new Promise(resolve => { viewers = resolve; })
    : path.startsWith('/api/rollcall') ? new Promise(resolve => { rollcall = resolve; }) : { deleted: true, momentId: 'moment' }, { momentUserId: 'me', rollcall: true });
  h.body.append(h.card); h.reveal(h.card); h.app.refresh('rollcall');
  const dialog = confirmOwnMoment(h); dialog.querySelector('.social-moment-delete').click(); await tick();
  viewers({ momentId: 'moment', count: 12, viewers: [{ userId: 'private' }], reactions: [] });
  rollcall({ posts: [{ id: 'moment', userId: 'me', imageUrl: 'https://example.test/photo.jpg' }] }); await tick();
  assert.equal(h.rollcallRoot.querySelectorAll('.social-rollcall-card').length, 0);
  assert.equal(h.card.parentNode, null); assert.deepEqual(h.deleted, ['moment']);
});


test('Rollcall keeps the post author when a partial friend profile only has a placeholder', async () => {
  const h = harness(() => ({ posts: [
    { id: 'one', userId: 'friend', userName: 'Hoàng Mai' },
    { id: 'two', userId: 'known', userName: 'Tên cũ' },
    { id: 'three', userId: 'me', userName: 'Bạn Locket' },
  ] }), { rollcall: true, friends: [
    { id: 'friend', name: 'Bạn Locket' },
    { id: 'known', name: 'Minh Anh' },
  ] });
  h.app.refresh('rollcall'); await tick();
  const authors = h.rollcallRoot.querySelectorAll('.social-rollcall-copy').map(row => copy(row.querySelector('strong')));
  assert.deepEqual(authors, ['Hoàng Mai', 'Minh Anh', 'Bạn']);
});

test('confirmed deletion clears loaded own Rollcall state while retaining other moments', async () => {
  const h = harness(path => path.startsWith('/api/rollcall') ? { posts: [
    { id: 'moment', userId: 'me', imageUrl: 'https://example.test/mine.jpg' },
    { id: 'friend-moment', userId: 'friend', imageUrl: 'https://example.test/theirs.jpg' },
  ] } : { deleted: true, momentId: 'moment' }, { momentUserId: 'me', rollcall: true });
  h.app.refresh('rollcall'); await tick();
  const cards = h.rollcallRoot.querySelectorAll('.social-rollcall-card'); assert.equal(cards.length, 2);
  const dialog = confirmOwnMoment(h, cards[0]); dialog.querySelector('.social-moment-delete').click(); await tick();
  h.app.render();
  const remaining = h.rollcallRoot.querySelectorAll('.social-rollcall-card'); assert.equal(remaining.length, 1);
  assert.equal(remaining[0].querySelector('.social-moment-menu-trigger'), undefined);
  assert.equal(h.calls.filter(call => call.path === '/api/locket/delete-moment').length, 1);
});

test('a Rollcall render failure after confirmed deletion still updates the account and keeps deletion successful', async () => {
  const h = harness(async () => ({ deleted: true, momentId: 'moment' }), { momentUserId: 'me', rollcall: true });
  h.body.append(h.card);
  const dialog = confirmOwnMoment(h);
  h.rollcallRoot.replaceChildren = () => { throw new Error('View rendering failed'); };
  dialog.querySelector('.social-moment-delete').click(); await tick();
  assert.equal(h.card.parentNode, null); assert.deepEqual(h.deleted, ['moment']); assert.equal(dialog.open, false);
  assert.equal(h.calls.length, 1); assert.equal(copy(dialog.querySelector('.social-moment-delete-status')), '');
  assert.ok(h.notices.some(([text]) => text === 'Đã xóa khoảnh khắc khỏi Locket.'));
  assert.ok(h.notices.some(([text]) => text.includes('Tải lại trang')));
});
