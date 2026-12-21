import { randomBytes } from 'node:crypto';

// This is the owner's Locket UID, never an email, username or client-supplied ID.
export const DEFAULT_ADMIN_LOCKET_UID = 'paddhELa48PH5GKzU4CWTVC79ox1';
const UID = /^[A-Za-z0-9_-]{1,128}$/;
const PLANS = new Set(['30d', '1y', 'lifetime']);
const GIFT_PLANS = new Set(['3d', ...PLANS]);
export class AdminRequestError extends Error {
  constructor(status, code, message) { super(message); Object.assign(this, { status, code }); }
}
const fail = (status, code, message) => { throw new AdminRequestError(status, code, message); };
export function resolveAdminUids(value) {
  if (value === undefined) return new Set();
  if (typeof value !== 'string') throw new Error('ADMIN_LOCKET_UIDS must be a comma-separated list of Locket UIDs.');
  const ids = value.split(/[\s,]+/u).filter(Boolean);
  if (ids.some(id => !UID.test(id))) throw new Error('ADMIN_LOCKET_UIDS contains an invalid Locket UID.');
  // An explicitly empty allowlist denies everyone; it must not re-enable the fallback.
  return new Set(ids);
}
function keys(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) {
    fail(400, 'INVALID_INPUT', 'Dữ liệu có trường không được hỗ trợ.');
  }
}
function bool(value) {
  if (typeof value !== 'boolean') fail(400, 'INVALID_INPUT', 'Trạng thái không hợp lệ.');
  return value;
}
function plan(value) {
  if (!PLANS.has(value)) fail(400, 'INVALID_INPUT', 'Chọn gói 30 ngày, 1 năm hoặc vĩnh viễn.');
  return value;
}
export function requireAdminStore(store) {
  if (!store) fail(503, 'ADMIN_STORE_UNAVAILABLE', 'Chưa kết nối được dữ liệu quản trị. Hãy thử lại sau.');
  return store;
}

function validateTierChange(body, now) {
  keys(body, ['tier', 'durationType', 'customDate', 'note']);
  if (!['free', 'gold', 'diamond'].includes(body.tier)) fail(400, 'INVALID_INPUT', 'Hạng thành viên không hợp lệ.');
  if (typeof body.note !== 'string' || body.note.length > 500 || /[\u0000-\u001f\u007f]/u.test(body.note)) fail(400, 'INVALID_INPUT', 'Ghi chú tối đa 500 ký tự, không có ký tự điều khiển.');
  if (body.tier === 'free') return { tier: 'free', durationType: 'forever', customDate: null, note: body.note.trim() };
  if (!['30days', '1year', 'forever', 'custom'].includes(body.durationType)) fail(400, 'INVALID_INPUT', 'Chọn thời hạn sử dụng hợp lệ.');
  if (body.durationType === 'custom') {
    const date = body.customDate;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(400, 'INVALID_INPUT', 'Chọn ngày hết hạn hợp lệ.');
    const start = Date.parse(`${date}T00:00:00.000+07:00`);
    if (!Number.isFinite(start) || new Date(start + 7 * 3600_000).toISOString().slice(0, 10) !== date || start + 86400_000 <= now()) fail(400, 'INVALID_INPUT', 'Ngày hết hạn phải từ hôm nay trở đi theo giờ Việt Nam.');
  } else if (body.customDate != null) fail(400, 'INVALID_INPUT', 'Ngày tùy chọn chỉ dành cho thời hạn tùy chỉnh.');
  return { tier: body.tier, durationType: body.durationType, customDate: body.durationType === 'custom' ? body.customDate : null, note: body.note.trim() };
}

// Authentication, account blocking and CSRF run in server.mjs before this router.
export async function adminRequest({ req, url, store, readBody, adminUids, actorUid, now = Date.now }) {
  const path = url.pathname, method = req.method;
  const tierMember = /^\/api\/admin\/users\/([A-Za-z0-9_-]{1,128})\/tier$/.exec(path);
  if (tierMember && method === 'POST') {
    const change = validateTierChange(await readBody(req, 4096), now);
    return { body: { profile: await requireAdminStore(store).setTier(tierMember[1], { ...change, actorUid }) } };
  }
  if (path === '/api/admin/overview' && method === 'GET') return { body: await requireAdminStore(store).overview() };
  if (path === '/api/admin/users' && method === 'GET') {
    const query = (url.searchParams.get('q') || '').trim().replace(/^@/, '');
    const rawPage = url.searchParams.get('page') || '1';
    if (query.length > 120 || !/^[1-9]\d{0,5}$/.test(rawPage)) fail(400, 'INVALID_INPUT', 'Từ khóa hoặc trang không hợp lệ.');
    return { body: await requireAdminStore(store).listMembers({ query, page: Number(rawPage), pageSize: 20 }) };
  }
  const member = /^\/api\/admin\/users\/([A-Za-z0-9_-]{1,128})$/.exec(path);
  if (member && method === 'POST') {
    const body = await readBody(req, 2048);
    keys(body, ['isGold', 'plan', 'isBlocked']);
    if (Object.hasOwn(body, 'isBlocked')) {
      if (Object.keys(body).length !== 1) fail(400, 'INVALID_INPUT', 'Mỗi lần chỉ cập nhật một quyền.');
      if (bool(body.isBlocked) && adminUids.has(member[1])) fail(409, 'ADMIN_ACCOUNT_PROTECTED', 'Không thể khóa tài khoản quản trị viên.');
      return { body: { profile: await requireAdminStore(store).setBlocked(member[1], body.isBlocked) } };
    }
    const enabled = bool(body.isGold);
    if (enabled || body.plan !== undefined) plan(body.plan);
    return { body: { profile: await requireAdminStore(store).setGold(member[1], { enabled, plan: body.plan || '30d' }) } };
  }
  if (path === '/api/admin/gift-codes' && method === 'GET') return { body: { codes: await requireAdminStore(store).listGiftCodes() } };
  if (path === '/api/admin/gift-codes' && method === 'POST') {
    const body = await readBody(req, 2048);
    keys(body, ['tier', 'maxUses', 'plan', 'expiresAt', 'customCode']);
    const giftPlan = body.plan ?? '3d';
    if (!GIFT_PLANS.has(giftPlan)) fail(400, 'INVALID_INPUT', 'Chọn gói 3 ngày, 30 ngày, 1 năm hoặc vĩnh viễn.');
    const tier = body.tier === undefined ? 'gold' : body.tier;
    if (!['gold', 'diamond'].includes(tier)) fail(400, 'INVALID_INPUT', 'Chọn loại mã Gold hoặc Diamond.');
    if (!Number.isSafeInteger(body.maxUses) || body.maxUses < 1 || body.maxUses > 100_000) fail(400, 'INVALID_INPUT', 'Số lượt dùng phải từ 1 đến 100.000.');
    const expiresAt = body.expiresAt == null || body.expiresAt === '' ? null : body.expiresAt;
    if (expiresAt !== null && (typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= now())) fail(400, 'INVALID_INPUT', 'Hạn đổi mã phải ở thời điểm tương lai.');
    const customCode = body.customCode == null || body.customCode === '' ? '' : typeof body.customCode === 'string' ? body.customCode.trim().toUpperCase() : null;
    if (customCode === null || (customCode && (!/^[A-Z0-9][A-Z0-9-]{3,63}$/.test(customCode) || (/^QMST-(?:GOLD|DIAMOND)-/.test(customCode) && !customCode.startsWith(`QMST-${tier.toUpperCase()}-`))))) fail(400, 'INVALID_INPUT', 'Mã gồm 4–64 chữ cái, số hoặc dấu gạch ngang; tiền tố phải đúng hạng.');
    const code = customCode || `QMST-${tier.toUpperCase()}-${randomBytes(10).toString('hex').toUpperCase()}`;
    return { status: 201, body: { code: await requireAdminStore(store).createGiftCode({ code, tier, maxUses: body.maxUses, plan: giftPlan, expiresAt }) } };
  }
  const gift = /^\/api\/admin\/gift-codes\/([A-Za-z0-9_-]{1,128})$/.exec(path);
  if (gift && method === 'POST') {
    const body = await readBody(req, 1024); keys(body, ['enabled']);
    return { body: { code: await requireAdminStore(store).setGiftCodeEnabled(gift[1], bool(body.enabled)) } };
  }
  if (path === '/api/admin/banner' && method === 'POST') {
    const body = await readBody(req, 4096); keys(body, ['enabled', 'message']); bool(body.enabled);
    if (typeof body.message !== 'string' || body.message.length > 280 || /[\u0000-\u001f\u007f]/u.test(body.message) || (body.enabled && !body.message.trim())) fail(400, 'INVALID_INPUT', 'Nhập một dòng thông báo tối đa 280 ký tự.');
    return { body: await requireAdminStore(store).setBanner({ enabled: body.enabled, message: body.message.trim() }) };
  }
  return null;
}
