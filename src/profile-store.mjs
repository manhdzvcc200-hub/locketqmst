const UID = /^[A-Za-z0-9_-]{1,128}$/;
const unavailable = () => Object.assign(new Error('Chưa đọc hoặc lưu được tùy chọn hồ sơ. Vui lòng thử lại sau.'), {
  status: 503, code: 'PROFILE_STORE_UNAVAILABLE',
});
const invalid = () => Object.assign(new Error('Tùy chọn hồ sơ không hợp lệ.'), { status: 400, code: 'INVALID_INPUT' });
const goldRequired = () => Object.assign(new Error('Tài khoản chưa được xác minh quyền Gold để bật huy hiệu.'), { status: 403, code: 'GOLD_REQUIRED' });

export function createSupabaseProfileStore({ url, serviceRoleKey, fetchImpl = fetch } = {}) {
  let origin;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash ||
        typeof serviceRoleKey !== 'string' || !serviceRoleKey.trim()) throw new Error();
    origin = parsed.origin;
  } catch { throw new Error('SUPABASE_URL and a server-only Supabase key must configure the profile store.'); }

  async function request(path, { body } = {}) {
    try {
      const response = await fetchImpl(`${origin}/rest/v1/${path}`, {
        method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: {
          apikey: serviceRoleKey,
          ...(serviceRoleKey.split('.').length === 3 ? { Authorization: `Bearer ${serviceRoleKey}` } : {}),
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (!response.ok) throw unavailable();
      return await response.json();
    } catch { throw unavailable(); }
  }
  function publicRow(row, { entitlement = false } = {}) {
    if (!row || typeof row !== 'object' || typeof row.user_id !== 'string' || !UID.test(row.user_id) || typeof row.show_gold_badge !== 'boolean' ||
        (entitlement && typeof row.is_gold !== 'boolean')) throw unavailable();
    return { user_id: row.user_id, show_gold_badge: row.show_gold_badge && (!entitlement || row.is_gold) };
  }

  return {
    async list(ids) {
      if (!Array.isArray(ids) || ids.length > 100 || ids.some(id => typeof id !== 'string' || !UID.test(id))) throw invalid();
      const unique = [...new Set(ids)];
      if (!unique.length) return [];
      const query = new URLSearchParams({ select: 'user_id,show_gold_badge,is_gold', user_id: `in.(${unique.join(',')})` });
      const saved = await request(`user_profiles?${query}`);
      if (!Array.isArray(saved)) throw unavailable();
      const rows = saved.map(row => publicRow(row, { entitlement: true }));
      if (rows.some(row => !unique.includes(row.user_id)) || new Set(rows.map(row => row.user_id)).size !== rows.length) throw unavailable();
      return rows;
    },
    async upsert(input = {}) {
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['user_id', 'username', 'display_name', 'show_gold_badge'].includes(key))) throw invalid();
      const { user_id, username, display_name, show_gold_badge } = input;
      if (typeof user_id !== 'string' || !UID.test(user_id) || typeof show_gold_badge !== 'boolean' ||
          typeof username !== 'string' || username.length > 200 || typeof display_name !== 'string' || display_name.length > 200) throw invalid();
      // The database checks entitlement and writes the preference under one row lock.
      // Never accept or derive is_gold from this user-controlled preference.
      const result = await request('rpc/luma_profile_preferences_upsert', { body: {
        p_user_id: user_id, p_username: username, p_display_name: display_name, p_show_gold_badge: show_gold_badge,
      } });
      if (result?.state === 'gold_required') throw goldRequired();
      if (result?.state !== 'ok') throw unavailable();
      const row = publicRow(result.profile);
      if (row.user_id !== user_id || row.show_gold_badge !== show_gold_badge) throw unavailable();
      return row;
    },
  };
}
