import test from 'node:test';
import assert from 'node:assert/strict';
import { composePhotobooth, movePhotoboothFrame, PHOTOBOOTH_LAYOUTS, PHOTOBOOTH_THEMES } from '../public/photobooth.js';

function canvasFactory() {
  const calls = [], stack = [];
  let path = [], clip;
  const context = {
    fillStyle: '', strokeStyle: '', globalAlpha: 1, font: '',
    save() { stack.push({ clip, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, globalAlpha: this.globalAlpha }); },
    restore() { const state = stack.pop(); clip = state.clip; Object.assign(this, { fillStyle: state.fillStyle, strokeStyle: state.strokeStyle, globalAlpha: state.globalAlpha }); },
    beginPath() { path = []; },
    closePath() { path.push(['close']); },
    clip(rule) { clip = { rule, path: structuredClone(path) }; calls.push({ type: 'clip', rule, path: structuredClone(path) }); },
    setLineDash(args) { calls.push({ type: 'dash', args }); },
    translate(...args) { calls.push({ type: 'translate', args }); },
    rotate(...args) { calls.push({ type: 'rotate', args }); },
  };
  for (const type of ['rect', 'moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'arc']) context[type] = (...args) => path.push([type, ...args]);
  for (const type of ['fillRect', 'strokeRect', 'drawImage', 'fillText', 'fill', 'stroke']) context[type] = (...args) => calls.push({ type, args,
    fillStyle: context.fillStyle, strokeStyle: context.strokeStyle, alpha: context.globalAlpha, font: context.font,
    ...(clip ? { clip } : {}), ...(['fill', 'stroke'].includes(type) ? { path: structuredClone(path) } : {}) });
  return { calls, createCanvas: () => ({ getContext: () => context }) };
}

const frames = Array.from({ length: 4 }, (_, id) => ({ id, width: 1024, height: 1024 }));

test('photobooth grid composes all four frames into a square canvas without changing order', () => {
  const mock = canvasFactory();
  const output = composePhotobooth(frames, { layout: 'grid', size: 1024, createCanvas: mock.createCanvas });
  const photos = mock.calls.filter(call => call.type === 'drawImage');
  assert.deepEqual([output.width, output.height], [1024, 1024]);
  assert.deepEqual(photos.map(call => call.args[0].id), [0, 1, 2, 3]);
  assert.ok(photos[0].args[5] < photos[1].args[5]);
  assert.ok(photos[0].args[6] < photos[2].args[6]);
  assert.ok(photos.every(call => call.args[3] === call.args[4]));
});

test('photobooth strip crops the four retained frames into a vertical instant-photo design', () => {
  const mock = canvasFactory();
  const output = composePhotobooth(frames, { layout: 'strip', size: 1024, createCanvas: mock.createCanvas });
  const photos = mock.calls.filter(call => call.type === 'drawImage');
  assert.deepEqual([output.width, output.height], [1024, 1024]);
  assert.deepEqual(photos.map(call => call.args[0].id), [0, 1, 2, 3]);
  assert.ok(photos.every(call => call.args.length === 9 && call.args[8] > 0));
  assert.ok(photos[0].args[6] < photos[1].args[6] && photos[1].args[6] < photos[2].args[6] && photos[2].args[6] < photos[3].args[6]);
  assert.ok(mock.calls.filter(call => call.type === 'fillRect').length >= 25, 'strip includes a frame and film perforations');
});

test('photobooth reorder changes only the selected neighboring frames', () => {
  assert.deepEqual(movePhotoboothFrame(frames, 1, 1).map(frame => frame.id), [0, 2, 1, 3]);
  assert.deepEqual(movePhotoboothFrame(frames, 2, -1).map(frame => frame.id), [0, 2, 1, 3]);
  assert.equal(movePhotoboothFrame(frames, 0, -1), frames);
  assert.equal(movePhotoboothFrame(frames, 3, 1), frames);
  assert.deepEqual(Object.keys(PHOTOBOOTH_LAYOUTS), ['grid', 'strip']);
});

test('photobooth rejects incomplete frame sets and unknown layouts', () => {
  const mock = canvasFactory();
  assert.throws(() => composePhotobooth(frames.slice(0, 3), { createCanvas: mock.createCanvas }), /bốn khung hình/);
  assert.throws(() => composePhotobooth(frames, { layout: 'circle', createCanvas: mock.createCanvas }), /chưa được hỗ trợ/);
});

test('twelve frozen original themes expose stable colors and different renderings in both layouts', () => {
  assert.equal(PHOTOBOOTH_THEMES.length, 12);
  assert.equal(new Set(PHOTOBOOTH_THEMES.map(theme => theme.id)).size, 12);
  assert.ok(Object.isFrozen(PHOTOBOOTH_THEMES));
  for (const theme of PHOTOBOOTH_THEMES) {
    assert.ok(Object.isFrozen(theme)); assert.ok(theme.name);
    for (const key of ['background', 'accent', 'textColor', 'paper']) assert.match(theme[key], /^#[a-f0-9]{6}$/i);
  }
  for (const layout of ['grid', 'strip']) {
    const signatures = PHOTOBOOTH_THEMES.map(theme => {
      const mock = canvasFactory();
      const output = composePhotobooth(frames, { layout, theme: theme.id, createCanvas: mock.createCanvas });
      assert.deepEqual([output.width, output.height], [1024, 1024]);
      assert.deepEqual(mock.calls.filter(call => call.type === 'drawImage').map(call => call.args[0].id), [0, 1, 2, 3]);
      return JSON.stringify(mock.calls);
    });
    assert.equal(new Set(signatures).size, PHOTOBOOTH_THEMES.length, `${layout} themes must affect exported pixels`);
  }
  assert.deepEqual(frames, Array.from({ length: 4 }, (_, id) => ({ id, width: 1024, height: 1024 })), 'raw retained frames are untouched');
});

test('unknown theme falls back to the original rendering without changing the default layout', () => {
  for (const layout of ['grid', 'strip']) {
    const original = canvasFactory(), fallback = canvasFactory();
    composePhotobooth(frames, { layout, createCanvas: original.createCanvas });
    composePhotobooth(frames, { layout, theme: 'missing-theme', createCanvas: fallback.createCanvas });
    assert.deepEqual(fallback.calls, original.calls);
  }
});

test('decorative motifs are clipped to gutters and footer, with a hole over every photograph', () => {
  for (const theme of PHOTOBOOTH_THEMES.slice(1)) for (const layout of ['grid', 'strip']) {
    const mock = canvasFactory(); composePhotobooth(frames, { layout, theme: theme.id, label: 'Ngày của chúng mình', createCanvas: mock.createCanvas });
    const photos = mock.calls.filter(call => call.type === 'drawImage');
    const clips = mock.calls.filter(call => call.type === 'clip');
    assert.equal(clips.length, 1); assert.equal(clips[0].rule, 'evenodd');
    const windows = clips[0].path.filter(item => item[0] === 'rect').slice(1);
    assert.deepEqual(windows, photos.map(({ args }) => ['rect', ...args.slice(5)]));
    for (const photo of photos) {
      const [x, y, width, height] = photo.args.slice(5);
      assert.ok(x >= 0 && y >= 0 && x + width <= 1024 && y + height <= 1024);
    }
    assert.ok(mock.calls.some(call => call.clip && ['fillRect', 'strokeRect', 'fill', 'stroke'].includes(call.type)), `${theme.id} draws an actual motif`);
    const caption = mock.calls.find(call => call.type === 'fillText');
    assert.equal(caption.args[0], 'Ngày của chúng mình');
    assert.ok(caption.args[2] > Math.max(...photos.map(({ args }) => args[6] + args[8])), `${theme.id} caption stays beneath all four photos`);
    assert.equal(caption.clip, undefined);
  }
});

test('optional footer labels stay bounded and themes scale without changing frame order', () => {
  const mock = canvasFactory();
  const output = composePhotobooth(frames, { theme: 'postcard', layout: 'strip', size: 512, label: `  Chào\n${'a'.repeat(100)}`, createCanvas: mock.createCanvas });
  const label = mock.calls.find(call => call.type === 'fillText');
  assert.equal([...label.args[0]].length, 80); assert.equal(label.args[0].includes('\n'), false);
  assert.deepEqual([output.width, output.height], [512, 512]);
  assert.ok(label.args[3] <= 512);
  const photos = mock.calls.filter(call => call.type === 'drawImage');
  assert.deepEqual(photos.map(call => call.args[0].id), [0, 1, 2, 3]);
});
