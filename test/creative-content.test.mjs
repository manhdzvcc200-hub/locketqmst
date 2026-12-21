import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCreativeContent, drawCustomFrame, CAPTION_TEMPLATES } from '../public/studio.js';

const frame = {
  id: 'summer-note', name: 'Nắng hè', background: '#fff2c5', border: '#ffc52d', textColor: '#513e0c',
  label: 'một chút nắng', layout: 'strip', enabled: true,
};
const caption = { id: 'daily-note', name: 'Ngày dịu dàng', text: 'Một ngày bình yên.', style: 'letter', category: 'Tâm trạng', featured: true, enabled: true };

test('public creative content keeps only enabled, unique and schema-valid entries', () => {
  const result = normalizeCreativeContent({ captions: [caption, { ...caption, id: 'hidden', enabled: false }, { ...caption, id: 'bad-style', style: 'unknown' }, { ...caption, id: 'xss', name: '<img src=x>' }, caption], frames: [frame, { ...frame, id: 'disabled', enabled: false }, { ...frame, id: 'bad-color', background: 'red' }, frame] });
  assert.deepEqual(result, { captions: [{ ...caption, emoji: '', backgroundStart: '#fff8e8', backgroundEnd: '#f3e6cb', textColor: '#453124' }], frames: [{ ...frame, decoration: 'none' }] });
  const empty = normalizeCreativeContent({ captions: [{ ...caption, style: 'paper', id: 'not-supported' }], frames: [{ ...frame, layout: 'portrait' }] });
  assert.deepEqual(empty, { captions: [], frames: [] });
});

test('every supported caption style has safe color defaults when its palette is omitted', () => {
  for (const template of CAPTION_TEMPLATES) {
    const result = normalizeCreativeContent({ captions: [{ ...caption, style: template.id }] });
    assert.equal(result.captions.length, 1, `${template.id} accepts a legacy caption without explicit colors`);
    assert.equal(result.captions[0].textColor, template.textColor.toLowerCase());
    assert.match(result.captions[0].backgroundStart, /^#[0-9a-f]{6}$/);
    assert.match(result.captions[0].backgroundEnd, /^#[0-9a-f]{6}$/);
  }
  assert.deepEqual(normalizeCreativeContent({ captions: [{ ...caption, style: 'matcha', backgroundEnd: 'url(evil)' }] }).captions, []);
});

function frameContext() {
  const calls = [], states = [];
  let path = [], clip = null;
  return { calls, save() { states.push({ clip, fillStyle: this.fillStyle }); calls.push(['save']); }, restore() { const state = states.pop(); clip = state.clip; this.fillStyle = state.fillStyle; calls.push(['restore']); },
    beginPath() { path = []; }, rect(...rect) { path.push(rect); }, clip() { clip = path.map(rect => [...rect]); calls.push(['clip', clip]); },
    moveTo(...args) { path.push(['move', ...args]); }, lineTo(...args) { path.push(['line', ...args]); },
    bezierCurveTo(...args) { path.push(['bezier', ...args]); }, arc(...args) { path.push(['arc', ...args]); }, closePath() {},
    fill() { calls.push(['shape', this.fillStyle, path, clip]); },
    fillRect(...rect) { calls.push(['rect', this.fillStyle, ...rect, clip]); },
    measureText(value) { return { width: Array.from(value).length * 10 }; },
    fillText(text, x, y) { calls.push(['label', text, this.fillStyle, this.font, x, y]); } };
}

function overlapsPhoto([x, y, width, height], image) {
  return x < image.x + image.width && x + width > image.x && y < image.y + image.height && y + height > image.y;
}

function assertPhotoIsClear(context, image) {
  for (const call of context.calls) {
    if (call[0] === 'rect') {
      if (call[6]) assert.ok(call[6].every(rect => !overlapsPhoto(rect, image)), 'rectangle decorations clip outside the photo');
      else assert.equal(overlapsPhoto(call.slice(2, 6), image), false, 'frame rectangle stays outside the photo');
    } else if (call[0] === 'shape') {
      assert.ok(call[3]?.length, 'every curved motif has an active border clip');
      assert.ok(call[3].every(rect => !overlapsPhoto(rect, image)), 'curved decorations clip outside the photo');
    }
  }
}

test('custom frame uses only edge/footer fills, writes its label safely and reports layout', () => {
  const context = frameContext();
  const geometry = drawCustomFrame(context, frame, 1000);
  assert.deepEqual(geometry, { edge: 32, footer: 110, image: { x: 32, y: 32, width: 936, height: 858 } });
  assertPhotoIsClear(context, geometry.image);
  const label = context.calls.find(call => call[0] === 'label');
  assert.deepEqual(label.slice(1, 3), ['một chút nắng', '#513e0c']);
  assert.match(label[3], /26px/);
  assert.equal(context.calls.at(-1)[0], 'restore');
});

test('invalid custom frames do not affect image pixels', () => {
  const context = frameContext();
  assert.equal(drawCustomFrame(context, { ...frame, border: 'expression(alert(1))' }, 1024), null);
  assert.deepEqual(context.calls, []);
  assert.equal(drawCustomFrame(context, { ...frame, decoration: 'script' }, 1024), null);
  assert.deepEqual(context.calls, []);
});

test('legacy frame records default to no decoration and retain their original pixels', () => {
  assert.equal(normalizeCreativeContent({ frames: [frame] }).frames[0].decoration, 'none');
  const legacy = frameContext(), explicit = frameContext();
  drawCustomFrame(legacy, frame, 512);
  drawCustomFrame(explicit, { ...frame, decoration: 'none' }, 512);
  assert.deepEqual(legacy.calls, explicit.calls);
  assert.deepEqual(normalizeCreativeContent({ frames: [{ ...frame, decoration: 'unknown' }] }).frames, []);
});

for (const decoration of ['sparkle', 'hearts', 'daisy', 'checker', 'film']) {
  test(`${decoration} custom frame decoration survives normalization and never paints a photo`, () => {
    const decorated = { ...frame, decoration };
    assert.equal(normalizeCreativeContent({ frames: [decorated] }).frames[0].decoration, decoration);
    for (const label of [frame.label, '']) for (const size of [256, 1024]) {
      const context = frameContext();
      const geometry = drawCustomFrame(context, { ...decorated, label }, size);
      const clippedPaint = context.calls.filter(call => call[0] === 'shape' || call[0] === 'rect' && call[6]);
      assert.ok(clippedPaint.length > 10, 'decoration adds visible motifs along the frame');
      assertPhotoIsClear(context, geometry.image);
      assert.equal(context.calls.at(-1)[0], 'restore');
    }
  });
}
