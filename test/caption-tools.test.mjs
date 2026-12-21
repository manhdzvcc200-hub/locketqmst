import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGeneralCaption, mountCaptionTools } from '../public/caption-tools.js';

test('General editors produce the entered content rather than static catalog labels', () => {
  const cases = [
    ['text', { text: ' Hôm nay vui thật ' }, 'Hôm nay vui thật'],
    ['review', { subject: 'Cà phê', rating: '4' }, '⭐ Cà phê · 4/5'],
    ['music', { song: 'Bài hát của tôi', artist: 'Nghệ sĩ' }, '🎵 Bài hát của tôi — Nghệ sĩ'],
    ['music', { song: 'Bài hát của tôi' }, '🎵 Bài hát của tôi'],
    ['location', { place: 'Thư viện trường' }, '📍 Thư viện trường'],
    ['weather', { temperature: '27.5', condition: 'Mưa' }, '🌧️ 27.5°C · Mưa'],
    ['quote', { quote: 'Sống chậm lại', author: 'QMST' }, '❝ Sống chậm lại — QMST'],
    ['news', { headline: 'Hôm nay được nghỉ' }, 'Tin nóng · Hôm nay được nghỉ'],
    ['poll', { question: 'Tối nay ăn gì?' }, '👍 Tối nay ăn gì?'],
    ['zodiac', { sign: 'aries' }, '♈ Mùa Bạch Dương'],
  ];
  for (const [tool, values, text] of cases) assert.deepEqual(buildGeneralCaption(tool, values), { text, overrides: {} });
});

test('color editing preserves caption content and passes exact solid colors to the real renderer', () => {
  assert.deepEqual(buildGeneralCaption('color', { text: 'Đổi màu cho mình', background: '#123abc', color: '#fefefe' }), {
    text: 'Đổi màu cho mình', overrides: { textColor: '#FEFEFE', textBackground: '#123ABC', textBackgroundStart: '#123ABC',
      textBackgroundEnd: '#123ABC', textBackgroundColors: ['#123ABC', '#123ABC'] },
  });
});

test('time uses the supplied instant and streaks require the actual QMST snapshot', () => {
  const now = new Date('2026-12-12T08:45:00Z');
  const expected = new Intl.DateTimeFormat('vi-VN', { hour: 'numeric', minute: '2-digit', hour12: true }).format(now);
  assert.equal(buildGeneralCaption('time', {}, { now }).text, `🕒 ${expected}`);
  assert.equal(buildGeneralCaption('streak', {}, { streak: { currentCount: 0 } }).text, '🔥 0 ngày chuỗi QMST');
  assert.equal(buildGeneralCaption('streak', {}, { streak: { currentCount: 7, isPartial: true } }).text, '🔥 7 ngày chuỗi QMST · lịch sử đã tải');
  for (const streak of [null, {}, { currentCount: -1 }, { currentCount: '14' }, { currentCount: Infinity }]) {
    assert.throws(() => buildGeneralCaption('streak', {}, { streak }), /Chưa có dữ liệu chuỗi/);
  }
});

test('invalid values cannot become caption text or renderer settings', () => {
  for (const [tool, values] of [
    ['text', { text: '' }], ['text', { text: '<img src=x>' }], ['text', { text: 'a\u0000b' }], ['text', { text: 'x'.repeat(141) }],
    ['color', { text: 'Hi', background: 'url(x)', color: '#ffffff' }], ['review', { subject: 'Hi', rating: '5.5' }],
    ['weather', { temperature: '', condition: 'Nắng' }], ['weather', { temperature: '30', condition: '<script>' }],
    ['weather', { temperature: '999', condition: 'Nắng' }], ['zodiac', { sign: 'made-up' }],
    ['music', { song: '<script>', artist: 'QMST' }], ['poll', { question: '' }], ['unknown', {}],
  ]) assert.throws(() => buildGeneralCaption(tool, values));
  assert.throws(() => buildGeneralCaption('time', {}, { now: 'invalid' }), /Chưa đọc được giờ/);
});

class Element {
  constructor(tag, document) {
    this.tagName = tag; this.ownerDocument = document; this.children = []; this.listeners = {}; this.attributes = {}; this.hidden = false; this.value = '';
    if (tag === 'textarea') Object.defineProperty(this, 'type', { get: () => 'textarea' });
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  setAttribute(name, value) { this.attributes[name] = value; }
  focus() { this.ownerDocument.activeElement = this; }
  find(predicate) { return predicate(this) ? this : this.children.map(child => child.find(predicate)).find(Boolean); }
  emit(type) { return this.listeners[type]?.({ preventDefault() {} }); }
}
function harness({ text = '', streak } = {}) {
  const document = { createElement(tag) { return new Element(tag, document); } };
  const mount = document.createElement('div'), applied = [], notices = [];
  const tools = mountCaptionTools({ mount, onApply: (...args) => applied.push(args), getText: () => text, getStreak: () => streak,
    notify: (...args) => notices.push(args) });
  return { mount, applied, notices, document, ...tools, field: name => mount.find(node => node.name === name),
    form: () => mount.find(node => node.tagName === 'form') };
}

test('manual editors validate before applying and retain invalid input for correction', () => {
  const h = harness();
  assert.equal(h.open({ tool: 'review' }), true); assert.equal(h.mount.hidden, false);
  assert.equal(h.document.activeElement, h.field('subject'));
  h.field('subject').value = '<script>'; h.form().emit('submit');
  assert.equal(h.applied.length, 0); assert.equal(h.field('subject').value, '<script>');
  const error = h.mount.find(node => node.attributes.role === 'alert'); assert.equal(error.hidden, false);
  h.field('subject').value = 'Góc học tập'; h.field('rating').value = '5'; h.form().emit('submit');
  assert.deepEqual(h.applied, [['⭐ Góc học tập · 5/5', {}]]); assert.equal(h.mount.hidden, true);
});

test('time and actual streak apply directly while missing data never changes the photo', () => {
  const absent = harness(); absent.open({ tool: 'streak' });
  assert.equal(absent.applied.length, 0); assert.match(absent.notices[0][0], /Chưa có dữ liệu chuỗi/);
  const h = harness({ streak: { currentCount: 3 } }); h.open({ tool: 'streak' });
  assert.deepEqual(h.applied, [['🔥 3 ngày chuỗi QMST', {}]]);
  h.open({ tool: 'time' }); assert.match(h.applied[1][0], /^🕒 /);
  assert.equal(h.mount.children.length, 0);
});

test('poll and music disclose their manual text behavior and cancel never applies content', () => {
  for (const [tool, expected] of [['poll', /Bình chọn tương tác.*chưa được hỗ trợ/], ['music', /không phát âm thanh/], ['weather', /thông tin bạn tự chọn/], ['location', /không được tự động/]]) {
    const h = harness(); h.open({ tool });
    assert.match(h.mount.find(node => node.className === 'caption-tool-note').textContent, expected);
    h.mount.find(node => node.className === 'caption-tool-cancel').emit('click');
    assert.equal(h.applied.length, 0); assert.equal(h.mount.hidden, true);
  }
  assert.equal(harness().open({ tool: 'unverified' }), false);
});

test('color editor starts with existing text and selected preset colors', () => {
  const h = harness({ text: 'Giữ dòng chữ này' }); h.open({ tool: 'color', backgroundStart: '#123456', textColor: '#ffffff' });
  assert.equal(h.field('text').value, 'Giữ dòng chữ này');
  assert.equal(h.field('background').value, '#123456'); assert.equal(h.field('color').value, '#ffffff');
  h.form().emit('submit'); assert.equal(h.applied[0][0], 'Giữ dòng chữ này');
});
