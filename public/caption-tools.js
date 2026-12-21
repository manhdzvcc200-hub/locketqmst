const UNSAFE_TEXT = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const textValue = (value, label, max = 120, optional = false) => {
  if (typeof value !== 'string' || UNSAFE_TEXT.test(value) || value.length > max || (!optional && !value.trim())) {
    throw new Error(`Nhập ${label.toLocaleLowerCase('vi')} hợp lệ${max ? ` (tối đa ${max} ký tự)` : ''}.`);
  }
  return value.trim();
};

const ZODIAC = [
  ['capricorn', '♑', 'Ma Kết', 1222], ['aquarius', '♒', 'Bảo Bình', 120],
  ['pisces', '♓', 'Song Ngư', 219], ['aries', '♈', 'Bạch Dương', 321],
  ['taurus', '♉', 'Kim Ngưu', 420], ['gemini', '♊', 'Song Tử', 521],
  ['cancer', '♋', 'Cự Giải', 622], ['leo', '♌', 'Sư Tử', 723],
  ['virgo', '♍', 'Xử Nữ', 823], ['libra', '♎', 'Thiên Bình', 923],
  ['scorpio', '♏', 'Bọ Cạp', 1024], ['sagittarius', '♐', 'Nhân Mã', 1122],
];
const WEATHER = { 'Nắng': '☀️', 'Nhiều mây': '☁️', 'Mưa': '🌧️', 'Giông': '⛈️', 'Tuyết': '❄️', 'Sương mù': '🌫️' };
const nowDate = context => {
  const date = new Date(context.now ?? Date.now());
  if (!Number.isFinite(date.getTime())) throw new Error('Chưa đọc được giờ hiện tại.');
  return date;
};
function currentZodiac(date) {
  const day = (date.getMonth() + 1) * 100 + date.getDate();
  if (day >= 1222 || day < 120) return 'capricorn';
  return [...ZODIAC].reverse().find(sign => sign[3] <= day && sign[0] !== 'capricorn')?.[0] || 'capricorn';
}

/** Builds a standard text caption only; it never invents live data or an interactive overlay. */
export function buildGeneralCaption(tool, values = {}, context = {}) {
  let text;
  let overrides = {};
  if (tool === 'text' || tool === 'color') {
    text = textValue(values.text, 'Nội dung', 140);
    if (tool === 'color') {
      if (!HEX_COLOR.test(values.background || '') || !HEX_COLOR.test(values.color || '')) throw new Error('Chọn màu nền và màu chữ hợp lệ.');
      const background = values.background.toUpperCase(), color = values.color.toUpperCase();
      overrides = { textColor: color, textBackground: background, textBackgroundStart: background,
        textBackgroundEnd: background, textBackgroundColors: [background, background] };
    }
  } else if (tool === 'review') {
    const rating = Number(values.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error('Chọn điểm đánh giá từ 1 đến 5.');
    text = `⭐ ${textValue(values.subject, 'Tên mục đánh giá', 110)} · ${rating}/5`;
  } else if (tool === 'music') {
    const song = textValue(values.song, 'Tên bài hát', 85), artist = textValue(values.artist ?? '', 'Nghệ sĩ', 40, true);
    text = `🎵 ${song}${artist ? ` — ${artist}` : ''}`;
  } else if (tool === 'location') {
    text = `📍 ${textValue(values.place, 'Địa điểm', 120)}`;
  } else if (tool === 'weather') {
    if (typeof values.temperature !== 'string' || !values.temperature.trim()) throw new Error('Nhập nhiệt độ tại chỗ bạn.');
    const temperature = Number(values.temperature);
    if (!Number.isFinite(temperature) || temperature < -100 || temperature > 70 || !Object.hasOwn(WEATHER, values.condition)) throw new Error('Nhập nhiệt độ từ −100 đến 70°C và chọn thời tiết.');
    text = `${WEATHER[values.condition]} ${Math.round(temperature * 10) / 10}°C · ${values.condition}`;
  } else if (tool === 'time') {
    text = `🕒 ${new Intl.DateTimeFormat('vi-VN', { hour: 'numeric', minute: '2-digit', hour12: true }).format(nowDate(context))}`;
  } else if (tool === 'streak') {
    const count = context.streak?.currentCount;
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('Chưa có dữ liệu chuỗi. Mở mục Chuỗi rồi thử lại.');
    text = `🔥 ${count} ngày chuỗi QMST${context.streak.isPartial ? ' · lịch sử đã tải' : ''}`;
  } else if (tool === 'zodiac') {
    const sign = ZODIAC.find(item => item[0] === values.sign);
    if (!sign) throw new Error('Chọn cung hoàng đạo.');
    text = `${sign[1]} Mùa ${sign[2]}`;
  } else if (tool === 'quote') {
    const quote = textValue(values.quote, 'Trích dẫn', 100), author = textValue(values.author ?? '', 'Tác giả', 28, true);
    text = `❝ ${quote}${author ? ` — ${author}` : ''}`;
  } else if (tool === 'news') {
    text = `Tin nóng · ${textValue(values.headline, 'Tiêu đề', 120)}`;
  } else if (tool === 'poll') {
    text = `👍 ${textValue(values.question, 'Câu hỏi', 120)}`;
  } else throw new Error('Công cụ caption chưa được hỗ trợ.');
  if (text.length > 140) throw new Error('Caption cần tối đa 140 ký tự. Hãy rút ngắn nội dung.');
  return { text, overrides };
}

const TITLES = { text: 'Văn bản', color: 'Màu sắc', review: 'Review', music: 'Đang phát', location: 'Vị trí',
  weather: 'Thời tiết', time: 'Giờ hiện tại', streak: 'Chuỗi của bạn', zodiac: 'Cung hoàng đạo', quote: 'Trích dẫn', news: 'Tin nóng', poll: 'Câu hỏi cho bạn bè' };
const NOTES = {
  music: 'Nhập tên bài hát và nghệ sĩ. Caption hiển thị tên bài, không phát âm thanh.',
  location: 'Nhập địa điểm bạn muốn chia sẻ. Vị trí không được tự động theo dõi.',
  weather: 'Nhập nhiệt độ và thời tiết tại chỗ bạn. Đây là thông tin bạn tự chọn.',
  poll: 'Bình chọn tương tác trên Locket chưa được hỗ trợ. Bạn có thể đăng câu hỏi để bạn bè trả lời bằng tin nhắn.',
};

/** Mount an inline editor in the caption panel. No network, permission or account writes occur here. */
export function mountCaptionTools({ mount, onApply, getText = () => '', getStreak = () => null, notify = () => {} } = {}) {
  if (!mount?.ownerDocument || typeof onApply !== 'function') throw new TypeError('Cần vùng nhập caption và thao tác áp dụng.');
  const document = mount.ownerDocument;
  const node = (tag, className, text) => {
    const result = document.createElement(tag);
    if (className) result.className = className;
    if (text !== undefined) result.textContent = text;
    return result;
  };
  function close() { mount.hidden = true; mount.replaceChildren(); }
  function open(preset) {
    const tool = preset?.tool;
    if (!Object.hasOwn(TITLES, tool)) return false;
    close();
    if (tool === 'time' || tool === 'streak') {
      try {
        const result = buildGeneralCaption(tool, {}, { now: Date.now(), streak: getStreak() });
        onApply(result.text, result.overrides);
        notify(tool === 'time' ? 'Đã thêm giờ hiện tại.' : 'Đã thêm chuỗi QMST từ lịch sử đã tải.');
      } catch (error) { notify(error.message, true); }
      return true;
    }
    mount.hidden = false;
    const panel = node('section', 'caption-tool-panel');
    const title = node('h4', 'caption-tool-title', TITLES[tool]);
    panel.append(title);
    if (NOTES[tool]) panel.append(node('p', 'caption-tool-note', NOTES[tool]));
    const form = node('form', 'caption-tool-form'); form.noValidate = true;
    const fields = new Map();
    function field(name, label, { value = '', type = 'text', max = 120, options, multiline = false, optional = false } = {}) {
      const wrap = node('label', 'caption-tool-field'); wrap.append(node('span', '', label));
      const input = node(options ? 'select' : multiline ? 'textarea' : 'input');
      if (options) for (const [key, text] of options) { const option = node('option', '', text); option.value = key; input.append(option); }
      else { if (!multiline) input.type = type; input.maxLength = max; }
      input.name = name; input.value = value; input.required = !optional;
      if (multiline) input.rows = 2;
      if (type === 'number') { input.min = '-100'; input.max = '70'; input.step = '.1'; input.inputMode = 'decimal'; }
      wrap.append(input); form.append(wrap); fields.set(name, input); return input;
    }
    const currentText = getText() || '';
    if (tool === 'text' || tool === 'color') field('text', 'Nội dung caption', { value: currentText, max: 140, multiline: true });
    if (tool === 'color') {
      field('background', 'Màu nền', { value: HEX_COLOR.test(preset.backgroundStart || '') ? preset.backgroundStart : '#2B2B2E', type: 'color' });
      field('color', 'Màu chữ', { value: HEX_COLOR.test(preset.textColor || '') ? preset.textColor : '#FFFFFF', type: 'color' });
    }
    if (tool === 'review') {
      field('subject', 'Bạn đang review gì?', { max: 110 });
      field('rating', 'Điểm đánh giá', { value: '5', options: [1, 2, 3, 4, 5].map(value => [String(value), `${value}/5`]) });
    }
    if (tool === 'music') { field('song', 'Tên bài hát', { max: 85 }); field('artist', 'Nghệ sĩ (không bắt buộc)', { max: 40, optional: true }); }
    if (tool === 'location') field('place', 'Địa điểm bạn muốn chia sẻ');
    if (tool === 'weather') {
      field('temperature', 'Nhiệt độ (°C)', { type: 'number' });
      field('condition', 'Thời tiết', { value: 'Nắng', options: Object.entries(WEATHER).map(([name, emoji]) => [name, `${emoji} ${name}`]) });
    }
    if (tool === 'zodiac') field('sign', 'Cung hoàng đạo', { value: currentZodiac(new Date()), options: ZODIAC.map(([key, emoji, name]) => [key, `${emoji} ${name}`]) });
    if (tool === 'quote') { field('quote', 'Trích dẫn', { max: 100, multiline: true }); field('author', 'Tác giả (không bắt buộc)', { max: 28, optional: true }); }
    if (tool === 'news') field('headline', 'Tiêu đề của bạn');
    if (tool === 'poll') field('question', 'Câu hỏi để bạn bè trả lời', { multiline: true });
    const error = node('p', 'caption-tool-error'); error.setAttribute('role', 'alert'); error.hidden = true;
    const actions = node('div', 'caption-tool-actions');
    const submit = node('button', 'caption-tool-submit', 'Thêm vào ảnh'); submit.type = 'submit';
    const cancel = node('button', 'caption-tool-cancel', 'Huỷ'); cancel.type = 'button'; cancel.addEventListener('click', close);
    actions.append(submit, cancel); form.append(error, actions); panel.append(form); mount.append(panel);
    form.addEventListener('submit', event => {
      event.preventDefault();
      try {
        const values = Object.fromEntries([...fields].map(([key, input]) => [key, input.value]));
        const result = buildGeneralCaption(tool, values, { now: Date.now(), streak: getStreak() });
        onApply(result.text, result.overrides); close();
      } catch (failure) { error.textContent = failure.message; error.hidden = false; }
    });
    fields.values().next().value?.focus();
    return true;
  }
  close();
  return { open, close };
}
