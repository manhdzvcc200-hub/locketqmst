import { decodeUploadImage, ownRecapImageUrl } from './locket-image.js';
import { effectiveMembershipTier } from './membership.js';

const MAX_PHOTOS = 18;
const MAX_PAGES = 20;
const MAX_BYTES = 4 * 1024 * 1024;
const VIETNAM_OFFSET = 7 * 3600_000;

function checkAbort(signal) {
  if (signal?.aborted) throw signal.reason || new DOMException('Đã hủy tạo video.', 'AbortError');
}

// Use time intervals rather than index intervals so a burst of photos on
// one day doesn't dominate the entire recap. Keep both ends of the period.
function sample(moments) {
  moments.sort((a, b) => a.createdAt - b.createdAt);
  if (moments.length <= MAX_PHOTOS) return moments;
  const first = moments.shift(), last = moments.pop();
  const chosen = [first, last];
  for (let i = 1; i < MAX_PHOTOS - 1; i++) {
    const target = first.createdAt + (last.createdAt - first.createdAt) * i / (MAX_PHOTOS - 1);
    let nearest = 0;
    for (let j = 1; j < moments.length; j++) {
      if (Math.abs(moments[j].createdAt - target) < Math.abs(moments[nearest].createdAt - target)) nearest = j;
    }
    chosen.push(moments.splice(nearest, 1)[0]);
  }
  return chosen.sort((a, b) => a.createdAt - b.createdAt);
}

async function listPhotos({ api, ownerId, year, month, signal, onProgress }) {
  const query = new URLSearchParams({ year: String(year) });
  if (month != null) query.set('month', String(month));
  query.set('recap', '1');
  const period = month == null ? String(year) : `${year}-${String(month).padStart(2, '0')}`;
  const photos = new Map(), cursors = new Set();
  let truncated = true;
  for (let page = 0; page < MAX_PAGES; page++) {
    onProgress(`Đang tìm ảnh của bạn… Đã thấy ${photos.size} ảnh.`);
    checkAbort(signal);
    let data;
    try { data = await api(`/api/memories?${query}`, undefined, { signal }); }
    catch (error) {
      checkAbort(signal);
      if (error.code === 'HISTORY_INCOMPLETE' && photos.size) break;
      throw error;
    }
    checkAbort(signal);
    if (!Array.isArray(data?.moments)) throw new Error('Chưa đọc được lịch sử ảnh.');
    for (const item of data.moments) {
      // Always require the verified fallback. Only an owner-matched Locket
      // thumbnail can be read directly. Never carry the URL into the clip.
      const id = item?.id;
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(id) || photos.has(id)
        || item.videoUrl || item.imageUrl !== `/api/memory-image?momentId=${id}`) continue;
      const value = item.createdAt;
      const createdAt = typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(value);
      const date = new Date(createdAt + VIETNAM_OFFSET);
      if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(period)) continue;
      photos.set(id, { createdAt, imageUrl: item.imageUrl, direct: ownRecapImageUrl(item.directImageUrl, ownerId) });
    }
    if (data.warning) break;
    if (!data.hasMore) {
      truncated = data.complete === false;
      break;
    }
    const cursor = data.cursor;
    if (typeof cursor !== 'string' || !cursor || cursor.length > 4096 || cursors.has(cursor)) break;
    cursors.add(cursor);
    query.set('cursor', cursor);
  }
  if (!photos.size) {
    if (truncated) throw new Error('Chưa tìm thấy ảnh trong phần lịch sử đã tải. Hãy chọn thời gian gần hơn.');
    throw new Error('Bạn chưa có ảnh trong thời gian đã chọn. Hãy thử tháng hoặc năm khác.');
  }
  return { selected: sample([...photos.values()]), total: photos.size, truncated };
}

async function downloadPhoto(path, signal, fetchImpl, direct) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, direct ? 8000 : 25000);
  try {
    checkAbort(signal);
    const response = await fetchImpl(path, { credentials: direct ? 'omit' : 'same-origin', mode: direct ? 'cors' : 'same-origin',
      cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal });
    checkAbort(signal);
    if (!direct && (response.status === 401 || response.status === 403)) throw new Error('Hãy đăng nhập và kiểm tra quyền Gold để tiếp tục.');
    if (response.status === 429) throw new Error('Tạm thời chưa tải thêm được ảnh. Hãy thử lại sau ít phút.');
    if (!response.ok || !/^image\/(jpeg|png|webp)(?:;|$)/i.test(response.headers.get('content-type') || '')
      || Number(response.headers.get('content-length')) > MAX_BYTES) return null;
    if (!response.body) return null;
    const reader = response.body.getReader(), chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    return size ? new Blob(chunks, { type: response.headers.get('content-type') }) : null;
  } catch (error) {
    checkAbort(signal);
    if (error instanceof TypeError || controller.signal.aborted) return null;
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
    cancel();
  }
}

async function decodePhoto(blob, signal) {
  checkAbort(signal);
  if (!blob) return null;
  let decoded;
  try { decoded = await decodeUploadImage(blob); }
  catch { checkAbort(signal); return null; }
  try {
    checkAbort(signal);
    const source = decoded.image;
    const width = source.naturalWidth || source.width, height = source.naturalHeight || source.height;
    if (!(width > 0 && height > 0)) return null;
    const scale = Math.min(1, 720 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Không đủ bộ nhớ để tạo video. Hãy đóng bớt ứng dụng rồi thử lại.');
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally { decoded.release(); }
}

/** Release the returned canvases after preview/export or when changing accounts. */
export async function loadRecapPhotos({ api, ownerId, tier, year, month, signal, onProgress = () => {}, fetchImpl = fetch } = {}) {
  checkAbort(signal);
  if (effectiveMembershipTier({ tier }) !== 'gold') throw new Error('QMST Recap dành cho thành viên Gold.');
  if (!Number.isInteger(year) || year < 2015 || year > 2099 || month != null && (!Number.isInteger(month) || month < 1 || month > 12)) {
    throw new Error('Chọn tháng hoặc năm hợp lệ.');
  }
  const { selected, total, truncated } = await listPhotos({ api, ownerId, year, month, signal, onProgress });
  const photos = [];
  function release() {
    for (const { image } of photos) image.width = image.height = 0;
    photos.length = 0;
  }
  try {
    // Keep only one full-resolution decode alive at a time on mobile.
    let tryDirect = true;
    for (let i = 0; i < selected.length; i++) {
      const { createdAt, imageUrl, direct } = selected[i];
      onProgress(`Đang chuẩn bị ảnh ${i + 1}/${selected.length}…`);
      checkAbort(signal);
      let blob;
      if (tryDirect && direct) {
        blob = await downloadPhoto(direct, signal, fetchImpl, true);
        if (!blob) tryDirect = false;
      }
      blob ??= await downloadPhoto(imageUrl, signal, fetchImpl, false);
      const image = await decodePhoto(blob, signal);
      if (image) photos.push({ image, createdAt });
      checkAbort(signal);
    }
    if (!photos.length) throw new Error('Không mở được ảnh đã chọn. Hãy thử lại hoặc chọn thời gian khác.');
    return { photos, total, truncated, skipped: selected.length - photos.length, release };
  } catch (error) {
    release();
    throw error;
  }
}
