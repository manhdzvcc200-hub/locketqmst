import { MAX_UPLOAD_IMAGE_BYTES, storageDownloadUrl } from './locket.mjs';
import { isGoldTier, shieldAllowance } from './membership.mjs';

const UID = /^[A-Za-z0-9_-]{1,128}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const EMOJIS = new Set(['❤️', '❤', '😍', '😂', '🔥', '🥰', '😮', '👏', '💛', '👍', '🥳']);
const DAY = 86_400_000;
const day = timestamp => new Date(timestamp + 7 * 60 * 60_000).toISOString().slice(0, 10);
const earlier = (date, amount) => new Date(Date.parse(`${date}T00:00:00Z`) - amount * DAY).toISOString().slice(0, 10);
function keys(body, permitted) { return Object.keys(body).every(key => permitted.includes(key)); }
function userName(record) {
  const profile = record.auth?.profile || {};
  return String(profile.name || profile.displayName || [profile.firstName, profile.lastName].filter(Boolean).join(' ') || profile.username || 'Bạn Locket').slice(0, 200);
}

/** All writes run behind the server's existing same-origin CSRF and membership checks. */
export function createEngagementRoutes({ store, now = Date.now, decodeImage } = {}) {
  return async function handle(context) {
    const { req, url, record, tier, send, jsonBody, fail, authenticated, adapter, loadFriends } = context;
    const storage = context.mediaStorage;
    const path = url.pathname;
    if (!path.startsWith('/api/community/') && !path.startsWith('/api/streak-shield')) return false;
    if (!record.auth || !UID.test(record.auth.localId || '')) fail(401, 'AUTH_REQUIRED', 'Bạn cần đăng nhập tài khoản Locket.');
    if (!store) fail(503, 'ENGAGEMENT_STORE_UNAVAILABLE', 'Chưa kết nối dữ liệu khoảnh khắc chung.');
    await authenticated(record, async () => {});
    const uid = record.auth.localId;
    const current = now(), today = day(current), yesterday = earlier(today, 1), month = today.slice(0, 7);
    const allowance = shieldAllowance(tier);
    const method = expected => { if (req.method !== expected) fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.'); };
    const body = async permitted => {
      const value = await jsonBody(req, 1_200_000);
      if (!keys(value, permitted)) fail(400, 'INVALID_INPUT', 'Dữ liệu gửi lên không hợp lệ.');
      return value;
    };
    const unavailable = () => fail(503, 'ENGAGEMENT_STORE_UNAVAILABLE', 'Chưa lưu hoặc mở được ảnh. Hãy thử lại sau.');
    const image = value => decodeImage(value, { maxBytes: MAX_UPLOAD_IMAGE_BYTES, maxSide: 1080 });
    async function discard(asset) {
      try {
        if (await storage.deleteImage({ uid, storagePath: asset.storagePath, downloadUrl: asset.downloadUrl }) === true) {
          await store.discardMedia(uid, asset.storagePath);
        }
      } catch { /* Uncommitted uploads stay in the cleanup queue for the next cron run. */ }
    }
    async function saveMedia(inputs, write) {
      if (!storage || !['uploadImage', 'deleteImage', 'encryptDownloadUrl', 'decryptDownloadUrl'].every(name => typeof storage[name] === 'function')) unavailable();
      const uploads = [], refs = [];
      let saving = false;
      try {
        for (const [kind, bytes] of inputs) {
          const asset = await storage.uploadImage({ uid, bytes, contentType: 'image/jpeg', kind });
          uploads.push(asset);
          const ref = { storagePath: asset.storagePath, encryptedDownloadUrl: await storage.encryptDownloadUrl(asset.downloadUrl) };
          await store.stageMedia(uid, record.id, ref);
          refs.push(ref);
        }
        // The transaction consumes the staged paths only when a new row wins.
        // A timeout after commit must never trigger removal of a live photo.
        saving = true;
        const saved = await write(...refs);
        if (saved.imageRef?.storagePath !== refs[0].storagePath) await Promise.all(uploads.map(discard));
        return saved;
      } catch (error) {
        if (!saving || ['ENGAGEMENT_CONFLICT', 'ENGAGEMENT_NOT_FOUND', 'ENGAGEMENT_LIMIT', 'INVALID_INPUT'].includes(error.code)) {
          await Promise.all(uploads.map(discard));
        }
        throw error;
      }
    }
    async function resolve(ref, owner) {
      if (!ref || typeof storage?.decryptDownloadUrl !== 'function') unavailable();
      const value = await storage.decryptDownloadUrl(ref.encryptedDownloadUrl);
      return storageDownloadUrl(value, owner, ref.storagePath);
    }
    async function materialize(moment) {
      const { id, userId, userName, caption, createdAt, mode, locked, partnerId, partnerName, status, canJoin, canReveal } = moment;
      return { id, userId, userName, caption, createdAt, mode, locked, partnerId, partnerName, status, canJoin, canReveal,
        image: locked ? null : await resolve(moment.imageRef, status === 'complete' ? partnerId : userId),
        preview: locked && moment.previewRef ? await resolve(moment.previewRef, userId) : null,
        ...(userId === uid ? { interactions: moment.interactions, interactionCount: moment.interactionCount } : {}) };
    }
    if (path === '/api/streak-shield') {
      method('GET');
      await send(200, await store.shield(uid, month, allowance)); return true;
    }
    if (path === '/api/streak-shield/restore') {
      method('POST'); await body([]);
      if (!allowance) fail(403, 'GOLD_REQUIRED', 'Khiên bảo vệ dành cho tài khoản Gold còn hiệu lực.');
      const saved = await store.shield(uid, month, allowance);
      if (saved.protectedDays.includes(yesterday)) { await send(200, { ...saved, protectedDay: yesterday }); return true; }
      if (!saved.remaining) fail(409, 'SHIELD_EMPTY', 'Bạn đã dùng hết khiên trong tháng này.');
      if (typeof adapter.history !== 'function') fail(503, 'SHIELD_HISTORY_UNAVAILABLE', 'Chưa xác minh được lịch sử để bảo vệ chuỗi.');
      const before = earlier(today, 2), posted = new Set(), seenCursors = new Set();
      let cursor, verified = false, previousAt = Infinity;
      // Author history is ordered newest first. Read past yesterday before proving a gap.
      for (let pageNumber = 0; pageNumber < 20 && !verified; pageNumber++) {
        const page = await authenticated(record, auth => adapter.history(auth, { userId: uid, limit: 30, ...(cursor ? { cursor } : {}) }));
        if (!page || !Array.isArray(page.moments)) fail(503, 'SHIELD_HISTORY_UNAVAILABLE', 'Lịch sử Locket chưa đủ để xác minh chuỗi.');
        for (const moment of page.moments) {
          const at = typeof moment.createdAt === 'number' ? (moment.createdAt < 1e12 ? moment.createdAt * 1000 : moment.createdAt) : Date.parse(moment.createdAt);
          if (!Number.isFinite(at) || at > current || at > previousAt || moment.userId !== uid) fail(503, 'SHIELD_HISTORY_UNAVAILABLE', 'Lịch sử Locket chưa đủ để xác minh chuỗi.');
          previousAt = at; posted.add(day(at));
        }
        if (page.hasMore === false || (Number.isFinite(previousAt) && day(previousAt) < yesterday)) verified = true;
        else {
          if (typeof page.cursor !== 'string' || !page.cursor || seenCursors.has(page.cursor)) break;
          seenCursors.add(page.cursor); cursor = page.cursor;
        }
      }
      if (!verified) fail(503, 'SHIELD_HISTORY_UNAVAILABLE', 'Chưa tải đủ lịch sử để xác nhận ngày bỏ lỡ. Hãy thử lại sau.');
      if (posted.has(yesterday) || !posted.has(before)) fail(409, 'SHIELD_NOT_NEEDED', 'Khiên chỉ cứu một ngày hôm qua bị bỏ lỡ sau chuỗi đã có.');
      await send(200, await store.protectDay(uid, { date: yesterday, month, allowance })); return true;
    }
    // Community visibility requires a fresh list of IDs, not a second profile lookup.
    const friendsResult = await loadFriends(record, { includeProfiles: false });
    const friendIds = (friendsResult?.friends || record.friends || []).map(friend => friend.id).filter(id => UID.test(id || ''));
    if (path === '/api/community/feed') {
      method('GET');
      const cursor = url.searchParams.get('cursor') || '';
      if (cursor && !UUID.test(cursor)) fail(400, 'INVALID_INPUT', 'Mốc tải ảnh không hợp lệ.');
      const page = await store.feed(uid, { cursor, friendIds });
      await send(200, { ...page, moments: await Promise.all(page.moments.map(materialize)) }); return true;
    }
    if (path === '/api/community/moments') {
      method('POST');
      if (!isGoldTier(tier)) fail(403, 'GOLD_REQUIRED', 'Tạo ảnh bí mật và khung bạn thân cần Gold.');
      const value = await body(['mode', 'image', 'preview', 'caption', 'recipients', 'requestId']);
      if (!['secret', 'coop'].includes(value.mode) || typeof value.caption !== 'string' || [...value.caption].length > 200
        || typeof value.requestId !== 'string' || !UUID.test(value.requestId) || !Array.isArray(value.recipients) || !value.recipients.length || value.recipients.length > 1000
        || value.recipients.some(id => id === uid || !UID.test(id || '') || !friendIds.includes(id))
        || new Set(value.recipients).size !== value.recipients.length || (value.mode === 'coop' && value.recipients.length !== 1)) {
        fail(400, 'INVALID_INPUT', 'Chọn bạn bè hợp lệ và nội dung ảnh dưới 200 ký tự. Khung đôi cần đúng một người bạn.');
      }
      const inputs = [[`community-${value.mode}-original`, image(value.image)]];
      if (value.preview !== undefined) {
        if (value.mode !== 'secret') fail(400, 'INVALID_INPUT', 'Ảnh xem trước chỉ dành cho ảnh bí mật.');
        inputs.push(['community-secret-preview', decodeImage(value.preview, { width: 16, height: 16, maxBytes: 2048 })]);
      }
      const { mode, requestId, recipients, caption } = value;
      const saved = await saveMedia(inputs, (imageRef, previewRef) => store.createMoment(uid, {
        mode, requestId, recipients, caption, tier, imageRef, previewRef, userName: userName(record), ownerSessionId: record.id,
      }));
      await send(200, { moment: await materialize(saved) }); return true;
    }
    const directReveal = path === '/api/community/reveal';
    const match = /^\/api\/community\/moments\/([a-f0-9-]{36})\/(reveal|join|source)$/.exec(path);
    if (directReveal || (match && UUID.test(match[1]))) {
      const action = directReveal ? 'reveal' : match[2];
      method(action === 'source' ? 'GET' : 'POST');
      const directValue = directReveal ? await body(['momentId', 'emoji', 'message']) : null;
      const momentId = directReveal ? directValue.momentId : match[1];
      if (typeof momentId !== 'string' || !UUID.test(momentId)) fail(400, 'INVALID_INPUT', 'Khoảnh khắc cần mở chưa hợp lệ.');
      const moment = await store.getMoment(uid, momentId);
      if (moment.userId === uid || !friendIds.includes(moment.userId)) fail(404, 'ENGAGEMENT_NOT_FOUND', 'Khoảnh khắc không tồn tại hoặc bạn không có quyền xem.');
      if (action === 'reveal') {
        const value = directValue || await body(['emoji', 'message']);
        if (moment.mode !== 'secret' || Object.keys(value).length !== (directReveal ? 2 : 1)
          || (!EMOJIS.has(value.emoji) && !(typeof value.message === 'string' && value.message.trim() && [...value.message].length <= 200))) {
          fail(400, 'INVALID_INPUT', 'Chọn một cảm xúc hoặc gửi lời nhắn từ 1 đến 200 ký tự.');
        }
        if (value.emoji && !isGoldTier(tier) && !['❤️','❤'].includes(value.emoji)) fail(403, 'GOLD_REQUIRED', 'Chọn tim hoặc nhập lời nhắn để mở ảnh.');
        const interaction = value.emoji ? { emoji: value.emoji } : { message: value.message.trim() };
        const saved = await store.revealMoment(uid, momentId, interaction);
        if (saved.locked || saved.mode !== 'secret' || saved.userId !== moment.userId || saved.id !== moment.id) unavailable();
        await send(200, { moment: await materialize(saved) }); return true;
      }
      if (moment.mode !== 'coop' || moment.locked) fail(404, 'ENGAGEMENT_NOT_FOUND', 'Không tìm thấy lời mời ghép ảnh.');
      if (action === 'source') {
        // Serve the authorized, waiting frame same-origin for canvas composition.
        if (!moment.canJoin) fail(409, 'ENGAGEMENT_CONFLICT', 'Khung ảnh đã được hưởng ứng.');
        const source = await resolve(moment.imageRef, moment.userId);
        const response = await (context.fetchImpl || fetch)(source, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(10_000) });
        if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/jpeg' || !response.body
          || Number(response.headers.get('content-length')) > MAX_UPLOAD_IMAGE_BYTES) unavailable();
        const chunks = [];
        let size = 0;
        for await (const chunk of response.body) {
          size += chunk.length;
          if (size > MAX_UPLOAD_IMAGE_BYTES) unavailable();
          chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks);
        if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) unavailable();
        await context.sendBytes(bytes, 'image/jpeg'); return true;
      }
      const value = await body(['image', 'requestId']);
      if (typeof value.requestId !== 'string' || !UUID.test(value.requestId)) fail(400, 'INVALID_INPUT', 'Yêu cầu ghép ảnh chưa hợp lệ.');
      const saved = await saveMedia([['community-coop-complete', image(value.image)]], imageRef =>
        store.joinMoment(uid, momentId, { imageRef, requestId: value.requestId, partnerName: userName(record), partnerSessionId: record.id }));
      await send(200, { moment: await materialize(saved) }); return true;
    }
    fail(404, 'NOT_FOUND', 'Không tìm thấy tính năng này.');
  };
}
