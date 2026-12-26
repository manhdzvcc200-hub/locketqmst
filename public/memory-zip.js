import { effectiveMembershipTier } from './membership.js';
import { decodeUploadImage, ownRecapImageUrl, readMemoryImage } from './locket-image.js';

const encoder = new TextEncoder();
const MAX_BYTES = 150 * 1024 * 1024;
const crcTable = new Uint32Array(256).map((_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function zipDate(value) {
  const date = value instanceof Date && Number.isFinite(value.getTime()) ? value : new Date();
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  return { time: date.getHours() << 11 | date.getMinutes() << 5 | Math.floor(date.getSeconds() / 2), date: (year - 1980) << 9 | (date.getMonth() + 1) << 5 | date.getDate() };
}
/** Small, standards-compliant ZIP using stored entries; image files are already compressed. */
export function buildStoredZip(entries) {
  if (!Array.isArray(entries) || entries.length > 1001) throw new Error('Album vượt giới hạn 1.000 ảnh. Hãy chọn một tháng.');
  const chunks = [], central = [], names = new Set(); let offset = 0, total = 0;
  for (const entry of entries) {
    const name = String(entry.name || '');
    if (!name || name.startsWith('/') || name.includes('\\') || name.split('/').some(part => !part || part === '.' || part === '..') || /[\u0000-\u001f]/.test(name) || names.has(name)) throw new Error('Tên tệp trong album chưa hợp lệ.');
    names.add(name);
    const filename = encoder.encode(name), bytes = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes);
    total += bytes.byteLength;
    if (total > MAX_BYTES || filename.length > 65535) throw new Error('Album vượt 150 MB. Hãy xuất từng tháng.');
    const stamp = zipDate(entry.modifiedAt), crc = crc32(bytes);
    const header = new Uint8Array(30 + filename.length), data = new DataView(header.buffer);
    data.setUint32(0, 0x04034b50, true); data.setUint16(4, 20, true); data.setUint16(6, 0x0800, true);
    data.setUint16(10, stamp.time, true); data.setUint16(12, stamp.date, true); data.setUint32(14, crc, true);
    data.setUint32(18, bytes.length, true); data.setUint32(22, bytes.length, true); data.setUint16(26, filename.length, true); header.set(filename, 30);
    const directory = new Uint8Array(46 + filename.length), index = new DataView(directory.buffer);
    index.setUint32(0, 0x02014b50, true); index.setUint16(4, 20, true); index.setUint16(6, 20, true); index.setUint16(8, 0x0800, true);
    index.setUint16(12, stamp.time, true); index.setUint16(14, stamp.date, true); index.setUint32(16, crc, true);
    index.setUint32(20, bytes.length, true); index.setUint32(24, bytes.length, true); index.setUint16(28, filename.length, true); index.setUint32(42, offset, true); directory.set(filename, 46);
    chunks.push(header, bytes); central.push(directory); offset += header.length + bytes.length;
  }
  const centralSize = central.reduce((sum, bytes) => sum + bytes.length, 0), footer = new Uint8Array(22), end = new DataView(footer.buffer);
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, footer], { type: 'application/zip' });
}
function abort(signal) { if (signal?.aborted) throw signal.reason || new DOMException('Đã hủy xuất album.', 'AbortError'); }
async function downloadPhoto(url, direct, { fetchImpl, signal, remaining, number }) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, direct ? 8000 : 25000);
  let response;
  try {
    abort(signal);
    response = await fetchImpl(url, { mode: direct ? 'cors' : 'same-origin', credentials: direct ? 'omit' : 'same-origin',
      redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', signal: controller.signal });
    abort(signal);
    if (response.status === 429) throw new Error('Tạm thời chưa tải thêm được ảnh. Hãy thử lại sau ít phút.');
    if (direct) {
      if (!response.ok) return {};
      const { bytes, type } = await readMemoryImage(response);
      return bytes ? { blob: new Blob([bytes], { type }) } : {};
    }
    if (!response.ok || !/^image\/(jpeg|png|webp)(?:;|$)/i.test(response.headers.get('content-type') || ''))
      throw new Error(`Chưa tải được ảnh ${number}. Album chưa được xuất; thử lại sau.`);
    if (Number(response.headers.get('content-length')) > remaining) throw new Error('Album vượt 150 MB. Hãy xuất từng tháng.');
    return { blob: await response.blob() };
  } catch (error) {
    abort(signal);
    // A blocked connection affects the whole album. A bad object affects just one photo.
    if (direct && response?.status !== 429) {
      if (controller.signal.aborted) return { timedOut: true };
      return { skipDirect: !response };
    }
    if (controller.signal.aborted) throw new Error('Tải ảnh mất quá nhiều thời gian. Hãy thử lại sau.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    cancel();
  }
}
async function addCaption(blob, caption) {
  if (!caption) return blob;
  const decoded = await decodeUploadImage(blob);
  try {
    const image = decoded.image, width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d'); if (!context) throw new Error('Chưa mở được công cụ giữ caption.');
    context.drawImage(image, 0, 0); const fontSize = Math.max(16, Math.round(width / 34));
    context.font = `600 ${fontSize}px sans-serif`; context.textAlign = 'center';
    const words = String(caption).slice(0, 1000).split(/\s+/), lines = []; let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && context.measureText(next).width > width * .88) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    const shown = lines.slice(0, 5), lineHeight = fontSize * 1.4, area = shown.length * lineHeight + fontSize;
    context.fillStyle = 'rgba(0,0,0,.66)'; context.fillRect(0, height - area, width, area); context.fillStyle = '#fff';
    shown.forEach((text, index) => context.fillText(text, width / 2, height - area + fontSize * 1.3 + index * lineHeight, width * .9));
    return await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Chưa giữ được caption trên ảnh.')), 'image/jpeg', .94));
  } finally { decoded.release(); }
}
export async function exportMemories({ api, ownerId, year, month, tier, preserveCaption = false, onProgress = () => {}, signal, fetchImpl = fetch } = {}) {
  if (!Number.isInteger(year) || year < 2015 || year > 2100 || month != null && (!Number.isInteger(month) || month < 1 || month > 12)) throw new Error('Chọn tháng hoặc năm hợp lệ.');
  if (effectiveMembershipTier({ tier }) !== 'gold') throw new Error('Album ZIP dành cho thành viên Gold.');
  const moments = [], ids = new Set(), cursors = new Set(); let cursor, complete = false;
  for (let page = 0; page < 100; page++) {
    abort(signal);
    const query = new URLSearchParams({ year: String(year) });
    if (month != null) query.set('month', String(month));
    if (ownerId) query.set('direct', '1');
    if (cursor) query.set('cursor', cursor);
    onProgress(`Đang tìm ảnh ${month ? `tháng ${month}/` : 'năm '}${year}… ${moments.length} ảnh`);
    const result = await api(`/api/memories?${query}`, undefined, { signal }); abort(signal);
    if (!Array.isArray(result?.moments)) throw new Error('Lịch sử ảnh chưa đúng định dạng.');
    if (result.warning) throw new Error('Locket chưa trả đầy đủ lịch sử. Album chưa được xuất; thử lại sau.');
    for (const moment of result.moments) if (moment?.id && !ids.has(moment.id)) { ids.add(moment.id); moments.push(moment); }
    if (moments.length > 1000) throw new Error('Album vượt 1.000 ảnh. Hãy xuất từng tháng.');
    if (!result.hasMore) { if (result.complete === false) throw new Error('Locket chưa trả đầy đủ lịch sử. Album chưa được xuất; thử lại sau.'); complete = true; break; }
    const next = result.cursor;
    if (typeof next !== 'string' || !next || next === cursor || cursors.has(next)) throw new Error('Locket lặp mốc lịch sử. Album chưa được xuất; hãy thử lại.');
    cursors.add(next); cursor = next;
  }
  if (!complete) throw new Error('Lịch sử quá dài. Hãy chọn một tháng để tải đầy đủ.');
  if (!moments.length) throw new Error('Chưa tìm thấy ảnh của bạn trong thời gian đã chọn.');
  const entries = []; let total = 0, tryDirect = true, timeouts = 0;
  for (let index = 0; index < moments.length; index++) {
    abort(signal); const moment = moments[index];
    if (typeof moment.imageUrl !== 'string' || !/^\/api\/memory-image\?/.test(moment.imageUrl) || moment.imageUrl.includes('#')) throw new Error('Đường dẫn ảnh kỷ niệm chưa hợp lệ.');
    onProgress(`Đang tải ảnh ${index + 1}/${moments.length}…`);
    const options = { fetchImpl, signal, remaining: MAX_BYTES - total, number: index + 1 };
    const direct = tryDirect && ownRecapImageUrl(moment.directImageUrl, ownerId);
    const result = direct ? await downloadPhoto(direct, true, options) : {};
    if (result.skipDirect || (result.timedOut && ++timeouts >= 2)) tryDirect = false;
    let blob = result.blob ?? (await downloadPhoto(moment.imageUrl, false, options)).blob;
    abort(signal);
    if (preserveCaption) blob = await addCaption(blob, moment.caption);
    const bytes = new Uint8Array(await blob.arrayBuffer()); total += bytes.length;
    if (total > MAX_BYTES) throw new Error('Album vượt 150 MB. Hãy xuất từng tháng.');
    const date = new Date(typeof moment.createdAt === 'number' && moment.createdAt < 1e12 ? moment.createdAt * 1000 : moment.createdAt), stamp = Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : 'ky-niem';
    const extension = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
    entries.push({ name: `${stamp}_${String(index + 1).padStart(4, '0')}.${extension}`, bytes, modifiedAt: date });
  }
  entries.push({ name: 'captions.json', bytes: encoder.encode(JSON.stringify(moments.map(({ id, caption, createdAt }) => ({ id, caption, createdAt })), null, 2)) });
  abort(signal); onProgress(`Đang đóng gói ${moments.length} ảnh…`);
  return { blob: buildStoredZip(entries), count: moments.length, filename: `LocketQMST_${year}${month ? `-${String(month).padStart(2, '0')}` : ''}.zip` };
}
