import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCaptionStyle, buildCaptionOverlays } from '../src/locket-caption.mjs';

const style = overrides => ({ text: 'Yêu bản thân mỗi ngày 🌸', emoji: '💖', colors: ['#ff758c', '#ff7eb3'], textColor: '#ffffff', ...overrides });
const caption = '💖 Yêu bản thân mỗi ngày 🌸';

test('absent styling preserves the current standard caption payload exactly', () => {
  assert.equal(normalizeCaptionStyle(undefined), null);
  assert.equal(normalizeCaptionStyle(null, caption), null);
  assert.deepEqual(buildCaptionOverlays(''), []);
  assert.deepEqual(buildCaptionOverlays(null), []);
  assert.deepEqual(buildCaptionOverlays(caption), [{
    overlay_type: 'caption', overlay_id: 'caption:standard', alt_text: caption,
    data: { type: 'standard', text: caption, text_color: '#FFFFFFE6',
      max_lines: { '@type': 'type.googleapis.com/google.protobuf.Int64Value', value: '4' },
      background: { material_blur: 'ultra_thin', colors: [] } },
  }]);
});

test('styled captions select the native decorative renderer that retains their background and colors', () => {
  const input = style();
  const expected = { text: input.text, emoji: input.emoji, colors: ['#FF758C', '#FF7EB3'], textColor: '#FFFFFF' };
  assert.deepEqual(normalizeCaptionStyle(input, caption), expected);
  const [overlay] = buildCaptionOverlays(caption, input);
  assert.equal(overlay.overlay_id, 'caption:miss_you');
  assert.equal(overlay.overlay_type, 'caption');
  assert.equal(overlay.alt_text, caption);
  assert.deepEqual(overlay.data, { type: 'static_content', text: input.text, text_color: '#FFFFFF',
    max_lines: { '@type': 'type.googleapis.com/google.protobuf.Int64Value', value: '1' },
    background: { material_blur: 'regular', colors: expected.colors }, icon: { data: '💖', type: 'emoji' } });
  assert.deepEqual(input, style());
  overlay.data.background.colors[0] = '#000000';
  assert.equal(input.colors[0], '#ff758c');
});

test('styling without an emoji omits the icon and normalizes whitespace and hexadecimal case', () => {
  const input = style({ text: '  Một chút hôm nay.  ', emoji: '', textColor: '#AabBcC' });
  const [overlay] = buildCaptionOverlays('Một chút hôm nay.', input);
  assert.equal(overlay.data.text, 'Một chút hôm nay.');
  assert.equal(overlay.data.text_color, '#AABBCC');
  assert.equal(overlay.data.type, 'static_content', 'a colored pill without an emoji must also avoid the plain-text renderer');
  assert.equal(overlay.overlay_id, 'caption:miss_you');
  assert.equal(Object.hasOwn(overlay.data, 'icon'), false);
  assert.deepEqual(normalizeCaptionStyle(input, '  Một chút hôm nay.  ').colors, ['#FF758C', '#FF7EB3']);
});

test('caption text is bounded by codepoints while the emoji field is bounded by code units', () => {
  const long = '🌸'.repeat(200);
  assert.equal(normalizeCaptionStyle(style({ text: long, emoji: '' }), long).text, long);
  assert.throws(() => normalizeCaptionStyle(style({ text: `${long}a`, emoji: '' }), `${long}a`), TypeError);
  const emoji = '💖'.repeat(6);
  assert.equal(normalizeCaptionStyle(style({ emoji }), `${emoji} ${style().text}`).emoji, emoji);
  assert.throws(() => normalizeCaptionStyle(style({ emoji: `${emoji}a` }), `${emoji}a ${style().text}`), TypeError);
  assert.equal(normalizeCaptionStyle(style({ colors: Array(5).fill('#123abc') }), caption).colors.length, 5);
});

test('malformed objects, unknown fields, invalid colors and caption mismatches are rejected', () => {
  const malformed = [false, 'pill', [], 1, new Date(), {},
    style({ text: '' }), style({ text: '   ' }), style({ text: null }), style({ emoji: null }),
    style({ colors: [] }), style({ colors: ['#ffffff'] }), style({ colors: Array(2) }), style({ colors: Array(6).fill('#ffffff') }),
    style({ colors: ['red', '#ffffff'] }), style({ colors: ['#fff', '#ffffff'] }),
    style({ colors: ['#FFFFFF00', '#ffffff'] }), style({ colors: [' #ffffff', '#ffffff'] }),
    style({ textColor: 'white' }), style({ textColor: '#fff' }), style({ extra: true }),
  ];
  const missingEmoji = style(); delete missingEmoji.emoji; malformed.push(missingEmoji);
  for (const input of malformed) assert.throws(() => normalizeCaptionStyle(input, caption), TypeError);
  for (const fullCaption of ['Another caption', style().text, '', null, undefined]) {
    assert.throws(() => normalizeCaptionStyle(style(), fullCaption), TypeError);
    assert.throws(() => buildCaptionOverlays(fullCaption, style()), TypeError);
  }
});

test('markup, control characters and injected metadata cannot enter the overlay', () => {
  for (const text of ['<img src=x>', 'hello\u0000', 'hello\u0008', 'hello\u000b', 'hello\u001f', 'hello\u007f']) {
    assert.throws(() => normalizeCaptionStyle(style({ text, emoji: '' }), text), TypeError);
    assert.throws(() => normalizeCaptionStyle(style({ emoji: text }), `${text} ${style().text}`), TypeError);
  }
  for (const extra of [{ overlay_id: 'caption:review' }, { icon: { data: '💖', type: 'image' } }, { background: { colors: ['red'] } },
    JSON.parse('{"__proto__":{"polluted":true}}')]) {
    assert.throws(() => buildCaptionOverlays(caption, { ...style(), ...extra }), TypeError);
  }
  assert.equal({}.polluted, undefined);
});
