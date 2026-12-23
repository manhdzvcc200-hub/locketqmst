import { randomUUID } from 'node:crypto';
import { isGoldTier } from './membership.mjs';

const UID = /^[A-Za-z0-9_-]{1,128}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const ERRORS = {
  ENGAGEMENT_STORE_UNAVAILABLE: [503, 'Chưa đọc hoặc lưu được khoảnh khắc chung. Hãy thử lại sau.'],
  ENGAGEMENT_NOT_FOUND: [404, 'Khoảnh khắc không tồn tại hoặc bạn không có quyền xem.'],
  ENGAGEMENT_CONFLICT: [409, 'Khung ảnh đã được hưởng ứng. Hãy làm mới để xem ảnh chung.'],
  ENGAGEMENT_LIMIT: [429, 'Bạn đã đạt giới hạn lưu ảnh chung. Hãy thử lại sau.'],
  SHIELD_EMPTY: [409, 'Bạn đã dùng hết khiên bảo vệ trong tháng này.'],
  INVALID_INPUT: [400, 'Dữ liệu gửi lên không hợp lệ.'],
};
function failure(code) {
  const [status, message] = ERRORS[code] || ERRORS.ENGAGEMENT_STORE_UNAVAILABLE;
  return Object.assign(new Error(message), { status, code: Object.hasOwn(ERRORS, code) ? code : 'ENGAGEMENT_STORE_UNAVAILABLE' });
}
const allowed = (row, uid) => row && (row.userId === uid || row.recipients.includes(uid));
const DAY = 86_400_000;
const copy = value => structuredClone(value);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

function momentView(row, uid) {
  const own = row.userId === uid;
  const unlocked = row.mode !== 'secret' || own || Object.hasOwn(row.unlocks, uid);
  return {
    id: row.id, userId: row.userId, userName: row.userName, caption: row.caption,
    createdAt: row.createdAt, mode: row.mode, locked: !unlocked,
    imageRef: unlocked ? copy(row.joinedRef || row.imageRef) : null,
    previewRef: unlocked ? null : copy(row.previewRef || null),
    partnerId: row.partnerId || null, partnerName: row.partnerName || '', status: row.status,
    canJoin: row.mode === 'coop' && row.status === 'waiting' && !own,
    canReveal: row.mode === 'secret' && !unlocked,
    ...(own ? { interactionCount: Object.keys(row.unlocks).length, interactions: Object.entries(row.unlocks).slice(-50).map(([userId, value]) => ({ userId, ...value })) } : {}),
  };
}

/** Local development only. Hosted deployments must use the Supabase store. */
export function createMemoryEngagementStore({ now = Date.now } = {}) {
  const rows = new Map(), shields = new Map(), pending = new Map();
  const active = row => row && Date.parse(row.createdAt) >= now() - 30 * DAY;
  const get = (uid, id) => {
    const row = rows.get(id);
    if (!active(row) || !allowed(row, uid)) throw failure('ENGAGEMENT_NOT_FOUND');
    return row;
  };
  const staged = (uid, ref) => {
    const asset = pending.get(ref?.storagePath);
    if (!asset || asset.owner_uid !== uid || asset.encrypted_download_url !== ref.encryptedDownloadUrl
      || Date.parse(asset.expires_at) <= now()) throw failure('INVALID_INPUT');
  };
  function shield(uid, month, allowance) {
    const ledger = shields.get(uid) || new Map();
    const protectedDays = [...ledger.keys()].sort();
    const used = [...ledger.values()].filter(value => value === month).length;
    return { month, allowance, used, remaining: Math.max(0, allowance - used), protectedDays, scope: 'website' };
  }
  return {
    async stageMedia(uid, sessionId, ref) {
      if (!validRef(ref, uid) || pending.has(ref.storagePath)) throw failure('INVALID_INPUT');
      pending.set(ref.storagePath, { id: randomUUID(), owner_uid: uid, owner_session_id: sessionId, storage_path: ref.storagePath,
        encrypted_download_url: ref.encryptedDownloadUrl, expires_at: new Date(now() + 15 * 60_000).toISOString() });
    },
    async discardMedia(uid, path) {
      if (pending.get(path)?.owner_uid === uid) pending.delete(path);
    },
    async createMoment(uid, data) {
      if (data.image !== undefined || data.preview !== undefined) throw failure('INVALID_INPUT');
      const previous = [...rows.values()].find(row => row.userId === uid && row.requestId === data.requestId);
      if (previous) return momentView(get(uid, previous.id), uid);
      staged(uid, data.imageRef);
      if (data.previewRef) staged(uid, data.previewRef);
      if (!isGoldTier(data.tier)) {
        const own = [...rows.values()].filter(row => row.userId === uid && active(row));
        if (own.length >= 20 || own.filter(row => Date.parse(row.createdAt) > now() - DAY).length >= 10) throw failure('ENGAGEMENT_LIMIT');
      }
      const row = { ...copy(data), id: randomUUID(), userId: uid, createdAt: new Date(now()).toISOString(),
        status: data.mode === 'coop' ? 'waiting' : 'published', partnerId: null, partnerName: '', joinRequestId: null, unlocks: {} };
      rows.set(row.id, row);
      pending.delete(row.imageRef.storagePath);
      if (row.previewRef) pending.delete(row.previewRef.storagePath);
      return momentView(row, uid);
    },
    async getMoment(uid, id) { return momentView(get(uid, id), uid); },
    async feed(uid, { cursor = '', friendIds = [] } = {}) {
      const sorted = [...rows.values()].filter(row => active(row) && allowed(row, uid) && (row.userId === uid || friendIds.includes(row.userId)))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
      const start = cursor ? sorted.findIndex(row => row.id === cursor) + 1 : 0;
      if (cursor && !start) throw failure('INVALID_INPUT');
      const page = sorted.slice(start, start + 3), hasMore = sorted.length > start + 3;
      return { moments: page.map(row => momentView(row, uid)), hasMore, nextCursor: hasMore ? page.at(-1).id : null };
    },
    async revealMoment(uid, id, interaction) {
      const row = get(uid, id);
      if (row.mode !== 'secret' || row.userId === uid) throw failure('INVALID_INPUT');
      if (!Object.hasOwn(row.unlocks, uid)) Object.defineProperty(row.unlocks, uid, { enumerable: true, value: { ...copy(interaction), createdAt: new Date(now()).toISOString() } });
      return momentView(row, uid);
    },
    async joinMoment(uid, id, { imageRef, requestId, partnerName, partnerSessionId }) {
      const row = get(uid, id);
      if (row.mode !== 'coop' || row.userId === uid) throw failure('INVALID_INPUT');
      if (row.status === 'complete') {
        if (row.partnerId === uid && row.joinRequestId === requestId) return momentView(row, uid);
        throw failure('ENGAGEMENT_CONFLICT');
      }
      staged(uid, imageRef);
      row.joinedRef = copy(imageRef); row.partnerSessionId = partnerSessionId;
      pending.delete(imageRef.storagePath);
      row.status = 'complete'; row.partnerId = uid; row.partnerName = partnerName; row.joinRequestId = requestId;
      return momentView(row, uid);
    },
    async cleanupCandidates(limit = 100) {
      const expired = [...rows.values()].filter(row => !active(row)).map(row => ({
        id: row.id, owner_uid: row.userId, owner_session_id: row.ownerSessionId,
        storage_path: row.imageRef.storagePath, encrypted_download_url: row.imageRef.encryptedDownloadUrl,
        preview_path: row.previewRef?.storagePath, preview_encrypted_download_url: row.previewRef?.encryptedDownloadUrl,
        partner_uid: row.partnerId, partner_session_id: row.partnerSessionId,
        joined_path: row.joinedRef?.storagePath, joined_encrypted_download_url: row.joinedRef?.encryptedDownloadUrl,
        expires_at: new Date(Date.parse(row.createdAt) + 30 * DAY).toISOString(),
      }));
      return copy([...expired, ...[...pending.values()].filter(row => Date.parse(row.expires_at) <= now())].slice(0, limit));
    },
    async cleanupFinalize(id, deletedPaths) {
      const row = rows.get(id);
      if (!row) {
        const asset = pending.get(deletedPaths[0]);
        return !!asset && asset.id === id && deletedPaths.length === 1 && Date.parse(asset.expires_at) <= now() && pending.delete(asset.storage_path);
      }
      const expected = [row.imageRef, row.previewRef, row.joinedRef].filter(Boolean).map(ref => ref.storagePath);
      return !active(row) && expected.length === deletedPaths.length && expected.every(path => deletedPaths.includes(path)) && rows.delete(id);
    },
    async shield(uid, month, allowance) { return shield(uid, month, allowance); },
    async protectDay(uid, { date, month, allowance }) {
      // Consumption belongs to the month of the restoration, including month boundaries.
      if (!validDate(date) || !/^\d{4}-\d{2}$/.test(month) || ![1, 2].includes(allowance)) throw failure('INVALID_INPUT');
      const days = shields.get(uid) || new Map();
      if (!days.has(date) && shield(uid, month, allowance).remaining === 0) throw failure('SHIELD_EMPTY');
      days.set(date, days.get(date) || month); shields.set(uid, days);
      return { ...shield(uid, month, allowance), protectedDay: date };
    },
  };
}

const PATH = /^users\/([A-Za-z0-9_-]{1,128})\/moments\/thumbnails\/[a-f0-9]{20}\.jpg$/;
const CIPHER = /^v1\.[a-zA-Z0-9_-]{16}\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]{1,2048}$/;
function validRef(ref, uid) {
  return !!ref && typeof ref.storagePath === 'string' && PATH.exec(ref.storagePath)?.[1] === uid
    && typeof ref.encryptedDownloadUrl === 'string' && CIPHER.test(ref.encryptedDownloadUrl)
    && Object.keys(ref).length === 2;
}
function cleanMoment(value) {
  if (!value || !UUID.test(value.id || '') || !UID.test(value.userId || '') || typeof value.userName !== 'string'
    || typeof value.caption !== 'string' || !['secret', 'coop'].includes(value.mode) || typeof value.locked !== 'boolean'
    || typeof value.createdAt !== 'string' || !Number.isFinite(Date.parse(value.createdAt))
    || !['waiting', 'published', 'complete'].includes(value.status) || typeof value.canJoin !== 'boolean' || typeof value.canReveal !== 'boolean'
    || (value.partnerId !== null && !UID.test(value.partnerId || '')) || typeof value.partnerName !== 'string') throw failure('ENGAGEMENT_STORE_UNAVAILABLE');
  const owner = value.status === 'complete' ? value.partnerId : value.userId;
  if ((value.locked ? value.imageRef !== null : !validRef(value.imageRef, owner))
    || (value.previewRef != null && (!value.locked || !validRef(value.previewRef, value.userId)))) throw failure('ENGAGEMENT_STORE_UNAVAILABLE');
  // Never spread untrusted stored data: only the explicit public shape is returned.
  return { id: value.id, userId: value.userId, userName: value.userName, caption: value.caption, createdAt: value.createdAt,
    mode: value.mode, locked: value.locked,
    imageRef: value.locked ? null : value.imageRef || null, previewRef: value.locked ? value.previewRef || null : null,
    partnerId: value.partnerId, partnerName: value.partnerName, status: value.status, canJoin: value.canJoin, canReveal: value.canReveal,
    ...(Array.isArray(value.interactions) ? { interactionCount: Number.isSafeInteger(value.interactionCount) ? value.interactionCount : value.interactions.length, interactions: value.interactions.slice(-50).map(item => ({ userId: item.userId,
      ...(typeof item.emoji === 'string' ? { emoji: item.emoji } : {}), ...(typeof item.message === 'string' ? { message: item.message } : {}), createdAt: item.createdAt })) } : {}) };
}
function cleanShield(value) {
  if (!value || typeof value.month !== 'string' || !/^\d{4}-\d{2}$/.test(value.month) || ![0, 1, 2].includes(value.allowance)
    || !Number.isSafeInteger(value.used) || value.used < 0 || !Number.isSafeInteger(value.remaining) || value.remaining !== Math.max(0, value.allowance - value.used)
    || !Array.isArray(value.protectedDays) || value.protectedDays.some(date => !validDate(date))) throw failure('ENGAGEMENT_STORE_UNAVAILABLE');
  return { month: value.month, allowance: value.allowance, used: value.used, remaining: value.remaining,
    protectedDays: value.protectedDays, scope: 'website', ...(validDate(value.protectedDay) ? { protectedDay: value.protectedDay } : {}) };
}

export function createSupabaseEngagementStore({ url, serviceRoleKey, fetchImpl = fetch } = {}) {
  let origin;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash
      || typeof serviceRoleKey !== 'string' || !serviceRoleKey.trim()) throw new Error();
    origin = parsed.origin;
  } catch { throw new Error('Configure SUPABASE_URL and a server service-role key for the engagement store.'); }
  async function call(name, body) {
    let result;
    try {
      const response = await fetchImpl(`${origin}/rest/v1/rpc/${name}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { apikey: serviceRoleKey, ...(serviceRoleKey.split('.').length === 3 ? { Authorization: `Bearer ${serviceRoleKey}` } : {}),
          Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) throw failure('ENGAGEMENT_STORE_UNAVAILABLE');
      result = await response.json();
    } catch { throw failure('ENGAGEMENT_STORE_UNAVAILABLE'); }
    if (result?.error) throw failure(result.error);
    return result;
  }
  function rpc(action, uid, payload = {}) {
    if (!UID.test(uid || '') || Object.hasOwn(payload, 'image') || Object.hasOwn(payload, 'preview')
      || (payload.imageRef && !validRef(payload.imageRef, uid)) || (payload.previewRef && !validRef(payload.previewRef, uid))) throw failure('INVALID_INPUT');
    return call('luma_engagement', { p_action: action, p_uid: uid, p_payload: payload });
  }
  return {
    async stageMedia(uid, sessionId, imageRef) {
      if (await rpc('stage', uid, { sessionId, imageRef }) !== true) throw failure('ENGAGEMENT_STORE_UNAVAILABLE');
    },
    async discardMedia(uid, storagePath) {
      await rpc('discard', uid, { storagePath });
    },
    async cleanupCandidates(limit = 100) {
      const result = await call('luma_engagement_cleanup_candidates', { p_limit: limit });
      if (!Array.isArray(result) || result.length > limit || result.some(item => !UUID.test(item?.id || '') || !UID.test(item.owner_uid || '')
        || !validRef({ storagePath: item.storage_path, encryptedDownloadUrl: item.encrypted_download_url }, item.owner_uid)
        || (item.preview_path && !validRef({ storagePath: item.preview_path, encryptedDownloadUrl: item.preview_encrypted_download_url }, item.owner_uid))
        || (item.joined_path && !validRef({ storagePath: item.joined_path, encryptedDownloadUrl: item.joined_encrypted_download_url }, item.partner_uid)))) {
        throw failure('ENGAGEMENT_STORE_UNAVAILABLE');
      }
      return result;
    },
    async cleanupFinalize(id, deletedPaths) {
      return (await call('luma_engagement_cleanup_finalize', { p_id: id, p_deleted_paths: deletedPaths })) === true;
    },
    async createMoment(uid, data) {
      // Older luma_engagement functions only recognize this quota key for
      // unlimited creation. The RPC never stores it as a membership tier.
      const payload = isGoldTier(data.tier) ? { ...data, tier: 'diamond' } : data;
      return cleanMoment(await rpc('create', uid, payload));
    },
    async getMoment(uid, id) { return cleanMoment(await rpc('get', uid, { id })); },
    async feed(uid, { cursor = '', friendIds = [] } = {}) {
      const page = await rpc('feed', uid, { cursor, friendIds });
      if (!page || !Array.isArray(page.moments) || page.moments.length > 3 || typeof page.hasMore !== 'boolean'
        || (page.nextCursor !== null && !UUID.test(page.nextCursor || ''))) throw failure('ENGAGEMENT_STORE_UNAVAILABLE');
      return { moments: page.moments.map(cleanMoment), hasMore: page.hasMore, nextCursor: page.nextCursor };
    },
    async revealMoment(uid, id, interaction) { return cleanMoment(await rpc('reveal', uid, { id, ...interaction })); },
    async joinMoment(uid, id, data) { return cleanMoment(await rpc('join', uid, { id, ...data })); },
    async shield(uid, month, allowance) { return cleanShield(await rpc('shield', uid, { month, allowance })); },
    async protectDay(uid, data) { return cleanShield(await rpc('protect', uid, data)); },
  };
}
