import { randomUUID } from 'node:crypto';

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const unavailable = () => Object.assign(new Error('Chưa truy cập được dữ liệu quản trị. Vui lòng thử lại sau.'), {
  status: 503, code: 'ADMIN_STATE_STORE_UNAVAILABLE',
});

function storedState(state) {
  try {
    if (!state || typeof state !== 'object' || Array.isArray(state) || state.version !== 1 ||
        !state.content || typeof state.content !== 'object' || Array.isArray(state.content) ||
        !Array.isArray(state.content.captions) || !Array.isArray(state.content.frames) || !Array.isArray(state.accounts) ||
        !Array.isArray(state.sessions) || state.sessions.length > 10_000 ||
        !Array.isArray(state.attempts) || state.attempts.length > 2_000 ||
        Object.keys(state).some(key => !['version', 'credentials', 'content', 'accounts', 'sessions', 'attempts'].includes(key)) ||
        Object.keys(state.content).some(key => !['captions', 'frames'].includes(key))) throw unavailable();
    if (state.credentials !== null && (!state.credentials || typeof state.credentials !== 'object' || Array.isArray(state.credentials) ||
        typeof state.credentials.salt !== 'string' || typeof state.credentials.hash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(state.credentials.salt || '') || !/^[a-f0-9]{128}$/.test(state.credentials.hash || '') ||
        Object.keys(state.credentials).some(key => !['salt', 'hash'].includes(key)))) throw unavailable();
    const sessionIds = new Set();
    for (const session of state.sessions) {
      if (!session || typeof session !== 'object' || Array.isArray(session) ||
          typeof session.id !== 'string' || typeof session.csrfToken !== 'string' ||
          !/^[a-f0-9]{64}$/.test(session.id || '') || !/^[a-f0-9]{64}$/.test(session.csrfToken || '') ||
          typeof session.authenticated !== 'boolean' || !Number.isSafeInteger(session.expiresAt) || session.expiresAt < 0 ||
          Object.keys(session).some(key => !['id', 'csrfToken', 'authenticated', 'expiresAt'].includes(key)) ||
          sessionIds.has(session.id)) throw unavailable();
      sessionIds.add(session.id);
    }
    const addresses = new Set();
    for (const attempt of state.attempts) {
      if (!attempt || typeof attempt !== 'object' || Array.isArray(attempt) ||
          typeof attempt.address !== 'string' || !attempt.address.trim() || attempt.address.length > 128 ||
          !Array.isArray(attempt.timestamps) || attempt.timestamps.length > 5 ||
          attempt.timestamps.some(value => !Number.isSafeInteger(value) || value < 0) ||
          Object.keys(attempt).some(key => !['address', 'timestamps'].includes(key)) ||
          addresses.has(attempt.address)) throw unavailable();
      addresses.add(attempt.address);
    }
    const serialized = JSON.stringify(state);
    if (Buffer.byteLength(serialized, 'utf8') > 2 * 1024 * 1024) throw unavailable();
    return JSON.parse(serialized);
  } catch { throw unavailable(); }
}

export function createSupabaseAdminStateStore({ url, serviceRoleKey, fetchImpl = fetch, now = Date.now, pause = sleep } = {}) {
  let origin;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash ||
        typeof serviceRoleKey !== 'string' || !serviceRoleKey.trim()) throw new Error();
    origin = parsed.origin;
  } catch { throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must configure the server admin-state store.'); }

  async function rpc(name, body, timeout = 8000) {
    try {
      const response = await fetchImpl(`${origin}/rest/v1/rpc/luma_admin_${name}`, {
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
    async open() {
      const owner = randomUUID(), deadline = now() + 30_000;
      while (now() < deadline) {
        const result = await rpc('open', { p_owner: owner }, Math.min(8000, deadline - now()));
        if (result?.state === 'ok') return { state: storedState(result.data), owner };
        if (result?.state !== 'busy') throw unavailable();
        const remaining = deadline - now();
        if (remaining > 0) await pause(Math.min(150, remaining));
      }
      throw unavailable();
    },
    async finish(handle, state) {
      if (!handle || typeof handle.owner !== 'string') throw unavailable();
      const saved = storedState(state);
      if (await rpc('finish', { p_owner: handle.owner, p_state: saved }) !== true) throw unavailable();
    },
  };
}
