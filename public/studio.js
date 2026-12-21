import { CAPTION_LIBRARY } from './caption-library.js';
import { mountCaptionTools } from './caption-tools.js';
import { frameFavorites, createFrameFavoriteButton } from './frame-favorites.js';
import { prepareImageForUpload, LOCKET_IMAGE_MAX_BYTES } from './locket-image.js';
export { CAPTION_LIBRARY };
export const PHOTO_PRESETS = Object.freeze([
  { id: 'none', name: 'Tự nhiên', filter: 'none' },
  { id: 'warm', name: 'Nắng ấm', filter: 'sepia(.16) saturate(1.08) brightness(1.04)' },
  { id: 'film', name: 'Máy phim', filter: 'sepia(.24) saturate(.76) contrast(.92) brightness(1.06)' },
  { id: 'cool', name: 'Sớm mai', filter: 'hue-rotate(12deg) saturate(.82) brightness(1.07)' },
  { id: 'mono', name: 'Đen trắng', filter: 'grayscale(1) contrast(1.12)' },
  { id: 'vintage', name: 'Hoài niệm', filter: 'sepia(.48) saturate(.70) contrast(.94)' },
  { id: 'fade', name: 'Mơ màng', filter: 'saturate(.68) contrast(.82) brightness(1.12)' },
  { id: 'vivid', name: 'Rực rỡ', filter: 'saturate(1.28) contrast(1.07)' },
]);
const PRESETS = PHOTO_PRESETS;
export const BOOTH_PRESETS = Object.freeze([
  { id: 'none', name: 'Bình thường', filter: 'none' },
  { id: 'retro', name: 'Mono (Retro)', filter: 'grayscale(1) sepia(.22) contrast(.86) brightness(1.08)' },
  { id: 'mono', name: 'Đen trắng', filter: 'grayscale(1) contrast(1.12)' },
  { id: 'soft', name: 'Mềm mại', filter: 'saturate(.85) contrast(.88) brightness(1.08)' },
  { id: 'dazz-classic', name: 'Dazz Classic', filter: 'sepia(.18) saturate(.8) contrast(1.12) brightness(1.02)' },
  { id: 'dazz-instant', name: 'Dazz Instant', filter: 'sepia(.12) saturate(.7) contrast(.83) brightness(1.13)' },
].map(preset => Object.freeze(preset)));
export const BOOTH_EFFECTS = Object.freeze(['timestamp', 'leak', 'vignette', 'grain', 'chromatic']);
const ALL_PRESETS = [...PRESETS, ...BOOTH_PRESETS];
export const PHOTO_FRAMES = Object.freeze([
  { id: 'none', name: 'Không khung', design: 'none', background: 'transparent', accent: '#ffffff', sample: 'Ảnh gốc' },
  { id: 'paper', name: 'Giấy kem', design: 'paper', background: '#f9f4e7', accent: '#d9cdb6', sample: 'viền giấy' },
  { id: 'instant', name: 'Ảnh lấy ngay', design: 'instant', background: '#fffdf5', accent: '#8c8d7e', sample: 'một ngày xinh' },
  { id: 'dark', name: 'Tối giản', design: 'plain', background: '#282b27', accent: '#c4c9b9', sample: 'đen nhám' },
  { id: 'yellow', name: 'Nắng vàng', design: 'double', background: '#f4ce55', accent: '#8f7627', sample: 'sunny day' },
  { id: 'rose', name: 'Hồng đào', design: 'double', background: '#f4d4d2', accent: '#b86f7a', sample: 'little joy' },
  { id: 'matcha', name: 'Matcha', design: 'paper', background: '#dfe7c9', accent: '#71815b', sample: 'slow days' },
  { id: 'lavender', name: 'Oải hương', design: 'double', background: '#e6dff0', accent: '#86739e', sample: 'soft mood' },
  { id: 'film', name: 'Cuộn phim', design: 'film', background: '#191a17', accent: '#f8f4e8', sample: 'LOCKET · 01' },
  { id: 'postcard', name: 'Bưu thiếp', design: 'postcard', background: '#fff8e8', accent: '#c77c65', sample: 'gửi từ hôm nay' },
].map(frame => Object.freeze(frame)));
const FRAMES = PHOTO_FRAMES;
const PHOTO_EFFECTS = Object.freeze([
  { id: 'none', name: 'Không hiệu ứng' },
  { id: 'window', name: 'Ánh cửa sổ' },
  { id: 'leak', name: 'Rò sáng' },
  { id: 'vignette', name: 'Viền tối' },
  { id: 'glow', name: 'Glow mềm' },
  { id: 'dream', name: 'Mơ màng' },
]);
const STICKERS = Object.freeze([
  ['', 'Không'], ['✨', 'Lấp lánh'], ['☀️', 'Mặt trời'], ['🌷', 'Hoa tulip'], ['🤍', 'Trái tim'],
  ['☕', 'Cà phê'], ['🎀', 'Nơ'], ['🐾', 'Dấu chân'], ['🌻', 'Hướng dương'],
  ['🍓', 'Dâu tây'], ['🫶', 'Bàn tay trái tim'], ['🧸', 'Gấu bông'],
]);
const POSITIONS = Object.freeze([
  ['top-left', 'Trên trái'], ['top-right', 'Trên phải'], ['center', 'Ở giữa'],
  ['bottom-left', 'Dưới trái'], ['bottom-right', 'Dưới phải'],
]);
export const CAPTION_TEMPLATES = Object.freeze([
  { id: 'pill', name: 'Viên thuốc gradient', sample: 'Yêu bản thân mỗi ngày 🌸', textFont: 'sans', textColor: '#ffffff', textStyle: 'pill', textBackground: '#ff758c' },
  { id: 'note', name: 'Ghi chú', sample: 'điều bé xíu', textFont: 'sans', textColor: '#302a22', textStyle: 'label', textBackground: '#fff6dc' },
  { id: 'sun', name: 'Nắng', sample: 'một chút nắng', textFont: 'sans', textColor: '#302609', textStyle: 'label', textBackground: '#ffd329' },
  { id: 'glass', name: 'Kính', sample: 'giữ phút này', textFont: 'sans', textColor: '#ffffff', textStyle: 'label', textBackground: '#17201dd9' },
  { id: 'letter', name: 'Thư tay', sample: 'gửi bạn hôm nay', textFont: 'serif', textColor: '#453124', textStyle: 'paper', textBackground: '#fff8e8' },
  { id: 'film', name: 'Băng phim', sample: 'a little moment', textFont: 'mono', textColor: '#fffdf4', textStyle: 'film', textBackground: '#161615' },
  { id: 'love', name: 'Tình yêu', sample: 'nhớ bạn một chút', textFont: 'sans', textColor: '#592937', textStyle: 'label', textBackground: '#ffe2ea' },
  { id: 'matcha', name: 'Matcha', sample: 'chậm lại một chút', textFont: 'serif', textColor: '#354432', textStyle: 'paper', textBackground: '#e4ecd8' },
  { id: 'peach', name: 'Đào ngọt', sample: 'hôm nay thật xinh', textFont: 'sans', textColor: '#60392f', textStyle: 'pill', textBackground: '#ffd9c7' },
  { id: 'lavender', name: 'Mơ tím', sample: 'một ngày dịu dàng', textFont: 'serif', textColor: '#483c59', textStyle: 'label', textBackground: '#e7def2' },
  { id: 'minimal', name: 'Tối giản', sample: 'ở đây, lúc này', textFont: 'sans', textColor: '#ffffff', textStyle: 'shadow', textBackground: '#18201cb3' },
  { id: 'postcard', name: 'Bưu thiếp', sample: 'gửi từ hôm nay', textFont: 'serif', textColor: '#573b2c', textStyle: 'paper', textBackground: '#fff5df' },
  { id: 'mono', name: 'Máy chữ', sample: 'just us today', textFont: 'mono', textColor: '#f9f6ed', textStyle: 'film', textBackground: '#343a39' },
  { id: 'hand', name: 'Viết tay', sample: 'thương ngày bình thường', textFont: 'hand', textColor: '#fffdf6', textStyle: 'shadow', textBackground: '#18201cb3' },
  { id: 'berry', name: 'Dâu sữa', sample: 'ngọt như hôm nay', textFont: 'sans', textColor: '#713746', textStyle: 'label', textBackground: '#ffe4e9' },
].map(template => Object.freeze(template)));
const CAPTION_FONTS = Object.freeze({ sans: 'Arial, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif', serif: 'Georgia, serif', mono: '"Courier New", monospace', hand: '"Comic Sans MS", cursive' });
const clamp = (number, min, max) => Math.min(max, Math.max(min, Number(number) || 0));
const defaults = () => ({
  zoom: 1, panX: 0, panY: 0, rotation: 0, flip: false,
  preset: 'none', effect: 'none', boothEffects: [], boothTimestamp: '', brightness: 100, contrast: 100, saturation: 100,
  frame: 'none', customFrame: null, frameAsset: null, creativeCaptionId: '', text: '', textFont: 'sans', textColor: '#ffffff',
  textPosition: 'bottom', textSize: 46, textStyle: 'shadow', textTemplate: 'custom', textBackground: '#18201cb3', textBackgroundColors: null,
  textOffsetX: 0, textOffsetY: 0, textOutline: false,
  frameFinish: 'none', textFinish: 'none', sticker: '', stickerPosition: 'top-right', stickerSize: 105,
});
const BASIC_GROUPS = new Set(['General', 'Daily & Đời thường', 'Tâm trạng', 'Tâm trạng & Bất ổn']);
const CAPTION_STYLE_KEYS = ['creativeCaptionId', 'textFont', 'textColor', 'textPosition', 'textSize', 'textStyle', 'textTemplate', 'textBackground', 'textBackgroundStart', 'textBackgroundEnd', 'textBackgroundColors', 'textOffsetX', 'textOffsetY', 'textOutline'];
const plainCaption = () => { const settings = defaults(); return Object.fromEntries(CAPTION_STYLE_KEYS.map(key => [key, settings[key]])); };
let nextStudioId = 0;

const creativeText = (value, max, optional = false) => typeof value === 'string' && value.length <= max
  && !/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value) && (optional || value.trim()) ? value.trim() : null;
const creativeId = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value);
const creativeColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const FRAME_DECORATIONS = new Set(['none', 'sparkle', 'hearts', 'daisy', 'checker', 'film']);
function cleanCreativeFrame(item) {
  if (!item || item.enabled !== true || !creativeId(item.id) || !creativeText(item.name, 80)
    || !['grid', 'strip'].includes(item.layout) || !creativeColor(item.background)
    || !creativeColor(item.border) || !creativeColor(item.textColor) || creativeText(item.label ?? '', 80, true) === null
    || !FRAME_DECORATIONS.has(item.decoration ?? 'none')) return null;
  return { id: item.id, name: item.name.trim(), background: item.background.toLowerCase(), border: item.border.toLowerCase(),
    textColor: item.textColor.toLowerCase(), label: (item.label || '').trim(), layout: item.layout, decoration: item.decoration ?? 'none', enabled: true };
}

/** Keep only enabled public content and copy known, bounded fields into editor state. */
export function normalizeCreativeContent(value = {}) {
  const captions = [], frames = [], captionIds = new Set(), frameIds = new Set();
  const captionPalettes = {
    pill: ['#ff758c', '#ff7eb3', '#ffffff'],
    note: ['#fff6dc', '#fff1c2', '#302a22'], sun: ['#ffd329', '#ffe98a', '#302609'],
    glass: ['#25342f', '#17201d', '#ffffff'], letter: ['#fff8e8', '#f3e6cb', '#453124'],
    film: ['#242522', '#161615', '#fffdf4'], love: ['#ffe2ea', '#ffc8d8', '#592937'],
  };
  for (const item of (Array.isArray(value?.captions) ? value.captions : []).slice(0, 100)) {
    const template = CAPTION_TEMPLATES.find(template => template.id === item?.style);
    if (!item || item.enabled !== true || !creativeId(item.id) || captionIds.has(item.id)
      || !creativeText(item.name, 80) || !creativeText(item.text, 140) || !creativeText(item.category, 40)
      || !template) continue;
    const palette = captionPalettes[item.style] || [template.textBackground.slice(0, 7), template.textBackground.slice(0, 7), template.textColor];
    const emoji = creativeText(item.emoji ?? '', 12, true);
    const backgroundStart = item.backgroundStart ?? palette[0], backgroundEnd = item.backgroundEnd ?? palette[1];
    const textColor = item.textColor ?? palette[2];
    if (emoji === null || !creativeColor(backgroundStart) || !creativeColor(backgroundEnd) || !creativeColor(textColor)) continue;
    captionIds.add(item.id);
    captions.push({ id: item.id, name: item.name.trim(), text: item.text.trim(), style: item.style,
      emoji, backgroundStart: backgroundStart.toLowerCase(), backgroundEnd: backgroundEnd.toLowerCase(), textColor: textColor.toLowerCase(),
      category: item.category.trim(), featured: item.featured === true, enabled: true });
  }
  for (const item of (Array.isArray(value?.frames) ? value.frames : []).slice(0, 100)) {
    const frame = cleanCreativeFrame(item);
    if (!frame || frameIds.has(frame.id)) continue;
    frameIds.add(frame.id); frames.push(frame);
  }
  return { captions, frames };
}

/** Locket places native pills itself; custom typography or placement stays on the image. */
export function getNativeCaptionStyle(settings, preset) {
  let text = settings.text.trim();
  if (!preset || !text || settings.textStyle !== 'pill' || settings.textFont !== 'sans'
    || settings.textPosition !== 'bottom' || settings.textSize !== 46 || settings.textOutline
    || settings.textOffsetX || settings.textOffsetY) return null;
  const emoji = preset.emoji && text.startsWith(`${preset.emoji} `) ? preset.emoji : '';
  if (emoji) text = text.slice(emoji.length).trim();
  if (creativeText(text, 200) === null || creativeText(emoji, 12, true) === null
    || [emoji, text].filter(Boolean).join(' ') !== settings.text.trim()) return null;
  const colors = settings.textBackgroundColors || [settings.textBackgroundStart, settings.textBackgroundEnd];
  if (!text || !creativeColor(settings.textColor) || colors.length < 2 || colors.length > 5 || !colors.every(creativeColor)) return null;
  return { text, emoji, colors: [...colors], textColor: settings.textColor };
}

const SAFE_FRAME_HOSTS = new Set(['img.nodns.vn', 'photo.freehihi.com']);
function publicFrameUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return '';
  if (/^\/assets\/optimized\/[a-z0-9_.-]+\.(?:png|jpe?g|webp)$/i.test(value)) return value;
  if (/^\/(?:api\/frame-library\/image|assets\/frames)\/[a-f0-9]{16,80}\.(?:png|jpe?g|webp)$/i.test(value) || /^\/assets\/thumbnails\/[a-z0-9_.-]{1,160}\.webp$/i.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !SAFE_FRAME_HOSTS.has(url.hostname)) return '';
    const validPath = url.hostname === 'img.nodns.vn'
      ? /^\/i\/[a-f0-9]{16,80}\.(?:png|jpe?g|webp)$/i.test(url.pathname)
      : /^\/(?:thumbnails\/upload\/480\/|upload\/|uploads?\/frames?\/)[a-z0-9_.-]{1,160}\.(?:png|jpe?g|webp)$/i.test(url.pathname);
    return validPath ? url.href : '';
  } catch { return ''; }
}

/** Normalize a public frame gallery before rendering or loading any remote image. */
export function normalizeFrameLibrary(value = []) {
  const items = Array.isArray(value) ? value : Array.isArray(value?.frames) ? value.frames : [];
  const seen = new Set(), frames = [];
  for (const item of items.slice(0, 300)) {
    if (item?.usableOverlay === false) continue;
    const imageUrl = publicFrameUrl(item?.imageUrl || item?.url || item?.thumbnail_url || item?.thumbnailUrl);
    const thumbnailUrl = publicFrameUrl(item?.thumbnailUrl || item?.thumbnail_url || imageUrl) || imageUrl;
    if (!imageUrl) continue;
    let url;
    try { url = new URL(imageUrl, 'https://luma.local'); } catch { continue; }
    const derivedId = url.pathname.split('/').at(-1)?.replace(/\.[^.]+$/, '') || '';
    const id = creativeId(String(item?.id || derivedId)) ? String(item?.id || derivedId) : derivedId;
    const name = creativeText(String(item?.displayName || item?.name || ''), 80) || 'Khung ảnh';
    if (!creativeId(id) || seen.has(id)) continue;
    const detail = creativeText(String(item?.detail || item?.category || item?.label || ''), 48, true) || 'PNG';
    seen.add(id);
    frames.push({ id, name, imageUrl, thumbnailUrl, detail, animated: item?.animated === true, locked: item?.locked === true });
  }
  return frames;
}

/** Draw an alpha frame without distorting its original aspect ratio. */
export function drawFrameAsset(context, image, size = 1024) {
  const width = Number(image?.naturalWidth || image?.width), height = Number(image?.naturalHeight || image?.height);
  if (!context || !(width > 0 && height > 0 && size > 0)) return null;
  const scale = Math.min(size / width, size / height);
  const drawWidth = width * scale, drawHeight = height * scale;
  const geometry = { x: (size - drawWidth) / 2, y: (size - drawHeight) / 2, width: drawWidth, height: drawHeight };
  context.drawImage(image, geometry.x, geometry.y, geometry.width, geometry.height);
  return geometry;
}

function drawFrameDecoration(context, frame, size, edge, footer) {
  if (frame.decoration === 'none') return;
  context.save();
  // Keep every motif outside the photo, including curves that extend past their center.
  context.beginPath();
  context.rect(0, 0, size, edge);
  context.rect(0, size - footer, size, footer);
  context.rect(0, edge, edge, size - edge - footer);
  context.rect(size - edge, edge, edge, size - edge - footer);
  context.clip();
  context.fillStyle = frame.border;
  const radius = edge * .29, spacing = size * .09;
  const motif = (x, y) => {
    if (frame.decoration === 'checker' || frame.decoration === 'film') {
      const width = radius * (frame.decoration === 'film' ? 1.3 : 2);
      context.fillRect(x - width / 2, y - radius, width, radius * 2);
    } else if (frame.decoration === 'sparkle') {
      context.beginPath();
      context.moveTo(x, y - radius);
      context.lineTo(x + radius * .28, y - radius * .28); context.lineTo(x + radius, y);
      context.lineTo(x + radius * .28, y + radius * .28); context.lineTo(x, y + radius);
      context.lineTo(x - radius * .28, y + radius * .28); context.lineTo(x - radius, y);
      context.lineTo(x - radius * .28, y - radius * .28); context.closePath(); context.fill();
    } else if (frame.decoration === 'hearts') {
      context.beginPath(); context.moveTo(x, y + radius);
      context.bezierCurveTo(x - radius * 1.6, y, x - radius, y - radius * 1.5, x, y - radius * .45);
      context.bezierCurveTo(x + radius, y - radius * 1.5, x + radius * 1.6, y, x, y + radius);
      context.closePath(); context.fill();
    } else if (frame.decoration === 'daisy') {
      for (let petal = 0; petal < 6; petal++) {
        const angle = petal * Math.PI / 3;
        context.beginPath(); context.arc(x + Math.cos(angle) * radius * .58, y + Math.sin(angle) * radius * .58, radius * .43, 0, Math.PI * 2); context.fill();
      }
      context.fillStyle = frame.textColor;
      context.beginPath(); context.arc(x, y, radius * .3, 0, Math.PI * 2); context.fill();
      context.fillStyle = frame.border;
    }
  };
  for (let index = 0; index < 11; index++) {
    const position = size * .05 + index * spacing;
    if (position < size - size * .04) motif(position, edge / 2);
    if (position > edge && position < size - footer) {
      motif(edge / 2, position); motif(size - edge / 2, position);
    }
    // Leave the center of the footer clear for the frame label.
    if (!frame.label || position < size * .15 || position > size * .85) motif(position, size - footer / 2);
  }
  context.restore();
}

/** Overlay a public frame on the photo; never fill the image's central area. */
export function drawCustomFrame(context, input, size = 1024) {
  const frame = cleanCreativeFrame(input);
  if (!frame || !(size > 0)) return null;
  const edge = size * .032, footer = frame.label ? size * .11 : edge, accent = Math.max(1, size * .003);
  context.save();
  context.fillStyle = frame.background;
  context.fillRect(0, 0, size, edge);
  context.fillRect(0, size - footer, size, footer);
  context.fillRect(0, edge, edge, size - edge - footer);
  context.fillRect(size - edge, edge, edge, size - edge - footer);
  context.fillStyle = frame.border;
  context.fillRect(edge - accent, edge - accent, size - 2 * edge + 2 * accent, accent);
  context.fillRect(edge - accent, size - footer, size - 2 * edge + 2 * accent, accent);
  context.fillRect(edge - accent, edge, accent, size - edge - footer);
  context.fillRect(size - edge, edge, accent, size - edge - footer);
  drawFrameDecoration(context, frame, size, edge, footer);
  if (frame.label) {
    const maxWidth = size * .84;
    let fontSize = size * .026;
    context.font = `500 ${fontSize}px Arial, sans-serif`;
    while (fontSize > size * .014 && context.measureText(frame.label).width > maxWidth) {
      fontSize -= size * .001; context.font = `500 ${fontSize}px Arial, sans-serif`;
    }
    let label = frame.label;
    while (label && context.measureText(label).width > maxWidth) label = Array.from(label).slice(0, -1).join('');
    if (label !== frame.label) {
      while (label && context.measureText(`${label}…`).width > maxWidth) label = Array.from(label).slice(0, -1).join('');
      label += '…';
    }
    context.fillStyle = frame.textColor; context.textAlign = 'center'; context.textBaseline = 'middle';
    context.fillText(label, size / 2, size - footer / 2);
  }
  context.restore();
  return { edge, footer, image: { x: edge, y: edge, width: size - 2 * edge, height: size - edge - footer } };
}

/** Draw a built-in frame variant onto the same pixels used by preview and export. */
export function drawPhotoFrame(context, frameId, size = 1024) {
  const frame = FRAMES.find(item => item.id === frameId);
  if (!frame || frame.design === 'none' || !(size > 0)) return null;
  const edge = size * (frame.design === 'film' ? .075 : .032);
  const footer = frame.design === 'instant' || frame.design === 'postcard' || frame.design === 'film' ? size * .115 : edge;
  context.save();
  context.fillStyle = frame.background;
  context.fillRect(0, 0, size, edge);
  context.fillRect(0, size - footer, size, footer);
  context.fillRect(0, edge, edge, size - edge - footer);
  context.fillRect(size - edge, edge, edge, size - edge - footer);

  if (frame.design === 'double' || frame.design === 'postcard') {
    const inset = edge * .42, stroke = Math.max(1, size * .003);
    context.fillStyle = frame.accent;
    context.fillRect(edge + inset, edge + inset, size - 2 * (edge + inset), stroke);
    context.fillRect(edge + inset, size - footer - inset - stroke, size - 2 * (edge + inset), stroke);
    context.fillRect(edge + inset, edge + inset, stroke, size - edge - footer - inset * 2);
    context.fillRect(size - edge - inset - stroke, edge + inset, stroke, size - edge - footer - inset * 2);
  } else if (frame.design === 'paper') {
    const corner = size * .025;
    context.fillStyle = frame.accent;
    context.fillRect(edge + size * .012, edge + size * .012, corner, Math.max(1, size * .004));
    context.fillRect(edge + size * .012, edge + size * .012, Math.max(1, size * .004), corner);
    context.fillRect(size - edge - size * .012 - corner, size - footer - size * .012 - Math.max(1, size * .004), corner, Math.max(1, size * .004));
    context.fillRect(size - edge - size * .012 - Math.max(1, size * .004), size - footer - size * .012 - corner, Math.max(1, size * .004), corner);
  }

  if (frame.design === 'film') {
    const holeW = size * .027, holeH = size * .032, stride = size * .086;
    context.fillStyle = frame.accent;
    for (let y = size * .022; y < size - size * .04; y += stride) {
      context.fillRect(size * .024, y, holeW, holeH);
      context.fillRect(size - size * .024 - holeW, y, holeW, holeH);
    }
  }

  if (frame.design === 'instant' || frame.design === 'postcard' || frame.design === 'film') {
    context.fillStyle = frame.accent;
    context.textAlign = 'center'; context.textBaseline = 'middle';
    context.font = `${frame.design === 'film' ? '600' : '500'} ${Math.round(size * .024)}px ${frame.design === 'postcard' ? 'Georgia, serif' : 'Arial, sans-serif'}`;
    context.fillText(frame.sample, size / 2, size - footer / 2);
  }
  context.restore();
  return { edge, footer, design: frame.design };
}

/** Screen-space square crop. Pan endpoints preserve full coverage of the crop. */
export function getCropTransform({ sourceWidth, sourceHeight, size = 1024, rotation = 0, zoom = 1, panX = 0, panY = 0, flip = false }) {
  if (!(sourceWidth > 0 && sourceHeight > 0 && size > 0)) throw new Error('Kích thước ảnh chưa hợp lệ.');
  const angle = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  const rotated = angle === 90 || angle === 270;
  const width = rotated ? sourceHeight : sourceWidth;
  const height = rotated ? sourceWidth : sourceHeight;
  const scale = Math.max(size / width, size / height) * clamp(zoom, 1, 3);
  const slackX = Math.max(0, width * scale - size);
  const slackY = Math.max(0, height * scale - size);
  return {
    angle, radians: angle * Math.PI / 180, scale,
    centerX: size / 2 + clamp(panX, -1, 1) * slackX / 2,
    centerY: size / 2 + clamp(panY, -1, 1) * slackY / 2,
    slackX, slackY, flip: !!flip,
  };
}

export function buildFilter(settings = {}) {
  const preset = ALL_PRESETS.find(item => item.id === settings.preset)?.filter || 'none';
  return [preset === 'none' ? '' : preset,
    `brightness(${clamp(settings.brightness ?? 100, 60, 150) / 100})`,
    `contrast(${clamp(settings.contrast ?? 100, 60, 160) / 100})`,
    `saturate(${clamp(settings.saturation ?? 100, 0, 200) / 100})`,
  ].filter(Boolean).join(' ');
}

/** Safari without Canvas 2D filters still needs the same colors in preview and saved pixels. */
export function applyPhotoColorFilter(image, settings = {}) {
  let matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  for (const [, name, value] of buildFilter(settings).matchAll(/([a-z-]+)\(([-\d.]+)(?:deg)?\)/g)) {
    const amount = Number(value), inverse = 1 - amount;
    let next;
    if (name === 'brightness') next = [amount, 0, 0, 0, 0, amount, 0, 0, 0, 0, amount, 0];
    else if (name === 'contrast') next = [amount, 0, 0, inverse / 2, 0, amount, 0, inverse / 2, 0, 0, amount, inverse / 2];
    else if (name === 'saturate' || name === 'grayscale') {
      const saturation = name === 'grayscale' ? inverse : amount, rest = 1 - saturation;
      next = [.2126 * rest + saturation, .7152 * rest, .0722 * rest, 0,
        .2126 * rest, .7152 * rest + saturation, .0722 * rest, 0,
        .2126 * rest, .7152 * rest, .0722 * rest + saturation, 0];
    } else if (name === 'sepia') next = [inverse + .393 * amount, .769 * amount, .189 * amount, 0,
      .349 * amount, inverse + .686 * amount, .168 * amount, 0,
      .272 * amount, .534 * amount, inverse + .131 * amount, 0];
    else if (name === 'hue-rotate') {
      const angle = amount * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
      next = [.213 + c * .787 - s * .213, .715 - c * .715 - s * .715, .072 - c * .072 + s * .928, 0,
        .213 - c * .213 + s * .143, .715 + c * .285 + s * .140, .072 - c * .072 - s * .283, 0,
        .213 - c * .213 - s * .787, .715 - c * .715 + s * .715, .072 + c * .928 + s * .072, 0];
    } else continue;
    const combined = new Array(12);
    for (let row = 0; row < 3; row++) for (let column = 0; column < 4; column++) {
      combined[row * 4 + column] = next[row * 4] * matrix[column] + next[row * 4 + 1] * matrix[4 + column]
        + next[row * 4 + 2] * matrix[8 + column] + (column === 3 ? next[row * 4 + 3] : 0);
    }
    matrix = combined;
  }
  const { data } = image;
  for (let index = 0; index < data.length; index += 4) {
    const red = data[index], green = data[index + 1], blue = data[index + 2];
    data[index] = red * matrix[0] + green * matrix[1] + blue * matrix[2] + 255 * matrix[3];
    data[index + 1] = red * matrix[4] + green * matrix[5] + blue * matrix[6] + 255 * matrix[7];
    data[index + 2] = red * matrix[8] + green * matrix[9] + blue * matrix[10] + 255 * matrix[11];
  }
  return image;
}

/** Draw restrained light treatments onto both preview and exported photo pixels. */
export function drawPhotoEffect(context, effect, size = 1024) {
  if (!(size > 0) || !PHOTO_EFFECTS.some(item => item.id === effect) || effect === 'none') return false;
  context.save();
  if (effect === 'window') {
    const gradient = context.createLinearGradient(size * .04, size * .04, size * .8, size * .95);
    gradient.addColorStop(0, '#fff4c655'); gradient.addColorStop(.24, '#fff4c626');
    gradient.addColorStop(.55, '#fff4c600'); gradient.addColorStop(1, '#fff4c600');
    context.fillStyle = gradient; context.fillRect(0, 0, size, size);
    context.fillStyle = '#fff9e326';
    context.beginPath(); context.moveTo(size * .12, 0); context.lineTo(size * .21, 0);
    context.lineTo(size * .78, size); context.lineTo(size * .62, size); context.closePath(); context.fill();
  } else if (effect === 'leak') {
    const glow = context.createRadialGradient(size * .94, size * .05, size * .04, size * .82, size * .18, size * .74);
    glow.addColorStop(0, '#ffd26d88'); glow.addColorStop(.28, '#ff7e5760'); glow.addColorStop(.62, '#f26ba322'); glow.addColorStop(1, '#f26ba300');
    context.globalCompositeOperation = 'screen'; context.fillStyle = glow; context.fillRect(0, 0, size, size);
  } else if (effect === 'vignette') {
    const shade = context.createRadialGradient(size / 2, size / 2, size * .25, size / 2, size / 2, size * .77);
    shade.addColorStop(0, '#15100b00'); shade.addColorStop(.58, '#15100b0a'); shade.addColorStop(1, '#15100b99');
    context.fillStyle = shade; context.fillRect(0, 0, size, size);
  } else if (effect === 'glow') {
    const glow = context.createRadialGradient(size * .48, size * .4, size * .08, size * .48, size * .4, size * .82);
    glow.addColorStop(0, '#fffbe736'); glow.addColorStop(.48, '#fffbe71b'); glow.addColorStop(1, '#fffbe700');
    context.globalCompositeOperation = 'screen'; context.fillStyle = glow; context.fillRect(0, 0, size, size);
  } else if (effect === 'dream') {
    const wash = context.createLinearGradient(0, 0, size, size);
    wash.addColorStop(0, '#ffd6cf36'); wash.addColorStop(.46, '#efc9e324'); wash.addColorStop(1, '#b9d5e833');
    context.fillStyle = wash; context.fillRect(0, 0, size, size);
  }
  context.restore();
  return true;
}

export function formatBoothTimestamp(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Stable noise and channel separation; source pixels and alpha stay untouched. */
export function applyBoothPixelEffects(image, effects = []) {
  const { width, height, data } = image;
  const chromatic = effects.includes('chromatic'), grain = effects.includes('grain');
  if (!chromatic && !grain) return image;
  const original = chromatic ? new Uint8ClampedArray(data) : data;
  const offset = Math.max(1, Math.round(width * .002));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const index = (y * width + x) * 4;
    if (chromatic) {
      data[index] = original[(y * width + Math.min(width - 1, x + offset)) * 4];
      data[index + 2] = original[(y * width + Math.max(0, x - offset)) * 4 + 2];
    }
    if (grain) {
      let hash = Math.imul((y * width + x) ^ 0x2c9277b5, 0x45d9f3b);
      hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
      const noise = ((hash ^ (hash >>> 16)) >>> 0) % 21 - 10;
      data[index] += noise; data[index + 1] += noise; data[index + 2] += noise;
    }
  }
  return image;
}

/** Apply independently selected PTB effects to the cached preview/export base. */
export function drawBoothEffects(context, settings, size = 1024) {
  const effects = settings.boothEffects || [];
  if (!effects.length || !(size > 0)) return;
  if (effects.includes('chromatic') || effects.includes('grain')) {
    const pixels = context.getImageData(0, 0, size, size);
    context.putImageData(applyBoothPixelEffects(pixels, effects), 0, 0);
  }
  for (const effect of ['leak', 'vignette']) if (effects.includes(effect)) drawPhotoEffect(context, effect, size);
  if (effects.includes('timestamp') && settings.boothTimestamp) {
    context.save();
    context.font = `600 ${Math.max(12, size * .022)}px "Courier New", monospace`;
    context.textAlign = 'right'; context.textBaseline = 'bottom';
    context.fillStyle = '#ffd38b'; context.shadowColor = '#25170b'; context.shadowBlur = size * .004;
    context.fillText(settings.boothTimestamp, size * .965, size * .965);
    context.restore();
  }
}

function node(tag, className, text) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}
function makeButton(text, className = '') {
  const button = node('button', className, text);
  button.type = 'button';
  return button;
}
function roundRect(context, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}
function wrapText(measure, value, maxWidth) {
  const lines = [];
  for (const paragraph of value.replace(/\r/g, '').split('\n')) {
    if (!paragraph.trim()) { lines.push(''); continue; }
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) { line = candidate; continue; }
      if (line) lines.push(line);
      line = '';
      for (const character of word) {
        if (line && measure(line + character) > maxWidth) { lines.push(line); line = ''; }
        line += character;
      }
    }
    if (line) lines.push(line);
  }
  if (lines.length > 4) {
    lines.length = 4;
    while (lines[3] && measure(`${lines[3]}…`) > maxWidth) lines[3] = Array.from(lines[3]).slice(0, -1).join('');
    lines[3] += '…';
  }
  return lines;
}

/** Shared by preview and export; all caption geometry is bounded to the photo. */
export function getCaptionLayout(settings = {}, size = 1024, measureText = value => value.length * 24) {
  if (!(size > 0)) throw new Error('Kích thước ảnh chưa hợp lệ.');
  const value = String(settings.text || '');
  if (!value.trim()) return null;
  const fontSize = clamp(settings.textSize ?? 46, 28, 80) * size / 1024;
  const fontFamily = CAPTION_FONTS[settings.textFont] || CAPTION_FONTS.sans;
  const font = `${settings.textFont === 'serif' ? '400' : '600'} ${fontSize}px ${fontFamily}`;
  const measure = value => Number(measureText(value, font)) || 0;
  const maxWidth = size * .79;
  const lines = wrapText(measure, value, maxWidth);
  const style = settings.textStyle || 'shadow';
  const decorated = ['label', 'paper', 'film', 'pill'].includes(style);
  const lineHeight = fontSize * 1.3;
  const paddingX = decorated ? fontSize * (style === 'pill' ? .45 : .65) : 0;
  const paddingY = decorated && style !== 'pill' ? fontSize * (style === 'film' ? .58 : .38) : 0;
  const width = Math.min(size * .92, Math.max(...lines.map(measure), fontSize) + paddingX * 2);
  const height = lines.length * lineHeight + paddingY * 2;
  const margin = size * (['instant', 'film', 'postcard'].includes(settings.frame) || (settings.frame === 'custom' && settings.customFrame?.label) ? .17 : .11);
  const proposedY = settings.textPosition === 'top' ? margin
    : settings.textPosition === 'center' ? (size - height) / 2 : size - margin - height;
  const y = clamp(proposedY + clamp(settings.textOffsetY ?? 0, -1, 1) * size, size * .04, size * .96 - height);
  const x = clamp((size - width) / 2 + clamp(settings.textOffsetX ?? 0, -1, 1) * size, size * .04, size * .96 - width);
  return { font, fontSize, style, lines, lineHeight, paddingY, x, y, width, height, centerX: x + width / 2,
    centers: lines.map((_, index) => y + paddingY + lineHeight * (index + .5)),
    textColor: settings.textColor || '#ffffff', background: settings.textBackground || '#18201cb3' };
}

/** Draws the selected caption skin onto the pixels used by getBlob(). */
export function drawCaption(context, settings, size = 1024) {
  context.save();
  const layout = getCaptionLayout(settings, size, (value, font) => { context.font = font; return context.measureText(value).width; });
  if (!layout) { context.restore(); return null; }
  const fillBackground = (x, y, width, height) => {
    const start = settings.textBackgroundStart, end = settings.textBackgroundEnd;
    const colors = Array.isArray(settings.textBackgroundColors) && settings.textBackgroundColors.length >= 2 && settings.textBackgroundColors.length <= 5 && settings.textBackgroundColors.every(creativeColor)
      ? settings.textBackgroundColors : creativeColor(start) && creativeColor(end) ? [start, end] : null;
    if (colors && typeof context.createLinearGradient === 'function') {
      const gradient = context.createLinearGradient(x, y, x, y + height);
      colors.forEach((color, index) => gradient.addColorStop(index / (colors.length - 1), color)); context.fillStyle = gradient;
    } else context.fillStyle = layout.background;
  };
  context.font = layout.font; context.textAlign = 'center'; context.textBaseline = 'middle';
  if (['label', 'paper', 'film'].includes(layout.style)) {
    fillBackground(layout.x, layout.y, layout.width, layout.height);
    roundRect(context, layout.x, layout.y, layout.width, layout.height, layout.fontSize * (layout.style === 'label' ? .7 : .18));
    context.fill();
    if (layout.style === 'film') {
      context.fillStyle = layout.textColor;
      const dotWidth = layout.fontSize * .16, dotHeight = layout.fontSize * .09;
      const gap = layout.fontSize * .55;
      for (let x = layout.x + gap; x < layout.x + layout.width - gap; x += gap) {
        context.fillRect(x, layout.y + layout.fontSize * .2, dotWidth, dotHeight);
        context.fillRect(x, layout.y + layout.height - layout.fontSize * .29, dotWidth, dotHeight);
      }
    }
  }
  layout.lines.forEach((line, index) => {
    const y = layout.centers[index];
    if (layout.style === 'pill') {
      const width = context.measureText(line).width + layout.fontSize * .9;
      const x = layout.centerX - width / 2, top = y - layout.lineHeight / 2;
      fillBackground(x, top, width, layout.lineHeight);
      roundRect(context, x, top, width, layout.lineHeight, layout.lineHeight / 2);
      context.fill();
      if (settings.textBackgroundColors && new Set(settings.textBackgroundColors).size > 1) {
        context.fillStyle = '#ffffff80';
        for (const [px, py] of [[.12, .22], [.79, .31], [.55, .78]]) {
          const dot = Math.max(1, layout.fontSize * .035);
          context.fillRect(x + width * px, top + layout.lineHeight * py, dot, dot);
        }
      }
    }
    if (layout.style === 'shadow') {
      context.shadowColor = '#142018aa'; context.shadowBlur = layout.fontSize * .19; context.shadowOffsetY = layout.fontSize * .06;
    }
    context.fillStyle = layout.textColor;
    if (settings.textFinish && settings.textFinish !== 'none') {
      const neon = settings.textFinish === 'neon';
      const phase = settings.finishPhase || 0;
      const gradient = context.createLinearGradient(layout.x, 0, layout.x + layout.width, 0);
      const colors = neon ? ['#97fbff', '#ffffff', '#f472dc'] : ['#ffb82e', '#fffaca', '#ffb82e'];
      gradient.addColorStop(0, colors[0]); gradient.addColorStop(.5 + .42 * Math.sin(phase), colors[1]); gradient.addColorStop(1, colors[2]);
      context.fillStyle = gradient;
      context.shadowColor = neon ? '#8e44f7' : '#6d3b04';
      context.shadowBlur = layout.fontSize * (neon ? .4 : .16);
      context.strokeStyle = '#1a1219'; context.lineWidth = layout.fontSize * .08;
      context.strokeText(line, layout.centerX, y);
    }
    if (settings.textOutline) {
      context.strokeStyle = '#171917'; context.lineWidth = layout.fontSize * .11; context.lineJoin = 'round';
      context.strokeText(line, layout.centerX, y);
    }
    context.fillText(line, layout.centerX, y);
  });
  context.restore();
  return layout;
}

/**
 * Local photo editor. Source pixels remain untouched; the supplied canvas is the
 * only preview/output. onChange is called for user edits, never from render().
 */
export function createStudio({ canvas, mount, deferControls = false, onChange = () => {}, onPreview = () => {}, onTabChange = () => {}, notify = () => {}, getStreak = () => null, size = 1024 } = {}) {
  if (!canvas?.getContext) throw new Error('Cần canvas để mở phòng ảnh.');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Trình duyệt chưa mở được trình chỉnh ảnh.');
  const outputSize = Math.round(clamp(size, 512, 2048));
  const id = `luma-studio-${++nextStudioId}`;
  let settings = defaults();
  let features = { basicCaptions: false, fancyCaptions: false, photoboothFrames: false, diamond: false };
  let frameAccessNote, frameLibrary, finishes, captionFinishControls, refreshGroups;
  let finishTimer, finishPhase = 0;
  const permittedCaption = caption => features.fancyCaptions || (features.basicCaptions && BASIC_GROUPS.has(caption?.group));
  let captionLibrary, captionAdvanced, captionAccessNote;
  let source = null;
  let disposed = false;
  let drag = null;
  let captionDragEnabled = false;
  let captionEditing = false;
  let captionTools = null;
  let pendingFrame = null;
  let baseCanvas = null;
  let baseSupportsFilter = true;
  let baseKey = '';
  const listeners = [];
  const refs = new Map();
  let root = null;
  let selectedTab = 'decorate';
  let creativeContent = { captions: [], frames: [] };
  let creativeMount = null;
  let creativeFrameMount = null;
  let publicFrames = [];
  let publicFrameState = 'loading';
  let publicFrameMount = null;
  let publicFrameSearch = null;
  let frameCategory = 'Tất cả', frameCategoryButtons = [], frameResultStatus;
  const foldSearch = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi');
  function frameGroup(name) {
    const text = foldSearch(name);
    if (/shin|kitty|sanrio|doraemon|pokemon|kuromi|mymelody|cartoon|anime|spongebob|bikini|stitch|zootopia/.test(text)) return 'Nhân vật';
    if (/heart|tim|love|pink|hong|bow|ribbon|no |valentine/.test(text)) return 'Tình yêu';
    if (/cat|dog|bear|rabbit|bunny|tho|gau|meo|corgi|panda|pig|animal/.test(text)) return 'Dễ thương';
    return 'Khác';
  }
  let frameObserver, frameGrid, captionObserver;
  let publicFrameCards = [];
  let selectedFrameImage = null;
  let selectedFrameLoad = 0;
  let pendingFrameSelection = null;
  const publicFrameImages = new Map();
  const previousCanvasTabIndex = canvas.getAttribute('tabindex');
  const previousCanvasLabel = canvas.getAttribute('aria-label');
  const previousCanvasTitle = canvas.getAttribute('title');
  const hadCropClass = canvas.classList.contains('luma-studio-preview');
  canvas.classList.add('luma-studio-preview');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Ảnh đang chỉnh. Dùng phím mũi tên để di chuyển, phím cộng trừ để thu phóng.');
  canvas.title = 'Kéo để căn ảnh; dùng phím mũi tên hoặc thanh điều chỉnh để thay đổi vùng cắt.';

  function listen(target, event, callback, options) {
    target.addEventListener(event, callback, options);
    listeners.push(() => target.removeEventListener(event, callback, options));
  }
  function getSettings() { return { ...settings, customFrame: settings.customFrame ? { ...settings.customFrame } : null, frameAsset: settings.frameAsset ? { ...settings.frameAsset } : null,
    boothEffects: [...settings.boothEffects], textBackgroundColors: settings.textBackgroundColors ? [...settings.textBackgroundColors] : null }; }
  function getNativeCaption() {
    if (!features.fancyCaptions || settings.textFinish !== 'none') return null;
    const preset = creativeContent.captions.find(item => item.id === settings.creativeCaptionId)
      || CAPTION_LIBRARY.find(item => item.id === settings.textTemplate);
    return getNativeCaptionStyle(settings, preset);
  }
  function getTransform() {
    return getCropTransform({ sourceWidth: source.width, sourceHeight: source.height, size: outputSize, ...settings });
  }
  function update(next, { emit = true, preset } = {}) {
    if (disposed) return;
    if (!features.diamond && [next.frameFinish, next.textFinish].some(value => value && value !== 'none')) {
      notify('Hiệu ứng này dành cho Diamond.'); return;
    }
    const baseline = !features.fancyCaptions && !(preset && permittedCaption(preset)) ? plainCaption() : null;
    if (baseline && CAPTION_STYLE_KEYS.some(key => Object.hasOwn(next, key) && !Object.is(next[key], baseline[key]))) {
      notify('Caption đẹp dành cho Gold hoặc Diamond. Bạn vẫn có thể viết caption thường.'); return;
    }
    if (!features.photoboothFrames && ['custom','asset'].includes(next.frame)) { notify('Khung PTB dành cho Gold hoặc Diamond.'); return; }
    if (Object.hasOwn(next, 'frame') && next.frame !== 'asset') { selectedFrameLoad++; pendingFrameSelection = null; publicFrameMount?.setAttribute('aria-busy', 'false'); }
    if (!Object.hasOwn(next, 'creativeCaptionId') && ['text', 'textTemplate', 'textFont', 'textColor', 'textStyle', 'textBackground', 'textBackgroundStart', 'textBackgroundEnd'].some(key => Object.hasOwn(next, key))) {
      next = { ...next, creativeCaptionId: '' };
    }
    if (!Object.hasOwn(next, 'textBackgroundColors') && ['textBackground', 'textBackgroundStart', 'textBackgroundEnd'].some(key => Object.hasOwn(next, key))) next = { ...next, textBackgroundColors: null };
    if (Object.entries(next).every(([key, value]) => Object.is(settings[key], value))) return;
    settings = { ...settings, ...next };
    scheduleRender();
    if ('frameFinish' in next || 'textFinish' in next || 'text' in next) animateFinish();
    if (emit) onChange(getSettings(), next);
  }

  function cancelPendingRender() {
    if (pendingFrame === null) return;
    globalThis.cancelAnimationFrame?.(pendingFrame);
    pendingFrame = null;
  }
  function scheduleRender() {
    if (pendingFrame !== null || disposed) return;
    if (!source || typeof globalThis.requestAnimationFrame !== 'function') {
      syncControls(); render(); return;
    }
    pendingFrame = globalThis.requestAnimationFrame(() => {
      pendingFrame = null;
      if (disposed) return;
      syncControls(); render();
    });
  }

  function drawFrame() {
    if (settings.frame === 'none') return;
    if (settings.frame === 'asset') { if (selectedFrameImage) drawFrameAsset(context, selectedFrameImage, outputSize); return; }
    if (settings.frame === 'custom') { drawCustomFrame(context, settings.customFrame, outputSize); return; }
    drawPhotoFrame(context, settings.frame, outputSize);
  }
  // Reuse the filtered image. Only the short preview animates; JPEG/PNG include the same static design.
  function animateFinish() {
    clearTimeout(finishTimer);
    finishPhase = 0;
    if (!source || disposed || !features.diamond || (settings.frameFinish === 'none' && settings.textFinish === 'none')
      || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      || document.documentElement?.dataset.lumaMotion === 'reduce') return;
    let step = 0;
    const tick = () => {
      if (!source || disposed || document.hidden || canvas.hidden || document.body?.dataset.page !== 'camera') return;
      finishPhase = (++step % 24) * Math.PI / 12;
      render(); onPreview();
      if (step < 24) finishTimer = setTimeout(tick, 84);
    };
    finishTimer = setTimeout(tick, 84);
  }
  function drawFinish() {
    if (settings.frameFinish === 'none') return;
    const holo = settings.frameFinish === 'holo';
    const colors = holo ? ['#7bf4fb','#b597ff','#ff9fd7','#ffed8a','#7bf4fb'] : ['#ffedaf','#de8b14','#fff9ec','#e7ae38','#ffedaf'];
    const edge = outputSize * .015;
    context.save();
    const stroke = context.createLinearGradient(0, 0, outputSize, outputSize);
    colors.forEach((color, i) => stroke.addColorStop(i / (colors.length - 1), color));
    context.strokeStyle = stroke; context.lineWidth = edge;
    context.strokeRect(edge / 2, edge / 2, outputSize - edge, outputSize - edge);
    context.fillStyle = '#fffbd8'; context.shadowColor = colors[1]; context.shadowBlur = edge * .7;
    for (let i = 0; i < 24; i++) {
      const side = i % 4, offset = .03 + .93 * ((i * .618) % 1);
      const near = .013 + .016 * (i % 3);
      const x = outputSize * [offset, 1 - near, 1 - offset, near][side];
      const y = outputSize * [near, offset, 1 - near, 1 - offset][side];
      const radius = edge * (1 + .65 * Math.sin(i * 2.3 + finishPhase));
      context.beginPath();
      for (let point = 0; point < 8; point++) {
        const angle = point * Math.PI / 4, d = point % 2 ? radius * .24 : radius;
        context.lineTo(x + Math.cos(angle) * d, y + Math.sin(angle) * d);
      }
      context.closePath(); context.fill();
    }
    context.restore();
  }
  function drawText() {
    drawCaption(context, { ...settings, finishPhase }, outputSize);
  }
  function drawSticker() {
    if (!settings.sticker) return;
    context.save();
    const position = settings.stickerPosition;
    const edge = outputSize * .13;
    const x = position.endsWith('left') ? edge : position.endsWith('right') ? outputSize - edge : outputSize / 2;
    const hasFooter = ['instant', 'film', 'postcard'].includes(settings.frame) || (settings.frame === 'custom' && settings.customFrame?.label);
    const y = position.startsWith('top') ? edge : position.startsWith('bottom') ? outputSize - edge - (hasFooter ? outputSize * .075 : 0) : outputSize / 2;
    context.textAlign = 'center'; context.textBaseline = 'middle';
    context.font = `${settings.stickerSize * outputSize / 1024}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    context.shadowColor = '#18201220'; context.shadowBlur = 9;
    context.fillText(settings.sticker, x, y);
    context.restore();
  }
  function render({ includeCaption = !captionEditing } = {}) {
    cancelPendingRender();
    if (!source || disposed) return canvas;
    if (canvas.width !== outputSize) canvas.width = outputSize;
    if (canvas.height !== outputSize) canvas.height = outputSize;
    const nextBaseKey = [settings.zoom, settings.panX, settings.panY, settings.rotation, settings.flip,
      settings.preset, settings.effect, settings.boothEffects.join(','), settings.boothTimestamp, settings.brightness, settings.contrast, settings.saturation].join('|');
    if (!baseCanvas || nextBaseKey !== baseKey) {
      if (!baseCanvas) {
        baseCanvas = document.createElement('canvas'); baseCanvas.width = outputSize; baseCanvas.height = outputSize;
        baseSupportsFilter = 'filter' in baseCanvas.getContext('2d');
      }
      const base = baseCanvas.getContext('2d');
      base.clearRect(0, 0, outputSize, outputSize);
      base.fillStyle = '#f9f7ee'; base.fillRect(0, 0, outputSize, outputSize);
      const transform = getTransform();
      base.save();
      const filter = buildFilter(settings);
      if (baseSupportsFilter) base.filter = filter;
      base.translate(transform.centerX, transform.centerY);
      // Flip in screen space, so “Lật ngang” remains horizontal after rotation.
      base.scale(transform.flip ? -1 : 1, 1);
      base.rotate(transform.radians); base.scale(transform.scale, transform.scale);
      base.drawImage(source, -source.width / 2, -source.height / 2);
      base.restore();
      if (!baseSupportsFilter && filter !== buildFilter()) {
        base.putImageData(applyPhotoColorFilter(base.getImageData(0, 0, outputSize, outputSize), settings), 0, 0);
      }
      drawPhotoEffect(base, settings.effect, outputSize);
      drawBoothEffects(base, settings, outputSize);
      baseKey = nextBaseKey;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1; context.globalCompositeOperation = 'source-over'; context.filter = 'none';
    context.shadowColor = 'transparent'; context.shadowBlur = 0; context.shadowOffsetX = 0; context.shadowOffsetY = 0;
    context.clearRect(0, 0, outputSize, outputSize);
    context.drawImage(baseCanvas, 0, 0);
    drawFrame();
    drawFinish();
    drawSticker();
    if (includeCaption) drawText();
    return canvas;
  }

  function setSource(input, { preserveSettings = false } = {}) {
    if (disposed) throw new Error('Phòng ảnh đã đóng.');
    const width = input?.naturalWidth || input?.videoWidth || input?.width;
    const height = input?.naturalHeight || input?.videoHeight || input?.height;
    if (!(width > 0 && height > 0)) throw new Error('Ảnh chưa sẵn sàng để chỉnh.');
    // Snapshot first: input may be the very same canvas used for preview.
    const snapshot = document.createElement('canvas');
    const maxDimension = 4096;
    const ratio = Math.min(1, maxDimension / Math.max(width, height));
    snapshot.width = Math.max(1, Math.round(width * ratio));
    snapshot.height = Math.max(1, Math.round(height * ratio));
    snapshot.getContext('2d').drawImage(input, 0, 0, snapshot.width, snapshot.height);
    source = snapshot;
    baseKey = '';
    if (!preserveSettings) { captionTools?.close(); selectedFrameLoad++; pendingFrameSelection = null; settings = defaults(); }
    syncControls(); render(); animateFinish();
    return canvas;
  }
  function reset() {
    captionTools?.close();
    selectedFrameLoad++; pendingFrameSelection = null;
    update(defaults());
  }
  function clearSource({ preserveSettings = false } = {}) {
    captionTools?.close();
    cancelPendingRender(); clearTimeout(finishTimer);
    source = null;
    baseCanvas = null; baseKey = '';
    if (!preserveSettings) { selectedFrameLoad++; pendingFrameSelection = null; settings = defaults(); }
    context.clearRect(0, 0, canvas.width, canvas.height);
    syncControls();
  }
  function openTab(name = 'decorate', focus = false) {
    if (disposed || !['decorate', 'frames', 'stickers', 'color', 'crop'].includes(name)) return false;
    if (!root && mount?.append) buildControls();
    activateTab(name, focus);
    return true;
  }
  function clearFrame() {
    selectedFrameLoad++; pendingFrameSelection = null; selectedFrameImage = null;
    update({ frame: 'none', frameAsset: null, customFrame: null });
  }
  function setFilter(value) {
    if (!ALL_PRESETS.some(item => item.id === value)) return;
    update({ preset: value });
  }
  function setBoothEffect(effect, enabled = !settings.boothEffects.includes(effect)) {
    if (!BOOTH_EFFECTS.includes(effect) || settings.boothEffects.includes(effect) === Boolean(enabled)) return;
    const selected = new Set(settings.boothEffects);
    if (enabled) selected.add(effect); else selected.delete(effect);
    update({ boothEffects: BOOTH_EFFECTS.filter(id => selected.has(id)),
      ...(effect === 'timestamp' ? { boothTimestamp: enabled ? formatBoothTimestamp() : '' } : {}) });
  }
  function clearBoothEffects() {
    if (settings.boothEffects.length) update({ boothEffects: [], boothTimestamp: '' });
  }
  function setText(value) {
    update({ text: String(value || '').slice(0, 140), creativeCaptionId: settings.creativeCaptionId });
  }
  function setCaptionEditing(value) {
    captionEditing = Boolean(value);
    render();
  }
  function setCreativeContent(content) {
    if (disposed) return;
    creativeContent = normalizeCreativeContent(content);
    if (settings.creativeCaptionId && !creativeContent.captions.some(item => item.id === settings.creativeCaptionId)) settings.creativeCaptionId = '';
    renderCreativeContent();
    syncControls();
  }
  function setFeatures(value = {}) {
    const next = { basicCaptions: value?.basicCaptions === true, fancyCaptions: value?.fancyCaptions === true,
      photoboothFrames: value?.photoboothFrames === true, diamond: value?.diamond === true };
    const changed = Object.keys(next).some(key => next[key] !== features[key]);
    if (!changed) return;
    features = next;
    if (!features.fancyCaptions) { captionTools?.close(); captionDragEnabled = false; canvas.classList.remove('studio-move-caption'); update(plainCaption()); }
    if (!features.photoboothFrames && (['custom','asset'].includes(settings.frame) || pendingFrameSelection)) clearFrame();
    if (!features.diamond) update({ frameFinish:'none', textFinish:'none' });
    refreshGroups?.();
    renderCreativeContent();
    syncControls();
  }
  function setPublicFrames(content, { error = false } = {}) {
    if (disposed) return;
    selectedFrameLoad++; pendingFrameSelection = null;
    publicFrameMount?.setAttribute('aria-busy', 'false');
    publicFrames = normalizeFrameLibrary(content);
    publicFrameState = error ? 'error' : publicFrames.length ? 'ready' : 'empty';
    if (settings.frame === 'asset' && !publicFrames.some(frame => frame.id === settings.frameAsset?.id)) {
      selectedFrameLoad++; pendingFrameSelection = null;
      selectedFrameImage = null;
      settings = { ...settings, frame: 'none', frameAsset: null };
    }
    renderPublicFrames();
    syncControls();
  }
  function loadPublicFrameImage(frame) {
    if (publicFrameImages.has(frame.imageUrl)) return publicFrameImages.get(frame.imageUrl);
    const promise = new Promise((resolve, reject) => {
      if (typeof Image === 'undefined') { reject(new Error('Không mở được ảnh khung.')); return; }
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        if (!(image.naturalWidth > 0 && image.naturalHeight > 0) || Math.abs(image.naturalWidth / image.naturalHeight - 1) > .04 || image.naturalWidth > 4096 || image.naturalHeight > 4096) {
          reject(new Error('Khung này cần là PNG vuông có phần giữa trong suốt.')); return;
        }
        try {
          const probe = document.createElement('canvas'); probe.width = probe.height = 32;
          const probeContext = probe.getContext('2d'); probeContext.drawImage(image, 0, 0, 32, 32);
          const pixels = probeContext.getImageData(8, 8, 16, 16).data;
          let clear = 0;
          for (let index = 3; index < pixels.length; index += 4) if (pixels[index] < 128) clear++;
          if (clear < 16 * 16 * .6) throw new Error('Khung này không có phần giữa trong suốt để ghép ảnh.');
          resolve(image);
        } catch (error) { reject(new Error(error.message || 'Không đọc được lớp trong suốt của khung.')); }
      };
      image.onerror = () => reject(new Error('Không tải được khung PNG từ thư viện.'));
      image.src = frame.imageUrl;
    });
    publicFrameImages.set(frame.imageUrl, promise);
    promise.catch(() => publicFrameImages.delete(frame.imageUrl));
    return promise;
  }
  async function choosePublicFrame(frame) {
    if (disposed || !publicFrames.includes(frame)) return;
    if (!features.photoboothFrames) { notify('Khung ảnh dành cho Gold hoặc Diamond.'); return; }
    const request = ++selectedFrameLoad;
    publicFrameMount?.setAttribute('aria-busy', 'true');
    const selection = (async () => {
    try {
      const image = await loadPublicFrameImage(frame);
      if (disposed || request !== selectedFrameLoad) return;
      selectedFrameImage = image;
      update({ frame: 'asset', frameAsset: { ...frame }, customFrame: null });
    } catch (error) {
      if (request === selectedFrameLoad) notify(error.message || 'Không tải được khung PNG. Hãy thử lại.', true);
      if (request === selectedFrameLoad) throw error;
    }
    })();
    pendingFrameSelection = selection;
    try { await selection; } catch { /* Error is shown above; getBlob sees the same rejection while pending. */ }
    finally {
      if (pendingFrameSelection === selection) pendingFrameSelection = null;
      if (request === selectedFrameLoad) publicFrameMount?.setAttribute('aria-busy', 'false');
    }
  }
  function renderPublicFrames() {
    if (!publicFrameMount) return;
    publicFrameMount.replaceChildren();
    refs.delete('publicFrame');
    frameObserver?.disconnect(); frameObserver = null; frameGrid = null;
    publicFrameCards = [];
    if (deferControls && selectedTab !== 'frames') return;
    if (publicFrameState === 'loading') {
      publicFrameMount.append(node('p', 'studio-frame-library-status', 'Đang tải khung PNG…'));
      return;
    }
    if (publicFrameState === 'error') {
      publicFrameMount.append(node('p', 'studio-frame-library-status', 'Chưa tải được thư viện khung. Kiểm tra kết nối rồi mở lại mục này.'));
      return;
    }
    if (!publicFrames.length) {
      publicFrameMount.append(node('p', 'studio-frame-library-status', 'Chưa có khung PNG trong thư viện.'));
      return;
    }
    frameGrid = node('div', 'studio-public-frame-grid');
    frameGrid.setAttribute('role', 'group'); frameGrid.setAttribute('aria-label', 'Khung PNG công khai');
    publicFrameMount.append(frameGrid);
    // Search all metadata, but only build cards as the user scrolls towards them.
    publicFrameCards = publicFrames.map(frame => ({ id: frame.id, frame,
      search: foldSearch(`${frame.name} ${frame.detail}`), category: frameGroup(frame.name) }));
    if (deferControls && typeof IntersectionObserver === 'function') {
      frameObserver = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting && entry.target === frameGrid?.lastElementChild)) {
          filterPublicFrames(frameGrid.children.length + 24);
        }
      }, { rootMargin: '400px' });
    }
    filterPublicFrames();
  }
  function createPublicFrameCard(entry) {
    const { frame } = entry;
    const button = makeButton('', 'studio-public-frame'); button.dataset.value = frame.id;
    button.setAttribute('aria-label', `Dùng khung PNG ${frame.name}${frame.detail ? `, ${frame.detail}` : ''}`);
    const artwork = node('span', 'studio-public-frame-art');
    const image = node('img', 'studio-public-frame-image');
    image.alt = ''; image.loading = 'lazy'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer'; image.src = frame.thumbnailUrl;
    image.addEventListener('error', () => { image.hidden = true; artwork.classList.add('is-unavailable'); }, { once: true });
    artwork.append(image);
    if (frame.animated) artwork.append(node('span', 'studio-frame-badge studio-frame-badge-motion', 'Động'));
    else artwork.append(node('span', 'studio-frame-badge', 'PNG'));
    if (frame.locked) artwork.append(node('span', 'studio-frame-lock', '⌑'));
    artwork.append(node('span', 'studio-public-frame-check', '✓'));
    const meta = node('span', 'studio-public-frame-meta');
    meta.append(node('span', 'studio-public-frame-name', frame.name), node('span', 'studio-public-frame-detail', frame.detail));
    button.append(artwork, meta);
    button.addEventListener('click', () => choosePublicFrame(frame));
    const card = node('div', 'frame-favorite-card'); card.dataset.value = frame.id;
    const favorite = createFrameFavoriteButton({ kind: 'single', id: frame.id, name: frame.name, notify,
      onChange: () => filterPublicFrames(frameGrid.children.length) });
    card.append(button, favorite.button);
    Object.assign(entry, { card, button, favorite });
  }
  function filterPublicFrames(limit = 24) {
    if (!frameGrid) return;
    const query = foldSearch(publicFrameSearch.value.trim());
    const matches = frameFavorites.order('single', publicFrameCards.filter(entry =>
      query ? entry.search.includes(query) : frameCategory === 'Tất cả' || entry.category === frameCategory));
    const visible = frameObserver ? matches.slice(0, limit) : matches;
    frameObserver?.disconnect();
    for (const entry of visible) {
      if (!entry.card) createPublicFrameCard(entry);
      else entry.favorite.sync();
    }
    const focused = document.activeElement;
    // Appending another batch should keep existing images and focus in place.
    const existing = frameGrid.children.length;
    if (existing <= visible.length && visible.slice(0, existing).every(({ card }, index) => frameGrid.children[index] === card)) {
      frameGrid.append(...visible.slice(existing).map(entry => entry.card));
    } else {
      frameGrid.replaceChildren(...visible.map(entry => entry.card));
      if (focused && frameGrid.contains(focused)) focused.focus({ preventScroll: true });
    }
    if (visible.length < matches.length) frameObserver.observe(frameGrid.lastElementChild);
    const controls = { buttons: visible.map(entry => entry.button) };
    refs.set('publicFrame', controls);
    syncButtonGroup('publicFrame', controls);
    for (const button of frameCategoryButtons) button.setAttribute('aria-pressed', String(button.textContent === frameCategory));
    frameResultStatus.textContent = matches.length ? `${matches.length} khung ảnh` : 'Chưa có khung phù hợp. Thử từ khóa khác nhé.';
    root.querySelector('.studio-frame-library-count').textContent = String(publicFrames.length);
  }

  async function getBlob({ maxBytes = LOCKET_IMAGE_MAX_BYTES, type = 'image/jpeg', quality = .82, includeCaption = true } = {}) {
    if (!source) throw new Error('Chọn hoặc chụp một tấm ảnh trước nhé.');
    if (!(maxBytes > 0)) throw new Error('Giới hạn ảnh chưa hợp lệ.');
    while (pendingFrameSelection) await pendingFrameSelection;
    if (disposed || !source) throw new Error('Ảnh đã được đổi hoặc xoá trong lúc tải khung. Hãy chụp hoặc chọn ảnh rồi lưu lại.');
    syncControls(); render({ includeCaption });
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width; exportCanvas.height = canvas.height;
    exportCanvas.getContext('2d').drawImage(canvas, 0, 0);
    if (captionEditing || !includeCaption) render();
    if (type === 'image/jpeg') return prepareImageForUpload(exportCanvas, { maxBytes, quality });
    const encode = (target, q) => new Promise((resolve, reject) => {
      target.toBlob(blob => blob ? resolve(blob) : reject(new Error('Trình duyệt chưa xuất được ảnh.')), type, q);
    });
    let best;
    const startQuality = clamp(quality, .45, .98);
    const qualities = [...new Set([startQuality, .85, .76, .66, .56, .45].filter(value => value <= startQuality))];
    for (const side of [...new Set([exportCanvas.width, 896, 768, 640, 512].filter(value => value <= exportCanvas.width))]) {
      const target = document.createElement('canvas'); target.width = side; target.height = side;
      const output = target.getContext('2d');
      output.fillStyle = '#fffdf5'; output.fillRect(0, 0, side, side);
      output.drawImage(exportCanvas, 0, 0, side, side);
      for (const q of qualities) {
        const blob = await encode(target, q);
        if (!best || blob.size < best.size) best = blob;
        if (blob.size <= maxBytes) return blob;
      }
    }
    notify('Ảnh vẫn vượt giới hạn gửi. Bạn có thể lưu bản chỉnh rồi chọn ảnh nhỏ hơn.');
    throw new Error(`Chưa nén được ảnh xuống dưới ${Math.round(maxBytes / 1024)} KB.`);
  }

  function labeledRange(panel, labelText, key, { min, max, step = 1, format = value => String(value) } = {}) {
    const field = node('label', 'studio-range-field');
    const heading = node('span', 'studio-field-heading');
    const label = node('span', '', labelText);
    const output = node('output', 'studio-range-value');
    const input = node('input'); input.type = 'range'; input.min = min; input.max = max; input.step = step;
    input.id = `${id}-${key}`; output.htmlFor = input.id;
    heading.append(label, output); field.append(heading, input); panel.append(field);
    refs.set(key, { input, output, format });
    listen(input, 'input', () => update({ [key]: Number(input.value) }));
    return input;
  }
  function labeledSelect(panel, labelText, key, choices) {
    const field = node('label', 'studio-select-field');
    field.append(node('span', '', labelText));
    const select = node('select');
    for (const [value, text] of choices) { const option = node('option', '', text); option.value = value; select.append(option); }
    field.append(select); panel.append(field); refs.set(key, { input: select });
    listen(select, 'change', () => update({ [key]: select.value,
      ...(key === 'textPosition' ? { textOffsetX: 0, textOffsetY: 0 } : {}),
      ...(['textFont', 'textStyle'].includes(key) ? { textTemplate: 'custom' } : {}) }));
    return select;
  }
  function buttonGroup(panel, key, choices, className) {
    const group = node('div', className); group.setAttribute('role', 'group');
    const buttons = choices.map(choice => {
      const button = makeButton(choice.name, 'studio-choice'); button.dataset.value = choice.id;
      listen(button, 'click', () => update({ [key]: choice.id }));
      group.append(button); return button;
    });
    panel.append(group); refs.set(key, { buttons });
    return buttons;
  }
  let galleryScene;
  function galleryPreview({ caption, frame, customFrame } = {}) {
    const holder = node('span', 'studio-gallery-art'); holder.setAttribute('aria-hidden', 'true');
    // Keep the render buffer out of intrinsic layout, including while styles load.
    Object.assign(holder.style, { display: 'block', position: 'relative', width: '100%', minWidth: '0', maxWidth: '100%', aspectRatio: '1', overflow: 'hidden' });
    const preview = node('canvas', 'studio-gallery-canvas'); preview.width = preview.height = 512;
    Object.assign(preview.style, { position: 'absolute', inset: '0', display: 'block', width: '100%', height: '100%', maxWidth: '100%' });
    const context = preview.getContext('2d');
    const paint = image => {
      if (disposed || !context) return;
      context.clearRect(0, 0, 512, 512);
      context.fillStyle = '#d5cdb5'; context.fillRect(0, 0, 512, 512);
      if (image) context.drawImage(image, 0, 0, 512, 512);
      if (frame) drawPhotoFrame(context, frame.id, 512);
      if (customFrame) drawCustomFrame(context, customFrame, 512);
      if (caption) drawCaption(context, { ...caption, text: caption.text || caption.sample,
        textSize: 62, textPosition: 'bottom', textOffsetY: .015 }, 512);
    };
    paint();
    galleryScene ||= new Promise(resolve => {
      const image = new Image(); image.onload = () => resolve(image); image.onerror = () => resolve(null);
      image.src = '/studio-scene.svg';
    });
    galleryScene.then(paint);
    holder.append(preview, node('span', 'studio-gallery-check', '✓'));
    return holder;
  }
  function galleryMeta(name, detail) {
    const meta = node('span', 'studio-gallery-meta');
    meta.append(node('span', 'studio-caption-name', name), node('span', 'studio-gallery-detail', detail));
    return meta;
  }
  function activateTab(name, focus = false) {
    if (name !== 'decorate') captionTools?.close();
    selectedTab = name;
    if (name === 'frames' && !publicFrameMount?.children.length) renderPublicFrames();
    syncControls();
    for (const [key, ref] of refs.entries()) if (key.startsWith('tab:')) {
      const selected = key === `tab:${name}`;
      ref.button.setAttribute('aria-selected', String(selected));
      ref.button.tabIndex = selected ? 0 : -1;
      ref.panel.hidden = !selected;
      if (selected && focus) ref.button.focus();
    }
    onTabChange(name);
  }
  function buildControls() {
    root = node('section', 'luma-studio'); root.setAttribute('aria-label', 'Phòng chỉnh ảnh');
    const heading = node('div', 'studio-editor-heading');
    const headingText = node('div'); headingText.append(node('h3', '', 'Chỉnh ảnh'), node('p', '', 'Chạm để thử. Ảnh cập nhật ngay.'));
    const resetButton = makeButton('Đặt lại', 'studio-reset');
    listen(resetButton, 'click', () => { reset(); notify('Đã đưa ảnh về bản gốc.'); });
    heading.append(headingText, resetButton); root.append(heading);
    const tabs = node('div', 'studio-editor-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Công cụ chỉnh ảnh');
    const panels = node('div', 'studio-editor-panels');
    const tabNames = [['decorate', 'Caption'], ['frames', 'Khung'], ['stickers', 'Nhãn dán'], ['color', 'Màu'], ['crop', 'Cắt']];
    for (const [name, label] of tabNames) {
      const button = makeButton(label); button.id = `${id}-tab-${name}`; button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', `${id}-panel-${name}`);
      const panel = node('div', 'studio-editor-panel'); panel.id = `${id}-panel-${name}`; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', button.id);
      refs.set(`tab:${name}`, { button, panel });
      listen(button, 'click', () => activateTab(name));
      listen(button, 'keydown', event => {
        const current = tabNames.findIndex(item => item[0] === name);
        const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (offset) { event.preventDefault(); activateTab(tabNames[(current + offset + tabNames.length) % tabNames.length][0], true); }
        if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); activateTab(tabNames[event.key === 'Home' ? 0 : tabNames.length - 1][0], true); }
      });
      tabs.append(button); panels.append(panel);
    }
    root.append(tabs, panels);
    const crop = refs.get('tab:crop').panel;
    crop.append(node('p', 'studio-help', 'Kéo trực tiếp trên ảnh để căn khung, hoặc dùng các thanh bên dưới.'));
    labeledRange(crop, 'Thu phóng', 'zoom', { min: 1, max: 3, step: .01, format: value => `${Math.round(value * 100)}%` });
    const panGrid = node('div', 'studio-two-columns'); crop.append(panGrid);
    labeledRange(panGrid, 'Trái / phải', 'panX', { min: -1, max: 1, step: .01, format: value => `${Math.round(value * 100)}` });
    labeledRange(panGrid, 'Trên / dưới', 'panY', { min: -1, max: 1, step: .01, format: value => `${Math.round(value * 100)}` });
    const transforms = node('div', 'studio-transform-actions');
    const rotate = makeButton('Xoay 90°', 'studio-action');
    const flip = makeButton('Lật ngang', 'studio-action');
    listen(rotate, 'click', () => update({ rotation: (settings.rotation + 90) % 360, panX: 0, panY: 0 }));
    listen(flip, 'click', () => update({ flip: !settings.flip }));
    refs.set('flip', { button: flip }); transforms.append(rotate, flip); crop.append(transforms);
    const color = refs.get('tab:color').panel;
    const presetButtons = buttonGroup(color, 'preset', PRESETS, 'studio-preset-grid');
    for (const [index, button] of presetButtons.entries()) {
      const swatch = node('span', `studio-preset-swatch studio-preset-${PRESETS[index].id}`); swatch.setAttribute('aria-hidden', 'true'); button.prepend(swatch);
    }
    color.append(node('h4', 'studio-subheading studio-effects-heading', 'Hiệu ứng ánh sáng'));
    const effectButtons = buttonGroup(color, 'effect', PHOTO_EFFECTS, 'studio-effect-grid');
    for (const [index, button] of effectButtons.entries()) {
      const swatch = node('span', `studio-effect-swatch studio-effect-${PHOTO_EFFECTS[index].id}`);
      swatch.setAttribute('aria-hidden', 'true'); button.prepend(swatch);
    }
    labeledRange(color, 'Độ sáng', 'brightness', { min: 60, max: 150, format: value => `${value}%` });
    labeledRange(color, 'Tương phản', 'contrast', { min: 60, max: 160, format: value => `${value}%` });
    labeledRange(color, 'Độ rực', 'saturation', { min: 0, max: 200, format: value => `${value}%` });
    const decorate = refs.get('tab:decorate').panel;
    const frames = refs.get('tab:frames').panel;
    decorate.classList.add('studio-creative-panel', 'studio-caption-panel');
    frames.classList.add('studio-creative-panel', 'studio-frames-panel');
    const frameSection = node('section', 'studio-library-section studio-frame-library');
    frameLibrary = frameSection;
    frameAccessNote = node('p', 'studio-gold-note', 'Mở bộ khung ảnh và Photobooth với Gold hoặc Diamond. Bạn vẫn có thể thêm nhãn dán.');
    frames.append(frameAccessNote);
    const frameHeading = node('div', 'studio-library-heading');
    frameHeading.append(node('div', '', 'Khung ảnh'), node('span', 'studio-frame-library-count', 'PNG'));
    frameSection.append(frameHeading);
    frameSection.append(node('p', 'frame-favorite-hint', 'Bấm sao để đưa khung yêu thích lên đầu và lưu trên trình duyệt này.'));
    const frameActions = node('div', 'studio-frame-actions');
    const noFrame = makeButton('Không dùng khung', 'studio-frame-none'); noFrame.dataset.value = 'none';
    noFrame.setAttribute('aria-label', 'Không dùng khung ảnh');
    listen(noFrame, 'click', () => { selectedFrameLoad++; selectedFrameImage = null; update({ frame: 'none', frameAsset: null, customFrame: null }); });
    refs.set('frame', { buttons: [noFrame] }); frameActions.append(noFrame);
    const searchLabel = node('label', 'studio-frame-search-field');
    searchLabel.append(node('span', 'sr-only', 'Tìm khung PNG'), node('input', 'studio-frame-search'));
    publicFrameSearch = searchLabel.querySelector('input'); publicFrameSearch.type = 'search';
    publicFrameSearch.placeholder = 'Tìm khung…'; publicFrameSearch.autocomplete = 'off';
    listen(publicFrameSearch, 'input', () => filterPublicFrames());
    frameActions.append(searchLabel); frameSection.append(frameActions);
    const frameCategories = node('div', 'studio-library-categories'); frameCategories.setAttribute('role', 'group'); frameCategories.setAttribute('aria-label', 'Nhóm khung ảnh');
    frameCategoryButtons = ['Tất cả', 'Nhân vật', 'Tình yêu', 'Dễ thương', 'Khác'].map(name => {
      const button = makeButton(name, 'studio-library-category');
      listen(button, 'click', () => { frameCategory = name; publicFrameSearch.value = ''; filterPublicFrames(); });
      frameCategories.append(button); return button;
    });
    frameResultStatus = node('p', 'studio-library-result'); frameResultStatus.setAttribute('role', 'status');
    frameSection.append(frameCategories, frameResultStatus);
    publicFrameMount = node('div', 'studio-public-frame-mount');
    publicFrameMount.setAttribute('aria-live', 'polite');
    frameSection.append(publicFrameMount);
    const frameCredit = node('a', 'studio-library-credit', 'Nguồn khung: Khung Locket');
    frameCredit.href = 'https://khunglocket.com'; frameCredit.target = '_blank'; frameCredit.rel = 'noopener noreferrer';
    frameSection.append(frameCredit); frames.append(frameSection);
    renderPublicFrames();

    const textField = node('label', 'studio-text-field'); textField.append(node('span', 'studio-subheading', 'Caption của bạn'));
    const textInput = node('textarea'); textInput.rows = 2; textInput.maxLength = 140; textInput.placeholder = 'Viết một chút gì đó…'; textInput.autocomplete = 'off';
    textField.append(textInput); decorate.append(textField); refs.set('text', { input: textInput });
    listen(textInput, 'input', () => update({ text: textInput.value }));
    const captionSection = node('section', 'studio-library-section studio-caption-library');
    captionLibrary = captionSection;
    captionAccessNote = node('p', 'studio-gold-note', 'Mở toàn bộ nhóm caption và tùy chỉnh chữ với Gold hoặc Diamond.');
    captionAccessNote.setAttribute('role', 'status'); decorate.append(captionAccessNote);
    const captionHeading = node('div', 'studio-library-heading');
    captionHeading.append(node('div', '', 'Caption'), node('span', 'studio-caption-library-count', String(CAPTION_LIBRARY.length)));
    captionSection.append(captionHeading);
    const captionSearchField = node('label', 'studio-frame-search-field studio-caption-search-field');
    captionSearchField.append(node('span', 'sr-only', 'Tìm nhãn caption'), node('input', 'studio-frame-search'));
    const captionSearch = captionSearchField.querySelector('input'); captionSearch.type = 'search'; captionSearch.placeholder = 'Tìm nhãn…'; captionSearch.autocomplete = 'off';
    captionSection.append(captionSearchField);
    const captionGroups = new Map(), captionCategoryButtons = [];
    let captionCategory = CAPTION_LIBRARY[0]?.group;
    const categoryList = node('div', 'studio-library-categories'); categoryList.setAttribute('role', 'group'); categoryList.setAttribute('aria-label', 'Nhóm caption');
    // Index the labels once. Keep each button and its listener across searches.
    for (const caption of CAPTION_LIBRARY) {
      if (!captionGroups.has(caption.group)) captionGroups.set(caption.group, { items: [] });
      const label = caption.tool === 'time' ? '🕒 Giờ hiện tại' : caption.tool === 'streak' ? '🔥 Chuỗi QMST'
        : [caption.emoji, caption.text].filter(Boolean).join(' ');
      captionGroups.get(caption.group).items.push({ caption, label, search: foldSearch(label) });
    }
    let toolPreset = null;
    function applyCaption(caption, text, overrides = {}) {
      if (!permittedCaption(caption)) { notify('Caption đẹp dành cho Gold hoặc Diamond. Bạn vẫn có thể viết caption thường.'); return; }
      update({ text, textTemplate: caption.id,
        textFont: 'sans', textColor: caption.textColor, textStyle: 'pill', textBackground: caption.backgroundStart,
        textBackgroundStart: caption.backgroundStart, textBackgroundEnd: caption.backgroundEnd,
        textBackgroundColors: caption.colors, textOutline: false, ...overrides }, { preset:caption });
    }
    const toolMount = node('div', 'studio-caption-tool-mount');
    captionTools = mountCaptionTools({ mount: toolMount, getText: () => settings.text, getStreak, notify,
      onApply: (text, overrides) => { applyCaption(toolPreset, text, overrides); notify('Đã cập nhật caption trên ảnh.'); } });
    const captionBatchSize = 24;
    let lastResult;
    if (deferControls && typeof IntersectionObserver === 'function') {
      captionObserver = new IntersectionObserver(entries => {
        if (!disposed && lastResult && entries.some(entry => entry.isIntersecting && entry.target === lastResult)) {
          filterCaptions(refs.get('textTemplate').buttons.length + captionBatchSize);
        }
      }, { rootMargin: '240px' });
    }
    function filterCaptions(limit = captionBatchSize) {
      captionObserver?.disconnect();
      lastResult = null;
      const query = foldSearch(captionSearch.value.trim());
      const visible = [];
      let more = false;
      for (const [name, { group, pills, items }] of captionGroups) {
        const active = permittedCaption(items[0].caption) && (query || name === captionCategory);
        const before = visible.length;
        if (active || !deferControls) {
          let index = 0;
          for (const item of items) {
            let show = active && (!query || item.search.includes(query));
            if (show && query && captionObserver && visible.length >= limit) { more = true; show = false; }
            if (!item.button && (show || !deferControls)) {
              item.button = createCaptionButton(item);
              pills.insertBefore(item.button, pills.children[index] || null);
            }
            if (!item.button) continue;
            index++;
            if (item.button.hidden === show) item.button.hidden = !show;
            if (show) visible.push(item.button);
          }
        }
        const hidden = before === visible.length;
        if (group.hidden !== hidden) group.hidden = hidden;
      }
      if (more) {
        lastResult = visible.at(-1);
        captionObserver.observe(lastResult);
      }
      refs.set('textTemplate', { buttons: visible });
      syncButtonGroup('textTemplate', refs.get('textTemplate'));
      for (const button of captionCategoryButtons) button.setAttribute('aria-pressed', String(button.dataset.category === captionCategory));
    }
    for (const name of captionGroups.keys()) {
      const button = makeButton(name, 'studio-library-category'); button.dataset.category = name;
      listen(button, 'click', () => { captionTools.close(); captionCategory = name; captionSearch.value = ''; filterCaptions(); });
      captionCategoryButtons.push(button); categoryList.append(button);
    }
    refreshGroups = () => {
      for (const button of captionCategoryButtons) button.hidden = !features.fancyCaptions && !BASIC_GROUPS.has(button.dataset.category);
      if (!features.fancyCaptions && !BASIC_GROUPS.has(captionCategory)) captionCategory = 'General';
      captionHeading.querySelector('.studio-caption-library-count').textContent = String(CAPTION_LIBRARY.filter(permittedCaption).length);
      filterCaptions();
    };
    captionSection.append(categoryList, toolMount);
    for (const [groupName, entry] of captionGroups) {
      const group = node('div', 'studio-caption-group');
      group.append(node('h5', 'studio-caption-group-title', groupName === 'In Love' ? 'In Love 💘' : `${groupName} ✨`));
      const pills = node('div', 'studio-caption-pills');
      pills.setAttribute('role', 'group'); pills.setAttribute('aria-label', `Caption ${groupName}`);
      group.append(pills); captionSection.append(group);
      entry.group = group; entry.pills = pills;
    }
    function createCaptionButton({ caption, label }) {
      const button = makeButton('', 'studio-caption-pill-button'); button.dataset.value = caption.id; button.dataset.category = caption.group;
      button.setAttribute('aria-label', label);
      const chip = node('span', 'studio-caption-pill', label);
      if (new Set(caption.colors).size === 1) chip.dataset.finish = 'solid';
      chip.style.backgroundImage = `linear-gradient(180deg, ${(caption.colors || [caption.backgroundStart, caption.backgroundEnd]).join(', ')})`;
      chip.style.color = caption.textColor;
      button.append(chip);
      listen(button, 'click', () => {
        if (!permittedCaption(caption)) { notify('Caption đẹp dành cho Gold hoặc Diamond. Bạn vẫn có thể viết caption thường.'); return; }
        toolPreset = caption;
        if (captionTools.open(caption)) return;
        captionTools.close(); applyCaption(caption, label);
      });
      return button;
    }
    listen(captionSearch, 'input', () => { captionTools.close(); filterCaptions(); });
    refreshGroups();
    decorate.append(captionSection);
    creativeMount = node('div', 'studio-community-content');
    creativeMount.hidden = true;
    decorate.append(creativeMount);
    const advanced = node('details', 'studio-caption-advanced');
    captionAdvanced = advanced;
    advanced.append(node('summary', '', 'Tùy chỉnh chữ'));
    const advancedControls = node('div', 'studio-caption-advanced-controls'); advanced.append(advancedControls); decorate.append(advanced);
    const textActions = node('div', 'studio-caption-actions');
    const dragCaption = makeButton('Kéo chữ trên ảnh', 'studio-action');
    dragCaption.setAttribute('aria-pressed', 'false');
    listen(dragCaption, 'click', () => {
      captionDragEnabled = !captionDragEnabled;
      dragCaption.setAttribute('aria-pressed', String(captionDragEnabled));
      canvas.classList.toggle('studio-move-caption', captionDragEnabled);
      canvas.setAttribute('aria-label', captionDragEnabled ? 'Di chuyển caption. Kéo trên ảnh hoặc dùng phím mũi tên.' : previousCanvasLabel || 'Kéo để căn ảnh.');
      notify(captionDragEnabled ? 'Kéo trên ảnh để đặt chữ, hoặc dùng phím mũi tên.' : 'Kéo trên ảnh để căn lại ảnh gốc.');
    });
    const outline = makeButton('Viền chữ', 'studio-action');
    listen(outline, 'click', () => update({ textOutline: !settings.textOutline }));
    const centerCaption = makeButton('Đặt lại vị trí chữ', 'studio-action');
    listen(centerCaption, 'click', () => update({ textOffsetX: 0, textOffsetY: 0 }));
    refs.set('textOutline', { button: outline });
    textActions.append(dragCaption, outline, centerCaption); advancedControls.append(textActions);
    const textOptions = node('div', 'studio-two-columns'); advancedControls.append(textOptions);
    labeledSelect(textOptions, 'Kiểu chữ', 'textFont', [['sans', 'Gọn gàng'], ['serif', 'Cổ điển'], ['mono', 'Máy đánh chữ'], ['hand', 'Viết tay']]);
    labeledSelect(textOptions, 'Vị trí chữ', 'textPosition', [['top', 'Phía trên'], ['center', 'Chính giữa'], ['bottom', 'Phía dưới']]);
    labeledSelect(textOptions, 'Nền chữ', 'textStyle', [['shadow', 'Đổ bóng nhẹ'], ['pill', 'Nhãn trong suốt'], ['label', 'Nhãn bo mềm'], ['paper', 'Mẩu giấy'], ['film', 'Băng phim'], ['none', 'Chỉ có chữ']]);
    const colorField = node('label', 'studio-select-field studio-color-field'); colorField.append(node('span', '', 'Màu chữ'));
    const colorInput = node('input'); colorInput.type = 'color'; colorInput.value = settings.textColor;
    listen(colorInput, 'input', () => update({ textColor: colorInput.value, textTemplate: 'custom' })); colorField.append(colorInput); textOptions.append(colorField); refs.set('textColor', { input: colorInput });
    labeledRange(advancedControls, 'Cỡ chữ', 'textSize', { min: 28, max: 80 });
    creativeFrameMount = node('div', 'studio-community-content studio-community-frame-content');
    creativeFrameMount.hidden = true; frames.append(creativeFrameMount);
    const stickers = refs.get('tab:stickers').panel;
    finishes = node('section', 'studio-diamond-finishes');
    finishes.append(node('h4','studio-subheading','Viền lấp lánh · Diamond'));
    buttonGroup(finishes, 'frameFinish', [{id:'none',name:'Không viền'}, {id:'holo',name:'Holo'}, {id:'glitter',name:'Glitter'}], 'studio-finish-row');
    stickers.append(finishes);
    captionFinishControls = node('section', 'studio-diamond-finishes');
    captionFinishControls.append(node('h4','studio-subheading','Chữ động · Diamond'));
    buttonGroup(captionFinishControls, 'textFinish', [{id:'none',name:'Tĩnh'}, {id:'gradient',name:'Gradient'}, {id:'neon',name:'Neon'}], 'studio-finish-row');
    captionFinishControls.append(node('p','studio-help','Hiệu ứng chạy khi xem trước. Ảnh gửi và tải về giữ màu chữ tĩnh.'));
    decorate.append(captionFinishControls);
    textField.after?.(captionFinishControls);
    stickers.append(node('h4', 'studio-subheading', 'Nhãn dán'));
    const stickerGroup = node('div', 'studio-sticker-grid'); stickerGroup.setAttribute('role', 'group'); stickerGroup.setAttribute('aria-label', 'Chọn sticker');
    const stickerButtons = STICKERS.map(([value, label]) => {
      const button = makeButton(value || 'Bỏ', 'studio-sticker'); button.dataset.value = value; button.setAttribute('aria-label', value ? `Sticker ${label}` : 'Bỏ sticker'); button.title = label;
      listen(button, 'click', () => update({ sticker: value })); stickerGroup.append(button); return button;
    });
    refs.set('sticker', { buttons: stickerButtons }); stickers.append(stickerGroup);
    const stickerOptions = node('div', 'studio-two-columns'); stickers.append(stickerOptions);
    labeledSelect(stickerOptions, 'Vị trí sticker', 'stickerPosition', POSITIONS);
    labeledRange(stickerOptions, 'Cỡ sticker', 'stickerSize', { min: 60, max: 180 });
    const note = node('p', 'studio-local-note', 'Ảnh được chỉnh ngay trên máy. Các thay đổi chưa gửi đi.'); root.append(note);
    refs.set('reset', { button: resetButton });
    renderCreativeContent();
    mount.append(root);
  }
  function syncButtonGroup(key, ref) {
    // Text and pan changes leave most control groups untouched.
    const disabled = !source && !['frameFinish', 'textFinish', 'sticker', 'frame', 'textTemplate', 'captionPrompt', 'creativeCaption', 'creativeFrame', 'publicFrame'].includes(key);
    const value = key === 'captionPrompt' ? settings.text
      : key === 'creativeCaption' ? settings.creativeCaptionId
        : key === 'creativeFrame' ? settings.frame === 'custom' && settings.customFrame?.id
          : key === 'publicFrame' ? settings.frame === 'asset' && settings.frameAsset?.id
            : settings[key];
    if (ref.disabled === disabled && ref.selected === value) return;
    for (const button of ref.buttons) {
      if (ref.disabled !== disabled) button.disabled = disabled;
      button.setAttribute('aria-pressed', String(button.dataset.value === value));
    }
    ref.disabled = disabled;
    ref.selected = value;
  }
  function syncControls() {
    if (!root) return;
    frameLibrary.hidden = !features.photoboothFrames;
    frameAccessNote.hidden = features.photoboothFrames;
    finishes.hidden = !features.diamond;
    captionFinishControls.hidden = !features.diamond;
    captionLibrary.hidden = !features.fancyCaptions && !features.basicCaptions;
    captionAdvanced.hidden = !features.fancyCaptions;
    captionAccessNote.hidden = features.fancyCaptions;
    root.classList.toggle('studio-with-source', !!source);
    for (const [key, ref] of refs.entries()) {
      if (ref.input) { if (ref.input.value !== String(settings[key])) ref.input.value = settings[key]; ref.input.disabled = !source && !['stickerPosition', 'stickerSize', 'text', 'textFont', 'textPosition', 'textStyle', 'textColor', 'textSize'].includes(key); }
      if (ref.output && ref.output.textContent !== ref.format(settings[key])) ref.output.textContent = ref.format(settings[key]);
      if (ref.buttons) syncButtonGroup(key, ref);
      if (ref.button && !key.startsWith('tab:')) ref.button.disabled = false;
    }
    for (const button of root.querySelectorAll('.studio-transform-actions button')) button.disabled = !source;
    refs.get('flip')?.button.setAttribute('aria-pressed', String(settings.flip));
    refs.get('textOutline')?.button.setAttribute('aria-pressed', String(settings.textOutline));
  }
  function renderCreativeContent() {
    if (!creativeMount || !creativeFrameMount) return;
    creativeMount.replaceChildren(); creativeFrameMount.replaceChildren();
    refs.delete('creativeCaption'); refs.delete('creativeFrame');
    creativeMount.hidden = !features.fancyCaptions || !creativeContent.captions.length;
    creativeFrameMount.hidden = !features.photoboothFrames || !creativeContent.frames.length;
    if (creativeContent.captions.length) creativeMount.append(node('h4', 'studio-subheading', 'Caption của bạn'));
    if (creativeContent.captions.length) {
      const captionGroup = node('div', 'studio-caption-templates studio-community-captions');
      captionGroup.setAttribute('role', 'group'); captionGroup.setAttribute('aria-label', 'Caption từ thư viện');
      const buttons = creativeContent.captions.map(caption => {
        const button = makeButton('', 'studio-caption-template studio-community-caption studio-gallery-card'); button.dataset.value = caption.id;
        button.setAttribute('aria-label', `Caption ${caption.name}${caption.featured ? ', nổi bật' : ''}, nhóm ${caption.category}`);
        const template = CAPTION_TEMPLATES.find(item => item.id === caption.style);
        const preview = galleryPreview({ caption: { ...template, text: [caption.emoji, caption.text].filter(Boolean).join(' '),
          textColor: caption.textColor, textBackground: caption.backgroundStart,
          textBackgroundStart: caption.backgroundStart, textBackgroundEnd: caption.backgroundEnd } });
        const meta = galleryMeta(caption.name, caption.featured ? `${caption.category} · Nổi bật` : caption.category);
        button.append(preview, meta);
        listen(button, 'click', () => {
          captionTools?.close();
          const template = CAPTION_TEMPLATES.find(item => item.id === caption.style);
          if (!template) return;
          update({ text: [caption.emoji, caption.text].filter(Boolean).join(' '), textTemplate: caption.id, creativeCaptionId: caption.id,
            textFont: template.textFont, textColor: caption.textColor, textStyle: template.textStyle, textBackground: caption.backgroundStart,
            textBackgroundStart: caption.backgroundStart, textBackgroundEnd: caption.backgroundEnd });
        });
        captionGroup.append(button); return button;
      });
      refs.set('creativeCaption', { buttons }); creativeMount.append(captionGroup);
    }
    if (creativeContent.frames.length) {
      creativeFrameMount.append(node('h4', 'studio-subheading studio-community-frame-heading', 'Khung của bạn'));
      const frameGroup = node('div', 'studio-frame-grid studio-community-frames');
      frameGroup.setAttribute('role', 'group'); frameGroup.setAttribute('aria-label', 'Khung ảnh từ thư viện');
      const buttons = creativeContent.frames.map(frame => {
        const button = makeButton('', 'studio-choice studio-community-frame studio-gallery-card'); button.dataset.value = frame.id;
        button.setAttribute('aria-label', `Dùng khung ${frame.name}${frame.label ? `, nhãn ${frame.label}` : ''}`);
        button.append(galleryPreview({ customFrame: frame }), galleryMeta(frame.name, frame.label || 'Khung ôm ảnh'));
        listen(button, 'click', () => update({ frame: 'custom', customFrame: { ...frame } }));
        frameGroup.append(button); return button;
      });
      refs.set('creativeFrame', { buttons }); creativeFrameMount.append(frameGroup);
    }
  }

  listen(canvas, 'pointerdown', event => {
    if (!source || disposed || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const rect = canvas.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, panX: settings.panX, panY: settings.panY, textOffsetX: settings.textOffsetX, textOffsetY: settings.textOffsetY, caption: captionDragEnabled && settings.text.trim(), ratio: outputSize / rect.width, transform: getTransform() };
    canvas.setPointerCapture(event.pointerId); canvas.classList.add('studio-dragging');
    event.preventDefault();
  });
  listen(canvas, 'pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.caption) {
      update({ textOffsetX: clamp(drag.textOffsetX + (event.clientX - drag.x) * drag.ratio / outputSize, -1, 1), textOffsetY: clamp(drag.textOffsetY + (event.clientY - drag.y) * drag.ratio / outputSize, -1, 1) });
      event.preventDefault(); return;
    }
    const x = drag.transform.slackX ? drag.panX + (event.clientX - drag.x) * drag.ratio * 2 / drag.transform.slackX : 0;
    const y = drag.transform.slackY ? drag.panY + (event.clientY - drag.y) * drag.ratio * 2 / drag.transform.slackY : 0;
    update({ panX: clamp(x, -1, 1), panY: clamp(y, -1, 1) });
    event.preventDefault();
  });
  function stopDrag(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    drag = null; canvas.classList.remove('studio-dragging');
  }
  listen(canvas, 'pointerup', stopDrag);
  listen(canvas, 'pointercancel', stopDrag);
  listen(canvas, 'lostpointercapture', () => { drag = null; canvas.classList.remove('studio-dragging'); });
  listen(canvas, 'keydown', event => {
    if (!source) return;
    const step = event.shiftKey ? .15 : .04;
    if (captionDragEnabled && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      const key = event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? 'textOffsetX' : 'textOffsetY';
      const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -step : step;
      event.preventDefault(); update({ [key]: clamp(settings[key] + delta, -1, 1) }); return;
    }
    const changes = {
      ArrowLeft: { panX: clamp(settings.panX - step, -1, 1) },
      ArrowRight: { panX: clamp(settings.panX + step, -1, 1) },
      ArrowUp: { panY: clamp(settings.panY - step, -1, 1) },
      ArrowDown: { panY: clamp(settings.panY + step, -1, 1) },
      '+': { zoom: clamp(settings.zoom + .1, 1, 3) },
      '=': { zoom: clamp(settings.zoom + .1, 1, 3) },
      '-': { zoom: clamp(settings.zoom - .1, 1, 3) },
    }[event.key];
    if (changes) { event.preventDefault(); update(changes); }
  });
  if (mount?.append && !deferControls) openTab(selectedTab);

  function destroy() {
    if (disposed) return;
    captionTools?.close();
    cancelPendingRender(); clearTimeout(finishTimer); baseCanvas = null; baseKey = '';
    disposed = true; selectedFrameLoad++; pendingFrameSelection = null; publicFrameImages.clear(); selectedFrameImage = null;
    frameObserver?.disconnect(); frameGrid = null; captionObserver?.disconnect();
    listeners.forEach(remove => remove()); root?.remove(); source = null;
    if (!hadCropClass) canvas.classList.remove('luma-studio-preview');
    canvas.classList.remove('studio-dragging', 'studio-move-caption');
    for (const [name, value] of [['tabindex', previousCanvasTabIndex], ['aria-label', previousCanvasLabel], ['title', previousCanvasTitle]]) {
      if (value === null) canvas.removeAttribute(name); else canvas.setAttribute(name, value);
    }
  }
  return { setSource, clearSource, clearFrame, openTab, reset, render, getBlob, getSettings, getNativeCaption, setFilter, setPreset: setFilter, setBoothEffect, clearBoothEffects, setText, setCaptionEditing, setFeatures, setCreativeContent, setPublicFrames, destroy };
}
