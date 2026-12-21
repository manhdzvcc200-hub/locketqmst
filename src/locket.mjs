/*
 * Native-fetch adapter; protocol references, not runtime dependencies:
 * jumpogpo/locket-api @ 52b2cac; leanhminh2104/locketlam @ 1cc48f8.
 * Public Firebase project API key provenance: constants.ts / session.py.
 * Public iOS upload headers; no device identifiers or bundled App Check credential.
 *
 * MIT License
 * Copyright (c) 2026 locket-api contributors
 * Copyright (c) 2026 LAMDev x DaLyMMO.com
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { createHash, randomBytes } from 'node:crypto';
import { buildCaptionOverlays } from './locket-caption.mjs';
import { storageDiagnostic } from './locket-diagnostics.mjs';

export const DEFAULT_FIREBASE_API_KEY = 'AIzaSyCQngaaXQIfJaH0aS2l7REgIjD7nL431So';
// Public Firebase application context: locket-api/src/constants.ts (DEFAULT_IOS_BUNDLE_ID)
// and locketlam/device.py (bundle_id). This identifies the published Firebase app,
// without claiming a device identity or changing Luma's own User-Agent.
export const LOCKET_FIREBASE_APP_BUNDLE_ID = 'com.locket.Locket';
export const MAX_IMAGE_BYTES = 1_048_575;
export const MAX_UPLOAD_IMAGE_BYTES = 299_999;
export const MAX_AVATAR_BYTES = 149_999;
// Public iOS application/Storage context from locketlam/session.py and moments.py.
export const LOCKET_STORAGE_HEADERS = Object.freeze({
  'X-Firebase-GMPID': '1:641029076083:ios:cc8eb46290d69b234fa606',
  'X-Firebase-Storage-Version': 'ios/12.12.1',
  // Public client value in the inspected Locket iOS auth/post configuration.
  'X-Client-Version': 'iOS/FirebaseSDK/10.23.1/FirebaseCore-iOS',
  'User-Agent': 'com.locket.Locket/2.68.0 iPhone/18.1.0 (GTMSUF/1)',
});
export const capabilities = Object.freeze({
  emailLogin: true, refresh: true, profile: true, friends: true, latestFeed: true,
  publishImage: true, video: false, chat: false, phoneLogin: true,
  requiresOperatorIntegration: true,
});

const AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts';
const TOKEN = 'https://securetoken.googleapis.com/v1/token';
const API = 'https://api.locketcamera.com';
const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/locket-4252a/databases/(default)/documents';
const STORAGE = 'https://firebasestorage.googleapis.com/v0/b/locket-img/o';
const present = value => typeof value === 'string' && value.trim().length > 0;
const ownedPhotoPath = (uid, value) => typeof uid === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(uid)
  && typeof value === 'string' && value === `users/${uid}/moments/thumbnails/${value.split('/').at(-1)}`
  && /^users\/[A-Za-z0-9_-]{1,128}\/moments\/thumbnails\/[a-f0-9]{20}\.jpg$/.test(value);

export function storageDownloadUrl(value, uid, storagePath) {
  let source;
  try { source = new URL(value); } catch { throw invalid('Địa chỉ ảnh Storage chưa hợp lệ.'); }
  const encodedPath = `${new URL(STORAGE).pathname}/${encodeURIComponent(storagePath)}`;
  const token = source.searchParams.get('token');
  if (!ownedPhotoPath(uid, storagePath) || source.origin !== new URL(STORAGE).origin
    || source.pathname !== encodedPath || source.username || source.password || source.hash
    || source.searchParams.get('alt') !== 'media' || !present(token) || token.length > 256
    || [...source.searchParams.keys()].some(name => !['alt', 'token'].includes(name))) throw invalid('Địa chỉ ảnh Storage chưa hợp lệ.');
  return source.href;
}

// Firebase REST may expose the issued download token in either metadata shape.
export function firebaseDownloadToken(data) {
  const tokens = present(data?.downloadTokens) ? data.downloadTokens : data?.metadata?.firebaseStorageDownloadTokens;
  return present(tokens) ? tokens.split(',')[0].trim() : '';
}

/** Safe to serialize: deliberately excludes raw responses, URLs and tokens. */
export class LocketError extends Error {
  constructor(code, message, { status = 502, upstreamStatus, operation, retryable = false } = {}) {
    super(message);
    this.name = 'LocketError';
    Object.assign(this, { code, status, upstreamStatus, operation, retryable });
  }
  toJSON() {
    return { code: this.code, message: this.message, status: this.status,
      upstreamStatus: this.upstreamStatus, operation: this.operation, retryable: this.retryable };
  }
}

function invalid(message) {
  return new LocketError('INVALID_INPUT', message, { status: 400 });
}

function protocol(operation) {
  return new LocketError('UPSTREAM_PROTOCOL', 'Dịch vụ trả về dữ liệu chưa được hỗ trợ.', { operation });
}

function upstreamError(status, payload, operation) {
  const reasons = Array.isArray(payload?.error?.details)
    ? payload.error.details.map(detail => typeof detail?.reason === 'string' ? detail.reason : '')
    : [];
  const hint = [payload?.error?.message, payload?.error?.status, payload?.message,
    ...reasons, ...(Array.isArray(payload?.result?.errors) ? payload.result.errors : [])].join(' ').toUpperCase();
  const options = { upstreamStatus: status, operation };
  if (/APP.?CHECK|ATTESTATION|DEVICE.?CHECK|APP.?INTEGRITY|INVALID_APP_CREDENTIAL/.test(hint)) {
    return new LocketError('APP_CHECK_REQUIRED', 'Locket yêu cầu xác thực ứng dụng hợp lệ từ đơn vị vận hành.', { ...options, status: 403 });
  }
  if (/API_KEY|API KEY|API_KEY_SERVICE_BLOCKED|REQUESTS_FROM_THIS/.test(hint)) {
    return new LocketError('INTEGRATION_CONFIG', 'Cấu hình tích hợp Firebase bị từ chối.', { ...options, status: 503 });
  }
  if (['login', 'phoneTokenExchange', 'phoneAccountLookup', 'authConfiguration', 'refresh'].includes(operation)
    && status === 403 && reasons.includes('ACCESS_DENIED')
    && /PERMISSION DENIED ON THE SERVICE/.test(hint)) {
    return new LocketError('AUTH_SERVICE_DENIED', 'Dịch vụ đăng nhập Firebase từ chối yêu cầu của tích hợp hiện tại.', { ...options, status: 503 });
  }
  if (operation === 'authConfiguration' && status === 400 && /MISSING_EMAIL|MISSING_PASSWORD|MISSING_IDENTIFIER/.test(hint)) {
    return new LocketError('AUTH_FIELDS_REQUIRED', 'Dịch vụ đã nhận yêu cầu kiểm tra trống.', { ...options, status: 400 });
  }
  if (status === 429 || /TOO_MANY|TOO MANY|RESOURCE_EXHAUSTED|RATE.?LIMIT/.test(hint)) {
    return new LocketError('RATE_LIMITED', 'Dịch vụ đang giới hạn yêu cầu. Hãy thử lại sau.', { ...options, status: 429, retryable: true });
  }
  if (/USER_DISABLED/.test(hint)) {
    return new LocketError('ACCOUNT_DISABLED', 'Tài khoản này đã bị vô hiệu hóa.', { ...options, status: 403 });
  }
  if (operation === 'loginPhone' && (status === 400 || status === 401
    || /INVALID_LOGIN_CREDENTIALS|INVALID_CREDENTIALS|INVALID_PASSWORD|WRONG_PASSWORD|INCORRECT_PASSWORD|PHONE_NOT_FOUND|INVALID_PHONE_NUMBER|USER_NOT_FOUND/.test(hint))) {
    return new LocketError('AUTH_INVALID', 'Số điện thoại hoặc mật khẩu chưa đúng.', { ...options, status: 401 });
  }
  if (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_EMAIL/.test(hint)) {
    return new LocketError('AUTH_INVALID', 'Email hoặc mật khẩu chưa đúng.', { ...options, status: 401 });
  }
  if (status === 401 || /TOKEN_EXPIRED|INVALID_ID_TOKEN|INVALID_REFRESH_TOKEN|USER_NOT_FOUND/.test(hint)) {
    return new LocketError('AUTH_EXPIRED', 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.', { ...options, status: 401 });
  }
  if (status === 403 || /PERMISSION_DENIED|ACCESS_DENIED|DON.T HAVE ACCESS/.test(hint)) {
    return new LocketError('ACCESS_DENIED', 'Locket chưa cho phép thao tác này với tích hợp hiện tại.', { ...options, status: 403 });
  }
  return new LocketError('UPSTREAM_REJECTED', 'Dịch vụ Locket từ chối hoặc chưa xử lý được yêu cầu.', {
    ...options, status: status >= 500 ? 502 : 400, retryable: status >= 500,
  });
}

function mediaUrl(value) {
  if (typeof value !== 'string') return null;
  try { const url = new URL(value); return url.protocol === 'https:' ? url.href : null; }
  catch { return null; }
}

function normalizeProfile(raw, uid) {
  const name = [raw.first_name ?? raw.firstName, raw.last_name ?? raw.lastName].filter(present).join(' ');
  return { uid: raw.uid || raw.localId || uid, name: name || raw.displayName || raw.username || 'Bạn Locket',
    username: raw.username || '', avatarUrl: mediaUrl(raw.profile_picture_url || raw.photoUrl || raw.profilePicture) };
}

const firstText = (...values) => values.find(present)?.trim() || '';
const usableName = value => present(value) && !/^(Bạn bè Locket|Bạn Locket|Tài khoản Locket)$/i.test(value.trim());

// Only attach a profile to a listed friend when all supplied identifiers agree.
function profileUid(raw, fallback) {
  const ids = [raw?.uid, raw?.user_uid, raw?.localId, fallback].filter(value => value != null && value !== '');
  return present(ids[0]) && ids.every(id => id === ids[0]) ? ids[0] : null;
}

function publicIdentity(raw, previous = {}) {
  const fullName = [firstText(raw.first_name, raw.firstName), firstText(raw.last_name, raw.lastName)].filter(Boolean).join(' ');
  const username = firstText(raw.username, previous.username);
  const name = [fullName, raw.displayName, raw.display_name, raw.full_name, raw.fullName, raw.name, previous.name, username]
    .find(usableName)?.trim() || '';
  const avatarUrl = [raw.profile_picture_url, raw.profilePictureUrl, raw.photoUrl, raw.profilePicture, raw.avatarUrl,
    raw.avatar_url, raw.avatar, previous.avatarUrl].map(mediaUrl).find(Boolean) || null;
  return { name, username, avatarUrl };
}

function listedFriend(uid, fields, cached) {
  let identity = publicIdentity(cached || {});
  for (const source of [fields, fields?.user?.mapValue?.fields, fields?.profile?.mapValue?.fields]) {
    if (!source) continue;
    const values = Object.fromEntries(Object.entries(source).map(([key, field]) => [key, field?.stringValue]));
    if (profileUid(values, uid)) identity = publicIdentity(values, identity);
  }
  return { uid, ...identity, name: identity.name || 'Bạn Locket' };
}

function timestamp(value) {
  const ms = typeof value === 'object' && value !== null
    ? Number(value._seconds ?? value.seconds) * 1000
    : typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(value);
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function normalizeMoment(raw) {
  const author = typeof raw.user === 'object' && raw.user !== null ? raw.user : {};
  const userId = typeof raw.user === 'string' ? raw.user : profileUid(author, raw.user_uid);
  const identity = userId ? publicIdentity(author) : {};
  const avatar = identity.avatarUrl || mediaUrl(raw.user_avatar_url) || mediaUrl(raw.avatar);
  const captionOverlay = Array.isArray(raw.overlays) ? raw.overlays.find(item => item.overlay_type === 'caption') : null;
  return { id: raw.canonical_uid || raw.id || raw.uid || null,
    userId, userName: [raw.user_name, raw.userName, identity.name].find(usableName)?.trim() || '',
    ...(avatar ? { avatar } : {}),
    caption: String(raw.caption ?? captionOverlay?.alt_text ?? captionOverlay?.data?.text ?? ''),
    imageUrl: mediaUrl(raw.image_url || raw.thumbnail_url), videoUrl: mediaUrl(raw.video_url),
    createdAt: timestamp(raw.date || raw.created_at || raw.createdAt) };
}

/** Server-only: callers must retain returned sessions and never expose their tokens to the browser. */
export class LocketAdapter {
  constructor({ fetchImpl = globalThis.fetch, apiKey = DEFAULT_FIREBASE_API_KEY, appCheckToken,
    logger = entry => console.info(JSON.stringify(entry)) } = {}) {
    if (typeof fetchImpl !== 'function') throw invalid('Cần môi trường Node có fetch.');
    this.fetch = fetchImpl;
    this.apiKey = apiKey;
    // Only an operator-supplied, legitimately obtained token; none is bundled or generated.
    this.appCheckToken = appCheckToken;
    this.logger = logger;
  }

  async request(url, { method = 'POST', body, headers = {}, operation = 'request', timeoutMs = 25_000,
    allowArray = false, diagnosticSecrets = [] } = {}) {
    let response;
    try {
      response = await this.fetch(url, { method, body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json', 'User-Agent': 'Luma/0.1 (Locket integration)', ...headers } });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new LocketError(timedOut ? 'UPSTREAM_TIMEOUT' : 'NETWORK_ERROR',
        timedOut ? 'Dịch vụ phản hồi quá lâu.' : 'Chưa kết nối được dịch vụ Locket.',
        { operation, status: timedOut ? 504 : 502, retryable: true });
    }
    let responseBody;
    try { responseBody = await response.text(); }
    catch {
      throw new LocketError('NETWORK_ERROR', 'Chưa đọc được phản hồi từ dịch vụ Locket.',
        { operation, status: 502, upstreamStatus: response.status, retryable: true });
    }
    const diagnostic = storageDiagnostic({ operation, status: response.status, body: responseBody,
      secrets: [...diagnosticSecrets, this.appCheckToken] });
    // Server logs retain the upstream reason; public errors still exclude response bodies.
    if (diagnostic) { try { this.logger(diagnostic); } catch { /* Logging must not replay or abort a write. */ } }
    let data;
    try { data = responseBody ? JSON.parse(responseBody) : {}; }
    catch {
      if (!response.ok) throw upstreamError(response.status, {}, operation);
      throw protocol(operation);
    }
    if (!data || typeof data !== 'object' || (Array.isArray(data) && !allowArray)) {
      if (!response.ok) throw upstreamError(response.status, {}, operation);
      throw protocol(operation);
    }
    const innerStatus = Number(data?.result?.status);
    if (!response.ok || data.error || (Number.isFinite(innerStatus) && innerStatus >= 400)
      || (Array.isArray(data?.result?.errors) && data.result.errors.length)) {
      throw upstreamError(innerStatus >= 400 ? innerStatus : response.status, data, operation);
    }
    return { data, headers: response.headers };
  }

  json(url, data, { headers, operation, timeoutMs, diagnosticSecrets } = {}) {
    return this.request(url, { body: JSON.stringify(data), operation, timeoutMs, diagnosticSecrets,
      headers: { 'Content-Type': 'application/json', ...headers } });
  }

  session(session) {
    if (!present(session?.idToken) || !present(session?.localId)) {
      throw new LocketError('AUTH_REQUIRED', 'Hãy đăng nhập Locket để tiếp tục.', { status: 401 });
    }
    return session;
  }

  headers(session, authorization = 'Bearer') {
    this.session(session);
    return { Authorization: `${authorization} ${session.idToken}`,
      ...this.appCheckHeaders() };
  }

  appCheckHeaders() {
    return this.appCheckToken ? { 'X-Firebase-AppCheck': this.appCheckToken } : {};
  }

  authHeaders() {
    return {
      ...(present(this.apiKey) ? { 'X-Ios-Bundle-Identifier': LOCKET_FIREBASE_APP_BUNDLE_ID } : {}),
      ...this.appCheckHeaders(),
    };
  }

  async call(name, payload, session, { timeoutMs } = {}) {
    const { data } = await this.json(`${API}/${name}`, { data: payload }, {
      headers: this.headers(session), operation: name, timeoutMs,
    });
    if (!data.result || typeof data.result !== 'object') throw protocol(name);
    return data.result;
  }

  normalizeSession(data, previous = {}) {
    const idToken = data.idToken || data.id_token;
    const refreshToken = data.refreshToken || data.refresh_token || previous.refreshToken;
    const localId = data.localId || data.user_id || previous.localId;
    const seconds = Number(data.expiresIn ?? data.expires_in);
    if (![idToken, refreshToken, localId].every(present) || !Number.isFinite(seconds) || seconds <= 0) {
      throw protocol('session');
    }
    return { idToken, refreshToken, localId, expiresAt: Date.now() + seconds * 1000,
      ...(previous.profile ? { profile: previous.profile } : {}) };
  }

  /** Checks service routing with empty JSON; never sends an account or tests a password. */
  async checkAuthConfiguration() {
    try {
      await this.json(`${AUTH}:signInWithPassword?key=${encodeURIComponent(this.apiKey)}`, {}, {
        headers: this.authHeaders(), operation: 'authConfiguration', timeoutMs: 8_000,
      });
    } catch (error) {
      if (!(error instanceof LocketError)) throw error;
      if (error.code === 'AUTH_FIELDS_REQUIRED') {
        return { state: 'reachable', code: 'AUTH_FIELDS_REQUIRED', loginVerified: false,
          message: 'Dịch vụ nhận được yêu cầu kiểm tra. Đăng nhập tài khoản thật vẫn chưa được xác nhận.' };
      }
      if (['AUTH_SERVICE_DENIED', 'INTEGRATION_CONFIG', 'ACCESS_DENIED', 'APP_CHECK_REQUIRED'].includes(error.code)) {
        return { state: 'blocked', code: error.code, loginVerified: false,
          message: 'Kết nối đăng nhập Locket đang bị máy chủ từ chối. Chưa cần nhập lại mật khẩu.' };
      }
      return { state: 'unavailable', code: error.code, loginVerified: false,
        message: 'Chưa kiểm tra được kết nối đăng nhập Locket. Bạn có thể thử lại sau.' };
    }
    return { state: 'unknown', code: 'UNEXPECTED_AUTH_RESPONSE', loginVerified: false,
      message: 'Chưa xác minh được kết nối đăng nhập Locket.' };
  }

  async login(email, password) {
    if (!present(email) || !present(password) || email.length > 320 || password.length > 4096) {
      throw invalid('Cần email và mật khẩu hợp lệ.');
    }
    const { data } = await this.json(`${AUTH}:signInWithPassword?key=${encodeURIComponent(this.apiKey)}`,
      { email: email.trim(), password, returnSecureToken: true },
      { headers: this.authHeaders(), operation: 'login' });
    const session = this.normalizeSession(data);
    session.profile = normalizeProfile(data, session.localId);
    return session;
  }

  /**
   * Phone + password follows the public SDK's custom-token exchange. The issued
   * Firebase ID token is looked up server-to-server to confirm its account UID;
   * no caller-supplied token or unverified JWT claim is used as account identity.
   */
  async loginPhone(phone, password) {
    const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
    if (!/^\+[1-9]\d{7,14}$/.test(cleanPhone) || !present(password) || password.length > 4096) {
      throw invalid('Cần số điện thoại theo định dạng quốc tế và mật khẩu hợp lệ.');
    }
    const { data: phoneResponse } = await this.json(`${API}/signInWithPhonePassword`,
      { data: { phone: cleanPhone, password } },
      { headers: this.appCheckHeaders(), operation: 'loginPhone' });
    if (Number(phoneResponse.result?.status) !== 200 || !present(phoneResponse.result?.token)) {
      throw protocol('loginPhone');
    }
    const { data: identity } = await this.json(`${AUTH}:signInWithCustomToken?key=${encodeURIComponent(this.apiKey)}`,
      { token: phoneResponse.result.token, returnSecureToken: true },
      { headers: this.authHeaders(), operation: 'phoneTokenExchange' });
    const expiresIn = Number(identity.expiresIn ?? identity.expires_in);
    if (!present(identity.idToken) || !present(identity.refreshToken)
      || !Number.isFinite(expiresIn) || expiresIn <= 0) throw protocol('phoneTokenExchange');
    const { data: lookup } = await this.json(`${AUTH}:lookup?key=${encodeURIComponent(this.apiKey)}`,
      { idToken: identity.idToken }, { headers: this.authHeaders(), operation: 'phoneAccountLookup' });
    const account = Array.isArray(lookup.users) && lookup.users.length === 1 ? lookup.users[0] : null;
    if (!present(account?.localId) || (present(identity.localId) && identity.localId !== account.localId)) {
      throw protocol('phoneAccountLookup');
    }
    if (account.disabled === true) {
      throw new LocketError('ACCOUNT_DISABLED', 'Tài khoản này đã bị vô hiệu hóa.', { status: 403, operation: 'phoneAccountLookup' });
    }
    const session = this.normalizeSession({ ...identity, localId: account.localId });
    session.profile = normalizeProfile(account, session.localId);
    return session;
  }

  async refresh(session) {
    if (!present(session?.refreshToken)) throw new LocketError('AUTH_REQUIRED', 'Không có phiên để gia hạn.', { status: 401 });
    const { data } = await this.request(`${TOKEN}?key=${encodeURIComponent(this.apiKey)}`, {
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: session.refreshToken }).toString(),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...this.authHeaders() }, operation: 'refresh',
    });
    return this.normalizeSession(data, session);
  }

  async profile(session) {
    this.session(session);
    const result = await this.call('fetchUserV2', { user_uid: session.localId }, session);
    if (!result.data || typeof result.data !== 'object') throw protocol('profile');
    return normalizeProfile(result.data, session.localId);
  }

  /** Avatar protocol: locketlam/modules/user.py:67-142 (public object + Auth photoUrl).
   * Storage object names are opaque: retain the supported profile_pic.webp name,
   * while sending and declaring the client's JPEG bytes as image/jpeg.
   */
  async updateAvatar(session, { bytes } = {}) {
    this.session(session);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(session.localId)
      || !(bytes instanceof Uint8Array) || bytes.length < 4 || bytes.length > MAX_AVATAR_BYTES
      || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff
      || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) {
      throw invalid('Ảnh đại diện phải là JPEG nhỏ hơn 150 KB.');
    }
    const objectPath = `users/${session.localId}/public/profile_pic.webp`;
    const objectUrl = `${STORAGE}/${encodeURIComponent(objectPath)}`;
    const { data: metadata } = await this.request(objectUrl, {
      method: 'POST', body: bytes, operation: 'avatarUpload',
      headers: { ...this.headers(session, 'Firebase'), ...LOCKET_STORAGE_HEADERS, 'Content-Type': 'image/jpeg' },
      diagnosticSecrets: [session.idToken, session.refreshToken, session.localId, objectPath],
    });
    if ((metadata.name !== undefined && metadata.name !== objectPath)
      || (metadata.contentType !== undefined && metadata.contentType !== 'image/jpeg')) throw protocol('avatarUpload');
    const token = typeof metadata.downloadTokens === 'string' ? metadata.downloadTokens.split(',')[0].trim() : '';
    if (!token) throw protocol('avatarUpload');
    // The stable public object is replaced on every edit; a content revision
    // prevents an old browser image cache from hiding the confirmed replacement.
    const avatarUrl = `${objectUrl}?alt=media&token=${encodeURIComponent(token)}&v=${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}`;
    const unconfirmed = () => new LocketError('SOCIAL_ACTION_UNCONFIRMED',
      'Chưa xác nhận được ảnh đại diện đã cập nhật. Hãy kiểm tra Locket trước khi gửi lại.', { operation: 'updateAvatar' });
    try {
      const { data } = await this.json(`${AUTH}:update?key=${encodeURIComponent(this.apiKey)}`,
        { idToken: session.idToken, photoUrl: avatarUrl, returnSecureToken: true },
        { headers: this.authHeaders(), operation: 'avatarAuthUpdate' });
      if ((data.localId !== undefined && data.localId !== session.localId)
        || (data.photoUrl !== undefined && data.photoUrl !== avatarUrl)) throw unconfirmed();
      // Firebase can rotate both credentials on profile writes. Retain them even
      // when a later read cannot confirm the independent Locket profile update.
      if (data.idToken || data.refreshToken) Object.assign(session, this.normalizeSession(data, session));
      await this.call('changeProfileInfo', { profile_picture_url: avatarUrl }, session);
      const user = await this.profile(session);
      if (user.uid !== session.localId || user.avatarUrl !== avatarUrl) throw unconfirmed();
      const { data: lookup } = await this.json(`${AUTH}:lookup?key=${encodeURIComponent(this.apiKey)}`,
        { idToken: session.idToken }, { headers: this.authHeaders(), operation: 'avatarAccountLookup' });
      const account = Array.isArray(lookup.users) && lookup.users.length === 1 ? lookup.users[0] : null;
      if (account?.localId !== session.localId || account.photoUrl !== avatarUrl || account.disabled === true) throw unconfirmed();
      session.profile = user;
      return { updated: true, user };
    } catch (cause) {
      // These writes are never replayed, including after a timeout or 401.
      if (['NETWORK_ERROR', 'UPSTREAM_TIMEOUT', 'UPSTREAM_PROTOCOL'].includes(cause?.code) || cause?.retryable) throw unconfirmed();
      throw cause;
    }
  }

  async friends(session, { knownProfiles = [], includeProfiles = true } = {}) {
    this.session(session);
    const deadline = Date.now() + 20_000;
    const remaining = (maximum, until = deadline) => Math.max(0, Math.min(maximum, until - Date.now()));
    const timeout = () => new LocketError('UPSTREAM_TIMEOUT', 'Chưa tải xong danh sách bạn bè từ Locket.',
      { operation: 'friends', status: 504, retryable: true });
    const hasIdentity = profile => usableName(profile.name) || (typeof profile.username === 'string' && Boolean(profile.username.trim()));
    const known = new Map((Array.isArray(knownProfiles) ? knownProfiles : []).map(profile => [profile.id || profile.uid, profile]));
    const friends = new Map();
    let pageToken = '';
    const seenTokens = new Set();
    do {
      const query = new URLSearchParams({ pageSize: '100' });
      if (pageToken) query.set('pageToken', pageToken);
      const timeoutMs = remaining(8_000);
      if (!timeoutMs) throw timeout();
      const { data } = await this.request(`${FIRESTORE}/users/${encodeURIComponent(session.localId)}/friends?${query}`, {
        method: 'GET', headers: this.headers(session), operation: 'friends', timeoutMs,
      });
      if (!remaining(1)) throw timeout();
      if (data.documents !== undefined && !Array.isArray(data.documents)) throw protocol('friends');
      for (const doc of data.documents || []) {
        const uid = doc.fields?.user?.stringValue || doc.name?.split('/').pop();
        if (present(uid)) friends.set(uid, listedFriend(uid, doc.fields, known.get(uid)));
      }
      pageToken = data.nextPageToken || '';
      if (pageToken && seenTokens.has(pageToken)) throw protocol('friends');
      seenTokens.add(pageToken);
    } while (pageToken);
    if (!includeProfiles) return { friends: [...friends.values()] };
    const warnings = [];
    const uids = [...friends.keys()];
    let limited = false;
    const hydrated = new Set(uids.filter(uid => hasIdentity(friends.get(uid))));
    const applyProfile = (uid, person) => {
      const identity = publicIdentity(person, friends.get(uid));
      friends.set(uid, { uid, ...identity, name: identity.name || 'Bạn Locket' });
      if (hasIdentity(identity)) hydrated.add(uid);
    };
    // Reserve part of the one-request budget for missing individual profiles.
    const batchDeadline = Math.min(deadline - 6_000, Date.now() + 12_000);
    for (let index = 0; index < uids.length; index += 20) {
      const timeoutMs = remaining(8_000, batchDeadline);
      if (!timeoutMs) break;
      try {
        const requested = uids.slice(index, index + 20);
        const result = await this.call('fetchUsers', { user_uids: requested }, session, { timeoutMs });
        const profiles = Array.isArray(result.data) ? result.data : result.data?.users;
        if (!Array.isArray(profiles)) throw protocol('friendProfiles');
        for (const person of profiles) {
          const uid = profileUid(person);
          if (requested.includes(uid)) applyProfile(uid, person);
        }
      } catch (error) {
        if (!(error instanceof LocketError)) throw error;
        if (error.code === 'AUTH_EXPIRED' || error.code === 'AUTH_REQUIRED') throw error;
        warnings.push(error.toJSON());
        if (error.code === 'RATE_LIMITED') { limited = true; break; }
      }
    }
    // The single-profile endpoint can fill holes in a partial batch response.
    // Bound extra calls and stop immediately when the upstream asks us to slow down.
    if (!limited) for (const uid of uids.filter(uid => !hydrated.has(uid)).slice(0, 8)) {
      const timeoutMs = remaining(3_000);
      if (!timeoutMs) break;
      try {
        const result = await this.call('fetchUserV2', { user_uid: uid }, session, { timeoutMs });
        if (!result.data || typeof result.data !== 'object' || Array.isArray(result.data)) throw protocol('friendProfiles');
        if (!profileUid(result.data, uid)) throw protocol('friendProfiles');
        applyProfile(uid, result.data);
      } catch (error) {
        if (!(error instanceof LocketError)) throw error;
        if (error.code === 'AUTH_EXPIRED' || error.code === 'AUTH_REQUIRED') throw error;
        warnings.push(error.toJSON());
        if (error.code === 'RATE_LIMITED') break;
      }
    }
    if (hydrated.size < friends.size) warnings.push(new LocketError('FRIEND_PROFILES_INCOMPLETE',
      'Một số hồ sơ bạn bè chưa tải được từ Locket.', { operation: 'friendProfiles', retryable: true }).toJSON());
    return { friends: [...friends.values()], ...(warnings.length ? { warnings } : {}) };
  }

  /** Latest feed with an opaque synchronization token; not a complete history API. */
  async feed(session, { limit = 30, cursor } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (cursor != null && typeof cursor !== 'string')) {
      throw invalid('Giới hạn hoặc mã đồng bộ không hợp lệ.');
    }
    const result = await this.call('getLatestMomentV2', {
      users: [], excluded_users: [], should_count_missed_moments: true,
      ...(cursor ? { sync_token: cursor } : {}),
    }, session);
    const list = Array.isArray(result.data) ? result.data : (result.data?.moments ?? result.moments);
    if (!Array.isArray(list) && result.status !== 304) throw protocol('feed');
    const next = typeof result.sync_token === 'string' ? result.sync_token : null;
    return { moments: (list || []).slice(0, limit).map(normalizeMoment), cursor: next,
      // sync_token alone means synchronization, not evidence of more history.
      hasMore: result.status !== 304 && result.has_more === true && !!next && next !== cursor };
  }

  async publishImage(session, { bytes, contentType = 'image/jpeg', caption = '', captionStyle, recipients } = {}) {
    this.session(session);
    if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes.length > MAX_UPLOAD_IMAGE_BYTES
      || contentType !== 'image/jpeg' || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      throw invalid('Ảnh gửi phải là JPEG nhỏ hơn 300 KB.');
    }
    if (typeof caption !== 'string' || caption.length > 500) throw invalid('Chú thích tối đa 500 ký tự.');
    let overlays;
    try { overlays = buildCaptionOverlays(caption, captionStyle); }
    catch { throw invalid('Màu hoặc nội dung caption chưa hợp lệ.'); }
    if (!Array.isArray(recipients) || recipients.length === 0 || !recipients.every(present)) {
      throw invalid('Hãy chọn ít nhất một người nhận.');
    }
    const asset = await this.uploadImageAsset(session, { bytes, contentType });
    return this.postPhoto(session, { imageUrl: asset.downloadUrl, caption, captionStyle, overlays,
      recipients, md5: createHash('md5').update(bytes).digest('hex') });
  }

  async uploadImageAsset(session, { bytes, contentType = 'image/jpeg', objectPath } = {}) {
    this.session(session);
    if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes.length > MAX_UPLOAD_IMAGE_BYTES
      || contentType !== 'image/jpeg' || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      throw invalid('Ảnh tải lên phải là JPEG hợp lệ.');
    }
    const path = objectPath || `users/${session.localId}/moments/thumbnails/${randomBytes(10).toString('hex')}.jpg`;
    if (!ownedPhotoPath(session.localId, path)) {
      throw invalid('Đường dẫn Storage chưa hợp lệ.');
    }
    const encodedPath = encodeURIComponent(path);
    const diagnosticSecrets = [session.idToken, session.refreshToken, session.localId, path];
    const { headers } = await this.json(`${STORAGE}/${encodedPath}?uploadType=resumable&name=${encodedPath}`, {
      bucket: '', contentType, name: path, metadata: { visibility: 'private', creator: session.localId },
      cacheControl: 'private, no-store',
    }, { operation: 'uploadStart', headers: { ...this.headers(session, 'Firebase'),
      ...LOCKET_STORAGE_HEADERS,
      'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Content-Type': contentType, 'X-Goog-Upload-Content-Length': String(bytes.length) }, diagnosticSecrets });
    let uploadUrl;
    try { uploadUrl = new URL(headers.get('x-goog-upload-url')); } catch { throw protocol('uploadStart'); }
    if (uploadUrl.protocol !== 'https:' || uploadUrl.username || uploadUrl.password
      || !['firebasestorage.googleapis.com', 'storage.googleapis.com'].includes(uploadUrl.hostname)) throw protocol('uploadStart');
    const { data: uploaded } = await this.request(uploadUrl.href, { method: 'PUT', body: bytes, operation: 'uploadImage', diagnosticSecrets,
      headers: { ...this.headers(session, 'Firebase'), ...LOCKET_STORAGE_HEADERS,
        'Content-Type': 'application/octet-stream', 'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'upload, finalize', 'X-Goog-Upload-Offset': '0',
        'X-Goog-Upload-Content-Length': String(bytes.length) } });
    let downloadToken = firebaseDownloadToken(uploaded);
    if (!downloadToken) {
      const metadata = await this.request(`${STORAGE}/${encodedPath}`, {
        method: 'GET', headers: { ...this.headers(session, 'Firebase'), ...LOCKET_STORAGE_HEADERS }, operation: 'uploadMetadata', diagnosticSecrets,
      });
      downloadToken = firebaseDownloadToken(metadata.data);
    }
    if (!downloadToken) throw protocol('uploadMetadata');
    return { storagePath: path, downloadUrl: `${STORAGE}/${encodedPath}?alt=media&token=${encodeURIComponent(downloadToken)}` };
  }

  async publishImageUrl(session, { storagePath, downloadUrl, caption = '', captionStyle, recipients, md5 } = {}) {
    this.session(session);
    const imageUrl = storageDownloadUrl(downloadUrl, session.localId, storagePath);
    if (typeof caption !== 'string' || caption.length > 500) throw invalid('Chú thích tối đa 500 ký tự.');
    if (md5 !== undefined && (typeof md5 !== 'string' || !/^[a-f0-9]{32}$/i.test(md5))) throw invalid('Dấu kiểm ảnh chưa hợp lệ.');
    let overlays;
    try { overlays = buildCaptionOverlays(caption, captionStyle); } catch { throw invalid('Màu hoặc nội dung caption chưa hợp lệ.'); }
    if (!Array.isArray(recipients) || recipients.length === 0 || !recipients.every(present)) throw invalid('Hãy chọn ít nhất một người nhận.');
    return this.postPhoto(session, { imageUrl, caption, captionStyle, overlays, recipients, md5 });
  }

  async postPhoto(session, { imageUrl, caption, captionStyle, overlays, recipients, md5 }) {
    let result;
    try {
      result = await this.call('postMomentV2', { thumbnail_url: imageUrl, ...(!captionStyle ? { caption } : {}), overlays,
        sent_to_self_only: false, sent_to_all: false, recipients: [...new Set(recipients)], ...(md5 ? { md5: md5.toLowerCase() } : {}) }, session);
    } catch (error) {
      if (['NETWORK_ERROR', 'UPSTREAM_TIMEOUT', 'UPSTREAM_PROTOCOL'].includes(error.code) || error.retryable) {
        throw new LocketError('PUBLISH_UNCONFIRMED', 'Chưa xác nhận được ảnh đã đăng. Hãy kiểm tra Locket trước khi gửi lại.', { operation: 'postMomentV2', upstreamStatus: error.upstreamStatus });
      }
      throw error;
    }
    const data = result.data;
    if (!data || typeof data !== 'object' || !present(data.canonical_uid || data.id)) throw new LocketError('PUBLISH_UNCONFIRMED', 'Chưa nhận được xác nhận đăng ảnh. Hãy kiểm tra Locket trước khi gửi lại.', { operation: 'postMomentV2' });
    return { moment: normalizeMoment({ ...data, user: session.localId, thumbnail_url: imageUrl, caption }) };
  }

  async deleteStorageAsset(session, { storagePath, downloadUrl } = {}) {
    this.session(session);
    if (!ownedPhotoPath(session.localId, storagePath)) throw invalid('Đường dẫn Storage chưa hợp lệ.');
    if (downloadUrl != null) storageDownloadUrl(downloadUrl, session.localId, storagePath);
    const encodedPath = encodeURIComponent(storagePath);
    try {
      await this.request(`${STORAGE}/${encodedPath}`, { method: 'DELETE',
        headers: { ...this.headers(session, 'Firebase'), ...LOCKET_STORAGE_HEADERS },
        operation: 'storageDelete', diagnosticSecrets: [session.idToken, session.refreshToken, session.localId, storagePath, downloadUrl] });
      return true;
    } catch (error) {
      if (error.upstreamStatus === 404) return true;
      throw new LocketError('STORAGE_DELETE_FAILED', 'Chưa xóa được tệp trên Firebase Storage.', {
        operation: 'storageDelete', status: error.status, upstreamStatus: error.upstreamStatus, retryable: error.retryable,
      });
    }
  }
}
