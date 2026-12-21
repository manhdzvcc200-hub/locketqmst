import test from 'node:test';
import assert from 'node:assert/strict';
import { CAPTION_TEMPLATES, getCaptionLayout, drawCaption, getNativeCaptionStyle } from '../public/studio.js';

const measure = value => Array.from(value).length * 24;

test('long Vietnamese captions wrap inside the photo and limit to four lines with ellipsis', () => {
  const layout = getCaptionLayout({ text: 'Gửi bạn một chút nắng và thật nhiều niềm vui trong những khoảnh khắc nhỏ xíu hôm nay. '.repeat(5), textSize: 80, textStyle: 'label' }, 1024, measure);
  assert.equal(layout.lines.length, 4);
  assert.ok(layout.lines.at(-1).endsWith('…'));
  assert.ok(layout.lines.every(line => measure(line) <= 1024 * .79));
  assert.ok(layout.x >= 0 && layout.x + layout.width <= 1024);
  assert.ok(layout.y >= 0 && layout.y + layout.height <= 1024);
});

test('caption placement scales with export resolution and clears the instant frame footer', () => {
  const settings = { text: 'Một chút bình yên.', textSize: 46, textStyle: 'label', textPosition: 'bottom', frame: 'instant' };
  const large = getCaptionLayout(settings, 1024, value => Array.from(value).length * 24);
  const small = getCaptionLayout(settings, 512, value => Array.from(value).length * 12);
  assert.equal(small.fontSize, large.fontSize / 2);
  assert.equal(small.width, large.width / 2);
  assert.equal(small.height, large.height / 2);
  assert.equal(small.y, large.y / 2);
  assert.ok(large.y + large.height <= 1024 * .83);
  const top = getCaptionLayout({ ...settings, textPosition: 'top' }, 1024, measure);
  const center = getCaptionLayout({ ...settings, textPosition: 'center' }, 1024, measure);
  assert.ok(top.y < center.y && center.y < large.y);
});

function recordingContext() {
  const calls = [];
  return { calls, save() { calls.push(['save']); }, restore() { calls.push(['restore']); },
    beginPath() {}, moveTo() {}, arcTo() {}, closePath() {},
    fill() { calls.push(['background', this.fillStyle]); },
    fillRect(...values) { calls.push(['film-perforation', ...values]); },
    strokeText(value, x, y) { calls.push(['outline', value, this.strokeStyle, this.lineWidth, this.lineJoin, x, y]); },
    fillText(value, x, y) { calls.push(['text', value, this.fillStyle, this.font, x, y, this.shadowColor, this.shadowBlur]); },
    measureText(value) { return { width: measure(value) }; } };
}

test('every caption template burns its selected skin and custom text into the exported canvas', () => {
  for (const template of CAPTION_TEMPLATES) {
    const context = recordingContext();
    const layout = drawCaption(context, { ...template, text: 'Lời nhắn riêng của tôi', textPosition: 'center', textSize: 46 }, 1024);
    const background = context.calls.findIndex(call => call[0] === 'background');
    const text = context.calls.findIndex(call => call[0] === 'text');
    const hasBackground = ['label', 'paper', 'film', 'pill'].includes(template.textStyle);
    assert.ok(text >= 0, template.id);
    if (hasBackground) {
      assert.ok(background >= 0 && background < text, template.id);
      assert.equal(context.calls[background][1], template.textBackground, template.id);
    } else assert.equal(background, -1, template.id);
    assert.equal(context.calls[text][1], 'Lời nhắn riêng của tôi');
    assert.equal(context.calls[text][2], template.textColor);
    assert.equal(context.calls[text][4], layout.centerX, template.id);
    assert.equal(context.calls.some(call => call[0] === 'film-perforation'), template.textStyle === 'film', template.id);
    if (template.textStyle === 'shadow') {
      assert.equal(context.calls[text][6], '#142018aa', template.id);
      assert.ok(context.calls[text][7] > 0, template.id);
    }
    assert.equal(context.calls.at(-1)[0], 'restore');
  }
});

test('caption offsets stay inside the photo and preserve their relative position at smaller export sizes', () => {
  const settings = { text: 'Một ngày dịu dàng', textSize: 46, textStyle: 'label', textPosition: 'center' };
  for (const textOffsetX of [-100, 100]) {
    for (const textOffsetY of [-100, 100]) {
      const layout = getCaptionLayout({ ...settings, textOffsetX, textOffsetY }, 1024, measure);
      assert.ok(layout.x >= 1024 * .04);
      assert.ok(layout.y >= 1024 * .04);
      assert.ok(layout.x + layout.width <= 1024 * .96);
      assert.ok(layout.y + layout.height <= 1024 * .96);
      assert.equal(layout.centerX, layout.x + layout.width / 2);
      const context = recordingContext();
      drawCaption(context, { ...settings, textOffsetX, textOffsetY }, 1024);
      assert.ok(context.calls.filter(call => call[0] === 'text').every(call => call[4] === layout.centerX));
    }
  }
  const moved = { ...settings, textOffsetX: .12, textOffsetY: -.18 };
  const origin = getCaptionLayout(settings, 1024, measure);
  const large = getCaptionLayout(moved, 1024, measure);
  const small = getCaptionLayout(moved, 512, value => measure(value) / 2);
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);
  close(large.centerX - origin.centerX, 1024 * .12);
  close(large.y - origin.y, -1024 * .18);
  for (const key of ['x', 'y', 'width', 'height', 'centerX']) close(small[key], large[key] / 2);
  small.centers.forEach((value, index) => close(value, large.centers[index] / 2));
});

test('outlined captions stroke every line before filling it with the selected text color', () => {
  for (const size of [512, 1024]) {
    const context = recordingContext();
    const layout = drawCaption(context, { text: 'Gửi bạn\nmột chút nắng', textSize: 64, textColor: '#fedcba', textStyle: 'none', textOutline: true, textPosition: 'center', textOffsetX: .1 }, size);
    const operations = context.calls.filter(call => ['outline', 'text'].includes(call[0]));
    assert.equal(operations.length, layout.lines.length * 2);
    layout.lines.forEach((line, index) => {
      const [outline, text] = operations.slice(index * 2, index * 2 + 2);
      assert.deepEqual(outline, ['outline', line, '#171917', layout.fontSize * .11, 'round', layout.centerX, layout.centers[index]]);
      assert.equal(text[0], 'text');
      assert.equal(text[1], line);
      assert.equal(text[2], '#fedcba');
      assert.equal(text[4], outline[5]);
      assert.equal(text[5], outline[6]);
    });
    assert.equal(context.calls.some(call => call[0] === 'background'), false);
  }
});

test('empty captions draw nothing and plain text keeps the chosen custom color', () => {
  const empty = recordingContext();
  assert.equal(drawCaption(empty, { text: '  ' }), null);
  assert.deepEqual(empty.calls.map(call => call[0]), ['save', 'restore']);
  const custom = recordingContext();
  drawCaption(custom, { text: 'Ghi lại hôm nay', textColor: '#123456', textFont: 'serif', textStyle: 'none' });
  assert.equal(custom.calls.some(call => call[0] === 'background'), false);
  const text = custom.calls.find(call => call[0] === 'text');
  assert.equal(text[2], '#123456');
  assert.match(text[3], /Georgia/);
});


test('native pills separate their leading emoji and keep edited text and gradient colors', () => {
  const preset = { emoji: '💖' };
  const settings = { text: '💖 Yêu bản thân mỗi ngày 🌸', textStyle: 'pill', textFont: 'sans', textPosition: 'bottom', textSize: 46,
    textOutline: false, textOffsetX: 0, textOffsetY: 0, textBackgroundStart: '#ff758c', textBackgroundEnd: '#ff7eb3', textColor: '#ffffff' };
  assert.deepEqual(getNativeCaptionStyle(settings, preset), { text: 'Yêu bản thân mỗi ngày 🌸', emoji: '💖', colors: ['#ff758c', '#ff7eb3'], textColor: '#ffffff' });
  assert.equal(getNativeCaptionStyle({ ...settings, text: '💖 Nội dung vừa sửa' }, preset).text, 'Nội dung vừa sửa');
  assert.equal(getNativeCaptionStyle({ ...settings, text: 'Không thêm emoji' }, preset).emoji, '');
  assert.equal(getNativeCaptionStyle(settings, undefined), null);
  assert.equal(getNativeCaptionStyle({ ...settings, text: '💖  Thêm khoảng trắng' }, preset), null);
  assert.equal(getNativeCaptionStyle({ ...settings, text: '💖 <3' }, preset), null);
  for (const change of [{ textPosition: 'top' }, { textOffsetX: .1 }, { textOffsetY: -.2 }, { textSize: 60 }, { textOutline: true }, { textFont: 'serif' }, { textStyle: 'paper' }]) {
    assert.equal(getNativeCaptionStyle({ ...settings, ...change }, preset), null, 'custom layout stays painted into the exported image');
  }
});
