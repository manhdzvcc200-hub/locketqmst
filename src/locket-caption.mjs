const STYLE_KEYS = ['text', 'emoji', 'colors', 'textColor'];
const UNSAFE_TEXT = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const invalid = () => { throw new TypeError('Kiểu caption không hợp lệ.'); };

/** Accept only the structured caption fields understood by Locket's overlay. */
export function normalizeCaptionStyle(value, caption) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => !STYLE_KEYS.includes(key))
    || STYLE_KEYS.some(key => !Object.hasOwn(value, key))) invalid();
  if (typeof value.text !== 'string' || [...value.text].length > 200 || !value.text.trim() || UNSAFE_TEXT.test(value.text)
    || typeof value.emoji !== 'string' || value.emoji.length > 12 || UNSAFE_TEXT.test(value.emoji)
    || !Array.isArray(value.colors) || value.colors.length < 2 || value.colors.length > 5
    || Array.from(value.colors).some(color => typeof color !== 'string' || !HEX_COLOR.test(color))
    || typeof value.textColor !== 'string' || !HEX_COLOR.test(value.textColor)) invalid();
  const text = value.text.trim(), emoji = value.emoji.trim();
  if (typeof caption !== 'string' || (emoji ? `${emoji} ${text}` : text) !== caption.trim()) invalid();
  return { text, emoji, colors: value.colors.map(color => color.toUpperCase()), textColor: value.textColor.toUpperCase() };
}

export function buildCaptionOverlays(caption, style = null) {
  const normalized = normalizeCaptionStyle(style, caption);
  if (!caption) return [];
  const data = {
    // Native standard captions render as plain text. Colored custom pills use
    // Locket's static-content renderer and its custom decorative container.
    type: normalized ? 'static_content' : 'standard', text: normalized ? normalized.text : caption,
    text_color: normalized ? normalized.textColor : '#FFFFFFE6',
    max_lines: { '@type': 'type.googleapis.com/google.protobuf.Int64Value', value: normalized ? '1' : '4' },
    background: { material_blur: normalized ? 'regular' : 'ultra_thin', colors: normalized ? normalized.colors : [] },
  };
  if (normalized?.emoji) data.icon = { data: normalized.emoji, type: 'emoji' };
  return [{ overlay_type: 'caption', overlay_id: normalized ? 'caption:miss_you' : 'caption:standard', alt_text: caption, data }];
}
