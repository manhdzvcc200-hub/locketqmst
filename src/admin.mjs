import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const scrypt = promisify(scryptCallback);
// A new name avoids ambiguous cookies from the legacy /api/admin path.
const COOKIE = 'luma_admin_v2';
const TTL = 30 * 24 * 60 * 60 * 1000;
const GUEST_TTL = 5 * 60 * 1000;
const MAX_GUEST_SESSIONS = 100;
const LOGIN_WINDOW = 60_000;
const MAX_BODY = 131_072;
const STYLES = new Set(['pill', 'note', 'sun', 'glass', 'letter', 'film', 'love']);
const FRAME_DECORATIONS = new Set(['none', 'sparkle', 'hearts', 'daisy', 'checker', 'film']);
const CAPTION_PALETTES = {
  pill: { backgroundStart: '#ff758c', backgroundEnd: '#ff7eb3', textColor: '#ffffff' },
  note: { backgroundStart: '#fff6dc', backgroundEnd: '#fff1c2', textColor: '#302a22' },
  sun: { backgroundStart: '#ffd329', backgroundEnd: '#ffe98a', textColor: '#302609' },
  glass: { backgroundStart: '#25342f', backgroundEnd: '#17201d', textColor: '#ffffff' },
  letter: { backgroundStart: '#fff8e8', backgroundEnd: '#f3e6cb', textColor: '#453124' },
  film: { backgroundStart: '#242522', backgroundEnd: '#161615', textColor: '#fffdf4' },
  love: { backgroundStart: '#ffe2ea', backgroundEnd: '#ffc8d8', textColor: '#592937' },
};
const token = () => randomBytes(32).toString('hex');
const localAddress = address => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);

class AdminError extends Error {
  constructor(status, code, message) { super(message); Object.assign(this, { status, code }); }
}
const fail = (status, code, message) => { throw new AdminError(status, code, message); };
const object = value => value && typeof value === 'object' && !Array.isArray(value);

function plain(value, max, field, { optional = false } = {}) {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string' || value.length > max || (!optional && !value.trim()) || /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) {
    fail(400, 'INVALID_CONTENT', `${field} không hợp lệ.`);
  }
  return value.trim();
}

function allowedKeys(value, keys) {
  if (!object(value) || Object.keys(value).some(key => !keys.includes(key))) fail(400, 'INVALID_CONTENT', 'Nội dung có trường không được hỗ trợ.');
}

function boolean(value, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') fail(400, 'INVALID_CONTENT', 'Trạng thái nội dung không hợp lệ.');
  return value;
}

function identifier(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value)) fail(400, 'INVALID_CONTENT', 'Mã nội dung không hợp lệ.');
  return value;
}

function color(value) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) fail(400, 'INVALID_CONTENT', 'Màu cần có dạng #rrggbb.');
  return value.toLowerCase();
}

export function validateCreativeContent(value) {
  allowedKeys(value, ['captions', 'frames']);
  for (const key of ['captions', 'frames']) {
    if (!Array.isArray(value[key]) || value[key].length > 100) fail(400, 'INVALID_CONTENT', 'Mỗi nhóm có tối đa 100 nội dung.');
  }
  const captions = value.captions.map(item => {
    allowedKeys(item, ['id', 'name', 'text', 'emoji', 'style', 'category', 'backgroundStart', 'backgroundEnd', 'textColor', 'featured', 'enabled']);
    const style = item.style ?? 'note';
    if (!STYLES.has(style)) fail(400, 'INVALID_CONTENT', 'Kiểu caption không được hỗ trợ.');
    const palette = CAPTION_PALETTES[style];
    return {
      id: identifier(item.id), name: plain(item.name, 80, 'Tên caption'), text: plain(item.text, 140, 'Caption'), style,
      emoji: plain(item.emoji ?? '', 12, 'Emoji', { optional: true }),
      backgroundStart: color(item.backgroundStart ?? palette.backgroundStart),
      backgroundEnd: color(item.backgroundEnd ?? palette.backgroundEnd),
      textColor: color(item.textColor ?? palette.textColor),
      category: plain(item.category ?? 'custom', 40, 'Nhóm caption'), featured: boolean(item.featured, false), enabled: boolean(item.enabled, true),
    };
  });
  const frames = value.frames.map(item => {
    allowedKeys(item, ['id', 'name', 'background', 'border', 'textColor', 'label', 'layout', 'decoration', 'enabled']);
    if (!['grid', 'strip'].includes(item.layout)) fail(400, 'INVALID_CONTENT', 'Bố cục khung không được hỗ trợ.');
    const decoration = item.decoration ?? 'none';
    if (!FRAME_DECORATIONS.has(decoration)) fail(400, 'INVALID_CONTENT', 'Họa tiết khung không được hỗ trợ.');
    return {
      id: identifier(item.id), name: plain(item.name, 80, 'Tên khung'), background: color(item.background), border: color(item.border),
      textColor: color(item.textColor), label: plain(item.label, 80, 'Nhãn khung', { optional: true }), layout: item.layout, decoration, enabled: boolean(item.enabled, true),
    };
  });
  for (const items of [captions, frames]) if (new Set(items.map(item => item.id)).size !== items.length) fail(400, 'INVALID_CONTENT', 'Mã nội dung không được trùng.');
  return { captions, frames };
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') fail(415, 'JSON_REQUIRED', 'Yêu cầu phải có định dạng JSON.');
  if (Number(req.headers['content-length']) > MAX_BODY) fail(413, 'BODY_TOO_LARGE', 'Nội dung quá lớn.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) fail(413, 'BODY_TOO_LARGE', 'Nội dung quá lớn.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!object(value)) throw new Error();
    return value;
  } catch { fail(400, 'INVALID_JSON', 'Dữ liệu JSON không hợp lệ.'); }
}

function safeAccount(value) {
  if (!object(value)) return null;
  const sourceId = value.id || value.uid;
  if (typeof sourceId !== 'string' || !sourceId || sourceId.length > 200) return null;
  const result = { id: sourceId };
  for (const key of ['name', 'username', 'email']) if (typeof value[key] === 'string') result[key] = value[key].slice(0, 200);
  if (typeof value.avatar === 'string') {
    try { const url = new URL(value.avatar); if (url.protocol === 'https:' && !url.username && !url.password) result.avatar = url.href; } catch {}
  }
  for (const key of ['firstLogin', 'lastLogin', 'lastActive', 'loginCount', 'activeSessions']) if (Number.isFinite(value[key]) && value[key] >= 0) result[key] = value[key];
  return result;
}

export async function createAdminService({ dataDir = fileURLToPath(new URL('../data/', import.meta.url)), now = Date.now, allowLocalSetup = true, stateStore,
  getClientAddress = req => req.socket?.remoteAddress || 'unknown' } = {}) {
  const file = join(dataDir, 'admin.json');
  let store = { version: 1, credentials: null, content: { captions: [], frames: [] }, accounts: [] };
  if (!stateStore) {
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'));
      if (saved.version !== 1 || !Array.isArray(saved.accounts) || (saved.credentials && (!/^[a-f0-9]{64}$/.test(saved.credentials.salt) || !/^[a-f0-9]{128}$/.test(saved.credentials.hash)))) throw new Error('Invalid admin store');
      store = { version: 1, credentials: saved.credentials || null, content: validateCreativeContent(saved.content), accounts: saved.accounts.map(safeAccount).filter(Boolean) };
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const sessions = new Map();
  const attempts = new Map();
  let mutation = Promise.resolve();
  let sharedOperation = Promise.resolve();

  function serializeShared(change) {
    if (!stateStore) return change();
    const pending = sharedOperation.then(change);
    sharedOperation = pending.catch(() => {});
    return pending;
  }

  function mutate(change) {
    if (stateStore) {
      try { return Promise.resolve(change()); }
      catch (error) { return Promise.reject(error); }
    }
    const pending = mutation.then(async () => {
      const previous = structuredClone(store);
      let temporary;
      try {
        const result = change();
        await mkdir(dataDir, { recursive: true, mode: 0o700 });
        await chmod(dataDir, 0o700);
        temporary = join(dataDir, `.admin-${token()}.tmp`);
        await writeFile(temporary, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
        await rename(temporary, file);
        return result;
      } catch (error) { store = previous; throw error; }
      finally { if (temporary) await unlink(temporary).catch(() => {}); }
    });
    mutation = pending.catch(() => {});
    return pending;
  }

  async function withSharedState(change) {
    if (!stateStore) return change();
    const lease = await stateStore.open();
    store = lease.state;
    const previous = structuredClone(store);
    let result;
    try { result = await change(); }
    catch (error) {
      store = previous;
      await stateStore.finish(lease, store).catch(() => {});
      throw error;
    }
    await stateStore.finish(lease, store);
    return result;
  }

  const publicContent = () => ({ captions: store.content.captions.filter(item => item.enabled), frames: store.content.frames.filter(item => item.enabled) });
  function listAccounts(activeSessions = []) {
    const active = new Map();
    for (const session of activeSessions) {
      if (!session || typeof session.id !== 'string' || !Number.isFinite(session.expiresAt) || session.expiresAt <= now()) continue;
      const previous = active.get(session.id) || { count: 0, lastActive: 0 };
      active.set(session.id, { count: previous.count + 1, lastActive: Math.max(previous.lastActive, Number(session.lastActive || session.createdAt) || 0) });
    }
    return store.accounts.map(account => ({ ...account, activeSessions: active.get(account.id)?.count || 0, lastActive: Math.max(account.lastLogin || 0, active.get(account.id)?.lastActive || 0) }));
  }

  async function recordLogin(user) {
    const account = safeAccount(user);
    if (!account) return;
    await serializeShared(() => withSharedState(() => mutate(() => {
      const old = store.accounts.find(item => item.id === account.id);
      const entry = { ...old, ...account, firstLogin: old?.firstLogin || now(), lastLogin: now(), loginCount: (old?.loginCount || 0) + 1 };
      if (old) store.accounts[store.accounts.indexOf(old)] = entry;
      else store.accounts.push(entry);
    })));
  }

  function send(res, status, value) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(value));
  }
  function cookie(req, res, id, maxAge = TTL / 1000, secure = req.socket?.encrypted === true) {
    res.setHeader('Set-Cookie', `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
  }
  function sessionFor(req) {
    const raw = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const session = /^[a-f0-9]{64}$/.test(raw || '')
      ? stateStore ? store.sessions.find(value => value.id === raw) : sessions.get(raw)
      : undefined;
    if (!session || session.expiresAt <= now()) {
      if (raw) {
        if (stateStore) store.sessions = store.sessions.filter(value => value.id !== raw);
        else sessions.delete(raw);
      }
      return null;
    }
    return { id: raw, ...session };
  }
  function renew(req, res, session, secure) {
    session.expiresAt = now() + TTL;
    if (stateStore) {
      const saved = store.sessions.find(value => value.id === session.id);
      if (saved) saved.expiresAt = session.expiresAt;
    } else sessions.set(session.id, { authenticated: session.authenticated, csrfToken: session.csrfToken, expiresAt: session.expiresAt });
    cookie(req, res, session.id, TTL / 1000, secure);
  }
  function issue(req, res, authenticated, previous, secure) {
    if (previous) {
      if (stateStore) store.sessions = store.sessions.filter(value => value.id !== previous.id);
      else sessions.delete(previous.id);
    }
    if (stateStore) store.sessions = store.sessions.filter(value => value.expiresAt > now());
    else for (const [id, value] of sessions) if (value.expiresAt <= now()) sessions.delete(id);
    // Anonymous bootstrap requests must not fill the shared state for 30 days.
    // Keep the newest guests while preserving every authenticated session.
    const guests = stateStore ? store.sessions.filter(value => !value.authenticated).map(value => value.id)
      : [...sessions].filter(([, value]) => !value.authenticated).map(([id]) => id);
    const evicted = new Set(guests.slice(0, Math.max(0, guests.length - MAX_GUEST_SESSIONS + (authenticated ? 0 : 1))));
    if (stateStore) store.sessions = store.sessions.filter(value => !evicted.has(value.id));
    else for (const id of evicted) sessions.delete(id);
    const id = token();
    const ttl = authenticated ? TTL : GUEST_TTL;
    const session = { authenticated, csrfToken: token(), expiresAt: now() + ttl };
    if (stateStore) store.sessions.push({ id, ...session });
    else sessions.set(id, session);
    cookie(req, res, id, ttl / 1000, secure);
    return { id, ...session };
  }
  function origin(req, expectedOrigin) {
    const expected = expectedOrigin || `${req.socket?.encrypted ? 'https' : 'http'}://${req.headers.host}`;
    if (req.headers.origin !== expected) fail(403, 'ORIGIN_REQUIRED', 'Yêu cầu cần xuất phát từ trang quản trị này.');
  }
  function csrf(req, session) {
    const supplied = req.headers['x-csrf-token'];
    if (!session || typeof supplied !== 'string' || !/^[a-f0-9]{64}$/.test(supplied) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(session.csrfToken))) fail(403, 'CSRF_INVALID', 'Phiên biểu mẫu đã thay đổi. Hãy tải lại trang.');
  }
  function password(value, setup = false) {
    if (typeof value !== 'string' || value.length > 1024 || (setup && value.length < 12) || !value) fail(400, 'INVALID_PASSWORD', setup ? 'Mật khẩu quản trị cần từ 12 đến 1024 ký tự.' : 'Hãy nhập mật khẩu quản trị.');
    return value;
  }

  function localSetupRequest(req, expectedOrigin) {
    if (!allowLocalSetup || !localAddress(req.socket?.remoteAddress)) return false;
    try {
      const url = new URL(expectedOrigin);
      return ['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    } catch { return false; }
  }

  async function handle(req, res, url, { expectedOrigin, getAccounts, revokeSession, trustedLocketAdmin } = {}) {
    const path = url.pathname;
    const revokeMatch = /^\/api\/admin\/accounts\/([^/]+)\/revoke$/.exec(path);
    const known = ['/api/admin/session', '/api/admin/setup', '/api/admin/login', '/api/admin/logout', '/api/admin/accounts', '/api/admin/content', '/api/creative-content'].includes(path) || revokeMatch;
    if (!known) return false;
    let stateLease;
    const response = { status: 200, headers: {}, body: '' };
    if (stateStore) {
      try {
        stateLease = await stateStore.open();
        store = stateLease.state;
      } catch {
        send(res, 503, { error: { code: 'ADMIN_STATE_STORE_UNAVAILABLE', message: 'Chưa truy cập được dữ liệu quản trị. Vui lòng thử lại sau.' } });
        return true;
      }
      const target = res;
      res = {
        setHeader(name, value) { response.headers[name] = value; },
        writeHead(status, headers = {}) { response.status = status; Object.assign(response.headers, headers); },
        end(body = '') { response.body = body; },
      };
      response.target = target;
    }
    try {
      const method = req.method || 'GET';
      if (path === '/api/creative-content') {
        if (method !== 'GET') fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
        send(res, 200, publicContent()); return true;
      }
      const expected = expectedOrigin || `${req.socket?.encrypted ? 'https' : 'http'}://${req.headers.host}`;
      const secure = new URL(expected).protocol === 'https:';
      if (req.headers.origin && req.headers.origin !== expected) fail(403, 'ORIGIN_REQUIRED', 'Yêu cầu cần xuất phát từ trang quản trị này.');
      // This context is supplied only by the authenticated server UID router.
      let session = trustedLocketAdmin ? { authenticated: true, csrfToken: trustedLocketAdmin.csrfToken } : sessionFor(req);
      if (trustedLocketAdmin && !['/api/admin/content', '/api/admin/accounts'].includes(path) && !revokeMatch) fail(404, 'NOT_FOUND', 'Không tìm thấy chức năng này.');
      if (path === '/api/admin/session' && method === 'GET') {
        if (!session) session = issue(req, res, false, undefined, secure);
        else if (session.authenticated) renew(req, res, session, secure);
        send(res, 200, { configured: Boolean(store.credentials), authenticated: Boolean(session.authenticated), csrfToken: session.csrfToken,
          setupAllowed: !store.credentials && localSetupRequest(req, expected) }); return true;
      }
      if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) { origin(req, expectedOrigin); csrf(req, session); }
      if (path === '/api/admin/setup' && method === 'POST') {
        if (store.credentials) fail(409, 'ADMIN_CONFIGURED', 'Quản trị đã được thiết lập.');
        if (!localSetupRequest(req, expected)) fail(403, 'LOCAL_SETUP_REQUIRED', 'Chỉ thiết lập quản trị từ máy đang chạy ứng dụng.');
        const input = await body(req); const salt = token();
        const hash = (await scrypt(password(input.password, true), salt, 64)).toString('hex');
        await mutate(() => { if (store.credentials) fail(409, 'ADMIN_CONFIGURED', 'Quản trị đã được thiết lập.'); store.credentials = { salt, hash }; });
        session = issue(req, res, true, session, secure);
        send(res, 200, { configured: true, authenticated: true, csrfToken: session.csrfToken }); return true;
      }
      if (path === '/api/admin/login' && method === 'POST') {
        const address = getClientAddress(req) || 'unknown';
        if (stateStore) store.attempts = store.attempts
          .map(entry => ({ address: entry.address, timestamps: entry.timestamps.filter(timestamp => now() - timestamp < LOGIN_WINDOW) }))
          .filter(entry => entry.timestamps.length);
        const recent = (stateStore ? store.attempts.find(entry => entry.address === address)?.timestamps || [] : attempts.get(address) || [])
          .filter(timestamp => now() - timestamp < LOGIN_WINDOW);
        if (recent.length >= 5) fail(429, 'RATE_LIMITED', 'Hãy đợi một phút rồi thử đăng nhập lại.');
        recent.push(now());
        if (stateStore) {
          const existing = store.attempts.find(entry => entry.address === address);
          if (existing) existing.timestamps = recent;
          else {
            if (store.attempts.length >= 2000) fail(429, 'RATE_LIMITED', 'Hãy đợi một phút rồi thử đăng nhập lại.');
            store.attempts.push({ address, timestamps: recent });
          }
        } else attempts.set(address, recent);
        if (!store.credentials) fail(409, 'ADMIN_NOT_CONFIGURED', 'Hãy thiết lập quản trị trên máy chủ trước.');
        const input = await body(req);
        const derived = await scrypt(password(input.password), store.credentials.salt, 64);
        if (!timingSafeEqual(derived, Buffer.from(store.credentials.hash, 'hex'))) fail(401, 'ADMIN_LOGIN_INVALID', 'Mật khẩu quản trị chưa đúng.');
        if (stateStore) store.attempts = store.attempts.filter(entry => entry.address !== address);
        else attempts.delete(address);
        session = issue(req, res, true, session, secure);
        send(res, 200, { configured: true, authenticated: true, csrfToken: session.csrfToken }); return true;
      }
      if (!session?.authenticated) fail(401, 'ADMIN_AUTH_REQUIRED', 'Hãy đăng nhập quản trị.');
      if (!trustedLocketAdmin) renew(req, res, session, secure);
      if (path === '/api/admin/logout' && method === 'POST') {
        if (stateStore) store.sessions = store.sessions.filter(value => value.id !== session.id);
        else sessions.delete(session.id);
        cookie(req, res, '', 0, secure); send(res, 200, { authenticated: false }); return true;
      }
      if (path === '/api/admin/accounts' && method === 'GET') {
        const accounts = getAccounts ? await getAccounts() : listAccounts();
        send(res, 200, { accounts: (Array.isArray(accounts) ? accounts : []).map(safeAccount).filter(Boolean) }); return true;
      }
      if (revokeMatch && method === 'POST') {
        if (!revokeSession) fail(501, 'REVOKE_UNAVAILABLE', 'Máy chủ chưa hỗ trợ kết thúc phiên này.');
        let id; try { id = decodeURIComponent(revokeMatch[1]); } catch { fail(400, 'INVALID_ACCOUNT', 'Mã tài khoản không hợp lệ.'); }
        if (!id || id.length > 200) fail(400, 'INVALID_ACCOUNT', 'Mã tài khoản không hợp lệ.');
        const revoked = await revokeSession(id);
        send(res, 200, { revoked: Number.isSafeInteger(revoked) && revoked >= 0 ? revoked : 0 }); return true;
      }
      if (path === '/api/admin/content' && method === 'GET') { send(res, 200, structuredClone(store.content)); return true; }
      if (path === '/api/admin/content' && ['POST', 'PUT'].includes(method)) {
        const content = validateCreativeContent(await body(req));
        await mutate(() => { store.content = content; }); send(res, 200, structuredClone(content)); return true;
      }
      fail(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.');
    } catch (error) {
      send(res, error instanceof AdminError ? error.status : 503, { error: { code: error instanceof AdminError ? error.code : stateStore ? 'ADMIN_STATE_STORE_UNAVAILABLE' : 'ADMIN_STORAGE_FAILED', message: error instanceof AdminError ? error.message : 'Chưa lưu hoặc đọc được dữ liệu quản trị. Hãy kiểm tra cấu hình kho lưu trữ.' } });
    } finally {
      if (stateStore && stateLease) {
        try { await stateStore.finish(stateLease, store); }
        catch {
          response.status = 503;
          response.headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
          response.body = JSON.stringify({ error: { code: 'ADMIN_STATE_STORE_UNAVAILABLE', message: 'Chưa lưu hoặc đọc được dữ liệu quản trị. Hãy thử lại sau.' } });
        }
        response.target.writeHead(response.status, response.headers);
        response.target.end(response.body);
      }
    }
    return true;
  }
  async function authorizePage(req, res, { expectedOrigin } = {}) {
    return serializeShared(() => withSharedState(() => {
      const session = sessionFor(req);
      if (!session?.authenticated) return false;
      renew(req, res, session, new URL(expectedOrigin).protocol === 'https:');
      return true;
    }));
  }
  return { handle: (...args) => serializeShared(() => handle(...args)), authorizePage, recordLogin, listAccounts };
}
