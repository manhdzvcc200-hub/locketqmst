import test from 'node:test';
import assert from 'node:assert/strict';
import { mountDuoStreak } from '../public/duo-streak.js';
import { calculateFriendStreaks, dayKey, shiftDay } from '../public/utils/streakCalculator.js';

class Element {
  constructor() { this.children = []; this.attrs = {}; this.events = {}; this.textContent = ''; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  contains(node) { return this.children.includes(node); }
  setAttribute(name, value) { this.attrs[name] = value; }
  addEventListener(name, fn) { this.events[name] = fn; }
  get text() { return this.textContent + this.children.map(child => child.text).join(''); }
  get tree() { return [this, ...this.children.flatMap(child => child.tree)]; }
}

const now = Date.parse('2026-12-31T17:00:01Z');
const today = dayKey(now);
const contacts = [{ id: 'linh', name: 'Linh', username: 'linh' }, { id: 'an', name: 'An' }];
const moment = (id, offset) => ({ userId: id, id: id + offset, createdAt: shiftDay(today, offset) + 'T00:00:00+07:00' });
const both = offset => [moment('me', offset), moment('linh', offset)];
function snapshot(moments, historyComplete = true, friends = contacts) {
  const options = { userId: 'me', now, historyComplete, protectedDays: [shiftDay(today, -1)] };
  return { today, canLoadOlder: !historyComplete, friends: calculateFriendStreaks(moments, friends, options) };
}

function setup(t) {
  const page = { hidden: false }, container = new Element();
  container.closest = () => page;
  globalThis.document = { createElement: () => new Element(), createElementNS: () => new Element() };
  t.after(() => { delete globalThis.document; });
  const session = { authenticated: true, user: { id: 'me' } };
  const { sync } = mountDuoStreak({ container, getSession: () => session });
  const all = name => container.tree.filter(node => node.className === name);
  const picker = () => all('duo-picker')[0];
  const choose = id => { picker().value = id; picker().events.change(); };
  return { sync, all, picker, choose, container, page, session };
}

test('Streak đôi uses Vietnam days and updates in place on history pagination', t => {
  const h = setup(t);
  const first = [...both(0), ...both(-1), ...both(0), ...both(1)];
  h.sync(snapshot(first, false));
  assert.equal(h.all('duo-details')[0].hidden, true);
  h.choose('linh');
  assert.equal(h.all('duo-score')[0].text, '2 ngày liên tiếp');
  assert.equal(h.all('duo-earned').length, 0);
  assert.equal(h.all('duo-together').length, 2);
  const week = h.all('duo-week')[0].children;
  assert.equal(week.length, 7);
  assert.ok(week[5].attrs['aria-label'].startsWith('31/12'));
  assert.ok(week[6].attrs['aria-label'].startsWith('01/01'));
  assert.equal(week[6].attrs['aria-current'], 'date');
  assert.match(h.container.text, /Cả hai đã đăng hôm nay/);
  assert.match(h.container.text, /Tải thêm kỷ niệm/);
  h.sync({ ...snapshot(first, false), canLoadOlder: false });
  assert.match(h.container.text, /Lịch sử chưa đầy đủ/);
  assert.doesNotMatch(h.container.text, /Tải thêm kỷ niệm/);
  h.sync(snapshot([...first, ...both(-2)]));
  assert.equal(h.picker().value, 'linh');
  assert.equal(h.all('duo-score')[0].text, '3 ngày liên tiếp');
  assert.equal(h.all('duo-earned').length, 1);
  assert.equal(h.all('duo-note').length, 0);
});

test('duplicate names and unresolved profiles use distinct ranks while selection follows the friend', t => {
  const h = setup(t);
  const friends = [{ id: 'linh', name: 'Linh' }, { id: 'b', name: 'Linh' },
    { id: 'c', name: 'Bạn Locket' }, { id: 'd', name: 'Bạn Locket' }];
  h.sync(snapshot([], true, friends));
  const options = h.picker().children.slice(1);
  assert.equal(new Set(options.map(option => option.text)).size, 4);
  options.forEach((option, index) => assert.ok(option.text.endsWith('Hạng ' + (index + 1))));
  h.choose('linh');
  h.sync(snapshot(both(0), true, friends));
  assert.equal(h.picker().value, 'linh');
  assert.equal(h.picker().children[1].text, 'Linh · Hạng 1');
  assert.equal(h.all('duo-score')[0].text, '1 ngày liên tiếp');
});

test('the pair can still extend yesterday’s streak, and switching friends clears stale scores', t => {
  const h = setup(t);
  h.sync(snapshot([...both(-1), ...both(-2), moment('me', 0)]));
  h.choose('linh');
  assert.equal(h.all('duo-score')[0].text, '2 ngày liên tiếp');
  assert.match(h.container.text, /nối chuỗi/);
  h.choose('an');
  assert.equal(h.all('duo-score')[0].text, '0 ngày liên tiếp');
  assert.match(h.container.text, /để bắt đầu/);
  h.choose('');
  assert.equal(h.all('duo-score').length, 0);
});

test('milestones reflect the record even after a gap and a personal shield never extends a pair', t => {
  const h = setup(t);
  const earlier = Array.from({ length: 14 }, (_, i) => both(-2 - i)).flat();
  h.sync(snapshot([...earlier, moment('linh', -1), ...both(0)]));
  h.choose('linh');
  assert.equal(h.all('duo-score')[0].text, '1 ngày liên tiếp');
  assert.match(h.container.text, /Kỷ lục 14 ngày/);
  assert.deepEqual(h.all('duo-earned').map(b => b.text), ['3', '7', '14']);
  assert.equal(h.all('duo-badges')[0].children.length, 6);
});

test('hidden pages skip rendering and removing a friend clears the pair', t => {
  const h = setup(t);
  h.page.hidden = true;
  h.sync(snapshot(both(0)));
  assert.equal(h.container.children.length, 0);
  h.page.hidden = false;
  h.sync(snapshot(both(0)));
  h.choose('linh');
  h.sync(snapshot(both(0), true, []));
  assert.equal(h.picker().disabled, true);
  assert.equal(h.all('duo-score').length, 0);
  assert.doesNotMatch(h.container.text, /Linh/);
  h.sync(snapshot(both(0)));
  assert.equal(h.picker().value, '');
});

test('logout and account changes clear names and selection even with a stale change event', t => {
  const h = setup(t);
  h.sync(snapshot(both(0)));
  h.choose('linh');
  h.session.user.id = 'new';
  h.choose('an');
  assert.equal(h.container.hidden, true);
  assert.doesNotMatch(h.container.text, /Linh|An|liên tiếp/);
  h.sync(snapshot([]));
  assert.equal(h.picker().value, '');
  h.choose('an');
  h.session.authenticated = false;
  h.sync(null);
  assert.equal(h.container.hidden, true);
  assert.doesNotMatch(h.container.text, /Linh|An|liên tiếp/);
});
