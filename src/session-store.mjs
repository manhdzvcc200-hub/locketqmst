import { createHash, randomUUID } from 'node:crypto';

const FIELDS = ['id', 'csrfToken', 'createdAt', 'lastActive', 'expiresAt'];
const AUTH_FIELDS = ['localId', 'idToken', 'refreshToken', 'expiresAt', 'lifetimeGoldChecked'];
const PROFILE_FIELDS = ['uid', 'id', 'name', 'username', 'avatarUrl', 'firstName', 'lastName', 'birthdate',
  'displayName', 'avatar', 'profilePictureUrl', 'first_name', 'last_name', 'email'];
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const unavailable = () => Object.assign(new Error('Chưa truy cập được phiên đăng nhập. Vui lòng thử lại sau.'), {
  status: 503, code: 'SESSION_STORE_UNAVAILABLE',
});

function scalarFields(source, fields) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(source, key) &&
    (source[key] === null || ['string', 'boolean', 'number'].includes(typeof source[key])))
    .map(key => [key, source[key]]));
}

function storedRecord(record) {
  if (!record || typeof record !== 'object') throw unavailable();
  const value = scalarFields(record, FIELDS);
  if (!/^[a-f0-9]{64}$/.test(value.id || '') || !/^[a-f0-9]{64}$/.test(value.csrfToken || '') ||
      !['createdAt', 'lastActive', 'expiresAt'].every(key => Number.isSafeInteger(value[key]))) throw unavailable();
  // Keep just the fields the session can restore, even when an adapter adds
  // diagnostics or request metadata to its response.
  if (record.auth) {
    const { auth } = record;
    if (typeof auth !== 'object' || Array.isArray(auth)) throw unavailable();
    value.auth = scalarFields(auth, AUTH_FIELDS);
    if (auth.profile) value.auth.profile = scalarFields(auth.profile, PROFILE_FIELDS);
    if (auth.pendingVideo) value.auth.pendingVideo = scalarFields(auth.pendingVideo, ['digest', 'expiresAt']);
    if (!value.auth.localId && !value.auth.profile?.uid) throw unavailable();
  }
  return value;
}

export function createSupabaseSessionStore({ url, serviceRoleKey, fetchImpl = fetch, now = Date.now, pause = sleep } = {}) {
  let origin;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash ||
        typeof serviceRoleKey !== 'string' || !serviceRoleKey.trim()) throw new Error();
    origin = parsed.origin;
  } catch { throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must configure the server session store.'); }

  async function rpc(name, body, timeout = 8000) {
    try {
      const response = await fetchImpl(`${origin}/rest/v1/rpc/luma_session_${name}`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(Math.max(1, timeout)),
        headers: {
          apikey: serviceRoleKey,
          ...(serviceRoleKey.split('.').length === 3 ? { Authorization: `Bearer ${serviceRoleKey}` } : {}),
          'Content-Type': 'application/json', Accept: 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw unavailable();
      return await response.json();
    } catch { throw unavailable(); }
  }

  return {
    async mediaOwnerSession(uid) {
      const id = await rpc('media_owner', { p_uid: uid });
      if (id !== null && !/^[a-f0-9]{64}$/.test(id)) throw unavailable();
      return id;
    },
    async cleanupExpired() {
      const count = await rpc('cleanup_expired', {});
      if (!Number.isSafeInteger(count) || count < 0) throw unavailable();
      return count;
    },
    async checkLoginAttempt(address) {
      if (typeof address !== 'string' || !address || address.length > 256) throw unavailable();
      // Share limits across cold instances without storing raw client IP addresses.
      const hash = createHash('sha256').update(address).digest('hex');
      const allowed = await rpc('check_login_attempt', { p_address_hash: hash });
      if (typeof allowed !== 'boolean') throw unavailable();
      return allowed;
    },
    async create(record) {
      const owner = randomUUID();
      const saved = storedRecord(record);
      if (await rpc('create', { p_record: saved, p_owner: owner }) !== true) throw unavailable();
      return { record, owner };
    },
    async open(id) {
      if (!/^[a-f0-9]{64}$/.test(id || '')) return null;
      // Account reads start together; allow a slower friends/feed request to release its lease.
      const owner = randomUUID(), deadline = now() + 30_000;
      let delay = 150;
      while (now() < deadline) {
        const result = await rpc('open', { p_id: id, p_owner: owner }, Math.min(8000, deadline - now()));
        if (result?.state === 'missing') return null;
        if (result?.state === 'ok') {
          const record = storedRecord(result.record);
          if (record.id !== id) throw unavailable();
          return { record, owner };
        }
        if (result?.state !== 'busy') throw unavailable();
        const remaining = deadline - now();
        // Back off only while another request owns this session. Keep the
        // first retry fast and stagger longer waits across cold instances.
        if (remaining > 0) {
          const jitter = delay >= 900 ? Math.floor(Math.random() * 301) : 0;
          await pause(Math.min(delay + jitter, remaining));
          delay = Math.min(delay * 2, 900);
        }
      }
      throw unavailable();
    },
    async finish(handle) {
      if (await rpc('finish', { p_id: handle.record.id, p_owner: handle.owner, p_record: storedRecord(handle.record) }) !== true) throw unavailable();
    },
    async rotate(handle, next) {
      const saved = storedRecord(next);
      if (await rpc('rotate', { p_id: handle.record.id, p_owner: handle.owner, p_record: saved }) !== true) throw unavailable();
      return next;
    },
    async remove(handle) {
      if (await rpc('remove', { p_id: handle.record.id, p_owner: handle.owner }) !== true) throw unavailable();
    },
    async list() {
      const records = await rpc('list', {});
      if (!Array.isArray(records)) throw unavailable();
      // Account summaries never need the session cookie or provider tokens.
      return records.map(record => {
        const { auth, createdAt, lastActive, expiresAt } = storedRecord(record);
        return { createdAt, lastActive, expiresAt, ...(auth ? { auth: { localId: auth.localId || auth.profile.uid } } : {}) };
      });
    },
    async revoke(accountId) {
      const count = await rpc('revoke', { p_account_id: accountId });
      if (!Number.isSafeInteger(count) || count < 0) throw unavailable();
      return count;
    },
  };
}
