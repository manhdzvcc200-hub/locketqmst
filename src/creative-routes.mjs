import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isGoldTier } from './membership.mjs';
import { ownRecapImageUrl, readMemoryImage } from '../public/locket-image.js';

// Deleted only when the database grants a cleanup claim. If an enqueue
// transaction committed but its response was lost, these IDs are no longer
// eligible and their files remain available to the scheduled publisher.
async function removeStagedFile(store, id, uid, remove) {
  const file = await store.claimCleanup(id);
  if (!file || file.uid !== uid || file.id !== id) return false;
  let deleted = false;
  try { deleted = (await remove({ storagePath: file.storagePath })) === true; }
  catch { /* Retry with Cron after backoff. */ }
  await store.cleanupComplete(file.id, file.claim, deleted);
  return deleted;
}

const uidOf = record => record.auth?.localId;
const identity = /^[A-Za-z0-9_-]{1,200}$/;
const entryKey = /^[A-Za-z0-9_-]{1,256}$/;
const photoHosts = new Set(['firebasestorage.googleapis.com', 'storage.googleapis.com', 'cdn.locketcamera.com', 'media.locketcamera.com']);

// Only the verified record supplies storage locations. Never pass session
// headers to media hosts or follow redirects outside the allowlist.
function photoSource(value) {
  if (!value) return;
  try {
    const source = new URL(value);
    if (source.protocol === 'https:' && !source.port && !source.username && !source.password
      && photoHosts.has(source.hostname)) return source.href;
  } catch { return; }
}

async function fetchMemoryImage(moment, fetchImpl, fail) {
  const sources = new Set([moment.imageUrl, moment.thumbnailUrl].map(photoSource).filter(Boolean));
  if (!sources.size) fail(400, 'IMAGE_SOURCE', 'Nguồn ảnh chưa được hỗ trợ.');
  const signal = AbortSignal.timeout(15000);
  let reason;
  for (const source of sources) {
    let response, image;
    try {
      response = await fetchImpl(source, { redirect: 'error', signal });
      if (response.ok) image = await readMemoryImage(response);
      else await response.body?.cancel().catch(() => {});
    } catch {
      if (signal.aborted) fail(504, 'IMAGE_TIMEOUT', 'Tải ảnh kỷ niệm mất quá nhiều thời gian.');
      continue;
    }
    if (response.status === 429) fail(429, 'RATE_LIMITED', 'Locket đang giới hạn lượt tải ảnh.');
    if (image?.bytes) return image;
    reason = image?.reason || reason;
  }
  if (reason === 'size') fail(413, 'IMAGE_TOO_LARGE', 'Ảnh kỷ niệm vượt quá 4 MB.');
  if (reason === 'format') fail(415, 'IMAGE_FORMAT', 'Ảnh kỷ niệm không đúng định dạng JPEG, PNG hoặc WebP.');
  fail(502, 'IMAGE_UNAVAILABLE', 'Chưa tải được ảnh kỷ niệm.');
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function vietnamDate(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
  const local = new Date(date.getTime() + 7 * 3600_000);
  return Number.isFinite(local.getTime()) ? local.toISOString().slice(0, 10) : '';
}

export function createCreativeRoutes({ scheduleStore, schedulingAvailable = true, decodeImage, fetchImpl = fetch, now = Date.now } = {}) {
  const weatherCache = new Map();
  return async function handle({ req, res, url, record, tier, send, sendBytes, jsonBody, fail, authenticated, adapter, loadFriends }) {
    const path = url.pathname;
    if (!['/api/live-music', '/api/live-weather', '/api/memories', '/api/memory-image', '/api/scheduled-posts'].includes(path) && !/^\/api\/scheduled-posts\/[^/]+\/cancel$/.test(path)) return false;
    if (!record.auth) fail(401, 'AUTH_REQUIRED', 'Đăng nhập Locket để dùng công cụ này.');
    await authenticated(record, async () => {});
    const uid = uidOf(record);
    if (path === '/api/live-music' && req.method === 'GET') {
      if (!isGoldTier(tier)) fail(403, 'GOLD_REQUIRED', 'Tự nhận tên bài hát dành cho Gold.');
      const track = url.searchParams.get('track') || '';
      const spotify = /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/([A-Za-z0-9]{1,64})\/?$/.exec(track);
      const youtube = /^https:\/\/(?:www\.youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{6,20})$/.exec(track);
      if (!spotify && !youtube) fail(400, 'INVALID_INPUT', 'Dán liên kết Spotify hoặc YouTube.');
      const provider = new URL(spotify ? 'https://open.spotify.com/oembed' : 'https://www.youtube.com/oembed');
      provider.searchParams.set('url', spotify ? 'https://open.spotify.com/track/' + spotify[1] : 'https://www.youtube.com/watch?v=' + youtube[1]);
      provider.searchParams.set('format', 'json');
      let title = '';
      try {
        const response = await fetchImpl(provider.href, { redirect: 'error', signal: AbortSignal.timeout(4000) });
        if (response.ok) title = (await response.json()).title?.replace(/\s+/g, ' ').trim().slice(0, 60) || '';
      } catch { /* Allow the sender to keep the link when oEmbed is unavailable. */ }
      await send(200, { title }); return true;
    }
    if (path === '/api/live-weather' && req.method === 'GET') {
      if (!isGoldTier(tier)) fail(403, 'GOLD_REQUIRED', 'Thời tiết tự động dành cho Gold.');
      const latitude = url.searchParams.get('latitude'), longitude = url.searchParams.get('longitude');
      if (latitude === null || longitude === null || !/^-?\d{1,3}(?:\.\d{1,8})?$/.test(latitude) || !/^-?\d{1,3}(?:\.\d{1,8})?$/.test(longitude)
        || Math.abs(Number(latitude)) > 90 || Math.abs(Number(longitude)) > 180) fail(400, 'INVALID_INPUT', 'Vị trí thời tiết chưa hợp lệ.');
      // Approximate coordinates only; no location history or reverse-geocoding log.
      const lat = Number(latitude).toFixed(2), lon = Number(longitude).toFixed(2), key = `${lat}:${lon}`;
      let item = weatherCache.get(key);
      if (!item || item.until <= now()) {
        let response, result;
        try {
          response = await fetchImpl(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`, { redirect: 'error', signal: AbortSignal.timeout(8000) });
          if (!response.ok) throw new Error();
          result = (await response.json()).current;
          if (!Number.isFinite(result?.temperature_2m) || !Number.isInteger(result?.weather_code)) throw new Error();
        } catch { fail(502, 'WEATHER_UNAVAILABLE', 'Chưa lấy được thời tiết thực tế. Hãy thử lại sau.'); }
        const code = result.weather_code;
        const description = code === 0 ? 'Trời quang ☀️' : code <= 3 ? 'Có mây 🌤️' : code <= 48 ? 'Sương mù 🌫️' : code <= 67 ? 'Mưa 🌧️' : code <= 77 ? 'Tuyết ❄️' : code <= 86 ? 'Mưa rào 🌦️' : 'Dông ⛈️';
        item = { until: now() + 10 * 60_000, value: { temperature: Math.round(result.temperature_2m), weatherCode: code, description, measuredAt: result.time || null } };
        if (weatherCache.size >= 1000) weatherCache.delete(weatherCache.keys().next().value);
        weatherCache.set(key, item);
      }
      await send(200, item.value); return true;
    }
    if (path === '/api/memories' && req.method === 'GET') {
      if (!isGoldTier(tier)) fail(403, 'GOLD_REQUIRED', 'Album ZIP và QMST Recap dành cho tài khoản Gold còn hiệu lực.');
      if (typeof adapter.history !== 'function') fail(501, 'UNSUPPORTED', 'Máy chủ chưa hỗ trợ tải lịch sử ảnh.');
      const year = url.searchParams.get('year'), month = url.searchParams.get('month');
      if (!/^20\d{2}$/.test(year || '') || (month !== null && !/^(?:0?[1-9]|1[0-2])$/.test(month))) fail(400, 'INVALID_INPUT', 'Chọn tháng hoặc năm cần tải.');
      const cursor = url.searchParams.get('cursor') || undefined;
      if (cursor?.length > 4096) fail(400, 'INVALID_INPUT', 'Mốc lịch sử chưa hợp lệ.');
      const recap = url.searchParams.get('recap') === '1';
      const direct = !recap && url.searchParams.get('direct') === '1';
      // Seek directly to the selected month or year, in Vietnam local time.
      const boundary = index => new Date(Date.UTC(Number(year), index, 1, -7)).toISOString();
      const range = { start: boundary(month ? Number(month) - 1 : 0), end: boundary(month ? Number(month) : 12) };
      const page = await authenticated(record, auth => adapter.history(auth, {
        limit: recap || direct ? 100 : 30, cursor, userId: uid, recap, ...(recap || direct ? { range } : {}),
      }));
      const photos = (page.moments || []).filter(moment => moment.userId === uid && moment.imageUrl && !moment.videoUrl && identity.test(moment.id || ''));
      const period = `${year}${month ? '-' + month.padStart(2, '0') : ''}`;
      const moments = photos.filter(moment => vietnamDate(moment.createdAt).startsWith(period)).map(moment => ({
        id: moment.id, createdAt: moment.createdAt, imageUrl: `/api/memory-image?momentId=${encodeURIComponent(moment.id)}`,
        ...(recap ? {
          entryId: entryKey.test(moment.entryId || '') ? moment.entryId : undefined,
          directImageUrl: ownRecapImageUrl(moment.thumbnailUrl, uid) || ownRecapImageUrl(moment.imageUrl, uid),
        } : {
          caption: String(moment.caption || '').slice(0, 1000),
          // Use only the actual photo URL for ZIP, preserving export quality.
          ...(direct ? { directImageUrl: ownRecapImageUrl(moment.imageUrl, uid) } : {}),
        }),
      }));
      // Owner history is newest first. Check the raw last entry (including
      // videos) before stopping either export, even for older adapters.
      const last = page.moments?.at(-1);
      const oldest = (recap || direct) && last?.userId === uid ? vietnamDate(last.createdAt) : '';
      const pastPeriod = Boolean(oldest && oldest.slice(0, period.length) < period);
      const hasMore = Boolean(page.hasMore && !pastPeriod);
      const next = !pastPeriod && typeof page.cursor === 'string' ? page.cursor : null;
      if (hasMore && (!next || next === cursor)) fail(502, 'HISTORY_INCOMPLETE', 'Locket trả lại mốc cũ. Chưa thể tải đầy đủ kỷ niệm.');
      await send(200, { moments, cursor: next, hasMore, complete: !hasMore && !page.warning, ...(page.warning ? { warning: String(page.warning).slice(0, 500) } : {}) }); return true;
    }
    if (path === '/api/memory-image' && req.method === 'GET') {
      if (!isGoldTier(tier)) fail(403, 'GOLD_REQUIRED', 'Album ZIP và QMST Recap dành cho tài khoản Gold còn hiệu lực.');
      const id = url.searchParams.get('momentId');
      if (!identity.test(id || '')) fail(400, 'INVALID_INPUT', 'Mã ảnh chưa hợp lệ.');
      // Resolve the URL from the user's authenticated history; never accept a client URL.
      const entryId = url.searchParams.get('entryId');
      if (entryId !== null && !entryKey.test(entryId)) fail(400, 'INVALID_INPUT', 'Mã lịch sử chưa hợp lệ.');
      let moment;
      if (entryId && typeof adapter.verifiedRecapPhoto === 'function') {
        moment = await authenticated(record, auth => adapter.verifiedRecapPhoto(auth, id, entryId));
      } else if (typeof adapter.verifiedOwnMoment === 'function') {
        moment = await authenticated(record, auth => adapter.verifiedOwnMoment(auth, id));
      }
      if (!moment?.imageUrl || moment.userId !== uid || (moment.id && moment.id !== id)) fail(404, 'NOT_FOUND', 'Không xác minh được ảnh của bạn trong lịch sử.');
      const { bytes, type } = await fetchMemoryImage(moment, fetchImpl, fail);
      await sendBytes(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), type); return true;
    }
    if (path === '/api/scheduled-posts') {
      if (req.method === 'GET') { await send(200, { available: schedulingAvailable, jobs: await scheduleStore.list(uid) }); return true; }
      if (!isGoldTier(tier)) fail(403, 'GOLD_REQUIRED', 'Hẹn giờ theo nhóm dành cho Gold.');
      if (!schedulingAvailable) fail(503, 'SCHEDULER_NOT_CONFIGURED', 'Hẹn giờ chưa được bật trên máy chủ.');
      const body = await jsonBody(req, 3_000_000);
      if (!uuid.test(body.requestId || '') || !Array.isArray(body.images) || body.images.length < 1 || body.images.length > 5 || ![5, 10].includes(body.intervalMinutes)) fail(400, 'INVALID_INPUT', 'Chọn 1–5 ảnh và khoảng cách 5 hoặc 10 phút.');
      const currentTime = now();
      const startAt = body.startAt === undefined ? currentTime + 60_000 : Date.parse(body.startAt);
      if (!Number.isFinite(startAt) || startAt <= currentTime || startAt > currentTime + 7 * 86400_000) fail(400, 'INVALID_INPUT', 'Chọn giờ bắt đầu trong vòng 7 ngày tới.');
      if (!Array.isArray(body.recipients) || !body.recipients.length || body.recipients.length > 1000 || body.recipients.some(id => !/^[A-Za-z0-9_-]{1,128}$/.test(id))) fail(400, 'INVALID_INPUT', 'Chọn bạn bè nhận ảnh.');
      await loadFriends(record); const friends = new Set((record.friends || []).map(friend => friend.id));
      const recipients = [...new Set(body.recipients)];
      if (recipients.some(id => !friends.has(id))) fail(400, 'INVALID_INPUT', 'Người nhận phải là bạn bè Locket hiện tại.');
      if (typeof adapter.uploadImageAsset !== 'function' || typeof adapter.publishImageUrl !== 'function'
        || typeof adapter.deleteStorageAsset !== 'function') fail(501, 'UNSUPPORTED', 'Máy chủ chưa hỗ trợ lưu ảnh lịch đăng.');
      const files = body.images.map(photo => {
        if (typeof photo?.caption !== 'string' || [...photo.caption].length > 200) fail(400, 'INVALID_INPUT', 'Mỗi caption tối đa 200 ký tự.');
        const bytes = decodeImage(photo.image, { maxSide: 1080 });
        if (bytes.length >= 300_000) fail(413, 'IMAGE_TOO_LARGE', 'Mỗi ảnh xếp lịch cần dưới 300 KB.');
        const storagePath = 'users/' + uid + '/moments/thumbnails/' + randomBytes(10).toString('hex') + '.jpg';
        return { id: randomUUID(), storagePath, bytes, caption: photo.caption };
      });
      // Reserve paths before uploading so a process crash cannot orphan a file.
      const requestId = body.requestId;
      let result = await scheduleStore.stage(uid, record.id, { requestId, files: files.map(({ id, storagePath }) => ({ id, storagePath })) });
      if (!result) {
        let queued = false;
        try {
          const uploads = await Promise.allSettled(files.map(async ({ id, storagePath, bytes, caption }) => {
            const asset = await authenticated(record, auth => adapter.uploadImageAsset(auth, { bytes, contentType: 'image/jpeg', objectPath: storagePath }), false);
            if (asset?.storagePath !== storagePath) fail(502, 'UPLOAD_FAILED', 'Firebase chưa xác nhận đúng ảnh đã tải lên.');
            return { uploadId: id, storagePath, downloadUrl: asset.downloadUrl, md5: createHash('md5').update(bytes).digest('hex'), caption };
          }));
          const failed = uploads.find(upload => upload.status === 'rejected');
          if (failed) throw failed.reason;
          result = await scheduleStore.enqueue(uid, record.id, {
            requestId, images: uploads.map(upload => upload.value), recipients, intervalMinutes: body.intervalMinutes, startAt,
          });
          queued = result.jobs[0]?.id === files[0].id;
        } finally {
          // Duplicate request, partial upload or ambiguous database response.
          if (!queued) await Promise.allSettled(files.map(({ id }) =>
            removeStagedFile(scheduleStore, id, uid, asset => authenticated(record, auth => adapter.deleteStorageAsset(auth, asset)))));
        }
      }
      await send(200, { batchId: result.batchId, jobs: result.jobs, available: true }); return true;
    }
    const cancel = /^\/api\/scheduled-posts\/([^/]+)\/cancel$/.exec(path);
    if (cancel && req.method === 'POST') {
      if (!uuid.test(cancel[1])) fail(400, 'INVALID_INPUT', 'Mã lịch đăng chưa hợp lệ.');
      const cancelled = await scheduleStore.cancel(uid, cancel[1]);
      if (!cancelled) fail(409, 'SCHEDULE_CONFLICT', 'Ảnh đã được xử lý hoặc không còn trong hàng chờ.');
      const deleted = await removeStagedFile(scheduleStore, cancel[1], uid, asset =>
        authenticated(record, auth => adapter.deleteStorageAsset(auth, asset))).catch(() => false);
      await send(200, { cancelled: true, cleanupPending: !deleted }); return true;
    }
    fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
  };
}
