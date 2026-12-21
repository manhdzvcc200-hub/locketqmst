const layouts = Object.freeze({
  grid: Object.freeze({ label: 'Lưới 2 × 2' }),
  strip: Object.freeze({ label: 'Dải ảnh 4 khung' }),
});

export const PHOTOBOOTH_THEMES = Object.freeze([
  { id: 'original', name: 'Nắng nguyên bản', background: '#fff8e8', accent: '#f4d879', textColor: '#725d35', paper: '#ffffff', motif: 'original', gap: .018, footer: 0 },
  { id: 'cinema', name: 'Cuộn phim', background: '#222321', accent: '#d7af65', textColor: '#efe7d4', paper: '#393b35', motif: 'film', gap: .024, footer: .09 },
  { id: 'scrapbook', name: 'Sổ lưu niệm', background: '#eadfca', accent: '#a68c68', textColor: '#544333', paper: '#fff9ec', motif: 'tape', gap: .04, footer: .105 },
  { id: 'sweetheart', name: 'Tim bé xíu', background: '#fae9e9', accent: '#c77b89', textColor: '#794252', paper: '#fff8f4', motif: 'heart', gap: .028, footer: .115 },
  { id: 'ribbon', name: 'Nơ hồng', background: '#f9e9ee', accent: '#bb7891', textColor: '#75465e', paper: '#fff9fb', motif: 'bow', gap: .032, footer: .12 },
  { id: 'postcard', name: 'Bưu thiếp', background: '#f7f0df', accent: '#9d6957', textColor: '#5c5143', paper: '#fffaf0', motif: 'postcard', gap: .025, footer: .13 },
  { id: 'checker', name: 'Ô cờ bơ', background: '#fff3d1', accent: '#d9be72', textColor: '#74602e', paper: '#fffdf1', motif: 'checker', gap: .022, footer: .095 },
  { id: 'starlight', name: 'Đêm đầy sao', background: '#28374d', accent: '#d8cda5', textColor: '#f8efcf', paper: '#42516a', motif: 'star', gap: .026, footer: .11 },
  { id: 'cloud', name: 'Mây tháng tư', background: '#dfedf2', accent: '#9ebfce', textColor: '#466c80', paper: '#f9fdff', motif: 'cloud', gap: .035, footer: .1 },
  { id: 'botanical', name: 'Một nhành lá', background: '#e7eddf', accent: '#8fa17b', textColor: '#526643', paper: '#fcfdf7', motif: 'leaf', gap: .03, footer: .115 },
  { id: 'gallery', name: 'Phòng ảnh', background: '#f3eee8', accent: '#b1a599', textColor: '#5b5148', paper: '#fffefd', motif: 'minimal', gap: .05, footer: .135 },
  { id: 'confetti', name: 'Ngày vui', background: '#fff1df', accent: '#ce9279', textColor: '#855840', paper: '#fffcf4', motif: 'confetti', gap: .035, footer: .1 },
].map(theme => Object.freeze(theme)));

function polygon(context, points, fill = true) {
  context.beginPath(); context.moveTo(...points[0]);
  points.slice(1).forEach(point => context.lineTo(...point)); context.closePath();
  fill ? context.fill() : context.stroke();
}
function heart(context, x, y, radius) {
  context.beginPath(); context.moveTo(x, y + radius);
  context.bezierCurveTo(x - radius * 1.9, y - radius * .1, x - radius, y - radius * 1.5, x, y - radius * .45);
  context.bezierCurveTo(x + radius, y - radius * 1.5, x + radius * 1.9, y - radius * .1, x, y + radius); context.fill();
}
function drawThemePattern(context, theme, size, cells) {
  context.save(); context.beginPath(); context.rect(0, 0, size, size);
  // Cut photo windows out of the drawing region. Decoration never covers a face.
  cells.forEach(cell => context.rect(cell.x, cell.y, cell.width, cell.height)); context.clip('evenodd');
  context.fillStyle = theme.accent; context.strokeStyle = theme.accent; context.lineWidth = size * .0017;
  const step = size * .085, dot = size * .007;
  if (theme.motif === 'film') {
    for (let i = 0; i < 14; i++) {
      const y = size * .019 + i * size * .071;
      context.fillRect(size * .018, y, size * .022, size * .034);
      context.fillRect(size * .96, y, size * .022, size * .034);
    }
  } else if (theme.motif === 'tape') {
    context.globalAlpha = .48;
    cells.forEach(({ x, y, width }) => {
      polygon(context, [[x - size * .018, y - size * .025], [x + width * .28, y - size * .012], [x + width * .27, y + size * .018], [x - size * .019, y + size * .005]]);
      polygon(context, [[x + width * .72, y - size * .012], [x + width + size * .019, y - size * .025], [x + width + size * .018, y + size * .005], [x + width * .73, y + size * .018]]);
    });
  } else if (theme.motif === 'postcard') {
    context.strokeRect(size * .016, size * .016, size * .968, size * .968);
    context.strokeRect(size * .023, size * .023, size * .954, size * .954);
    context.setLineDash([size * .006, size * .004]); context.strokeRect(size * .87, size * .897, size * .074, size * .065); context.setLineDash([]);
    for (let i = 0; i < 3; i++) { context.beginPath(); context.moveTo(size * .06, size * (.91 + i * .014)); context.lineTo(size * .24, size * (.91 + i * .014)); context.stroke(); }
  } else if (theme.motif === 'minimal') {
    context.strokeRect(size * .025, size * .025, size * .95, size * .95);
    context.fillRect(size * .45, size * .9, size * .1, size * .002);
  } else {
    for (let row = 0; row < 13; row++) for (let col = 0; col < 13; col++) {
      const x = step * col + step * (row % 2 ? .4 : .12), y = step * row + step * .25;
      context.globalAlpha = theme.motif === 'checker' ? .45 : .5;
      if (theme.motif === 'checker') { if ((row + col) % 2 === 0) context.fillRect(col * step, row * step, step, step); }
      else if (theme.motif === 'heart') heart(context, x, y, dot);
      else if (theme.motif === 'bow') {
        polygon(context, [[x, y], [x - dot * 2, y - dot], [x - dot * 2, y + dot]]);
        polygon(context, [[x, y], [x + dot * 2, y - dot], [x + dot * 2, y + dot]]);
        polygon(context, [[x, y], [x - dot, y + dot * 2.6], [x + dot * .4, y + dot * 1.9]]);
      } else if (theme.motif === 'star') {
        polygon(context, Array.from({ length: 8 }, (_, i) => { const angle = Math.PI * i / 4; const r = dot * (i % 2 ? .35 : 1.5); return [x + Math.cos(angle) * r, y + Math.sin(angle) * r]; }));
      } else if (theme.motif === 'cloud') {
        context.beginPath(); context.arc(x - dot, y, dot, 0, Math.PI * 2); context.arc(x, y - dot * .7, dot * 1.3, 0, Math.PI * 2); context.arc(x + dot * 1.3, y, dot, 0, Math.PI * 2); context.fill();
      } else if (theme.motif === 'leaf') {
        context.beginPath(); context.moveTo(x - dot, y + dot * 1.3); context.quadraticCurveTo(x - dot * 2, y - dot * 1.6, x + dot, y - dot * 1.3); context.quadraticCurveTo(x + dot * 1.7, y + dot * .7, x - dot, y + dot * 1.3); context.fill();
      } else if (theme.motif === 'confetti') {
        context.save(); context.translate(x, y); context.rotate((col % 3 - 1) * .6);
        context.fillRect(-dot * .3, -dot, dot * .6, dot * 2); context.restore();
      }
    }
  }
  context.restore();
}

function drawTheme(context, frames, { theme, layout, size, label }) {
  const margin = size * .046, gap = size * theme.gap, footer = size * theme.footer;
  let cells;
  if (layout === 'grid') {
    const side = (size - margin * 2 - footer - gap) / 2, left = (size - side * 2 - gap) / 2;
    cells = frames.map((frame, index) => ({ x: left + index % 2 * (side + gap), y: margin + Math.floor(index / 2) * (side + gap), width: side, height: side }));
  } else {
    const width = size * .44, height = (size - margin * 2 - footer - gap * 3) / 4;
    cells = frames.map((frame, index) => ({ x: (size - width) / 2, y: margin + index * (height + gap), width, height }));
  }
  context.fillStyle = theme.background; context.fillRect(0, 0, size, size);
  const border = size * .007;
  cells.forEach((cell, index) => {
    context.fillStyle = theme.paper; context.fillRect(cell.x - border, cell.y - border, cell.width + border * 2, cell.height + border * 2);
    drawCover(context, frames[index], cell.x, cell.y, cell.width, cell.height);
  });
  drawThemePattern(context, theme, size, cells);
  const labelY = size - margin - footer / 2;
  context.save(); context.fillStyle = theme.background;
  context.fillRect(size * .16, labelY - footer * .25, size * .68, footer * .5);
  context.fillStyle = theme.textColor; context.textAlign = 'center'; context.textBaseline = 'middle';
  context.font = `${Math.max(9, size * .021)}px ${theme.motif === 'film' ? 'monospace' : theme.motif === 'postcard' ? 'Georgia, serif' : 'Arial, sans-serif'}`;
  context.fillText(label || 'four little moments', size / 2, labelY, size * .66); context.restore();
}

export function movePhotoboothFrame(frames, from, offset) {
  if (!Array.isArray(frames) || !Number.isInteger(from) || !Number.isInteger(offset)) return frames;
  const to = from + offset;
  if (from < 0 || from >= frames.length || to < 0 || to >= frames.length) return frames;
  const reordered = [...frames];
  [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
  return reordered;
}

function drawCover(context, source, x, y, width, height) {
  const sourceWidth = source?.width || source?.videoWidth || source?.naturalWidth;
  const sourceHeight = source?.height || source?.videoHeight || source?.naturalHeight;
  if (!(sourceWidth > 0 && sourceHeight > 0)) throw new Error('Một khung ảnh chưa sẵn sàng.');
  const sourceRatio = sourceWidth / sourceHeight, targetRatio = width / height;
  let sx = 0, sy = 0, sw = sourceWidth, sh = sourceHeight;
  if (sourceRatio > targetRatio) { sw = sourceHeight * targetRatio; sx = (sourceWidth - sw) / 2; }
  else { sh = sourceWidth / targetRatio; sy = (sourceHeight - sh) / 2; }
  context.drawImage(source, sx, sy, sw, sh, x, y, width, height);
}

/** Compose the four retained camera frames into an editable, square export. */
export function composePhotobooth(frames, { layout = 'grid', theme = 'original', label = '', size = 1024, createCanvas } = {}) {
  if (!Array.isArray(frames) || frames.length !== 4) throw new Error('Photobooth cần đủ bốn khung hình.');
  if (!Object.hasOwn(layouts, layout)) throw new Error('Bố cục photobooth chưa được hỗ trợ.');
  if (!Number.isInteger(size) || size < 256 || size > 2048) throw new Error('Kích thước photobooth chưa hợp lệ.');
  const canvas = createCanvas ? createCanvas() : document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Trình duyệt chưa mở được photobooth.');
  const selectedTheme = PHOTOBOOTH_THEMES.find(item => item.id === theme) || PHOTOBOOTH_THEMES[0];
  const footerLabel = typeof label === 'string' ? [...label.replace(/[\r\n\t]/g, ' ').trim()].slice(0, 80).join('') : '';
  if (selectedTheme.id !== 'original') { drawTheme(context, frames, { theme: selectedTheme, layout, size, label: footerLabel }); return canvas; }
  context.fillStyle = '#fff8e8'; context.fillRect(0, 0, size, size);

  if (layout === 'grid') {
    const margin = size * .035, gap = size * .018;
    const side = (size - margin * 2 - gap) / 2;
    frames.forEach((frame, index) => {
      const x = margin + (index % 2) * (side + gap);
      const y = margin + Math.floor(index / 2) * (side + gap);
      context.fillStyle = '#ffffff'; context.fillRect(x - gap / 3, y - gap / 3, side + gap * 2 / 3, side + gap * 2 / 3);
      drawCover(context, frame, x, y, side, side);
    });
    return canvas;
  }

  const filmWidth = size * .56, filmX = (size - filmWidth) / 2;
  const filmTop = size * .045, cellGap = size * .012, cellHeight = (size - filmTop * 2 - cellGap * 3) / 4;
  context.fillStyle = '#f4d879'; context.fillRect(filmX, 0, filmWidth, size);
  context.fillStyle = '#725d35';
  for (let index = 0; index < 12; index++) {
    const y = size * .025 + index * size * .082;
    context.fillRect(filmX + size * .016, y, size * .022, size * .038);
    context.fillRect(filmX + filmWidth - size * .038, y, size * .022, size * .038);
  }
  frames.forEach((frame, index) => {
    const x = filmX + size * .055, y = filmTop + index * (cellHeight + cellGap);
    const width = filmWidth - size * .11;
    context.fillStyle = '#fffdf5'; context.fillRect(x - size * .009, y - size * .009, width + size * .018, cellHeight + size * .018);
    drawCover(context, frame, x, y, width, cellHeight);
  });
  return canvas;
}

export const PHOTOBOOTH_LAYOUTS = layouts;

const analyzedAssetWindows = new WeakMap();
const assetDimensions = image => ({ width: image?.naturalWidth || image?.videoWidth || image?.width, height: image?.naturalHeight || image?.videoHeight || image?.height });
function assetCanvas(createCanvas, width, height) {
  const canvas = createCanvas ? createCanvas() : document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  if (!canvas.getContext('2d')) throw new Error('Trình duyệt chưa mở được photobooth.');
  return canvas;
}

/** Find enclosed photo windows, including a card's smaller portrait; exterior alpha is never a window. */
export function analyzePhotoboothWindows(image, { createCanvas, expectedCount = null } = {}) {
  if (expectedCount !== null && (!Number.isInteger(expectedCount) || expectedCount < 2 || expectedCount > 8)) throw new Error('Số ô ảnh Photobooth cần từ 2 đến 8.');
  const { width: sourceWidth, height: sourceHeight } = assetDimensions(image);
  if (!(sourceWidth > 0 && sourceHeight > 0)) throw new Error('Ảnh khung Photobooth chưa sẵn sàng.');
  const ratio = Math.min(192 / sourceWidth, 1536 / sourceHeight);
  const width = Math.max(1, Math.round(sourceWidth * ratio)), height = Math.max(1, Math.round(sourceHeight * ratio));
  const probe = assetCanvas(createCanvas, width, height), context = probe.getContext('2d');
  context.drawImage(image, 0, 0, width, height);
  let pixels;
  try { pixels = context.getImageData(0, 0, width, height).data; }
  catch { throw new Error('Không đọc được lớp trong suốt của khung Photobooth.'); }
  const labels = new Int32Array(width * height), queue = new Int32Array(width * height), components = [];
  let nextLabel = 0;
  for (let seed = 0; seed < labels.length; seed++) {
    if (labels[seed] || pixels[seed * 4 + 3] > 96) continue;
    const label = ++nextLabel;
    let head = 0, tail = 1, minX = width, minY = height, maxX = 0, maxY = 0, edgeMask = 0;
    queue[0] = seed; labels[seed] = label;
    while (head < tail) {
      const point = queue[head++], x = point % width, y = Math.floor(point / width);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      if (x === 0) edgeMask |= 1;
      if (x === width - 1) edgeMask |= 2;
      if (y === 0) edgeMask |= 4;
      if (y === height - 1) edgeMask |= 8;
      for (const neighbor of [x > 0 ? point - 1 : -1, x < width - 1 ? point + 1 : -1, y > 0 ? point - width : -1, y < height - 1 ? point + width : -1]) {
        if (neighbor < 0 || labels[neighbor] || pixels[neighbor * 4 + 3] > 96) continue;
        labels[neighbor] = label; queue[tail++] = neighbor;
      }
    }
    const componentWidth = maxX - minX + 1, componentHeight = maxY - minY + 1;
    // Open-ended film strips can meet the top or bottom; both side rails still enclose the photo.
    const openFilmWindow = (edgeMask === 4 || edgeMask === 8) && componentWidth < width * .9 && tail / (componentWidth * componentHeight) > .9;
    if ((!edgeMask || openFilmWindow) && tail >= width * height * .004 && componentWidth >= width * .12 && componentHeight >= height * .035) {
      components.push({ label, labels: [label], area: tail, minX, minY, maxX, maxY });
    }
  }
  const largest = Math.max(0, ...components.map(component => component.area));
  const major = components.filter(component => component.area >= largest * .08);
  // Drawings over a photo can divide its alpha into separate islands. Overlapping
  // bounds belong to the same photo; retain all labels so its mask stays exact.
  for (let a = 0; a < major.length; a++) for (let b = a + 1; b < major.length;) {
    const first = major[a], second = major[b];
    const overlapWidth = Math.min(first.maxX, second.maxX) - Math.max(first.minX, second.minX) + 1;
    const overlapHeight = Math.min(first.maxY, second.maxY) - Math.max(first.minY, second.minY) + 1;
    const smallerBounds = Math.min((first.maxX - first.minX + 1) * (first.maxY - first.minY + 1), (second.maxX - second.minX + 1) * (second.maxY - second.minY + 1));
    if (overlapWidth > 0 && overlapHeight > 0 && overlapWidth * overlapHeight >= smallerBounds * .15) {
      first.minX = Math.min(first.minX, second.minX); first.minY = Math.min(first.minY, second.minY);
      first.maxX = Math.max(first.maxX, second.maxX); first.maxY = Math.max(first.maxY, second.maxY);
      first.area += second.area; first.labels.push(...second.labels); major.splice(b, 1); b = a + 1;
    } else b++;
  }
  if (major.length < 2 || major.length > 8 || (expectedCount !== null && major.length !== expectedCount)) throw new Error(expectedCount === null
    ? 'Khung Photobooth cần từ 2 đến 8 ô ảnh trong suốt, tách riêng nhau.'
    : `Khung Photobooth cần đúng ${expectedCount} ô ảnh trong suốt, tách riêng nhau.`);
  major.sort((a, b) => a.minY - b.minY || a.minX - b.minX);
  const rows = [];
  for (const component of major) {
    const row = rows.find(items => Math.abs((items[0].minY + items[0].maxY - component.minY - component.maxY) / 2) < Math.min(items[0].maxY - items[0].minY + 1, component.maxY - component.minY + 1) * .45);
    if (row) row.push(component); else rows.push([component]);
  }
  const ordered = rows.flatMap(row => row.sort((a, b) => a.minX - b.minX));
  const windows = ordered.map(component => ({ x: component.minX / width, y: component.minY / height, width: (component.maxX - component.minX + 1) / width, height: (component.maxY - component.minY + 1) / height }));
  analyzedAssetWindows.set(windows, { image, width, height, labels, components: ordered });
  return windows;
}

/** Fill each actual alpha window, retaining the complete PNG and its native proportions. */
export function composePhotoboothAsset(frames, { image, windows, size = 1024, shape = 'square', createCanvas } = {}) {
  if (!Array.isArray(frames) || frames.length < 2 || frames.length > 8) throw new Error('Photobooth cần từ 2 đến 8 khung hình.');
  if (!Number.isInteger(size) || size < 256 || size > 2048) throw new Error('Kích thước photobooth chưa hợp lệ.');
  if (!['square', 'original'].includes(shape)) throw new Error('Tỷ lệ xuất Photobooth chưa được hỗ trợ.');
  const { width: sourceWidth, height: sourceHeight } = assetDimensions(image);
  if (!(sourceWidth > 0 && sourceHeight > 0)) throw new Error('Ảnh khung Photobooth chưa sẵn sàng.');
  let analysis = windows && analyzedAssetWindows.get(windows);
  if (!analysis || analysis.image !== image) {
    const detected = analyzePhotoboothWindows(image, { createCanvas, expectedCount: frames.length });
    analysis = analyzedAssetWindows.get(detected);
    if (windows !== undefined) {
      if (!Array.isArray(windows) || windows.length !== frames.length || windows.some((window, index) => ['x', 'y', 'width', 'height'].some(key => !Number.isFinite(window?.[key]) || Math.abs(window[key] - detected[index][key]) > .025))) {
        throw new Error('Các ô ảnh không khớp với khung Photobooth.');
      }
    }
    windows = detected;
  }
  if (analysis.components.length !== frames.length) throw new Error(`Photobooth cần đủ ${analysis.components.length} khung hình cho mẫu này.`);
  const scale = shape === 'square' ? Math.min(size / sourceWidth, size / sourceHeight) : Math.min(Math.min(size, 1024) / sourceWidth, Math.min(size * 2, 2048) / sourceHeight);
  const overlayWidth = Math.max(1, Math.round(sourceWidth * scale)), overlayHeight = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = assetCanvas(createCanvas, shape === 'square' ? size : overlayWidth, shape === 'square' ? size : overlayHeight);
  const context = canvas.getContext('2d'), left = (canvas.width - overlayWidth) / 2, top = (canvas.height - overlayHeight) / 2;
  if (shape === 'square') { context.fillStyle = '#181816'; context.fillRect(0, 0, canvas.width, canvas.height); }
  const overlay = assetCanvas(createCanvas, overlayWidth, overlayHeight), overlayContext = overlay.getContext('2d');
  overlayContext.drawImage(image, 0, 0, overlayWidth, overlayHeight);
  const alpha = overlayContext.getImageData(0, 0, overlayWidth, overlayHeight).data;
  analysis.components.forEach((component, index) => {
    // Expand just enough to recover antialiased edges missed by the low-resolution threshold.
    const x = Math.max(0, Math.floor((component.minX - 1) / analysis.width * overlayWidth));
    const y = Math.max(0, Math.floor((component.minY - 1) / analysis.height * overlayHeight));
    const right = Math.min(overlayWidth, Math.ceil((component.maxX + 2) / analysis.width * overlayWidth));
    const bottom = Math.min(overlayHeight, Math.ceil((component.maxY + 2) / analysis.height * overlayHeight));
    const layer = assetCanvas(createCanvas, right - x, bottom - y), layerContext = layer.getContext('2d');
    const mask = layerContext.createImageData(layer.width, layer.height);
    for (let py = 0; py < layer.height; py++) for (let px = 0; px < layer.width; px++) {
      const gx = x + px, gy = y + py;
      const coarseX = Math.floor((gx + .5) / overlayWidth * analysis.width), coarseY = Math.floor((gy + .5) / overlayHeight * analysis.height);
      let belongs = false;
      for (let dy = -1; dy <= 1 && !belongs; dy++) for (let dx = -1; dx <= 1 && !belongs; dx++) {
        const cx = coarseX + dx, cy = coarseY + dy;
        belongs = cx >= 0 && cx < analysis.width && cy >= 0 && cy < analysis.height && component.labels.includes(analysis.labels[cy * analysis.width + cx]);
      }
      // The PNG supplies fractional edge alpha once, when painted above this photo.
      if (belongs && alpha[(gy * overlayWidth + gx) * 4 + 3] < 255) mask.data[(py * layer.width + px) * 4 + 3] = 255;
    }
    layerContext.putImageData(mask, 0, 0);
    layerContext.globalCompositeOperation = 'source-in';
    drawCover(layerContext, frames[index], 0, 0, layer.width, layer.height);
    layerContext.globalCompositeOperation = 'source-over';
    context.drawImage(layer, left + x, top + y);
  });
  context.drawImage(overlay, left, top);
  return canvas;
}
