const UID = /^[A-Za-z0-9_-]{1,128}$/;
const CODE = /^[A-Z0-9][A-Z0-9-]{3,63}$/;
const matchingCodeTier = (code, tier) => !/^QMST-(?:GOLD|DIAMOND)-/.test(code) || code.startsWith(`QMST-${tier.toUpperCase()}-`);
const PLANS = new Set(['30d', '1y', 'lifetime']);
const GIFT_PLANS = new Set(['3d', ...PLANS]);
const STORED_TIERS = new Set(['free', 'gold', 'diamond']);
const publicTier = tier => tier === 'diamond' ? 'gold' : tier;
const DURATIONS = new Set(['30days','1year','forever','custom']);
const unavailable = () => Object.assign(new Error('Chưa đọc hoặc lưu được dữ liệu quản trị. Vui lòng thử lại sau.'), { status: 503, code: 'ADMIN_STORE_UNAVAILABLE' });
const invalid = () => Object.assign(new Error('Dữ liệu gửi lên không hợp lệ.'), { status: 400, code: 'INVALID_INPUT' });
const errors = {
  ADMIN_SCHEMA_MISSING: [503, 'Chưa áp dụng cấu hình thành viên trên máy chủ dữ liệu.'],
  INVALID_INPUT: [400, 'Dữ liệu gửi lên không hợp lệ.'],
  MEMBER_NOT_FOUND: [404, 'Không tìm thấy tài khoản.'],
  ACCOUNT_BLOCKED: [403, 'Tài khoản đã bị khóa truy cập.'],
  GIFT_CODE_INVALID: [400, 'Mã kích hoạt không hợp lệ, đã hết hạn hoặc hết lượt dùng.'],
  GIFT_CODE_REDEEMED: [409, 'Bạn đã sử dụng mã kích hoạt này.'],
  GIFT_CODE_NOT_FOUND: [404, 'Không tìm thấy mã kích hoạt.'],
  GIFT_CODE_EXISTS: [409, 'Mã này đã tồn tại. Hãy chọn tên mã khác.'],
  GIFT_TIER_CONFLICT: [409, 'Hãy đăng nhập lại để cập nhật gói Gold. Mã chưa được sử dụng.'],
  GIFT_CODE_RATE_LIMIT: [429, 'Bạn đã thử quá nhiều mã. Hãy đợi 15 phút rồi thử lại.'],
};
const uid = value => typeof value === 'string' && UID.test(value);
const timestamp = value => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
const count = value => Number.isSafeInteger(value) && value >= 0;
function member(row) {
  if (!row || !uid(row.uid) || typeof row.display_name !== 'string' || typeof row.username !== 'string' || typeof row.avatar !== 'string' ||
      typeof row.is_gold !== 'boolean' || typeof row.is_blocked !== 'boolean' || !timestamp(row.gold_expires_at) ||
      !timestamp(row.created_at) || row.created_at === null || !count(row.successful_uploads)) throw unavailable();
  const tier = row.tier ?? (row.is_gold ? 'gold' : 'free');
  const configuredTier = row.configured_tier ?? tier;
  const tierExpiresAt = row.tier_expires_at ?? row.gold_expires_at;
  if (!STORED_TIERS.has(tier) || !STORED_TIERS.has(configuredTier) || (tier !== 'free') !== row.is_gold || !timestamp(tierExpiresAt)) throw unavailable();
  return { uid: row.uid, displayName: row.display_name, username: row.username, avatar: row.avatar,
    tier: publicTier(tier), configuredTier: publicTier(configuredTier), tierExpiresAt,
    isGold: row.is_gold, goldExpiresAt: row.gold_expires_at, isBlocked: row.is_blocked,
    createdAt: row.created_at, successfulUploads: row.successful_uploads };
}
function gift(row) {
  if (!row || typeof row.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(row.id) || typeof row.code !== 'string' || !CODE.test(row.code) ||
      !Number.isSafeInteger(row.max_uses) || row.max_uses < 1 || !count(row.used_count) || row.used_count > row.max_uses ||
      !GIFT_PLANS.has(row.plan) || typeof row.enabled !== 'boolean' || !timestamp(row.expires_at) || !timestamp(row.created_at) || row.created_at === null) throw unavailable();
  const tier = row.tier ?? (row.code.startsWith('QMST-DIAMOND-') ? 'diamond' : 'gold');
  if (!['gold', 'diamond'].includes(tier) || !matchingCodeTier(row.code, tier)) throw unavailable();
  return { id: row.id, code: row.code, tier: publicTier(tier), maxUses: row.max_uses, usedCount: row.used_count, plan: row.plan,
    enabled: row.enabled, expiresAt: row.expires_at, createdAt: row.created_at };
}
function banner(row) {
  if (!row || typeof row.enabled !== 'boolean' || typeof row.message !== 'string' || row.message.length > 300) throw unavailable();
  return { enabled: row.enabled, message: row.message };
}

/** This module is server-only; every request uses the dedicated service-role key. */
export function createSupabaseAdminStore({ url, serviceRoleKey, fetchImpl = fetch } = {}) {
  let origin;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash ||
        typeof serviceRoleKey !== 'string' || !serviceRoleKey.trim()) throw new Error();
    origin = parsed.origin;
  } catch { throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must configure the server admin store.'); }

  async function rpc(action, payload = {}) {
    let data;
    try {
      const response = await fetchImpl(`${origin}/rest/v1/rpc/luma_admin_control`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { apikey: serviceRoleKey,
          ...(serviceRoleKey.split('.').length === 3 ? { Authorization: `Bearer ${serviceRoleKey}` } : {}),
          Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_action: action, p_payload: payload }),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => ({}));
        if (['PGRST202', '42883', '42P01'].includes(failure?.code)) throw Object.assign(unavailable(), { code: 'ADMIN_SCHEMA_MISSING' });
        throw unavailable();
      }
      data = await response.json();
    } catch (error) { if (error.code === 'ADMIN_SCHEMA_MISSING') throw error; throw unavailable(); }
    if (data && typeof data === 'object' && Object.hasOwn(data, 'error')) {
      const known = errors[data.error];
      if (!known) throw unavailable();
      throw Object.assign(new Error(known[1]), { status: known[0], code: data.error });
    }
    return data;
  }
  return {
    async upsertMember({ uid: userId, displayName = '', username = '', avatar = '' } = {}) {
      if (!uid(userId) || typeof displayName !== 'string' || displayName.length > 200 || typeof username !== 'string' || username.length > 200 ||
          typeof avatar !== 'string' || avatar.length > 2048) throw invalid();
      const row = await rpc('upsert_member', { uid: userId, displayName, username, avatar });
      const result = member(row);
      if (result.uid !== userId) throw unavailable();
      // Login and session restoration migrate legacy lifetime tiers. Current
      // database functions still reject Gold codes for stored Diamond members.
      if (row.tier === 'diamond') result.needsGoldMigration = true;
      return result;
    },
    async getMember(userId) {
      if (!uid(userId)) throw invalid();
      const row = await rpc('member', { uid: userId });
      if (row === null) return null;
      const result = member(row);
      if (result.uid !== userId) throw unavailable();
      if (row.tier === 'diamond') result.needsGoldMigration = true;
      return result;
    },
    async listMembers({ query = '', page = 1, pageSize = 20 } = {}) {
      if (typeof query !== 'string' || query.length > 200 || !Number.isSafeInteger(page) || page < 1 || page > 999999 ||
          !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 50) throw invalid();
      const result = await rpc('members', { query, page, pageSize });
      if (!result || !Array.isArray(result.users) || !count(result.total) || result.page !== page || result.pageSize !== pageSize || result.users.length > pageSize) throw unavailable();
      const users = result.users.map(member);
      if (new Set(users.map(row => row.uid)).size !== users.length) throw unavailable();
      return { users, total: result.total, page, pageSize };
    },
    async setGold(userId, { enabled, plan } = {}) {
      if (!uid(userId) || typeof enabled !== 'boolean' || !PLANS.has(plan)) throw invalid();
      const result = member(await rpc('set_gold', { uid: userId, enabled, plan }));
      if (result.uid !== userId) throw unavailable();
      return result;
    },
    async setTier(userId, { tier, durationType, customDate = null, note = '', actorUid } = {}) {
      if (!uid(userId) || !uid(actorUid) || !['free', 'gold'].includes(tier) || (tier !== 'free' && !DURATIONS.has(durationType)) ||
          typeof note !== 'string' || note.length > 500 || /[\u0000-\u001f\u007f-\u009f]/u.test(note)) throw invalid();
      if (tier !== 'free' && durationType === 'custom') {
        if (typeof customDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(customDate)) throw invalid();
        const calendarDate = new Date(`${customDate}T00:00:00.000Z`);
        const endOfDay = Date.parse(`${customDate}T23:59:59.999+07:00`);
        if (!Number.isFinite(calendarDate.getTime()) || calendarDate.toISOString().slice(0,10) !== customDate || endOfDay <= Date.now()) throw invalid();
      }
      const row = await rpc('set_tier',{ uid: userId, tier, durationType: tier === 'free' ? null : durationType,
        customDate: tier !== 'free' && durationType === 'custom' ? customDate : null, note: note.trim(), actorUid });
      const result = member(row);
      if (result.uid !== userId || (row.configured_tier ?? row.tier ?? result.configuredTier) !== tier) throw unavailable();
      return result;
    },
    async setBlocked(userId, blocked) {
      if (!uid(userId) || typeof blocked !== 'boolean') throw invalid();
      const result = member(await rpc('set_blocked', { uid: userId, blocked }));
      if (result.uid !== userId || result.isBlocked !== blocked) throw unavailable();
      return result;
    },
    async overview() {
      const result = await rpc('overview');
      // The deployed RPC returns mutually exclusive active memberships by tier.
      const { members, goldMembers, diamondMembers = 0, activeGiftCodes, successfulUploads } = result?.stats ?? {};
      if (![members, goldMembers, diamondMembers, activeGiftCodes, successfulUploads].every(count)
          || goldMembers + diamondMembers > members) throw unavailable();
      return { stats: { members, goldMembers: goldMembers + diamondMembers, activeGiftCodes, successfulUploads }, banner: banner(result.banner) };
    },
    async listGiftCodes() {
      const rows = await rpc('gift_codes');
      if (!Array.isArray(rows) || rows.length > 200) throw unavailable();
      return rows.map(gift);
    },
    async createGiftCode({ code, tier = 'gold', maxUses, plan, expiresAt = null } = {}) {
      if (typeof code !== 'string' || !CODE.test(code) || tier !== 'gold' || !matchingCodeTier(code, tier) || !Number.isSafeInteger(maxUses) || maxUses < 1 || maxUses > 100000 || !GIFT_PLANS.has(plan) || !timestamp(expiresAt)) throw invalid();
      const row = await rpc('create_gift_code', { code, tier, maxUses, plan, expiresAt });
      const result = gift(row);
      if (result.code !== code || (row.tier ?? result.tier) !== tier || result.maxUses !== maxUses || result.plan !== plan) throw unavailable();
      return result;
    },
    async setGiftCodeEnabled(id, enabled) {
      if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id) || typeof enabled !== 'boolean') throw invalid();
      const result = gift(await rpc('set_gift_code_enabled', { id, enabled }));
      if (result.id !== id || result.enabled !== enabled) throw unavailable();
      return result;
    },
    async getBanner() { return banner(await rpc('banner')); },
    async setBanner(value) {
      if (!value || typeof value.enabled !== 'boolean' || typeof value.message !== 'string' || value.message.length > 300 || (value.enabled && !value.message.trim())) throw invalid();
      const result = banner(await rpc('set_banner', { enabled: value.enabled, message: value.message }));
      if (result.enabled !== value.enabled || result.message !== value.message.trim()) throw unavailable();
      return result;
    },
    async redeem(userId, code) {
      if (!uid(userId) || typeof code !== 'string' || code.length > 100) throw invalid();
      // Malformed strings also reach the atomic rate limiter, avoiding a local
      // validation bypass that would allow unlimited guesses of bad formats.
      const result = member(await rpc('redeem', { uid: userId, code: code.trim().toUpperCase() }));
      if (result.uid !== userId || !result.isGold || result.isBlocked) throw unavailable();
      return result;
    },
    async recordUpload(userId, eventId) {
      if (!uid(userId) || typeof eventId !== 'string' || eventId.length < 1 || eventId.length > 200) throw invalid();
      const result = await rpc('record_upload', { uid: userId, eventId });
      if (result?.ok !== true) throw unavailable();
      return true;
    },
    async listBadgeProfiles(ids) {
      if (!Array.isArray(ids) || ids.length > 100 || ids.some(value => !uid(value))) throw invalid();
      const unique = [...new Set(ids)];
      if (!unique.length) return [];
      const rows = await rpc('badge_profiles', { ids: unique });
      if (!Array.isArray(rows) || rows.length > unique.length) throw unavailable();
      const result = rows.map(row => {
        if (!row || !unique.includes(row.user_id) || typeof row.show_gold_badge !== 'boolean' || typeof row.is_gold !== 'boolean' || !timestamp(row.gold_expires_at) || (row.show_gold_badge && !row.is_gold)) throw unavailable();
        const tier = row.tier ?? (row.is_gold ? 'gold' : 'free');
        const expiry = row.tier_expires_at ?? row.gold_expires_at;
        if (!STORED_TIERS.has(tier) || !timestamp(expiry) || (tier !== 'free') !== row.is_gold) throw unavailable();
        return { user_id: row.user_id, show_gold_badge: row.show_gold_badge, is_gold: row.is_gold, gold_expires_at: expiry, tier: publicTier(tier), tier_expires_at: expiry };
      });
      if (new Set(result.map(row => row.user_id)).size !== result.length) throw unavailable();
      return result;
    },
  };
}
