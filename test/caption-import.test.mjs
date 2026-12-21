import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CAPTION_LIBRARY } from '../public/caption-library.js';
import { bundledCaptionCatalog, filterCatalog } from '../public/admin-catalog.js';
import { getNativeCaptionStyle } from '../public/studio.js';
import { buildCaptionOverlays } from '../src/locket-caption.mjs';

const imported = CAPTION_LIBRARY.filter(item => item.source === 'user-video-2026-12-12');
const label = item => [item.emoji, item.text].filter(Boolean).join(' ');

test('the imported catalog preserves every supplied label, category and exact color pair', () => {
  assert.equal(imported.length, 284);
  const counts = Object.fromEntries([...new Set(imported.map(item => item.group))].map(group => [group, imported.filter(item => item.group === group).length]));
  assert.deepEqual(counts, {
    'General': 12, 'Holiday Caption': 10, 'Decorative by Locket': 4, 'Decorative by QMST': 9,
    'Tình yêu & Thả thính': 25, 'Gen Z & Flex': 48, 'Meme & Xà lơ': 46, 'Tâm trạng & Bất ổn': 65,
    'Deadline, Học hành & Tiền': 18, 'Daily & Đời thường': 39, 'Chứng nhận của Locket': 8,
  });
  const rows = imported.map(item => ({ group: item.group === 'Decorative by QMST' ? 'Decorative by Duy Vinh' : item.group, text: label(item).replace('QMSTORE', 'duyvinh09'), bg: item.backgroundStart, color: item.textColor }));
  assert.equal(createHash('sha256').update(JSON.stringify(rows)).digest('hex'), 'f1544b77d8a90a26110e254efaccdd814e468437f2bb1d2e5712cf68814ba4a8');
  for (const item of imported) assert.deepEqual(item.colors, [item.backgroundStart, item.backgroundStart]);
});

test('merging keeps legacy IDs and unique labels without duplicating the 17 existing presets', () => {
  assert.equal(CAPTION_LIBRARY.length, 401);
  assert.equal(CAPTION_LIBRARY.filter(item => item.source !== 'user-video-2026-12-12').length, 117);
  assert.equal(new Set(CAPTION_LIBRARY.map(item => item.id)).size, 401);
  assert.equal(new Set(CAPTION_LIBRARY.map(item => label(item).toLocaleLowerCase('vi').normalize('NFC'))).size, 401);
  assert.equal(CAPTION_LIBRARY.find(item => item.id === 'em_nho_anhh').backgroundStart, '#F48FB1');
  assert.equal(CAPTION_LIBRARY.find(item => item.id === 'star_sign_sagittarius').group, 'General');
  assert.equal(CAPTION_LIBRARY.find(item => item.id === 'local_work_clock-in').text, 'Vào ca rồi nè');
});

test('all imported pills work with native overlay metadata without losing leading or trailing emoji', () => {
  for (const preset of imported) {
    const text = label(preset);
    const style = getNativeCaptionStyle({ text, textStyle: 'pill', textFont: 'sans', textPosition: 'bottom', textSize: 46,
      textColor: preset.textColor, textBackgroundColors: preset.colors }, preset);
    assert.ok(style, text);
    const [overlay] = buildCaptionOverlays(text, style);
    assert.equal(overlay.data.type, 'static_content', text);
    assert.equal(overlay.overlay_id, 'caption:miss_you', text);
    assert.equal(overlay.alt_text, text);
    assert.equal([overlay.data.icon?.data, overlay.data.text].filter(Boolean).join(' '), text);
    assert.deepEqual(overlay.data.background.colors, preset.colors);
    assert.equal(overlay.data.text_color, preset.textColor);
  }
});

test('Admin uses the same pill styles and searches all imported categories in Vietnamese', () => {
  const catalog = bundledCaptionCatalog();
  assert.equal(catalog.length, 401);
  assert.ok(catalog.every(item => item.style === 'pill'));
  assert.equal(filterCatalog(catalog, { category: 'Tâm trạng & Bất ổn' }).length, 65);
  const sample = filterCatalog(catalog, { query: 'xac nhan ban cutii' });
  assert.equal(sample.length, 1);
  assert.equal(sample[0].textColor, '#FFFFFF');
});
