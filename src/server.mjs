import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { LocketVideoAdapter, MAX_VIDEO_BYTES, MAX_DIRECT_VIDEO_SECONDS, MAX_DIRECT_THUMBNAIL_BYTES } from './video.mjs';
import { createAdminService } from './admin.mjs';
import { AdminRequestError, adminRequest, requireAdminStore, resolveAdminUids } from './admin-routes.mjs';
import { createSupabaseAdminStore } from './admin-store.mjs';
import { MAX_UPLOAD_IMAGE_BYTES, MAX_AVATAR_BYTES } from './locket.mjs';
import { normalizeCaptionStyle } from './locket-caption.mjs';
import { membershipFeatures, momentActivityView, shieldAllowance } from './membership.mjs';
import { createMemoryScheduleStore, createScheduleRunner } from './scheduled-posts.mjs';
import { createCreativeRoutes } from './creative-routes.mjs';
import { createMemoryEngagementStore } from './engagement-store.mjs';
import { createEngagementRoutes } from './engagement-routes.mjs';
import { calculateStreak, dayKey } from '../public/utils/streakCalculator.js';
import { createMediaStorage } from './media-storage.mjs';

const PUBLIC = new URL('../public/', import.meta.url);
const MAX_BODY = 1_500_000;
// Allow even JSON-escaped credentials and 4,000 supplementary characters in chat.
const MAX_LOGIN_BODY = 32 * 1024;
const MAX_SOCIAL_BODY = 64 * 1024;
const MAX_VIDEO_REQUEST = 4 * 1024 * 1024;
const MAX_IMAGE = 799_999;
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const GUEST_TTL = 24 * 60 * 60 * 1000;
const COOKIE = 'luma_session';
let photoboothLibraryPromise;
let photoboothAssetPaths;

function loadPhotoboothLibrary() {
  if (!photoboothLibraryPromise) {
    photoboothLibraryPromise = readFile(new URL('photobooth-library.json', PUBLIC), 'utf8')
      .then(JSON.parse)
      .catch(error => { photoboothLibraryPromise = undefined; throw error; });
  }
  return photoboothLibraryPromise;
}

function knownPhotoboothAssets(library) {
  if (!photoboothAssetPaths) {
    photoboothAssetPaths = new Set((library.frames || []).flatMap(frame =>
      [frame.imageUrl, frame.thumbnailUrl, frame.localImageUrl].filter(value => typeof value === 'string')));
  }
  return photoboothAssetPaths;
}

const STATIC = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ...['friends', 'streak', 'notifications', 'messages', 'profile', 'settings', 'camera'].map(page => [`/${page}`, ['index.html', 'text/html; charset=utf-8']]),
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/diamond.html', ['diamond.html', 'text/html; charset=utf-8']],
  ['/diamond-guide.css', ['diamond-guide.css', 'text/css; charset=utf-8']],
  ['/admin-login.js', ['admin-login.js', 'text/javascript; charset=utf-8']],
  ['/admin.js', ['admin.js', 'text/javascript; charset=utf-8']],
  ['/admin-catalog.js', ['admin-catalog.js', 'text/javascript; charset=utf-8']],
  ['/admin.css', ['admin.css', 'text/css; charset=utf-8']],
  ['/direct-video.js', ['direct-video.js', 'text/javascript; charset=utf-8']],
  ['/capture-light.js', ['capture-light.js', 'text/javascript; charset=utf-8']],
  ['/camera-zoom.js', ['camera-zoom.js', 'text/javascript; charset=utf-8']],
  ['/camera-preview.js', ['camera-preview.js', 'text/javascript; charset=utf-8']],
  ['/camera-zoom.css', ['camera-zoom.css', 'text/css; charset=utf-8']],
  ['/photobooth.js', ['photobooth.js', 'text/javascript; charset=utf-8']],
  ['/photobooth.css', ['photobooth.css', 'text/css; charset=utf-8']],
  ['/caption-studio.css', ['caption-studio.css', 'text/css; charset=utf-8']],
  ['/caption-library.js', ['caption-library.js', 'text/javascript; charset=utf-8']],
  ['/caption-tools.js', ['caption-tools.js', 'text/javascript; charset=utf-8']],
  ['/booth-library.js', ['booth-library.js', 'text/javascript; charset=utf-8']],
  ['/booth-workspace.js', ['booth-workspace.js', 'text/javascript; charset=utf-8']],
  ['/photobooth-workspace.css', ['photobooth-workspace.css', 'text/css; charset=utf-8']],
  ['/frame-favorites.js', ['frame-favorites.js', 'text/javascript; charset=utf-8']],
  ['/frame-favorites.css', ['frame-favorites.css', 'text/css; charset=utf-8']],
  ['/frame-library.json', ['frame-library.json', 'application/json; charset=utf-8']],
  ['/photobooth-library.json', ['photobooth-library.json', 'application/json; charset=utf-8']],
  ...['styles', 'design', 'reference', 'components-polish', 'bento', 'bento-pages', 'camera-layout', 'capture-light', 'capture-welcome', 'mobile', 'membership', 'luxury', 'activity', 'vip', 'scrollbars', 'design-system'].map(name => [`/${name}.css`, [`${name}.css`, 'text/css; charset=utf-8']]),
  ['/membership.js', ['membership.js', 'text/javascript; charset=utf-8']],
  ['/membership-access.js', ['membership-access.js', 'text/javascript; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/memory-zip.js', ['memory-zip.js', 'text/javascript; charset=utf-8']],
  ['/sharing.js', ['sharing.js', 'text/javascript; charset=utf-8']],
  ['/daily-features.js', ['daily-features.js', 'text/javascript; charset=utf-8']],
  ['/daily-features.css', ['daily-features.css', 'text/css; charset=utf-8']],
  ['/locket-image.js', ['locket-image.js', 'text/javascript; charset=utf-8']],
  ['/avatar-image.js', ['avatar-image.js', 'text/javascript; charset=utf-8']],
  ['/gold-badges.js', ['gold-badges.js', 'text/javascript; charset=utf-8']],
  ['/gold-badges.css', ['gold-badges.css', 'text/css; charset=utf-8']],
  ['/components/StreakView.js', ['components/StreakView.js', 'text/javascript; charset=utf-8']],
  ['/components/StreakView.css', ['components/StreakView.css', 'text/css; charset=utf-8']],
  ['/utils/streakCalculator.js', ['utils/streakCalculator.js', 'text/javascript; charset=utf-8']],
  ['/icon.svg', ['icon.svg', 'image/svg+xml']],
  ['/favicon.ico', ['favicon.ico', 'image/x-icon']],
  ['/brand-admin.webp', ['brand-admin.webp', 'image/webp']],
  ...['brand-logo', 'brand-logo-192', 'brand-logo-180', 'brand-logo-64', 'icon', 'icon-512', 'apple-touch-icon'].map(name => [`/${name}.png`, [`${name}.png`, 'image/png']]),
  ['/studio-scene.svg', ['studio-scene.svg', 'image/svg+xml']],
  ...['clip-encoder', 'recap-photos'].map(name => [`/${name}.js`, [`${name}.js`, 'text/javascript; charset=utf-8']]),
  ...['studio', 'social', 'settings', 'video-studio', 'account', 'clip-studio', 'duo-streak'].flatMap(name => [
    [`/${name}.js`, [`${name}.js`, 'text/javascript; charset=utf-8']],
    [`/${name}.css`, [`${name}.css`, 'text/css; charset=utf-8']],
  ]),
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/sw.js', ['sw.js', 'text/javascript; charset=utf-8']],
]);

const FRAME_ASSET_HOST = 'img.nodns.vn';
function frameAssetName(url) {
  if (url.hostname !== FRAME_ASSET_HOST || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return '';
  const match = /^\/i\/([a-f0-9]{16,80}\.(?:png|jpe?g|webp))$/i.exec(url.pathname);
  return match?.[1] || '';
}

async function frameLibraryResponse(res, status, body) {
  // The frame catalog is public and identical for every visitor; share-cache
  // it at Vercel's edge to avoid invoking this function on every gallery open.
  const cache = status === 200 ? 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400' : 'no-store';
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
}

async function handleFrameLibrary(req, res, url) {
  if (url.pathname === '/api/frame-library') {
    if (req.method !== 'GET') { await frameLibraryResponse(res, 405, { error: { message: 'Phương thức không được hỗ trợ.' } }); return true; }
    try {
      const value = JSON.parse(await readFile(new URL('frame-library.json', PUBLIC), 'utf8'));
      await frameLibraryResponse(res, 200, { frames: normalizeFrameGalleryPayload(value) });
      return true;
    } catch {
      await frameLibraryResponse(res, 503, { error: { message: 'Chưa tải được thư viện khung PNG. Hãy thử lại sau.' } });
      return true;
    }
  }
  const match = /^\/api\/frame-library\/image\/([a-f0-9]{16,80}\.(?:png|jpe?g|webp))$/i.exec(url.pathname);
  if (!match) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') { await frameLibraryResponse(res, 405, { error: { message: 'Phương thức không được hỗ trợ.' } }); return true; }
  try {
    const library = JSON.parse(await readFile(new URL('frame-library.json', PUBLIC), 'utf8'));
    const frame = library.frames?.find(item => {
      try { return typeof item.url === 'string' && new URL(item.url).pathname === `/i/${match[1]}`; }
      catch { return false; }
    });
    if (!frame) throw new Error('Unknown frame asset');
    const localImageUrl = /^\/assets\/optimized\/[a-z0-9_.-]+\.(?:png|jpe?g|webp)$/i.test(frame.localImageUrl || '')
      ? frame.localImageUrl : '';
    const destination = localImageUrl || `https://${FRAME_ASSET_HOST}/i/${match[1]}`;
    // Compatibility endpoint only: send the browser to the image host or
    // static asset layer instead of streaming image bytes through this server.
    res.writeHead(302, { Location: destination, 'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400' });
    res.end();
  } catch {
    await frameLibraryResponse(res, 502, { error: { message: 'Chưa tải được ảnh khung PNG.' } });
  }
  return true;
}

export function normalizeFrameGalleryPayload(value) {
  const items = Array.isArray(value?.frames) ? value.frames : [];
  const frames = [], ids = new Set();
  for (const item of items.slice(0, 300)) {
    if (!item || typeof item !== 'object' || item.usableOverlay === false) continue;
    let url;
    try { url = new URL(item.url); } catch { continue; }
    const localId = /^https:\/\/locketqmst\.vercel\.app\/assets\/optimized\/(qmst-[a-z]+)\.webp$/.exec(url.href)?.[1];
    if (localId && item.localImageUrl === url.pathname && !ids.has(localId)) {
      const name = typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '';
      if (!name || /[<>\u0000-\u001f\u007f]/u.test(name)) continue;
      ids.add(localId);
      frames.push({ id: localId, name, imageUrl: url.pathname,
        thumbnailUrl: `/assets/thumbnails/${localId}.webp`, detail: 'QMST', animated: false, locked: false });
      continue;
    }
    const voteId = /^https:\/\/khunglocket\.com\/giai\/f\/([a-f0-9]{8})\.png$/i.exec(url.href)?.[1]?.toLowerCase();
    if (voteId && item.localImageUrl === `/assets/optimized/vote-${voteId}.webp`) {
      const id = `vote-${voteId}`, name = typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '';
      if (!name || /[<>\u0000-\u001f\u007f]/u.test(name) || ids.has(id)) continue;
      ids.add(id);
      frames.push({ id, name, imageUrl: item.localImageUrl,
        thumbnailUrl: item.thumbnailUrl === `/assets/thumbnails/vote-${voteId}.webp` ? item.thumbnailUrl : item.localImageUrl,
        detail: 'Bình chọn', animated: false, locked: false });
      continue;
    }
    const assetName = frameAssetName(url);
    const id = assetName.replace(/\.[^.]+$/, '');
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '';
    if (!assetName || !id || ids.has(id) || !name || /[<>\u0000-\u001f\u007f]/u.test(name)) continue;
    ids.add(id);
    const localImageUrl = /^\/assets\/optimized\/[a-z0-9_.-]+\.(?:png|jpe?g|webp)$/i.test(item.localImageUrl || '')
      ? item.localImageUrl : '';
    const thumbnailUrl = /^\/assets\/thumbnails\/[a-z0-9_.-]+\.webp$/i.test(item.thumbnailUrl || '')
      ? item.thumbnailUrl : '';
    frames.push({ id, name, imageUrl: localImageUrl || url.href, thumbnailUrl: thumbnailUrl || localImageUrl || url.href, detail: 'PNG', animated: false, locked: false });
  }
  return frames;
}

class RequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const nonce = () => randomBytes(32).toString('hex');
const fail = (status, code, message) => { throw new RequestError(status, code, message); };
const text = (v, max = 200) => typeof v === 'string' ? v.slice(0, max) : '';
function momentPageLimit(url) {
  const raw = url.searchParams.get('limit');
  if (raw === null) return 10;
  if (!/^[1-9]\d?$/.test(raw) || Number(raw) > 30) fail(400, 'INVALID_INPUT', 'Mỗi lần chỉ tải từ 1 đến 30 ảnh.');
  return Number(raw);
}

function mediaUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function userView(profile = {}, session = {}) {
  return {
    id: text(profile.id || profile.uid || session.localId),
    name: text(profile.name || profile.displayName || [profile.firstName, profile.lastName].filter(Boolean).join(' ') || 'Tài khoản Locket'),
    username: text(profile.username),
    avatar: mediaUrl(profile.avatar || profile.avatarUrl || profile.profilePictureUrl),
    email: text(profile.email),
    firstName: text(profile.firstName || profile.first_name, 100),
    lastName: text(profile.lastName || profile.last_name, 100),
    birthdate: /^\d{4}-\d{2}-\d{2}$/.test(profile.birthdate || '') ? profile.birthdate : null,
  };
}

const realName = value => typeof value === 'string' && !/^(Bạn bè Locket|Bạn Locket|Tài khoản Locket)$/i.test(value.trim()) ? value.trim() : '';

function momentsView(result, record) {
  const people = new Map((record.friends || []).map(p => [p.id, p]));
  const self = userView(record.auth.profile, record.auth);
  people.set(self.id, self);
  return {
    moments: (result.moments || []).map(m => {
      const userId = text(m.userId || m.user || m.user_uid || m.ownerUid || m.owner_uid);
      const person = people.get(userId);
      return {
        id: text(m.id || m.uid || m.moment_uid), userId,
        userName: text(realName(person?.name) || realName(m.userName) || person?.username || 'Bạn bè Locket'),
        avatar: person?.avatar || mediaUrl(m.avatar || m.avatarUrl),
        caption: text(m.caption, 1000),
        imageUrl: mediaUrl(m.imageUrl || m.thumbnail_url || m.image_url),
        videoUrl: mediaUrl(m.videoUrl || m.video_url),
        createdAt: m.createdAt || m.created_at || null,
      };
    }),
    cursor: result.cursor ?? null,
    hasMore: Boolean(result.hasMore),
    ...(result.warning ? { warning: text(result.warning, 500) } : {}),
  };
}

async function jsonBody(req, maxBytes = MAX_BODY) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    fail(415, 'JSON_REQUIRED', 'Yêu cầu phải có định dạng JSON.');
  }
  if (Number(req.headers['content-length']) > maxBytes) fail(413, 'BODY_TOO_LARGE', 'Tệp quá lớn. Hãy giảm kích thước rồi thử lại.');
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > maxBytes) fail(413, 'BODY_TOO_LARGE', 'Tệp quá lớn.');
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch { fail(400, 'INVALID_JSON', 'Dữ liệu gửi lên không hợp lệ.'); }
}

const validAssetId = id => typeof id === 'string' && /^[a-f0-9]{20}$/.test(id);

async function directVideoMetadata(req, publishing) {
  const body = await jsonBody(req, 18_000);
  const fields = ['videoBytes', 'thumbnailBytes', 'duration', 'caption', 'recipients'];
  if (publishing) fields.push('assetId');
  if (Object.keys(body).some(key => !fields.includes(key)) || (publishing && !validAssetId(body.assetId))) {
    fail(400, 'INVALID_INPUT', 'Thông tin tải video không hợp lệ.');
  }
  if (!Number.isSafeInteger(body.videoBytes) || body.videoBytes <= 0) fail(400, 'INVALID_INPUT', 'Kích thước video không hợp lệ.');
  if (!Number.isSafeInteger(body.thumbnailBytes) || body.thumbnailBytes <= 0 || body.thumbnailBytes > MAX_DIRECT_THUMBNAIL_BYTES) {
    fail(400, 'INVALID_INPUT', 'Ảnh xem trước cần là JPEG tối đa 300 KB.');
  }
  if (!Number.isFinite(body.duration) || body.duration <= 0 || body.duration > MAX_DIRECT_VIDEO_SECONDS) {
    fail(400, 'INVALID_INPUT', 'Video chỉ được dài tối đa 30 giây.');
  }
  if (typeof body.caption !== 'string' || [...body.caption].length > 200) fail(400, 'INVALID_CAPTION', 'Chú thích tối đa 200 ký tự.');
  if (!Array.isArray(body.recipients) || !body.recipients.length || body.recipients.length > 100
    || body.recipients.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id))) {
    fail(400, 'INVALID_RECIPIENTS', 'Hãy chọn từ 1 đến 100 người bạn nhận video.');
  }
  return body;
}

function directVideoDigest(record, assetId, { videoBytes, thumbnailBytes, duration, caption, recipients }) {
  return createHash('sha256').update(JSON.stringify([
    record.id, record.auth.localId, assetId, videoBytes, thumbnailBytes, duration, caption, recipients,
  ])).digest('hex');
}

export function decodeImage(data, { maxBytes = MAX_IMAGE, maxSide, width: requiredWidth, height: requiredHeight } = {}) {
  if (typeof data !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    fail(400, 'INVALID_IMAGE', 'Hãy chọn ảnh JPEG hợp lệ.');
  }
  const bytes = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
  if (bytes.length > maxBytes) fail(413, 'IMAGE_TOO_LARGE', maxBytes === MAX_AVATAR_BYTES ? 'Ảnh đại diện cần nhỏ hơn 150 KB.' : 'Ảnh vượt giới hạn ' + Math.ceil(maxBytes / 1000) + ' KB.');
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) {
    fail(400, 'INVALID_IMAGE', 'Nội dung tệp không phải ảnh JPEG.');
  }
  // Read JPEG dimensions before forwarding bytes. Do not accept an arbitrary blob
  // merely because it uses a JPEG MIME type or the first two magic bytes.
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset++] !== 0xff) break;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) break;
    const size = bytes.readUInt16BE(offset);
    if (size < 2 || offset + size > bytes.length) break;
    if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 8) {
      const height = bytes.readUInt16BE(offset + 3);
      const width = bytes.readUInt16BE(offset + 5);
      if (!width || !height || (maxSide && Math.max(width, height) > maxSide) || width * height > 16_000_000) fail(400, 'INVALID_IMAGE', 'Kích thước ảnh không phù hợp.');
      if ((requiredWidth && width !== requiredWidth) || (requiredHeight && height !== requiredHeight)) fail(400, 'INVALID_IMAGE', 'Ảnh cần có kích thước ' + requiredWidth + ' × ' + requiredHeight + '.');
      return bytes;
    }
    offset += size;
  }
  fail(400, 'INVALID_IMAGE', 'Không đọc được kích thước ảnh JPEG.');
}

function publishDenial(operation, kind) {
  if (!['image', 'video'].includes(kind) || typeof operation !== 'string') return;
  const media = kind === 'video' ? 'video' : 'ảnh';
  const messages = {
    friends: `Locket từ chối kiểm tra người nhận. Chưa gửi ${media}.`,
    refresh: `Locket từ chối gia hạn phiên đăng nhập. Chưa gửi ${media}.`,
    postMomentV2: `${kind === 'video' ? 'Video' : 'Ảnh'} đã tải lên, nhưng Locket từ chối tạo bài đăng.`,
    ...(kind === 'video' ? {
      videoUploadStart: 'Locket từ chối bắt đầu tải tệp cho video. Chưa tạo bài đăng.',
      videoUploadBytes: 'Locket từ chối tải dữ liệu cho video. Chưa tạo bài đăng.',
      videoUploadMetadata: 'Locket từ chối xác nhận tệp video đã tải. Chưa tạo bài đăng.',
    } : {
      uploadStart: 'Locket từ chối bắt đầu tải ảnh. Dữ liệu ảnh chưa được gửi.',
      uploadImage: 'Locket từ chối tải dữ liệu ảnh. Chưa tạo bài đăng.',
      uploadMetadata: 'Locket từ chối xác nhận ảnh đã tải. Chưa tạo bài đăng.',
    }),
  };
  if (Object.hasOwn(messages, operation)) return { stage: operation, message: messages[operation] };
}

const PUBLIC_ERROR_CODES = new Set([
  'INVALID_INPUT', 'USER_NOT_FOUND', 'SOCIAL_ACTION_UNCONFIRMED', 'MOMENT_OWNERSHIP_UNVERIFIED', 'AUTH_INVALID',
  'AUTH_REQUIRED', 'AUTH_EXPIRED', 'AUTH_SERVICE_DENIED', 'ACCOUNT_DISABLED',
  'RATE_LIMITED', 'PERMISSION_DENIED', 'ACCESS_DENIED', 'APP_CHECK_REQUIRED',
  'INTEGRATION_CONFIG', 'PUBLISH_UNCONFIRMED', 'NOT_IMPLEMENTED', 'UNSUPPORTED',
  'NETWORK_ERROR', 'UPSTREAM_TIMEOUT', 'UPSTREAM_PROTOCOL', 'UPSTREAM_REJECTED',
  'UNEXPECTED_AUTH_RESPONSE', 'SESSION_STORE_UNAVAILABLE', 'PROFILE_STORE_UNAVAILABLE', 'GOLD_REQUIRED',
  'ADMIN_STATE_STORE_UNAVAILABLE', 'ADMIN_STORE_UNAVAILABLE', 'MEMBER_NOT_FOUND', 'ACCOUNT_BLOCKED',
  'GIFT_CODE_EXISTS', 'ADMIN_SCHEMA_MISSING', 'GIFT_CODE_INVALID', 'GIFT_CODE_REDEEMED', 'GIFT_CODE_NOT_FOUND', 'GIFT_CODE_RATE_LIMIT', 'GIFT_TIER_CONFLICT',
]);
function publicError(error, publishKind) {
  const featureErrors = {
    MEDIA_UNAVAILABLE: [503, 'Máy chủ chưa cấu hình lưu ảnh cộng đồng.'],
    ENGAGEMENT_STORE_UNAVAILABLE: [503, 'Chưa kết nối được dữ liệu tương tác.'],
    ENGAGEMENT_NOT_FOUND: [404, 'Không tìm thấy khoảnh khắc.'], ENGAGEMENT_CONFLICT: [409, 'Khoảnh khắc đã được cập nhật. Hãy tải lại.'],
    ENGAGEMENT_LIMIT: [429, 'Bạn đã đạt giới hạn khoảnh khắc. Hãy thử lại sau.'], SHIELD_EMPTY: [409, 'Bạn đã dùng hết khiên tháng này.'],
    SCHEDULE_STORE_UNAVAILABLE: [503, 'Chưa truy cập được hàng đợi đăng ảnh.'], SCHEDULE_LIMIT: [429, 'Bạn có thể xếp tối đa 20 ảnh đang chờ.'],
  };
  if (Object.hasOwn(featureErrors, error?.code)) { const [status, message] = featureErrors[error.code]; return { status, code: error.code, message }; }
  if (!error || typeof error !== 'object') error = {};
  const code = error instanceof RequestError || error instanceof AdminRequestError || PUBLIC_ERROR_CODES.has(error.code) ? error.code : 'SERVER_ERROR';
  if (error instanceof RequestError || error instanceof AdminRequestError) return { status: error.status, code, message: error.message };
  const adminErrors = {
    ADMIN_SCHEMA_MISSING: [503, 'Chưa áp dụng cấu hình thành viên trên máy chủ dữ liệu.'],
    ADMIN_STORE_UNAVAILABLE: [503, 'Chưa kết nối được dữ liệu quản trị. Hãy thử lại sau.'],
    MEMBER_NOT_FOUND: [404, 'Không tìm thấy thành viên.'], ACCOUNT_BLOCKED: [403, 'Tài khoản đã bị khóa truy cập.'],
    GIFT_CODE_INVALID: [400, 'Mã không hợp lệ, đã hết hạn hoặc đã hết lượt dùng.'], GIFT_CODE_REDEEMED: [409, 'Bạn đã sử dụng mã này.'],
    GIFT_CODE_EXISTS: [409, 'Mã đã tồn tại. Hãy chọn mã khác.'], GIFT_CODE_NOT_FOUND: [404, 'Không tìm thấy mã kích hoạt.'], GIFT_CODE_RATE_LIMIT: [429, 'Bạn đã thử nhiều mã. Hãy thử lại sau 15 phút.'],
    GIFT_TIER_CONFLICT: [409, 'Gói hiện tại cao hơn hạng của mã. Mã chưa được sử dụng.'],
  };
  if (Object.hasOwn(adminErrors, code)) return { status: adminErrors[code][0], code, message: adminErrors[code][1] };
  if (code === 'SESSION_STORE_UNAVAILABLE') return { status: 503, code, message: 'Chưa đọc hoặc lưu được phiên đăng nhập. Hãy thử lại sau một lát.' };
  if (code === 'GOLD_REQUIRED') return { status: 403, code, message: 'Tài khoản chưa có quyền Gold đã được xác minh. Hãy liên hệ quản trị.' };
  if (code === 'ADMIN_STATE_STORE_UNAVAILABLE') return { status: 503, code, message: 'Chưa truy cập được dữ liệu quản trị. Vui lòng thử lại sau.' };
  if (code === 'PROFILE_STORE_UNAVAILABLE') return { status: 503, code, message: 'Chưa đọc hoặc lưu được tùy chọn hồ sơ. Hãy thử lại sau một lát.' };
  const upstreamStatus = Number(error.status || error.statusCode || 0);
  let message = 'Chưa kết nối được máy chủ Locket. Vui lòng thử lại sau.';
  let status = 502;
  let stage;
  if (code === 'INVALID_INPUT') {
    status = 400; message = 'Dữ liệu gửi lên không hợp lệ. Hãy kiểm tra lại nội dung.';
  } else if (code === 'USER_NOT_FOUND') {
    status = 404; message = 'Không tìm thấy tên người dùng Locket này.';
  } else if (code === 'SOCIAL_ACTION_UNCONFIRMED') {
    status = 502; message = 'Chưa xác nhận được thao tác đã hoàn tất. Hãy kiểm tra Locket trước khi gửi lại.';
  } else if (code === 'MOMENT_OWNERSHIP_UNVERIFIED') {
    status = 409; message = 'Chưa xác minh được ảnh trong lịch sử Locket. Hãy tải lại rồi thử lại.';
  } else if (/AUTH_INVALID|INVALID.*(PASSWORD|CREDENTIAL)|EMAIL_NOT_FOUND|WRONG_PASSWORD|INVALID_LOGIN/i.test(code)) {
    status = 401; message = 'Tài khoản hoặc mật khẩu chưa đúng. Hãy kiểm tra lại thông tin Locket.';
  } else if (/TOO_MANY|RATE_LIMIT/i.test(code) || upstreamStatus === 429) {
    status = 429; message = 'Locket đang giới hạn yêu cầu. Vui lòng đợi rồi thử lại.';
  } else if (upstreamStatus === 401 || /TOKEN_EXPIRED|INVALID_ID_TOKEN|AUTH_REQUIRED|SESSION_EXPIRED/i.test(code)) {
    status = 401; message = 'Phiên Locket đã hết hạn. Bạn hãy đăng nhập lại.';
  } else if (code === 'AUTH_SERVICE_DENIED') {
    status = 503; message = 'Dịch vụ đăng nhập Locket từ chối kết nối của bản app này. Chưa cần nhập lại mật khẩu.';
  } else if (code === 'ACCOUNT_DISABLED') {
    status = 403; message = 'Máy chủ báo tài khoản đã bị vô hiệu hóa.';
  } else if (upstreamStatus === 403 || /APP.?CHECK|PERMISSION_DENIED|ACCESS_DENIED/i.test(code)) {
    status = 403; message = 'Máy chủ Locket chưa cho phép yêu cầu này từ bản app thử nghiệm.';
    const denial = publishDenial(error.operation, publishKind);
    if (denial) { stage = denial.stage; message = denial.message; }
    if (code === 'APP_CHECK_REQUIRED') message += ' Locket yêu cầu xác thực ứng dụng từ đơn vị vận hành; đăng nhập lại không khắc phục bước này.';
  } else if (code === 'INTEGRATION_CONFIG') {
    status = 503; message = 'Máy chủ xác thực Locket chưa chấp nhận cấu hình kết nối của app này.';
  } else if (code === 'PUBLISH_UNCONFIRMED') {
    status = 502; message = `Chưa xác nhận được ${publishKind === 'video' ? 'video' : 'ảnh'} đã đăng. Hãy kiểm tra Locket trước khi gửi lại.`;
  } else if (/NOT_IMPLEMENTED|UNSUPPORTED/i.test(code)) {
    status = 501; message = 'Tính năng này chưa được tích hợp trong bản thử nghiệm.';
  }
  if (publishKind && code === 'UPSTREAM_TIMEOUT') status = 504;
  if (publishKind && code === 'UPSTREAM_REJECTED' && (error.upstreamStatus === 413 || upstreamStatus === 413)) {
    status = 413; message = 'Máy chủ Locket từ chối tệp quá lớn. Hãy giảm kích thước rồi thử lại.';
  }
  const publishStage = publishDenial(error.operation, publishKind)?.stage;
  if (publishStage) stage = publishStage;
  if (publishKind === 'image' && ['NETWORK_ERROR', 'UPSTREAM_TIMEOUT', 'UPSTREAM_PROTOCOL'].includes(code)) {
    const storageFailures = {
      uploadStart: 'Chưa mở được phiên tải ảnh lên Locket. Dữ liệu ảnh chưa được gửi.',
      uploadImage: 'Chưa hoàn tất tải dữ liệu ảnh lên Locket. Chưa tạo bài đăng.',
      uploadMetadata: 'Locket chưa xác nhận được tệp ảnh đã tải. Chưa tạo bài đăng.',
    };
    if (Object.hasOwn(storageFailures, error.operation)) message = storageFailures[error.operation];
  }
  const remoteStatus = Number(error.upstreamStatus);
  return { status, code, message, ...(stage ? { stage } : {}),
    ...(Number.isInteger(remoteStatus) && remoteStatus >= 400 && remoteStatus <= 599 ? { upstreamStatus: remoteStatus } : {}) };
}

function publishErrorDetails(error, safe) {
  const services = {
    refresh: ['firebase-auth', 'Dịch vụ đăng nhập Firebase'],
    friends: ['locket', 'Dịch vụ người nhận Locket'],
    postMomentV2: ['locket', 'Dịch vụ tạo bài đăng Locket'],
    uploadStart: ['firebase-storage', 'Firebase Storage'],
    uploadImage: ['firebase-storage', 'Firebase Storage'],
    uploadMetadata: ['firebase-storage', 'Firebase Storage'],
    videoUploadStart: ['firebase-storage', 'Firebase Storage'],
    videoUploadBytes: ['firebase-storage', 'Firebase Storage'],
    videoUploadMetadata: ['firebase-storage', 'Firebase Storage'],
  };
  // Only named stages and numeric HTTP statuses leave the server. Upstream
  // response bodies, URLs, credentials and arbitrary error fields stay private.
  const upstreamStatus = !(error instanceof RequestError) && Number.isInteger(error?.upstreamStatus)
    && error.upstreamStatus >= 400 && error.upstreamStatus <= 599 ? error.upstreamStatus : undefined;
  const service = Object.hasOwn(services, safe.stage) ? services[safe.stage] : undefined;
  const details = service ? `${service[1]}${upstreamStatus ? ` phản hồi HTTP ${upstreamStatus}` : ''}.`
    : safe.status === 401 ? 'Cần phiên đăng nhập hợp lệ để gửi ảnh lên Locket.'
    : safe.status === 413 ? 'Tệp hoặc nội dung yêu cầu vượt giới hạn tải lên.' : undefined;
  return { status: safe.status, ...(upstreamStatus ? { upstreamStatus } : {}),
    ...(service ? { service: service[0] } : {}), ...(details ? { details } : {}) };
}

export function createApp({ adapter = new LocketVideoAdapter({
  apiKey: process.env.LOCKET_FIREBASE_API_KEY || undefined,
  appCheckToken: process.env.LOCKET_APP_CHECK_TOKEN || undefined,
}), now = Date.now, adminDataDir = process.env.LUMA_ADMIN_DATA_DIR, publicOrigin = process.env.PUBLIC_ORIGIN,
  hostedDeployment = Boolean(process.env.VERCEL), sessionStore, profileStore, adminStateStore,
  adminStore = process.env.SUPABASE_URL && (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY)
    ? createSupabaseAdminStore({ url: process.env.SUPABASE_URL, serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY }) : undefined,
  adminUids = process.env.ADMIN_LOCKET_UIDS, grantGoldToAll = false, autoGoldOnLogin = true,
  engagementStore = hostedDeployment ? undefined : createMemoryEngagementStore({ now }),
  scheduleStore = hostedDeployment ? undefined : createMemoryScheduleStore({ now }),
  mediaStorage: providedMediaStorage, mediaEncryptionKey = process.env.SERVER_ENCRYPTION_KEY,
  schedulerSecret = process.env.CRON_SECRET, fetchImpl = fetch,
  allowLocalAdminSetup = !hostedDeployment && !publicOrigin,
  getClientAddress = req => req.socket?.remoteAddress || 'unknown' } = {}) {
  let hostedOrigin;
  if (publicOrigin) {
    const configured = new URL(publicOrigin);
    if (configured.protocol !== 'https:' || configured.username || configured.password || configured.pathname !== '/' || configured.search || configured.hash) {
      throw new Error('PUBLIC_ORIGIN must be an HTTPS origin without a path.');
    }
    hostedOrigin = configured.origin;
  }
  const sessions = new Map();
  const mediaStorage = providedMediaStorage || (mediaEncryptionKey
    ? createMediaStorage({ adapter, encryptionKey: mediaEncryptionKey }) : null);
  if (hostedDeployment && (!engagementStore || !scheduleStore)) throw new Error('Hosted creative features require shared Supabase stores.');
  const engagementRoutes = createEngagementRoutes({ store: engagementStore, now, decodeImage });
  const creativeRoutes = createCreativeRoutes({ scheduleStore, schedulingAvailable: !hostedDeployment || Boolean(schedulerSecret), decodeImage, now, fetchImpl });
  const allowedAdminUids = resolveAdminUids(adminUids);
  const authenticatedUid = record => record.auth?.localId;
  const isAdmin = record => typeof authenticatedUid(record) === 'string' && allowedAdminUids.has(authenticatedUid(record));
  async function memberAccess(record) {
    if (!record.auth || !adminStore) return;
    let member;
    try { member = await adminStore.getMember(authenticatedUid(record)); }
    catch (error) { if (error.code === 'ADMIN_SCHEMA_MISSING') return; throw error; }
    if (member?.isBlocked) fail(403, 'ACCOUNT_BLOCKED', 'Tài khoản đã bị khóa truy cập.');
    return member;
  }
  async function ensureLifetimeGold(record, member) {
    if (!autoGoldOnLogin || !record.auth || !adminStore || !member || member.isBlocked
        || typeof adminStore.setTier !== 'function') return member;
    const expiresAt = member.tierExpiresAt ?? member.goldExpiresAt ?? null;
    const alreadyLifetimeGold = member.tier === 'gold' && member.isGold === true
      && member.needsGoldMigration !== true && expiresAt === null;
    if (!alreadyLifetimeGold) {
      member = await adminStore.setTier(authenticatedUid(record), { tier: 'gold', durationType: 'forever',
        actorUid: 'system_auto_gold', note: 'Tự động cấp Gold vĩnh viễn sau khi đăng nhập Locket thành công.' });
    }
    // Stored with this login only. A later admin adjustment takes effect for
    // the remainder of the session, including across cold function instances.
    record.auth.lifetimeGoldChecked = true;
    return member;
  }
  let adminServicePromise;
  const attempts = new Map();
  const profileVisits = new Map();
  // A hosted request may start without record.friends. Keep short-lived display
  // metadata in this process only. It must never establish a friendship.
  const friendProfiles = new Map();
  let connectionProbe;
  let connectionProbeAt = 0;
  const directVideo = typeof adapter.beginDirectVideo === 'function' && typeof adapter.publishDirectVideo === 'function';
  const capabilities = {
    login: true, profile: true, friends: true, feed: true, mediaEncryption: Boolean(mediaStorage),
    publishImage: typeof adapter.publishImage === 'function',
    video: directVideo || (!hostedDeployment && typeof adapter.publishVideo === 'function'), widgets: false, phoneLogin: typeof adapter.loginPhone === 'function',
    profileEdit: adapter.socialCapabilities?.profileEdit === true,
    avatarEdit: typeof adapter.updateAvatar === 'function',
    notifications: adapter.socialCapabilities?.notifications === true,
    history: adapter.socialCapabilities?.fullHistory === true,
    chat: typeof adapter.conversations === 'function',
    reactions: typeof adapter.reactToMoment === 'function',
    momentActivity: typeof adapter.momentActivity === 'function',
    deleteMoment: typeof adapter.deleteMoment === 'function',
    friendRequests: typeof adapter.friendRequests === 'function',
    friendSearch: typeof adapter.searchFriend === 'function',
    rollcall: typeof adapter.rollcall === 'function',
  };
  function connectionState() {
    if (typeof adapter.checkAuthConfiguration !== 'function') return { state: 'unchecked', loginVerified: false };
    if (!connectionProbe || now() - connectionProbeAt > 5 * 60_000) {
      connectionProbeAt = now();
      connectionProbe = adapter.checkAuthConfiguration().catch(() => ({
        state: 'unavailable', code: 'CONNECTION_CHECK_FAILED', loginVerified: false,
        message: 'Chưa kiểm tra được kết nối đăng nhập Locket.',
      }));
    }
    return connectionProbe;
  }
  function cleanup() {
    for (const [key, entry] of friendProfiles) if (entry.until <= now()) friendProfiles.delete(key);
    for (const [id, record] of sessions) if (record.expiresAt <= now()) sessions.delete(id);
    for (const [ip, record] of attempts) if (record.until <= now()) attempts.delete(ip);
  }
  function getAdminService() {
    if (!adminServicePromise) {
      adminServicePromise = createAdminService({ dataDir: adminDataDir, allowLocalSetup: allowLocalAdminSetup && !hostedDeployment && !hostedOrigin, stateStore: adminStateStore, getClientAddress }).catch(error => {
        adminServicePromise = undefined;
        throw error;
      });
    }
    return adminServicePromise;
  }
  async function getSession(req, res, { deferGuest = false, renew = true } = {}) {
    cleanup();
    const id = /(?:^|;\s*)luma_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    const handle = id && (sessionStore ? await sessionStore.open(id) : sessions.has(id) && { record: sessions.get(id) });
    if (handle) {
      if (!renew) return handle;
      const { record } = handle;
      const ttl = record.auth ? SESSION_TTL : GUEST_TTL;
      record.lastActive = now();
      record.expiresAt = record.lastActive + ttl;
      setCookie(res, record.id, ttl);
      return handle;
    }
    // A new web visitor only needs the public bootstrap. The login form
    // always calls /api/session before posting, which creates a real session.
    if (deferGuest) return null;
    if (!sessionStore && sessions.size >= 2000) fail(503, 'BUSY', 'Ứng dụng đang bận. Vui lòng thử lại.');
    const createdAt = now();
    const record = { id: nonce(), csrfToken: nonce(), createdAt, lastActive: createdAt, expiresAt: createdAt + GUEST_TTL };
    const created = sessionStore ? await sessionStore.create(record) : { record };
    if (!sessionStore) sessions.set(record.id, record);
    setCookie(res, record.id, GUEST_TTL);
    return created;
  }
  function setCookie(res, id, ttl) {
    res.setHeader('Set-Cookie', `${COOKIE}=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ttl / 1000}${hostedOrigin ? '; Secure' : ''}`);
  }
  const temporaryGoldMember = Object.freeze({ isGold: true, tier: 'gold', tierExpiresAt: null });
  const effectiveMember = (member, authenticated = Boolean(member)) => grantGoldToAll && authenticated
    ? { ...temporaryGoldMember, isBlocked: member?.isBlocked === true } : member;
  const featuresFor = (member, authenticated = Boolean(member)) => membershipFeatures(effectiveMember(member, authenticated), now());
  const verifiedTierFor = member => membershipFeatures(member, now()).momentViewers ? 'gold' : 'free';
  const tierFor = (member, authenticated = Boolean(member)) => verifiedTierFor(effectiveMember(member, authenticated));
  function view(record, member) {
    const signedIn = Boolean(record.auth);
    return { authenticated: signedIn, isAdmin: isAdmin(record), verifiedMembershipTier: verifiedTierFor(member), verifiedTierExpiresAt: member?.tierExpiresAt ?? member?.goldExpiresAt ?? null, membershipTier: tierFor(member, signedIn), features: featuresFor(member, signedIn),
      ...(record.auth ? { user: userView(record.auth.profile, record.auth) } : {}), csrfToken: record.csrfToken };
  }
  function csrf(req, record, expectedOrigin) {
    if (req.headers.origin !== expectedOrigin) fail(403, 'ORIGIN_REJECTED', 'Nguồn yêu cầu không hợp lệ.');
    const provided = req.headers['x-csrf-token'];
    if (typeof provided !== 'string' || !/^[a-f0-9]{64}$/.test(provided) ||
        !timingSafeEqual(Buffer.from(provided), Buffer.from(record.csrfToken))) {
      fail(403, 'CSRF_REJECTED', 'Phiên trình duyệt đã thay đổi. Hãy tải lại trang.');
    }
  }
  async function refresh(record) {
    if (!record.refreshPromise) {
      record.refreshPromise = (async () => {
        try {
          const auth = await adapter.refresh(record.auth);
          record.auth = { ...record.auth, ...auth };
        } catch (error) {
          if (Number(error.status) === 401 || /INVALID.*TOKEN|TOKEN_EXPIRED|USER_DISABLED|ACCOUNT_DISABLED/.test(error.code || '')) {
            friendProfiles.delete(record.id);
            delete record.friends;
            delete record.auth;
          }
          throw error;
        }
      })().finally(() => { delete record.refreshPromise; });
    }
    await record.refreshPromise;
  }
  async function authenticated(record, call, retry = true) {
    if (!record.auth) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập tài khoản Locket.');
    if (record.auth.expiresAt <= now() + 60_000) await refresh(record);
    try { return await call(record.auth); }
    catch (error) {
      if (!retry || Number(error.status) !== 401 || !record.auth?.refreshToken) throw error;
      await refresh(record);
      return call(record.auth);
    }
  }
  async function loadFriends(record, { includeProfiles = true } = {}) {
    if (!includeProfiles) {
      const result = await authenticated(record, s => adapter.friends(s, { includeProfiles: false }));
      return { friends: (result.friends || []).map(p => ({ id: text(p.id || p.uid) })) };
    }
    const cached = friendProfiles.get(record.id);
    const owner = authenticatedUid(record);
    const knownProfiles = record.friends || (cached?.owner === owner && cached?.until > now() ? cached.people : []);
    const result = await authenticated(record, s => adapter.friends(s, { knownProfiles }));
    const existing = new Map(knownProfiles.map(friend => [friend.id, friend]));
    record.friends = (result.friends || []).map(p => {
      const friend = userView(p), previous = existing.get(friend.id);
      return { ...friend,
        name: realName(friend.name) || realName(previous?.name) || friend.username || previous?.username || 'Bạn Locket',
        username: friend.username || previous?.username || '',
        avatar: friend.avatar || previous?.avatar || '',
      };
    });
    if (sessionStore && owner) {
      const people = record.friends.filter(p => realName(p.name) || p.username || p.avatar).slice(0, 500)
        .map(({ id, name, username, avatar }) => ({ id, name, username, avatar }));
      friendProfiles.delete(record.id);
      if (people.length) friendProfiles.set(record.id, { owner, people, until: now() + 10 * 60_000 });
      if (friendProfiles.size > 100) friendProfiles.delete(friendProfiles.keys().next().value);
    }
    const missing = record.friends.some(friend => !realName(friend.name) && !friend.username);
    const retryable = missing && !result.warnings?.some(w => ['RATE_LIMITED', 'ACCESS_DENIED'].includes(w.code));
    return { friends: record.friends, ...(result.warning ? { warning: text(result.warning, 500) } : {}),
      ...(result.warnings?.length || missing ? { warning: 'Một số tên và ảnh đại diện chưa tải được từ Locket.' } : {}),
      ...(retryable ? { retryProfiles: true } : {}) };
  }
  // Display profiles can be cached. Decisions about the audience use a fresh,
  // ID-only lookup without fetching each friend's profile.
  async function currentFriendIds(record) {
    const { friends } = await loadFriends(record, { includeProfiles: false });
    return new Set(friends.map(friend => friend.id).filter(Boolean));
  }
  async function socialCall(record, method, payload, write = false) {
    if (typeof adapter[method] !== 'function') fail(501, 'NOT_IMPLEMENTED', 'Tính năng này chưa có trong bộ kết nối.');
    if (write && (record.socialWrite || record.publishing)) fail(409, 'ACTION_IN_PROGRESS', 'Một thao tác đang được gửi. Hãy đợi hoàn tất.');
    if (write) record.socialWrite = true;
    try { return await authenticated(record, session => adapter[method](session, payload), !write); }
    finally { if (write) record.socialWrite = false; }
  }

  const scheduleRunner = createScheduleRunner({ store: scheduleStore, now,
    openSession: async id => sessionStore ? sessionStore.open(id) : (sessions.has(id) ? { record: sessions.get(id) } : null),
    finishSession: async handle => { if (sessionStore) await sessionStore.finish(handle); },
    cleanupAsset: (_auth, job, record) => authenticated(record, auth => adapter.deleteStorageAsset(auth, job)),
    publish: async (record, job, markAttempted) => {
      await memberAccess(record);
      if (record.publishing || record.socialWrite) throw new Error('Account busy');
      record.publishing = true;
      try {
        await refresh(record);
        const friends = await currentFriendIds(record);
        if (job.recipients.some(id => !friends.has(id))) throw new Error('Recipients changed');
        markAttempted();
        const result = await authenticated(record, auth => adapter.publishImageUrl(auth, { storagePath: job.storagePath, downloadUrl: job.downloadUrl,
          caption: job.caption, recipients: job.recipients, md5: job.md5 }), false);
        const id = text(result?.moment?.id || result?.id || result?.uid || result?.moment_uid || result?.canonical_uid).trim();
        if (!id) throw new Error('Publish unconfirmed');
        if (adminStore) try { await adminStore.recordUpload(authenticatedUid(record), id); } catch { /* Keep the confirmed upload. */ }
        return { id };
      } finally { record.publishing = false; }
    },
  });
  // A user may sign in again before daily cleanup. Only an active session of
  // the actual uploader may authorize deletion. Never extend the login here.
  async function deleteExpiredGroup(uid, sessionId, assets) {
    if (!uid || !mediaStorage) throw new Error('Missing media owner');
    const valid = record => record?.auth?.localId === uid && record.expiresAt > now();
    const id = sessionStore
      ? await sessionStore.mediaOwnerSession?.(uid) ?? sessionId
      : [...sessions.values()].find(valid)?.id;
    const handle = sessionStore ? await sessionStore.open(id) : { record: sessions.get(id) };
    try {
      if (!valid(handle?.record)) throw new Error('Owner unavailable');
      for (const [storagePath, encrypted] of assets) {
        const downloadUrl = mediaStorage.decryptDownloadUrl(encrypted);
        const ok = await authenticated(handle.record, auth => mediaStorage.deleteImage({ auth, uid, storagePath, downloadUrl }));
        if (ok !== true) throw new Error('Deletion unconfirmed');
      }
    } finally { if (sessionStore && handle) await sessionStore.finish(handle); }
  }
  async function cleanupExpired() {
    cleanup();
    const expired = await sessionStore?.cleanupExpired?.() ?? 0;
    // The database RPC caps a batch at 1000. Drain a large bounded batch so a
    // busy deployment cannot accumulate expired media faster than the daily
    // cron can remove it.
    const rows = await engagementStore.cleanupCandidates(500);
    let deleted = 0;
    const deadline = Date.now() + 70_000;
    for (const row of rows) {
      if (Date.now() >= deadline) break;
      const originals = [[row.storage_path, row.encrypted_download_url]];
      if (row.preview_path) originals.push([row.preview_path, row.preview_encrypted_download_url]);
      const paths = originals.map(([path]) => path);
      try {
        await deleteExpiredGroup(row.owner_uid, row.owner_session_id, originals);
        if (row.joined_path) {
          await deleteExpiredGroup(row.partner_uid, row.partner_session_id, [[row.joined_path, row.joined_encrypted_download_url]]);
          paths.push(row.joined_path);
        }
        if (await engagementStore.cleanupFinalize(row.id, paths)) deleted++;
      } catch { /* Keep the row for retry, including on missing or expired owner authorization. */ }
    }
    const result = { expired, candidates: rows.length, deleted, deferred: rows.length - deleted };
    console.info(JSON.stringify({ event: 'luma.cleanup', ...result }));
    return result;
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self)');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self' https://firebasestorage.googleapis.com https://storage.googleapis.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    let activeSession;
    let sessionSettled = false;
    let publishKind;
    let avatarWriteAttempted = false;
    let deleteWriteAttempted = false;
    const finishSession = async () => {
      if (sessionStore && activeSession && !sessionSettled) {
        sessionSettled = true;
        await sessionStore.finish(activeSession);
      }
    };
    const send = async (status, body) => {
      await finishSession();
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    const sendAdminLogin = async () => {
      let html = await readFile(new URL('../public/admin-login.html', import.meta.url), 'utf8');
      if (!allowedAdminUids.size) {
        html = html.replace('id="admin-unconfigured" class="admin-error" hidden', 'id="admin-unconfigured" class="admin-error"')
          .replace('<body class="admin-page admin-entry">', '<body class="admin-page admin-entry" data-admin-available="false">');
      } else html = html.replace('<body class="admin-page admin-entry">', '<body class="admin-page admin-entry" data-admin-available="true">');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' });
      res.end(req.method === 'HEAD' ? undefined : html);
    };
    const sendBytes = async (bytes, type) => {
      await finishSession();
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': String(bytes.length), 'Cache-Control': 'private, no-store' }); res.end(bytes);
    };
    try {
      const port = server.address()?.port;
      const allowedHosts = hostedOrigin ? new Set([new URL(hostedOrigin).host]) : new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
      if (!allowedHosts.has(req.headers.host)) fail(403, 'HOST_REJECTED', 'Tên miền yêu cầu không hợp lệ.');
      const origin = hostedOrigin || `http://${req.headers.host}`;
      const url = new URL(req.url, origin);
      const loginPage = ['/admin/login', '/api/admin/login-page'].includes(url.pathname);
      const adminPage = loginPage || /^\/admin(?:\/|$)/.test(url.pathname)
        || ['/admin.html', '/admin-login.html', '/api/admin/page'].includes(url.pathname);
      if (req.headers['sec-fetch-site'] === 'cross-site') {
        // An external link can only open the public login form. Do not open
        // or replace the Strict session cookie until the same-site JS check.
        if (adminPage && req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate'
            && req.headers['sec-fetch-dest'] === 'document') {
          if (loginPage) return await sendAdminLogin();
          res.writeHead(302, { Location: '/admin/login' }); res.end(); return;
        }
        fail(403, 'ORIGIN_REJECTED', 'Nguồn yêu cầu không hợp lệ.');
      }
      if (url.pathname.startsWith('/api/cron/') || url.pathname === '/api/internal/scheduled-posts') {
        const authorization = req.headers.authorization;
        const expected = schedulerSecret?.trim() ? `Bearer ${schedulerSecret}` : '';
        if (req.method !== 'GET' || !expected || typeof authorization !== 'string' || Buffer.byteLength(authorization) !== Buffer.byteLength(expected)
          || !timingSafeEqual(Buffer.from(authorization), Buffer.from(expected))) fail(403, 'CRON_REQUIRED', 'Không có quyền xử lý lịch đăng.');
        if (url.pathname === '/api/cron/cleanup') return await send(200, await cleanupExpired());
        if (!['/api/cron/scheduled-posts', '/api/internal/scheduled-posts'].includes(url.pathname)) fail(404, 'NOT_FOUND', 'Không tìm thấy tác vụ.');
        const result = await scheduleRunner.run();
        const cleaned = await scheduleRunner.runCleanup();
        console.info(JSON.stringify({ event: 'luma.scheduled_cleanup', ...result, cleanup: cleaned }));
        return await send(200, { ...result, cleanup: cleaned });
      }
      const legacyVideoRoute = ['/api/publish-video', '/api/locket/post-video'].includes(url.pathname);
      const directVideoRoute = ['/api/video/start', '/api/video/publish'].includes(url.pathname);
      if (req.method === 'POST') {
        if (hostedDeployment && legacyVideoRoute) fail(410, 'VIDEO_UPLOAD_RETIRED', 'Hãy tải lại trang để gửi video trực tiếp.');
        if (directVideoRoute || legacyVideoRoute) publishKind = 'video';
        else if (['/api/publish', '/api/locket/post-moment'].includes(url.pathname)) publishKind = 'image';
      }
      if (adminPage) {
        if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
        // Anonymous redirects and HTML previews do not need a database row.
        activeSession = await getSession(req, res, { deferGuest: true });
        if (!activeSession || !isAdmin(activeSession.record)) {
          if (loginPage) {
            await finishSession();
            return await sendAdminLogin();
          }
          await finishSession(); res.writeHead(302, { Location: '/admin/login' }); res.end(); return;
        }
        await authenticated(activeSession.record, async () => {});
        await memberAccess(activeSession.record);
        const html = await readFile(new URL('./admin.html', import.meta.url));
        await finishSession();
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' });
        res.end(req.method === 'HEAD' ? undefined : html); return;
      }
      const boothAsset = /^\/(?:api\/photobooth-library\/image\/|assets\/)(optimized|thumbnails)\/((?:booth-|vote-)[a-z0-9_.-]{1,174}\.(?:png|jpe?g|webp))$/i.exec(url.pathname);
      const boothLibrary = boothAsset ? await loadPhotoboothLibrary() : null;
      const boothAssetPath = boothAsset ? '/assets/' + boothAsset[1] + '/' + boothAsset[2] : null;
      const knownBoothAsset = boothAsset ? knownPhotoboothAssets(boothLibrary).has(boothAssetPath) : false;
      if (['/api/photobooth-library', '/photobooth-library.json'].includes(url.pathname)
        || url.pathname.startsWith('/api/photobooth-library/image/') || knownBoothAsset || boothAsset?.[2].startsWith('booth-')) {
        if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
        activeSession = await getSession(req, res);
        const boothRecord = activeSession.record;
        if (!boothRecord.auth) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập tài khoản Locket.');
        const member = await memberAccess(boothRecord);
        if (!isAdmin(boothRecord) && !featuresFor(member, true).photoboothFrames) fail(403, 'GOLD_REQUIRED', 'Khung Photobooth dành cho gói Gold còn hiệu lực.');
        const library = boothLibrary || await loadPhotoboothLibrary();
        if (['/api/photobooth-library', '/photobooth-library.json'].includes(url.pathname)) {
          if (url.pathname === '/photobooth-library.json') return await send(200, library);
          const protectedUrl = value => typeof value === 'string' && /^\/assets\/(optimized|thumbnails)\/(?:booth-|vote-)[a-z0-9_.-]+\.(?:png|jpe?g|webp)$/i.test(value)
            ? value.replace('/assets/', '/api/photobooth-library/image/') : value;
          return await send(200, { ...library, frames: library.frames.map(frame => ({ ...frame,
            imageUrl: protectedUrl(frame.imageUrl), thumbnailUrl: protectedUrl(frame.thumbnailUrl),
            ...(frame.localImageUrl ? { localImageUrl: protectedUrl(frame.localImageUrl) } : {}) })) });
        }
        if (!knownBoothAsset) fail(404, 'NOT_FOUND', 'Không tìm thấy khung Photobooth.');
        const bytes = await readFile(new URL(boothAssetPath.slice(1), PUBLIC));
        const type = /\.png$/i.test(boothAssetPath) ? 'image/png' : /\.webp$/i.test(boothAssetPath) ? 'image/webp' : 'image/jpeg';
        await finishSession();
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': String(bytes.length), 'Cache-Control': 'private, no-store' });
        res.end(req.method === 'HEAD' ? undefined : bytes); return;
      }
      if (!url.pathname.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
        const mediaAsset = /^\/assets\/(optimized|thumbnails)\/([a-z0-9_.-]{1,180})$/i.exec(url.pathname);
        if (mediaAsset) {
          const [, folder, filename] = mediaAsset;
          if (!/\.(?:png|jpe?g|webp)$/i.test(filename)) fail(404, 'NOT_FOUND', 'Không tìm thấy khung.');
          const data = await readFile(new URL(`assets/${folder}/${filename}`, PUBLIC));
          const type = /\.png$/i.test(filename) ? 'image/png' : /\.webp$/i.test(filename) ? 'image/webp' : 'image/jpeg';
          res.writeHead(200, { 'Content-Type': type, 'Content-Length': String(data.length), 'Cache-Control': 'public, max-age=604800, immutable' });
          res.end(req.method === 'HEAD' ? undefined : data); return;
        }
        const asset = STATIC.get(url.pathname);
        if (!asset) fail(404, 'NOT_FOUND', 'Không tìm thấy trang.');
        const data = await readFile(new URL(asset[0], PUBLIC));
        res.writeHead(200, { 'Content-Type': asset[1] });
        res.end(req.method === 'HEAD' ? undefined : data);
        return;
      }
      if (url.pathname === '/api/admin' || url.pathname.startsWith('/api/admin/') || url.pathname === '/api/creative-content') {
        const protectedRoute = url.pathname !== '/api/creative-content';
        let adminRecord;
        if (!protectedRoute) {
          activeSession = await getSession(req, res);
          const member = await memberAccess(activeSession.record);
          if (req.method === 'GET' && !featuresFor(member, Boolean(activeSession.record.auth)).fancyCaptions) return await send(200, { captions: [], frames: [] });
        }
        if (protectedRoute) {
          activeSession = await getSession(req, res);
          adminRecord = activeSession.record;
          if (!isAdmin(adminRecord)) fail(403, 'ADMIN_REQUIRED', 'Tài khoản không có quyền quản trị.');
          await authenticated(adminRecord, async () => {});
          const adminMember = await memberAccess(adminRecord);
          if (!['GET', 'HEAD'].includes(req.method)) csrf(req, adminRecord, origin);
          if (url.pathname === '/api/admin/session' && req.method === 'GET') return await send(200, view(adminRecord, adminMember));
          const result = await adminRequest({ req, url, store: adminStore, readBody: jsonBody, adminUids: allowedAdminUids, actorUid: authenticatedUid(adminRecord), now });
          if (result) {
            if (url.pathname === '/api/admin/overview' && req.method === 'GET' && result.body && typeof result.body === 'object') {
              // Reuse the overview request so the dashboard gets a lightweight
              // auth-service health signal without another polling invocation.
              result.body.health = { login: await connectionState() };
            }
            return await send(result.status || 200, result.body);
          }
          if (!['/api/admin/content', '/api/admin/accounts'].includes(url.pathname) && !/^\/api\/admin\/accounts\/[^/]+\/revoke$/.test(url.pathname)) fail(404, 'NOT_FOUND', 'Không tìm thấy chức năng này.');
        }
        const admin = await getAdminService();
        const adminRes = {
          setHeader: (name, value) => res.setHeader(name, value),
          writeHead: (status, headers) => { adminRes.status = status; adminRes.headers = headers; },
          end: body => { adminRes.body = body; },
        };
        const handled = await admin.handle(req, adminRes, url, {
          expectedOrigin: origin,
          ...(protectedRoute ? { trustedLocketAdmin: { csrfToken: adminRecord.csrfToken } } : {}),
          getAccounts: async () => admin.listAccounts((sessionStore ? await sessionStore.list() : [...sessions.values()])
            .filter(record => record.auth)
            .map(record => ({
              id: record.auth.localId || record.auth.profile?.uid,
              createdAt: record.createdAt,
              lastActive: record.lastActive,
              expiresAt: record.expiresAt,
            }))),
          revokeSession: async accountId => {
            if (sessionStore) {
              const count = await sessionStore.revoke(accountId);
              for (const [id, cached] of friendProfiles) if (cached.owner === accountId) friendProfiles.delete(id);
              return count;
            }
            let revoked = 0;
            for (const [sessionId, record] of sessions) {
              if (record.auth?.localId === accountId || record.auth?.profile?.uid === accountId) {
                sessions.delete(sessionId);
                revoked++;
              }
            }
            return revoked;
          },
        });
        if (handled) {
          await finishSession(); res.writeHead(adminRes.status, adminRes.headers); res.end(adminRes.body); return;
        }
      }
      if (url.pathname === '/api/frame-library' || url.pathname.startsWith('/api/frame-library/image/')) {
        if (await handleFrameLibrary(req, res, url)) return;
      }
      if (req.method === 'GET' && url.pathname === '/api/status') {
        const connection = await connectionState();
        return await send(200, { name: 'Luma', version: '0.3.0', capabilities, configured: connection.state !== 'blocked', connection, integration: 'unofficial', liveVerified: false });
      }
      if (url.pathname === '/api/system-banner' && req.method === 'GET') {
        return await send(200, await requireAdminStore(adminStore).getBanner());
      }
      if (!['GET', 'POST'].includes(req.method)) fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
      const deferGuest = req.method === 'GET' && url.pathname === '/api/bootstrap'
        && req.headers['x-qmst-guest'] === 'defer';
      const loggingOut = req.method === 'POST' && url.pathname === '/api/logout';
      activeSession = await getSession(req, res, { deferGuest, renew: !loggingOut });
      const record = activeSession?.record ?? {};
      let currentMember;
      if (record.auth && url.pathname !== '/api/logout') {
        try { currentMember = await memberAccess(record); }
        catch (error) {
          // A blocked browser session can still sign out and switch accounts.
          if (req.method === 'GET' && url.pathname === '/api/session' && error.code === 'ACCOUNT_BLOCKED') {
            return await send(403, { error: { code: error.code, message: error.message }, csrfToken: record.csrfToken });
          }
          throw error;
        }
      }
      const features = featuresFor(currentMember, Boolean(record.auth));
      if (req.method === 'GET' && ['/api/session', '/api/bootstrap'].includes(url.pathname)) {
        // Cached profiles in another browser session may predate a confirmed
        // avatar edit. Only initialize missing membership data here; fresh login
        // and explicit avatar edits remain responsible for replacing metadata.
        if (record.auth && adminStore && !currentMember) {
          const profile = userView(record.auth.profile, record.auth);
          try {
            currentMember = await adminStore.upsertMember({ uid: authenticatedUid(record), displayName: profile.name, username: profile.username, avatar: profile.avatar });
          }
          catch (error) { if (error.code !== 'ADMIN_SCHEMA_MISSING') throw error; }
        }
        if (record.auth && !record.auth.lifetimeGoldChecked && currentMember) {
          if (currentMember.isBlocked) fail(403, 'ACCOUNT_BLOCKED', 'Tài khoản đã bị khóa truy cập.');
          currentMember = await ensureLifetimeGold(record, currentMember);
        }
        if (url.pathname === '/api/bootstrap') {
          const bannerRequest = Promise.resolve().then(() => adminStore?.getBanner?.()).catch(() => null);
          const uid = authenticatedUid(record);
          const tier = verifiedTierFor(currentMember);
          const month = dayKey(now()).slice(0, 7);
          // Mobile reuses the first owner page for the streak, profile and Story.
          // An older app or a web tab still receives the mixed history cursor.
          const ownerHistory = url.searchParams.get('history') === 'mine';
          const page = async (method, limit) => {
            if (!uid || typeof adapter[method] !== 'function') return null;
            const mine = ownerHistory && method === 'history';
            const data = await authenticated(record, auth => adapter[method](auth, mine ? { limit, userId: uid } : { limit }));
            if (!Array.isArray(data?.moments)) return null;
            const result = momentsView({ ...data, moments: data.moments.slice(0, limit) }, record);
            if (mine) {
              if (result.moments.some(m => m.userId !== uid)) return null;
              result.ownerId = uid;
            }
            return result;
          };
          const [feed, history, shield, banner] = await Promise.all([
            page('feed', 18).catch(() => null), page('history', 30).catch(() => null),
            uid ? engagementStore.shield(uid, month, shieldAllowance(tier)).catch(() => null) : null,
            bannerRequest,
          ]);
          const session = view(record, record.auth ? currentMember : undefined);
          const system = { capabilities, banner: banner || { enabled: false, message: '' } };
          if (!session.authenticated) return await send(200, { ...session, system, tier: 'free', streak: null,
            ...(!activeSession ? { deferredGuest: true } : {}) });
          const membership = { tier: session.membershipTier, features: session.features,
            isGold: session.features.momentViewers, verifiedTier: tier, verifiedTierExpiresAt: session.verifiedTierExpiresAt,
            tierExpiresAt: grantGoldToAll ? null : session.verifiedTierExpiresAt };
          const { currentCount, isPartial, today } = calculateStreak([...(feed?.moments || []), ...(history?.moments || [])],
            { userId: uid, now: now(), historyComplete: history?.hasMore === false, protectedDays: shield?.protectedDays || [] });
          return await send(200, { ...session, system, tier: membership.tier, membership,
            streak: { currentCount, today, isPartial, shield }, feed, history });
        }
        return await send(200, view(record, currentMember));
      }
      if (req.method === 'POST') csrf(req, record, origin);
      if (directVideoRoute) {
        if (req.method !== 'POST') fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
        if (!authenticatedUid(record)) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập để đăng video.');
        if (!directVideo) fail(501, 'UNSUPPORTED', 'Định dạng này chưa được tích hợp.');
        const publishing = url.pathname === '/api/video/publish';
        const body = await directVideoMetadata(req, publishing);
        if (record.publishing || record.socialWrite) fail(409, 'PUBLISH_IN_PROGRESS', 'Một thao tác đang được gửi. Bạn hãy đợi hoàn tất.');
        record.publishing = true;
        try {
          const requirePending = () => {
            const pending = record.auth.pendingVideo;
            if (!pending || pending.digest !== directVideoDigest(record, body.assetId, body)) {
              fail(409, 'VIDEO_UPLOAD_MISMATCH', 'Thông tin video đã thay đổi hoặc video đã được gửi. Hãy kiểm tra Locket.');
            }
            if (!Number.isFinite(pending.expiresAt) || pending.expiresAt <= now()) {
              delete record.auth.pendingVideo;
              fail(410, 'VIDEO_UPLOAD_EXPIRED', 'Phiên tải video đã hết hạn. Hãy chọn lại video.');
            }
          };
          if (publishing) requirePending();
          const allowed = await currentFriendIds(record);
          if (body.recipients.some(id => !allowed.has(id))) fail(400, 'INVALID_RECIPIENTS', 'Người nhận phải có trong danh sách bạn bè Locket của bạn.');
          if (!publishing) {
            const { videoBytes, thumbnailBytes, duration } = body;
            const { assetId, videoUploadUrl, thumbnailUploadUrl } = await authenticated(record,
              auth => adapter.beginDirectVideo(auth, { videoBytes, thumbnailBytes, duration }), false);
            if (!validAssetId(assetId) || !mediaUrl(videoUploadUrl) || !mediaUrl(thumbnailUploadUrl)) {
              fail(502, 'UPSTREAM_PROTOCOL', 'Máy chủ chưa trả đủ dữ liệu tải video.');
            }
            record.auth.pendingVideo = { digest: directVideoDigest(record, assetId, body), expiresAt: now() + 15 * 60_000 };
            return await send(200, { assetId, videoUploadUrl, thumbnailUploadUrl });
          }
          const result = await authenticated(record, async auth => {
            requirePending();
            // Persist consumption before the write so a lost response cannot replay the post.
            delete auth.pendingVideo;
            await finishSession();
            return adapter.publishDirectVideo(auth, body);
          }, false);
          const id = text(result?.moment?.id).trim();
          if (!id) fail(502, 'PUBLISH_UNCONFIRMED', 'Locket chưa trả mã khoảnh khắc. Hãy kiểm tra Locket trước khi gửi lại.');
          return await send(200, { published: true, id, imageUrl: mediaUrl(result.moment.imageUrl), videoUrl: mediaUrl(result.moment.videoUrl) });
        } finally { record.publishing = false; }
      }
      if (url.pathname === '/api/profile-views') {
        // Transient, per-instance counts. Never persist a visitor log in Supabase.
        const uid = authenticatedUid(record);
        if (!uid) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập Locket.');
        if (req.method === 'POST') {
          const { userId } = await jsonBody(req, 1024);
          if (userId === uid || !(await currentFriendIds(record)).has(userId)) fail(400, 'INVALID_INPUT', 'Chỉ ghi nhận lượt xem hồ sơ bạn bè.');
          const viewers = profileVisits.get(userId) || new Map();
          viewers.delete(uid);
          viewers.set(uid, now());
          if (viewers.size > 500) viewers.delete(viewers.keys().next().value);
          profileVisits.delete(userId);
          profileVisits.set(userId, viewers);
          if (profileVisits.size > 2000) profileVisits.delete(profileVisits.keys().next().value);
          return await send(200, { recorded: true });
        }
        if (req.method !== 'GET') fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
        const visits = [...(profileVisits.get(uid) || [])].filter(([,at]) => now() - at < 86400000);
        const ids = visits.length ? await currentFriendIds(record) : new Set();
        const recent = visits.filter(([id]) => ids.has(id)).reverse();
        return await send(200, { count: recent.length, viewers: verifiedTierFor(currentMember) === 'gold'
          ? recent.map(([id,at]) => ({ id, viewedAt: new Date(at).toISOString() })) : [] });
      }
      if (!mediaStorage && url.pathname.startsWith('/api/community/')) fail(503, 'MEDIA_UNAVAILABLE', 'Máy chủ chưa cấu hình mã hóa ảnh bí mật và ảnh đôi.');
      const featureMediaStorage = mediaStorage ? {
        uploadImage: ({ uid, ...asset }) => {
          if (uid !== authenticatedUid(record)) fail(403, 'MEDIA_OWNER_MISMATCH', 'Ảnh chỉ có thể lưu trong tài khoản đã đăng nhập.');
          return authenticated(record, auth => mediaStorage.uploadImage({ ...asset, uid, auth }), false);
        },
        deleteImage: ({ uid, ...asset }) => {
          if (uid !== authenticatedUid(record)) fail(403, 'MEDIA_OWNER_MISMATCH', 'Ảnh chỉ có thể xóa trong tài khoản đã đăng nhập.');
          return authenticated(record, auth => mediaStorage.deleteImage({ ...asset, uid, auth }), false);
        },
        encryptDownloadUrl: value => mediaStorage.encryptDownloadUrl(value),
        decryptDownloadUrl: value => mediaStorage.decryptDownloadUrl(value),
      } : null;
      const featureContext = { req, res, url, record, member: currentMember, tier: verifiedTierFor(currentMember), now, send, sendBytes, jsonBody, fail, authenticated, adapter, loadFriends, currentFriendIds, mediaStorage: featureMediaStorage, fetchImpl };
      if (await engagementRoutes(featureContext) || await creativeRoutes(featureContext)) return;
      if (['/api/gold', '/api/gold/redeem'].includes(url.pathname)) {
        if (!record.auth) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập tài khoản Locket.');
        await authenticated(record, async () => {});
        const uid = authenticatedUid(record);
        if (url.pathname === '/api/gold' && req.method === 'GET') {
          const profile = grantGoldToAll ? currentMember : await requireAdminStore(adminStore).getMember(uid);
          const tier = tierFor(profile, true), features = featuresFor(profile, true);
          return await send(200, { isGold: features.momentViewers, verifiedTier: verifiedTierFor(currentMember), verifiedTierExpiresAt: currentMember?.tierExpiresAt ?? currentMember?.goldExpiresAt ?? null,
            goldExpiresAt: grantGoldToAll ? null : profile?.goldExpiresAt ?? null,
            tier, tierExpiresAt: grantGoldToAll ? null : profile?.tierExpiresAt ?? profile?.goldExpiresAt ?? null, features });
        }
        if (url.pathname === '/api/gold/redeem' && req.method === 'POST') {
          const store = requireAdminStore(adminStore);
          const body = await jsonBody(req, 1024);
          if (Object.keys(body).length !== 1 || typeof body.code !== 'string' || !body.code.trim() || body.code.length > 100) fail(400, 'INVALID_INPUT', 'Nhập mã kích hoạt Gold hợp lệ.');
          const profile = userView(record.auth.profile, record.auth);
          if (!currentMember) await store.upsertMember({ uid, displayName: profile.name, username: profile.username, avatar: profile.avatar });
          const redeemed = await store.redeem(uid, body.code.trim().toUpperCase());
          return await send(200, { profile: redeemed, verifiedMembershipTier: verifiedTierFor(redeemed), verifiedTierExpiresAt: redeemed?.tierExpiresAt ?? redeemed?.goldExpiresAt ?? null, membershipTier: tierFor(redeemed, true), features: featuresFor(redeemed, true) });
        }
        fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
      }
      if (url.pathname === '/api/user-profiles' || url.pathname === '/api/profile-preferences') {
        if (!record.auth) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập tài khoản Locket.');
        if (!profileStore) fail(503, 'PROFILE_STORE_UNAVAILABLE', 'Chưa đọc hoặc lưu được tùy chọn hồ sơ. Hãy thử lại sau một lát.');
        if (url.pathname === '/api/user-profiles') {
          if (req.method !== 'GET') fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
          const ids = (url.searchParams.get('ids') || '').split(',');
          if (ids.length > 100 || ids.some(id => !/^[A-Za-z0-9_-]{1,128}$/.test(id))) fail(400, 'INVALID_INPUT', 'Danh sách tài khoản không hợp lệ.');
          return await send(200, { profiles: await (adminStore ? adminStore.listBadgeProfiles([...new Set(ids)]) : profileStore.list([...new Set(ids)])) });
        }
        const userId = record.auth.localId;
        if (typeof userId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(userId)) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập tài khoản Locket.');
        if (req.method === 'GET') {
          const rows = await (adminStore ? adminStore.listBadgeProfiles([userId]) : profileStore.list([userId]));
          return await send(200, rows.find(row => row.user_id === userId) || { user_id: userId, show_gold_badge: false, ...(adminStore ? { tier: 'free', tier_expires_at: null } : {}) });
        }
        const body = await jsonBody(req, 1024);
        if (Object.keys(body).length !== 1 || typeof body.show_gold_badge !== 'boolean') fail(400, 'INVALID_INPUT', 'Chỉ được cập nhật tùy chọn hiển thị huy hiệu.');
        if (body.show_gold_badge && adminStore && !(await adminStore.getMember(userId))?.isGold) fail(403, 'GOLD_REQUIRED', 'Bạn cần gói Gold còn hiệu lực để bật huy hiệu.');
        const profile = userView(record.auth.profile, record.auth);
        const saved = await profileStore.upsert({ user_id: userId, username: profile.username, display_name: profile.name, show_gold_badge: body.show_gold_badge });
        if (!adminStore) return await send(200, saved);
        const updated = await adminStore.listBadgeProfiles([userId]);
        return await send(200, updated.find(row => row.user_id === userId) || { user_id: userId, show_gold_badge: false, tier: 'free', tier_expires_at: null });
      }
      if (req.method === 'POST' && url.pathname === '/api/login') {
        const body = await jsonBody(req, MAX_LOGIN_BODY);
        const connection = await connectionState();
        if (connection.state === 'blocked') {
          delete body.password;
          fail(503, connection.code || 'AUTH_SERVICE_DENIED', connection.message);
        }
        const identifier = typeof (body.identifier ?? body.email ?? body.phone) === 'string' ? (body.identifier ?? body.email ?? body.phone).trim() : '';
        const normalizedIdentifier = /^0\d{9}$/.test(identifier) ? `+84${identifier.slice(1)}` : identifier;
        const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier) && identifier.length <= 254;
        const isPhone = /^\+[1-9]\d{7,14}$/.test(normalizedIdentifier);
        if ((!isEmail && !isPhone) || typeof body.password !== 'string' || !body.password || body.password.length > 4096) {
          fail(400, 'INVALID_LOGIN', 'Nhập email hoặc số Việt Nam bắt đầu bằng 0 hay có mã quốc gia (ví dụ +84), cùng mật khẩu Locket.');
        }
        if (isPhone && !capabilities.phoneLogin) fail(501, 'UNSUPPORTED', 'Đăng nhập bằng số điện thoại chưa sẵn sàng.');
        const ip = getClientAddress(req) || 'unknown';
        let allowed;
        if (sessionStore?.checkLoginAttempt) allowed = await sessionStore.checkLoginAttempt(ip);
        else {
          let bucket = attempts.get(ip);
          if (!bucket) { bucket = { count: 0, until: now() + 15 * 60_000 }; attempts.set(ip, bucket); }
          allowed = ++bucket.count <= 8;
        }
        if (!allowed) fail(429, 'LOGIN_RATE_LIMIT', 'Bạn đã thử đăng nhập nhiều lần. Hãy đợi 15 phút.');
        let auth;
        try { auth = isPhone ? await adapter.loginPhone(normalizedIdentifier, body.password) : await adapter.login(identifier, body.password); }
        finally { delete body.password; }
        const next = { id: nonce(), csrfToken: nonce(), createdAt: now(), lastActive: now(), expiresAt: now() + SESSION_TTL, auth };
        // Session exists even when profile enrichment is temporarily unavailable.
        let warning;
        try { auth.profile = await adapter.profile(auth); }
        catch { warning = 'Đã đăng nhập; chưa tải được hồ sơ từ Locket.'; }
        let loginMember;
        if (adminStore) {
          const profile = userView(auth.profile, auth);
          try { loginMember = await adminStore.upsertMember({ uid: auth.localId, displayName: profile.name, username: profile.username, avatar: profile.avatar }); }
          catch (error) { if (error.code !== 'ADMIN_SCHEMA_MISSING') throw error; }
          // Persist the automatic grant through the same audited tier path as
          // admin changes. Blocked accounts remain blocked and are not upgraded.
          if (loginMember?.isBlocked) fail(403, 'ACCOUNT_BLOCKED', 'Tài khoản đã bị khóa truy cập.');
          loginMember = await ensureLifetimeGold(next, loginMember);
        }
        try { await (await getAdminService()).recordLogin(userView(auth.profile, auth)); }
        catch { /* Admin persistence must not prevent a valid Locket login. */ }
        if (sessionStore) {
          await sessionStore.rotate(activeSession, next);
          sessionSettled = true;
        } else {
          sessions.delete(record.id);
          sessions.set(next.id, next);
        }
        friendProfiles.delete(record.id);
        setCookie(res, next.id, SESSION_TTL);
        return await send(200, { ...view(next, loginMember), ...(warning ? { warning } : {}) });
      }
      if (loggingOut) {
        friendProfiles.delete(record.id);
        if (sessionStore) {
          // If deletion is unavailable, release the same lease with an expired,
          // anonymous record. Never renew a session during a logout attempt.
          sessionSettled = true;
          try { await sessionStore.remove(activeSession); }
          catch {
            delete record.auth;
            record.csrfToken = nonce();
            record.expiresAt = 0;
            await sessionStore.finish(activeSession);
          }
        } else sessions.delete(record.id);
        setCookie(res, '', 0);
        return await send(200, { authenticated: false });
      }
      if (req.method === 'GET' && url.pathname === '/api/profile') {
        const profile = await authenticated(record, s => adapter.profile(s));
        record.auth.profile = profile;
        return await send(200, { user: userView(profile, record.auth) });
      }
      if (req.method === 'POST' && url.pathname === '/api/profile') {
        const result = await socialCall(record, 'updateProfile', await jsonBody(req), true);
        if (result?.updated !== true || !result.user || userView(result.user).id !== record.auth.localId) fail(502, 'SOCIAL_ACTION_UNCONFIRMED', 'Chưa xác nhận được hồ sơ đã cập nhật. Hãy tải lại trước khi gửi lại.');
        record.auth.profile = result.user;
        return await send(200, { updated: true, user: userView(result.user, record.auth) });
      }
      if (req.method === 'POST' && url.pathname === '/api/locket/update-avatar') {
        if (!record.auth) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập Locket.');
        const body = await jsonBody(req, 205_000);
        if (Object.keys(body).length !== 1 || !Object.hasOwn(body, 'image')) fail(400, 'INVALID_INPUT', 'Chỉ gửi ảnh đại diện đã chuẩn bị.');
        const bytes = decodeImage(body.image, { maxBytes: MAX_AVATAR_BYTES, width: 512, height: 512 });
        avatarWriteAttempted = true;
        const result = await socialCall(record, 'updateAvatar', { bytes }, true);
        if (result?.updated !== true || !result.user || userView(result.user).id !== record.auth.localId
          || !userView(result.user).avatar) fail(502, 'SOCIAL_ACTION_UNCONFIRMED', 'Chưa xác nhận được ảnh đại diện đã cập nhật. Hãy kiểm tra Locket trước khi gửi lại.');
        record.auth.profile = result.user;
        const profile = userView(result.user, record.auth);
        let warning, sessionWarning;
        // This schema stores the avatar in profiles.avatar, not avatar_url.
        // A secondary database outage must not turn a confirmed Locket edit into
        // a failed upload and invite the client to repeat the write.
        if (adminStore) {
          try { await adminStore.upsertMember({ uid: profile.id, displayName: profile.name, username: profile.username, avatar: profile.avatar }); }
          catch { warning = 'Đã đổi ảnh trên Locket; chưa đồng bộ được ảnh vào dữ liệu thành viên.'; }
        }
        try { await finishSession(); }
        catch { sessionWarning = 'Đã đổi ảnh trên Locket; chưa lưu được phiên đăng nhập. Bạn không cần tải ảnh lên lại.'; }
        return await send(200, { updated: true, user: profile, ...(warning ? { warning } : {}), ...(sessionWarning ? { sessionWarning } : {}) });
      }
      if (req.method === 'GET' && url.pathname === '/api/notifications') return await send(200, await socialCall(record, 'notifications'));
      if (req.method === 'GET' && url.pathname === '/api/friends') return await send(200, await loadFriends(record));
      if (req.method === 'GET' && url.pathname === '/api/history') {
        const cursor = url.searchParams.get('cursor') || undefined;
        const userId = url.searchParams.get('userId') || undefined;
        const result = await socialCall(record, 'history', { limit: momentPageLimit(url), cursor, userId });
        return await send(200, momentsView(result, record));
      }
      if (req.method === 'GET' && url.pathname === '/api/friend-search') return await send(200, await socialCall(record, 'searchFriend', { username: url.searchParams.get('username') }));
      if (req.method === 'GET' && url.pathname === '/api/friend-requests') return await send(200, await socialCall(record, 'friendRequests'));
      if (req.method === 'GET' && url.pathname === '/api/conversations') return await send(200, await socialCall(record, 'conversations'));
      if (req.method === 'GET' && url.pathname === '/api/messages') return await send(200, await socialCall(record, 'messages', {
        conversationId: url.searchParams.get('conversationId'), cursor: url.searchParams.get('cursor') || undefined, limit: 30,
      }));
      if (req.method === 'GET' && url.pathname === '/api/moment-activity') {
        const activity = await socialCall(record, 'momentActivity', { momentId: url.searchParams.get('momentId') });
        return await send(200, momentActivityView(activity, features.momentViewers));
      }
      if (req.method === 'GET' && url.pathname === '/api/rollcall') return await send(200, await socialCall(record, 'rollcall', { year: Number(url.searchParams.get('year')), week: Number(url.searchParams.get('week')) }));
      if (req.method === 'POST' && url.pathname === '/api/locket/delete-moment') {
        if (!record.auth) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập Locket.');
        const body = await jsonBody(req, 2048);
        if (Object.keys(body).length !== 1 || typeof body.momentId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(body.momentId)) {
          fail(400, 'INVALID_INPUT', 'Chỉ gửi mã khoảnh khắc hợp lệ cần xóa.');
        }
        deleteWriteAttempted = true;
        const result = await socialCall(record, 'deleteMoment', { momentId: body.momentId }, true);
        if (result?.deleted !== true || result.momentId !== body.momentId) fail(502, 'SOCIAL_ACTION_UNCONFIRMED', 'Chưa xác nhận được ảnh đã xóa. Hãy kiểm tra Locket trước khi thử lại.');
        let sessionWarning;
        try { await finishSession(); }
        catch { sessionWarning = 'Đã xóa ảnh trên Locket; chưa lưu được phiên đăng nhập. Bạn không cần xóa lại.'; }
        return await send(200, { deleted: true, momentId: body.momentId, ...(sessionWarning ? { sessionWarning } : {}) });
      }
      const writes = { '/api/friend-action': 'friendAction', '/api/message': 'sendMessage', '/api/reaction': 'reactToMoment' };
      if (req.method === 'POST' && writes[url.pathname]) {
        const body = await jsonBody(req, MAX_SOCIAL_BODY);
        if (url.pathname === '/api/reaction' && record.auth && verifiedTierFor(currentMember) === 'free' && !['❤️','❤'].includes(body.reaction)) {
          fail(403, 'GOLD_REQUIRED', 'Tài khoản Free có thể thả tim. Các cảm xúc khác dành cho Gold.');
        }
        if (url.pathname === '/api/message') {
          if (!record.auth) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập Locket.');
          if (!(await currentFriendIds(record)).has(body.receiverId)) fail(400, 'INVALID_INPUT', 'Người nhận phải có trong danh sách bạn bè Locket của bạn.');
        }
        const result = await socialCall(record, writes[url.pathname], body, true);
        if (url.pathname === '/api/friend-action') {
          delete record.friends;
          friendProfiles.delete(record.id);
        }
        return await send(200, result);
      }
      if (req.method === 'GET' && url.pathname === '/api/feed') {
        const cursor = url.searchParams.get('cursor');
        if (cursor && cursor.length > 4096) fail(400, 'INVALID_CURSOR', 'Mốc tải ảnh không hợp lệ.');
        const data = await authenticated(record, s => adapter.feed(s, { limit: momentPageLimit(url), cursor }));
        return await send(200, momentsView(data, record));
      }
      if (publishKind) {
        if (!record.auth) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập để đăng ảnh.');
        const isVideo = publishKind === 'video';
        if (isVideo ? typeof adapter.publishVideo !== 'function' : !capabilities.publishImage) fail(501, 'UNSUPPORTED', 'Định dạng này chưa được tích hợp.');
        const body = await jsonBody(req, isVideo ? MAX_VIDEO_REQUEST : MAX_BODY);
        if (typeof body.caption !== 'string' || [...body.caption].length > 200) fail(400, 'INVALID_CAPTION', 'Chú thích tối đa 200 ký tự.');
        let captionStyle;
        try { captionStyle = normalizeCaptionStyle(body.captionStyle, body.caption); }
        catch { fail(400, 'INVALID_CAPTION_STYLE', 'Màu hoặc nội dung caption chưa hợp lệ.'); }
        if (captionStyle && !features.fancyCaptions) fail(403, 'GOLD_REQUIRED', 'Caption đẹp dành cho gói Gold còn hiệu lực.');
        if (!Array.isArray(body.recipients) || !body.recipients.length) {
          fail(400, 'INVALID_RECIPIENTS', 'Bạn hãy chọn ít nhất một người bạn nhận ảnh.');
        }
        if (body.recipients.some(x => typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(x))) {
          fail(400, 'INVALID_RECIPIENTS', 'Danh sách người nhận không hợp lệ. Hãy tải lại danh sách bạn bè.');
        }
        if (isVideo && body.recipients.length > 100) {
          fail(400, 'INVALID_RECIPIENTS', 'Video chỉ hỗ trợ tối đa 100 người nhận.');
        }
        const thumbnail = isVideo ? decodeImage(body.thumbnail) : null;
        let bytes;
        if (isVideo) {
          if (typeof body.video !== 'string' || !/^data:video\/mp4;base64,[A-Za-z0-9+/]+={0,2}$/.test(body.video)) fail(400, 'INVALID_INPUT', 'Video cần có định dạng MP4.');
          bytes = Buffer.from(body.video.slice(body.video.indexOf(',') + 1), 'base64');
          if (bytes.length > MAX_VIDEO_BYTES) fail(413, 'BODY_TOO_LARGE', 'Video cần nhỏ hơn 2,5 MB để gửi qua máy chủ.');
          if (!Number.isFinite(body.duration) || body.duration <= 0 || body.duration > 10.1) fail(400, 'INVALID_INPUT', 'Video tối đa 10 giây.');
        } else {
          bytes = decodeImage(body.image, { maxBytes: MAX_UPLOAD_IMAGE_BYTES, maxSide: 1080 });
        }
        if (record.publishing || record.socialWrite) fail(409, 'PUBLISH_IN_PROGRESS', 'Một thao tác đang được gửi. Bạn hãy đợi hoàn tất.');
        record.publishing = true;
        try {
          // Refresh before every media publish, even when the cached ID token has not expired.
          // finishSession persists both the new ID token and any rotated refresh token.
          await refresh(record);
          const allowed = await currentFriendIds(record);
          const recipients = [...new Set(body.recipients)];
          if (recipients.some(id => !allowed.has(id))) fail(400, 'INVALID_RECIPIENTS', 'Người nhận phải có trong danh sách bạn bè Locket của bạn.');
          // Never automatically retry a write: an interrupted response may have committed.
          const result = await authenticated(record, s => isVideo
            ? adapter.publishVideo(s, { bytes, thumbnail, duration: body.duration, contentType: 'video/mp4', caption: body.caption, recipients })
            : adapter.publishImage(s, { bytes, contentType: 'image/jpeg', caption: body.caption, ...(captionStyle ? { captionStyle } : {}), recipients }), false);
          const id = text(result?.moment?.id || result?.id || result?.uid || result?.moment_uid || result?.canonical_uid).trim();
          if (!id) fail(502, 'PUBLISH_UNCONFIRMED', 'Locket chưa trả mã khoảnh khắc. Hãy kiểm tra Locket trước khi gửi lại.');
          const imageUrl = mediaUrl(result.moment?.imageUrl), videoUrl = mediaUrl(result.moment?.videoUrl);
          let statisticsWarning;
          if (!isVideo && adminStore) {
            try { await adminStore.recordUpload(authenticatedUid(record), id); }
            catch { statisticsWarning = 'Đã đăng ảnh; chưa cập nhật được thống kê.'; }
          }
          // A committed Locket write stays successful if saving the rotated session fails.
          let sessionWarning;
          try { await finishSession(); }
          catch { sessionWarning = `Đã đăng ${isVideo ? 'video' : 'ảnh'} lên Locket; chưa lưu được phiên đăng nhập. Bạn không cần đăng lại khoảnh khắc này.`; }
          return await send(200, { published: true, id, ...(imageUrl ? { imageUrl } : {}), ...(videoUrl ? { videoUrl } : {}),
            ...(statisticsWarning ? { statisticsWarning } : {}), ...(sessionWarning ? { sessionWarning } : {}) });
        } finally { record.publishing = false; }
      }
      fail(404, 'NOT_FOUND', 'Không tìm thấy chức năng này.');
    } catch (error) {
      let safe = publicError(error, publishKind);
      try { await finishSession(); }
      catch (storageError) {
        // Preserve the known upload/post outcome instead of masking it with a
        // secondary session-store failure from cleanup.
        if (!publishKind && !avatarWriteAttempted && !deleteWriteAttempted) safe = publicError(storageError);
      }
      if (!res.headersSent) await send(safe.status, { error: { code: safe.code, message: safe.message, ...(safe.stage ? { stage: safe.stage } : {}),
        ...(publishKind ? publishErrorDetails(error, safe) : safe.upstreamStatus ? { upstreamStatus: safe.upstreamStatus } : {}) } });
      else res.end();
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  if (!hostedDeployment) {
    const timer = setInterval(() => { void scheduleRunner.run().then(() => scheduleRunner.runCleanup()).catch(() => {}); }, 15_000);
    timer.unref(); server.once('close', () => clearInterval(timer));
  }
  server.runScheduledPosts = () => scheduleRunner.run();
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT must be between 1024 and 65535');
  const server = createApp();
  server.listen(port, '127.0.0.1', () => {
    console.log(`Luma đang chạy tại http://localhost:${port}`);
    console.log('Phiên chỉ lưu trong bộ nhớ; tắt server sẽ đăng xuất.');
  });
  server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? `Cổng ${port} đang được dùng.` : 'Không khởi động được Luma.'); process.exitCode = 1; });
}
