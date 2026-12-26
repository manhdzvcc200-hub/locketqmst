/*
 * Protocol references: jumpogpo/locket-api @ 52b2cac and
 * leanhminh2104/locketlam @ 1cc48f8 (modules/chat.py, friends.py, moments.py).
 * History protocol observed in doi2523/Client-Locket-Dio @ b477e7e:
 * self-hosted/api/src/services/LocketMoment/getMoment.js and api/.env.example.
 * No downloaded implementation is executed. Luma retains its own User-Agent.
 *
 * MIT License
 * Copyright (c) 2026 locket-api contributors
 * Copyright (c) 2026 LAMDev x DaLyMMO.com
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
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
import { randomUUID } from 'node:crypto';
import { LocketAdapter, LocketError } from './locket.mjs';

const DATABASES = 'https://firestore.googleapis.com/v1/projects/locket-4252a/databases';
const DOCUMENTS = `${DATABASES}/(default)/documents`;
const PUBLIC_INVITE_HOSTS = new Set(['locket.cam', 'locket.camera', 'www.locket.camera', 'locket.com', 'www.locket.com']);
const ID = /^[A-Za-z0-9_-]{1,256}$/;
const text = value => typeof value === 'string' ? value : '';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const error = (code, message, status = 400, operation) => new LocketError(code, message, { status, operation });
const protocol = operation => error('UPSTREAM_PROTOCOL', 'Dữ liệu từ Locket chưa khớp định dạng được hỗ trợ.', 502, operation);
const part = value => encodeURIComponent(value);
const int64 = value => ({ '@type': 'type.googleapis.com/google.protobuf.Int64Value', value: String(value) });

function id(value, label = 'Mã') {
  if (!ID.test(text(value))) throw error('INVALID_INPUT', `${label} không hợp lệ.`);
  return value;
}

function https(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function iso(value) {
  if (value === undefined || value === null || value === '') return null;
  const raw = object(value) ? Number(value._seconds ?? value.seconds) * 1000
    : typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : value;
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function person(raw, fallbackId) {
  if (!object(raw)) raw = {};
  return {
    id: text(raw.uid || raw.user_uid || raw.localId || fallbackId),
    uid: text(raw.uid || raw.user_uid || raw.localId || fallbackId),
    name: [raw.first_name ?? raw.firstName, raw.last_name ?? raw.lastName].filter(v => text(v).trim()).join(' ')
      || text(raw.displayName || raw.username) || 'Bạn Locket',
    username: text(raw.username),
    avatarUrl: https(raw.profile_picture_url || raw.photoUrl || raw.profilePicture),
    ...(typeof raw.friendship_status === 'string' ? { friendshipStatus: raw.friendship_status } : {}),
  };
}

/** Decode only Firestore's public value types, never pass arbitrary response metadata through. */
function fsValue(value) {
  if (!object(value)) return null;
  if ('stringValue' in value) return text(value.stringValue);
  if ('timestampValue' in value) return iso(value.timestampValue);
  if ('integerValue' in value || 'doubleValue' in value) {
    const number = Number(value.integerValue ?? value.doubleValue);
    return Number.isFinite(number) ? number : null;
  }
  if ('booleanValue' in value) return value.booleanValue === true;
  if ('referenceValue' in value) return text(value.referenceValue).split('/').at(-1) || null;
  if (object(value.mapValue)) return fsFields(value.mapValue.fields);
  if (object(value.arrayValue)) return (value.arrayValue.values || []).map(fsValue);
  return null;
}

function fsFields(fields) {
  if (!object(fields)) return {};
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, fsValue(value)]));
}

function moment(raw) {
  if (!object(raw)) throw protocol('rollcall');
  const author = object(raw.user) ? raw.user : {};
  const captionOverlay = Array.isArray(raw.overlays) ? raw.overlays.find(v => v?.overlay_type === 'caption') : null;
  const authorId = typeof raw.user === 'string' ? raw.user : text(author.uid || raw.user_uid);
  return {
    id: text(raw.canonical_uid || raw.moment_uid || raw.id || raw.uid),
    userId: authorId, userName: text(author.first_name || author.username || raw.user_name),
    caption: text(raw.caption ?? captionOverlay?.alt_text ?? captionOverlay?.data?.text),
    imageUrl: https(raw.image_url || raw.thumbnail_url), videoUrl: https(raw.video_url),
    createdAt: iso(raw.date || raw.created_at || raw.createdAt),
  };
}

// Recap reads can address a specific history document even when the public
// moment ID is different. Keep these fields out of profile and feed responses.
function recapMoment(raw, entryId) {
  const thumbnailUrl = https(raw.thumbnail_url);
  return { ...moment({ ...raw, canonical_uid: raw.canonical_uid || entryId }),
    entryId, imageUrl: https(raw.image_url) || thumbnailUrl, thumbnailUrl };
}

/** Server-only extension. All sessions are produced by the normal Luma login flow. */
export class LocketSocialAdapter extends LocketAdapter {
  static socialCapabilities = Object.freeze({
    fullHistory: true, reactions: true, momentActivity: true, friendRequests: true,
    friendSearch: true, friendActions: ['request', 'accept', 'remove', 'block', 'unblock'],
    chat: true, chatRealtime: false, rollcall: true, notifications: false,
    profileEdit: true, editableFields: ['firstName', 'lastName', 'birthdate'],
  });

  get socialCapabilities() { return LocketSocialAdapter.socialCapabilities; }

  async profile(session) {
    this.session(session); id(session.localId, 'Tài khoản');
    const result = await this.call('fetchUserV2', { user_uid: session.localId }, session);
    const raw = result.data;
    if (!object(raw) || (raw.uid !== undefined && raw.uid !== session.localId)) throw protocol('profile');
    const user = person(raw, session.localId);
    return { uid: user.uid, name: user.name, username: user.username, avatarUrl: user.avatarUrl,
      firstName: text(raw.first_name), lastName: text(raw.last_name),
      birthdate: typeof raw.birthdate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.birthdate) ? raw.birthdate : null };
  }

  /** changeProfileInfo fields are grounded in locketlam/modules/user.py:52-65. */
  async updateProfile(session, changes = {}) {
    this.session(session); id(session.localId, 'Tài khoản');
    const fields = { firstName: 'first_name', lastName: 'last_name', birthdate: 'birthdate' };
    if (!object(changes) || !Object.keys(changes).length || Object.keys(changes).some(key => !Object.hasOwn(fields, key))) {
      throw error('INVALID_INPUT', 'Chỉ có thể đổi tên, họ và ngày sinh Locket.');
    }
    const payload = {}, expected = {};
    for (const [key, value] of Object.entries(changes)) {
      if (typeof value !== 'string') throw error('INVALID_INPUT', 'Thông tin hồ sơ không hợp lệ.');
      const clean = value.trim();
      if (key === 'birthdate') {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(clean) ? new Date(`${clean}T00:00:00Z`) : null;
        if (!date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== clean || date.getTime() > Date.now()) {
          throw error('INVALID_INPUT', 'Ngày sinh cần là ngày hợp lệ theo dạng YYYY-MM-DD.');
        }
      } else if ([...clean].length > 100 || (key === 'firstName' && !clean)) {
        throw error('INVALID_INPUT', 'Tên cần có nội dung và mỗi phần tối đa 100 ký tự.');
      }
      payload[fields[key]] = clean;
      expected[key] = clean;
    }
    await this.writeOperation('changeProfileInfo', payload, session);
    // Read back persisted data, rather than treating an HTTP 200 as a saved edit.
    let user;
    try { user = await this.profile(session); }
    catch (cause) {
      if (!(cause instanceof LocketError)) throw cause;
      throw error('SOCIAL_ACTION_UNCONFIRMED', 'Đã gửi hồ sơ nhưng chưa xác nhận được thông tin đã lưu. Hãy kiểm tra Locket trước khi gửi lại.', 502, 'updateProfile');
    }
    if (Object.entries(expected).some(([key, value]) => user[key] !== value)) {
      throw error('SOCIAL_ACTION_UNCONFIRMED', 'Locket chưa trả về đúng thông tin vừa lưu. Hãy kiểm tra hồ sơ trước khi gửi lại.', 502, 'updateProfile');
    }
    return { updated: true, user };
  }

  async notifications(session) {
    this.session(session);
    throw error('NOT_IMPLEMENTED', 'Chưa có giao thức được xác minh để đọc hộp thông báo Locket. Bạn có thể xem lời mời và tin nhắn trong các mục tương ứng.', 501, 'notifications');
  }

  async history(session, { limit = 30, cursor, userId, recap = false, range } = {}) {
    this.session(session); id(session.localId, 'Tài khoản');
    if (userId) id(userId, 'Người đăng');
    if (userId) return this.authorHistory(session, { limit, cursor, userId, recap, range });
    // The history is always the signed-in account's accessible history. Author
    // filtering never substitutes a different account into the collection path.
    const page = await this.documentPage(`history/${part(session.localId)}/entries`, session,
      { limit, cursor, orderBy: 'date desc', database: 'locket' });
    const moments = page.documents.map(doc => {
      const raw = fsFields(doc.fields);
      if (!object(doc.fields)) throw protocol('history');
      return moment({ ...raw, canonical_uid: raw.canonical_uid || doc.name.split('/').at(-1),
        date: raw.date || doc.createTime });
    }).filter(entry => !userId || entry.userId === userId);
    // A filtered page may be empty while later pages still contain a match.
    return { moments, cursor: page.cursor, hasMore: page.hasMore };
  }

  /** Filter before pagination so a profile never scans the account's entire history. */
  async authorHistory(session, { limit, cursor, userId, recap, range }) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw error('INVALID_INPUT', 'Giới hạn dữ liệu không hợp lệ.');
    const parent = `${DATABASES}/locket/documents/history/${part(session.localId)}`;
    const documentPrefix = `projects/locket-4252a/databases/locket/documents/history/${session.localId}/entries/`;
    const query = {
      from: [{ collectionId: 'entries' }],
      where: { fieldFilter: { field: { fieldPath: 'user' }, op: 'EQUAL', value: { stringValue: userId } } },
      orderBy: [{ field: { fieldPath: 'date' }, direction: 'DESCENDING' }, { field: { fieldPath: '__name__' }, direction: 'DESCENDING' }],
      limit: limit + 1,
    };
    // Descending order. Exclude the next period and include every document
    // at the start timestamp. Later pages retain the same lower bound.
    if (range) {
      if (!cursor) query.startAt = { values: [{ timestampValue: range.end }], before: false };
      query.endAt = { values: [{ timestampValue: range.start }], before: false };
    }
    if (cursor !== undefined && cursor !== null && typeof cursor !== 'string') throw error('INVALID_INPUT', 'Mốc tải ảnh không hợp lệ.');
    if (cursor) {
      let marker;
      try { marker = JSON.parse(Buffer.from(cursor.startsWith('hq1.') ? cursor.slice(4) : '', 'base64url').toString('utf8')); }
      catch { /* A cursor from another query is invalid for this profile. */ }
      if (typeof cursor !== 'string' || cursor.length > 4096 || !object(marker)
        || marker.account !== session.localId || marker.author !== userId
        || typeof marker.date !== 'string' || !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(marker.date) || !iso(marker.date)
        || (range && (iso(marker.date) < range.start || iso(marker.date) >= range.end))
        || typeof marker.name !== 'string' || !marker.name.startsWith(documentPrefix) || !ID.test(marker.name.slice(documentPrefix.length))) {
        throw error('INVALID_INPUT', 'Mốc tải ảnh không thuộc hồ sơ này.');
      }
      query.startAt = { values: [{ timestampValue: marker.date }, { referenceValue: marker.name }], before: false };
    }
    const { data } = await this.request(`${parent}:runQuery`, {
      method: 'POST', headers: { ...this.headers(session), 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: query }), operation: 'history', allowArray: true,
    });
    if (!Array.isArray(data) || data.some(row => !object(row) || row.error || (row.document && (!object(row.document.fields)
      || typeof row.document.name !== 'string' || !row.document.name.startsWith(documentPrefix)
      || !ID.test(row.document.name.slice(documentPrefix.length)))))) throw protocol('history');
    const documents = data.filter(row => row.document).map(row => row.document);
    if (documents.length > limit + 1) throw protocol('history');
    const visible = documents.slice(0, limit);
    const moments = visible.map(doc => {
      const raw = fsFields(doc.fields);
      if (raw.user !== userId || !iso(doc.fields.date?.timestampValue)) throw protocol('history');
      if (recap && userId === session.localId) return recapMoment(raw, doc.name.slice(documentPrefix.length));
      return moment({ ...raw, canonical_uid: raw.canonical_uid || doc.name.split('/').at(-1) });
    });
    const hasMore = documents.length > limit;
    const last = visible.at(-1);
    const next = hasMore ? `hq1.${Buffer.from(JSON.stringify({ account: session.localId, author: userId,
      date: last.fields.date.timestampValue, name: last.name })).toString('base64url')}` : null;
    return { moments, cursor: next, hasMore };
  }

  /** Firestore ListDocuments has real page tokens; sync_token from moments is not reused here. */
  async documentPage(path, session, { limit = 100, cursor, orderBy, database = '(default)' } = {}) {
    this.session(session);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100
      || (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 4096))) {
      throw error('INVALID_INPUT', 'Giới hạn hoặc trang dữ liệu không hợp lệ.');
    }
    const query = new URLSearchParams({ pageSize: String(limit) });
    if (cursor) query.set('pageToken', cursor);
    if (orderBy) query.set('orderBy', orderBy);
    if (!['(default)', 'locket'].includes(database)) throw error('INVALID_INPUT', 'Cơ sở dữ liệu không hợp lệ.');
    const { data } = await this.request(`${DATABASES}/${database}/documents/${path}?${query}`, {
      method: 'GET', headers: this.headers(session), operation: 'socialDocuments',
    });
    if (data.documents !== undefined && !Array.isArray(data.documents)) throw protocol('socialDocuments');
    if (data.nextPageToken !== undefined && typeof data.nextPageToken !== 'string') throw protocol('socialDocuments');
    if ((data.documents || []).some(doc => !object(doc) || typeof doc.name !== 'string')) throw protocol('socialDocuments');
    const next = data.nextPageToken || null;
    if (next && next === cursor) throw protocol('socialDocuments');
    return { documents: data.documents || [], cursor: next, hasMore: !!next };
  }

  async allDocuments(path, session) {
    const documents = [];
    let cursor;
    const cursors = new Set();
    do {
      const page = await this.documentPage(path, session, { cursor });
      documents.push(...page.documents);
      cursor = page.cursor;
      if (cursor && cursors.has(cursor)) throw protocol('socialDocuments');
      if (cursor) cursors.add(cursor);
    } while (cursor);
    return documents;
  }

  async writeOperation(name, payload, session) {
    try { return await this.call(name, payload, session); }
    catch (cause) {
      if (['NETWORK_ERROR', 'UPSTREAM_TIMEOUT', 'UPSTREAM_PROTOCOL'].includes(cause?.code) || cause?.retryable) {
        throw error('SOCIAL_ACTION_UNCONFIRMED', 'Chưa xác nhận được thao tác đã hoàn tất. Hãy kiểm tra Locket trước khi gửi lại.', 502, name);
      }
      throw cause;
    }
  }

  async verifiedRecapPhoto(session, momentId, entryId) {
    this.session(session); id(session.localId, 'Tài khoản'); id(momentId, 'Khoảnh khắc'); id(entryId, 'Mã lịch sử');
    const path = 'history/' + session.localId + '/entries/' + entryId;
    const { data } = await this.request(DATABASES + '/locket/documents/' + path, {
      method: 'GET', headers: this.headers(session), operation: 'recapPhoto', timeoutMs: 8000,
    });
    if (data.name !== 'projects/locket-4252a/databases/locket/documents/' + path || !object(data.fields)) throw protocol('recapPhoto');
    const raw = fsFields(data.fields);
    if (raw.user !== session.localId) throw error('ACCESS_DENIED', 'Chỉ có thể tải ảnh do chính bạn đăng.', 403, 'recapPhoto');
    const photo = recapMoment(raw, entryId);
    if (photo.id !== momentId || photo.videoUrl) throw protocol('recapPhoto');
    return photo;
  }

  async verifiedOwnMoment(session, momentId) {
    this.session(session); id(session.localId, 'Tài khoản'); id(momentId, 'Khoảnh khắc');
    // Resolve a canonical moment only from the signed-in account history.
    const parent = `${DATABASES}/locket/documents/history/${part(session.localId)}`;
    const prefix = `projects/locket-4252a/databases/locket/documents/history/${session.localId}/entries/`;
    const { data } = await this.request(`${parent}:runQuery`, {
      method: 'POST', headers: { ...this.headers(session), 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: 'entries' }],
        where: { fieldFilter: { field: { fieldPath: 'canonical_uid' }, op: 'EQUAL', value: { stringValue: momentId } } },
        limit: 2,
      } }), operation: 'deleteMomentOwnership', allowArray: true,
    });
    if (!Array.isArray(data) || data.some(row => !object(row) || row.error)) throw protocol('deleteMomentOwnership');
    const documents = data.filter(row => row.document).map(row => row.document);
    if (documents.length > 1) throw protocol('deleteMomentOwnership');
    let document = documents[0];
    if (!document) {
      // Legacy entries can use their document ID without canonical_uid.
      try {
        ({ data: document } = await this.request(`${parent}/entries/${part(momentId)}`, {
          method: 'GET', headers: this.headers(session), operation: 'deleteMomentOwnership',
        }));
      } catch (cause) {
        if (Number(cause?.upstreamStatus || cause?.status) !== 404) throw cause;
        throw error('MOMENT_OWNERSHIP_UNVERIFIED', 'Chưa xác minh được ảnh trong lịch sử Locket. Hãy tải lại rồi thử lại.', 409, 'deleteMomentOwnership');
      }
      if (document?.name !== `${prefix}${momentId}`) throw protocol('deleteMomentOwnership');
    }
    if (!object(document) || !object(document.fields) || typeof document.name !== 'string'
      || !document.name.startsWith(prefix) || !ID.test(document.name.slice(prefix.length))) throw protocol('deleteMomentOwnership');
    const raw = fsFields(document.fields);
    if (Object.hasOwn(raw, 'canonical_uid') ? raw.canonical_uid !== momentId : document.name.slice(prefix.length) !== momentId) {
      throw protocol('deleteMomentOwnership');
    }
    if (raw.user !== session.localId) throw error('ACCESS_DENIED', 'Chỉ có thể tải ảnh do chính bạn đăng.', 403, 'deleteMomentOwnership');
    return moment({ ...raw, canonical_uid: momentId, date: raw.date || document.createTime });
  }

  async deleteMoment(session, { momentId } = {}) {
    await this.verifiedOwnMoment(session, momentId);
    const result = await this.writeOperation('deleteMomentV2', {
      moment_uid: momentId, owner_uid: session.localId, delete_globally: true,
    }, session);
    // A successful HTTP response alone does not prove deletion.
    if (!Array.isArray(result.data) || result.data.length !== 1 || result.data[0] !== momentId) {
      throw error('SOCIAL_ACTION_UNCONFIRMED', 'Chưa xác nhận được ảnh đã xóa. Hãy kiểm tra Locket trước khi thử lại.', 502, 'deleteMomentV2');
    }
    return { deleted: true, momentId };
  }

  async reactToMoment(session, { momentId, reaction } = {}) {
    this.session(session); id(momentId, 'Khoảnh khắc');
    if (typeof reaction !== 'string' || !reaction.trim() || [...reaction].length > 20) {
      throw error('INVALID_INPUT', 'Cảm xúc cần có từ 1 đến 20 ký tự.');
    }
    const result = await this.writeOperation('reactToMoment', { moment_uid: momentId, reaction }, session);
    if (!Array.isArray(result.data) || !result.data.includes(momentId)) {
      throw error('SOCIAL_ACTION_UNCONFIRMED', 'Chưa nhận được xác nhận cảm xúc. Hãy kiểm tra Locket trước khi gửi lại.', 502, 'reactToMoment');
    }
    return { reacted: true, momentId, reaction };
  }

  async momentActivity(session, { momentId } = {}) {
    this.session(session); id(momentId, 'Khoảnh khắc');
    const result = await this.call('getMomentViews', { moment_uid: momentId }, session);
    if (!object(result.data) || !Number.isInteger(result.data.count) || result.data.count < 0
      || !Array.isArray(result.data.moment_views)) throw protocol('momentActivity');
    const viewers = result.data.moment_views.filter(object).flatMap(raw => {
      const profile = object(raw.user) ? raw.user : raw;
      const uid = typeof raw.user === 'string' ? raw.user : text(profile.uid || profile.user_uid || raw.user_uid);
      if (!ID.test(uid)) return [];
      const name = [profile.first_name ?? profile.firstName, profile.last_name ?? profile.lastName].filter(v => text(v).trim()).join(' ')
        || text(profile.name || profile.full_name || profile.displayName);
      const avatar = https(profile.profile_picture_url || profile.photoUrl || profile.avatar || profile.avatarUrl);
      return [{ uid, userId: uid, viewedAt: iso(raw.viewed_at || raw.created_at),
        ...(name ? { name } : {}), ...(text(profile.username) ? { username: profile.username } : {}), ...(avatar ? { avatar } : {}) }];
    });
    const response = { momentId, count: result.data.count, viewCount: result.data.count, viewers, views: viewers, reactions: [] };
    try {
      const docs = await this.allDocuments(`moments/${part(momentId)}/reactions`, session);
      response.reactions = docs.map(doc => {
        const raw = fsFields(doc.fields);
        return { id: doc.name.split('/').at(-1), userId: text(raw.user), reaction: text(raw.string), createdAt: iso(raw.created_at) };
      });
    } catch (cause) {
      if (cause?.code === 'AUTH_EXPIRED' || cause?.code === 'AUTH_REQUIRED') throw cause;
      if (!(cause instanceof LocketError)) throw cause;
      response.warnings = [{ code: cause.code, message: 'Đã tải lượt xem nhưng chưa tải được cảm xúc.' }];
    }
    return response;
  }

  /** Read an official public invite page without attaching an account token or cookies. */
  async searchFriend(session, { username } = {}) {
    this.session(session);
    const clean = text(username).trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9_.]{1,40}$/.test(clean)) throw error('INVALID_INPUT', 'Tên người dùng Locket không hợp lệ.');
    let next = new URL(`https://locket.cam/${part(clean)}`);
    let invite;
    for (let attempt = 0; attempt < 5; attempt++) {
      if (next.protocol !== 'https:' || !PUBLIC_INVITE_HOSTS.has(next.hostname) || next.username || next.password) {
        throw protocol('searchFriend');
      }
      let response;
      try {
        response = await this.fetch(next.href, { redirect: 'manual', signal: AbortSignal.timeout(12_000),
          headers: { Accept: 'text/html', 'User-Agent': 'Luma/0.1 (Locket integration)' } });
      } catch {
        throw error('NETWORK_ERROR', 'Chưa đọc được liên kết mời công khai của Locket.', 502, 'searchFriend');
      }
      const location = response.headers.get('location');
      const source = `${next.href}\n${location || ''}\n${response.status >= 300 && response.status < 400 ? '' : (await response.text()).slice(0, 1_000_000)}`;
      let decoded = source;
      for (let i = 0; i < 2; i++) { try { decoded = decodeURIComponent(decoded); } catch { break; } }
      invite = /locket\.camera\/invites\/([A-Za-z0-9_-]{1,256})/i.exec(decoded)?.[1];
      if (invite) break;
      if (response.status >= 300 && response.status < 400 && location) { next = new URL(location, next); continue; }
      if (!response.ok && response.status !== 404) throw error('UPSTREAM_REJECTED', 'Locket chưa cung cấp được liên kết người dùng.', 502, 'searchFriend');
      break;
    }
    if (!invite) throw error('USER_NOT_FOUND', 'Không tìm thấy người dùng qua liên kết Locket công khai.', 404, 'searchFriend');
    const result = await this.call('fetchUserForInviteToken', { invite_token: invite }, session);
    const raw = result.data?.user || result.data;
    if (!object(raw) || !text(raw.uid || raw.user_uid)) throw protocol('searchFriend');
    return { user: person(raw), username: clean };
  }

  async enrichPeople(entries, session) {
    const uniqueIds = [...new Set(entries.map(v => v.uid))];
    const profiles = new Map();
    const warnings = [];
    for (let start = 0; start < uniqueIds.length; start += 20) {
      try {
        const requested = uniqueIds.slice(start, start + 20);
        const result = await this.call('fetchUsers', { user_uids: requested }, session);
        if (!Array.isArray(result.data)) throw protocol('requestProfiles');
        for (const raw of result.data) {
          if (object(raw) && requested.includes(raw.uid)) profiles.set(raw.uid, person(raw));
        }
      } catch (cause) {
        if (cause?.code === 'AUTH_EXPIRED' || cause?.code === 'AUTH_REQUIRED') throw cause;
        if (!(cause instanceof LocketError)) throw cause;
        warnings.push({ code: cause.code, message: 'Một số lời mời chưa tải được tên hoặc ảnh đại diện.' });
        break;
      }
    }
    return { entries: entries.map(entry => ({ ...person({}, entry.uid), ...profiles.get(entry.uid), createdAt: entry.createdAt })), warnings };
  }

  async friendRequests(session) {
    this.session(session); id(session.localId, 'Tài khoản');
    const base = `users/${part(session.localId)}`;
    // Both reads must succeed; a denied collection is not a zero-request account.
    const [incomingDocs, outgoingDocs] = await Promise.all([
      this.allDocuments(`${base}/incoming_friend_requests`, session),
      this.allDocuments(`${base}/outgoing_friend_requests`, session),
    ]);
    const parse = docs => docs.map(doc => {
      const raw = fsFields(doc.fields);
      return { uid: text(raw.user || raw.user_uid || doc.name.split('/').at(-1)), createdAt: iso(raw.created_at || doc.createTime) };
    });
    const incoming = parse(incomingDocs), outgoing = parse(outgoingDocs);
    const enriched = await this.enrichPeople([...incoming, ...outgoing], session);
    return { incoming: enriched.entries.slice(0, incoming.length), outgoing: enriched.entries.slice(incoming.length),
      ...(enriched.warnings.length ? { warnings: enriched.warnings } : {}) };
  }

  async friendAction(session, { userId, action } = {}) {
    this.session(session); id(userId, 'Người dùng');
    if (userId === session.localId) throw error('INVALID_INPUT', 'Không thể thực hiện thao tác bạn bè với chính mình.');
    const operations = { request: 'sendFriendRequest', accept: 'acceptFriendRequest', remove: 'removeFriend', block: 'blockFriend', unblock: 'unblockUser' };
    const name = operations[action];
    if (!name) throw error('NOT_IMPLEMENTED', 'Thao tác lời mời này chưa được tích hợp.', 501, 'friendAction');
    // Core protocol fields only: Luma does not supply a fabricated iOS version or device.
    const payload = { user_uid: userId, ...(action === 'request' ? { source: 'inviteCardPopup', create_ofr_for_temp_users: false,
      share_history_eligible: true, get_reengagement_status: false, prompted_reengagement: false, rollcall: false,
      invite_variant: int64(1002) } : {}), ...(action === 'accept' ? { during_signup: false } : {}) };
    const result = await this.writeOperation(name, payload, session);
    if (Number(result.status) !== 200 && result.data === undefined) {
      throw error('SOCIAL_ACTION_UNCONFIRMED', 'Chưa xác nhận được thay đổi bạn bè. Hãy kiểm tra Locket trước khi thử lại.', 502, name);
    }
    return { success: true, updated: true, userId, action };
  }

  async conversations(session) {
    this.session(session); id(session.localId, 'Tài khoản');
    const docs = await this.allDocuments(`users/${part(session.localId)}/conversations`, session);
    const conversations = [];
    for (const doc of docs) {
      const conversationId = id(doc.name.split('/').at(-1), 'Hội thoại');
      let raw = fsFields(doc.fields);
      if (!Array.isArray(raw.members) || raw.members.length === 0) {
        const { data } = await this.request(`${DOCUMENTS}/conversations/${part(conversationId)}`, {
          method: 'GET', headers: this.headers(session), operation: 'conversationDetails',
        });
        if (!object(data.fields)) throw protocol('conversationDetails');
        raw = { ...fsFields(data.fields), ...raw,
          members: fsFields(data.fields).members };
      }
      if (!Array.isArray(raw.members) || !raw.members.includes(session.localId)) throw protocol('conversationMembership');
      const peers = raw.members.filter(member => typeof member === 'string' && member !== session.localId);
      const latest = object(raw.latest_message) ? raw.latest_message : {};
      conversations.push({ id: conversationId, conversationId, peerId: peers.length === 1 ? peers[0] : null,
        userId: peers.length === 1 ? peers[0] : null, lastMessage: text(latest.body), updatedAt: iso(latest.created_at),
        memberIds: raw.members.filter(v => typeof v === 'string'), isGroup: raw.members.length > 2,
        unreadCount: Number.isInteger(raw.unread_count) && raw.unread_count >= 0 ? raw.unread_count : 0,
        isRead: typeof raw.is_read === 'boolean' ? raw.is_read : null,
        latestMessage: { text: text(latest.body), senderId: text(latest.sender), createdAt: iso(latest.created_at) } });
    }
    conversations.sort((a, b) => (b.latestMessage.createdAt || '').localeCompare(a.latestMessage.createdAt || ''));
    return { conversations };
  }

  async messages(session, { conversationId, cursor, limit = 30 } = {}) {
    this.session(session); id(conversationId, 'Hội thoại');
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 4096))) {
      throw error('INVALID_INPUT', 'Trang tin nhắn không hợp lệ.');
    }
    // Verify the authenticated account belongs to this conversation before reading its messages.
    const { data } = await this.request(`${DOCUMENTS}/conversations/${part(conversationId)}`, {
      method: 'GET', headers: this.headers(session), operation: 'conversationDetails',
    });
    const members = fsFields(data.fields).members;
    if (!Array.isArray(members)) throw protocol('conversationDetails');
    if (!members.includes(session.localId)) throw error('ACCESS_DENIED', 'Bạn không thuộc hội thoại này.', 403, 'messages');
    const page = await this.documentPage(`conversations/${part(conversationId)}/messages`, session, { cursor, limit, orderBy: 'created_at desc' });
    const messages = page.documents.map(doc => {
      const raw = fsFields(doc.fields);
      return { id: text(doc.name.split('/').at(-1)), conversationId, senderId: text(raw.sender),
        isMe: raw.sender === session.localId, text: text(raw.body), clientToken: text(raw.client_token) || null,
        momentId: text(raw.reply_moment || raw.moment_uid) || null, createdAt: iso(raw.created_at),
        reactions: (Array.isArray(raw.reactions) ? raw.reactions : []).filter(object).map(reaction => ({
          userId: text(reaction.sender), reaction: text(reaction.emoji), createdAt: iso(reaction.created_at),
        })) };
    }).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    return { conversationId, memberIds: members.filter(v => typeof v === 'string'), messages, cursor: page.cursor, hasMore: page.hasMore };
  }

  async sendMessage(session, { receiverId, text: body = '', momentId } = {}) {
    this.session(session); id(receiverId, 'Người nhận');
    if (receiverId === session.localId) throw error('INVALID_INPUT', 'Hãy chọn một người bạn nhận tin nhắn.');
    if (typeof body !== 'string' || [...body].length > 4000 || (!body.trim() && !momentId)) throw error('INVALID_INPUT', 'Tin nhắn cần có nội dung, tối đa 4.000 ký tự.');
    if (momentId !== undefined && momentId !== null) id(momentId, 'Khoảnh khắc');
    const clientToken = randomUUID().toUpperCase();
    const result = await this.writeOperation('sendChatMessageV2', { receiver_uid: receiverId, msg: body || '\u200b',
      moment_uid: momentId || null, from_memory: false, intensity: int64(0), client_token: clientToken }, session);
    const data = result.data;
    const conversationId = text(data?.conversation_uid || data?.conversation_id);
    if (!conversationId) throw error('SOCIAL_ACTION_UNCONFIRMED', 'Chưa xác nhận được tin nhắn đã gửi. Hãy kiểm tra Locket trước khi gửi lại.', 502, 'sendMessage');
    return { sent: true, id: text(data.message_uid || data.message_id || data.msg_id) || null, conversationId, message: { id: text(data.message_uid || data.message_id || data.msg_id) || null,
      clientToken, senderId: session.localId, receiverId, text: body, momentId: momentId || null,
      createdAt: iso(data.created_at || data.timestamp) } };
  }

  async rollcall(session, { year, week } = {}) {
    this.session(session);
    if (!Number.isInteger(year) || year < 2020 || year > 2100 || !Number.isInteger(week) || week < 1 || week > 53) {
      throw error('INVALID_INPUT', 'Năm và tuần Rollcall không hợp lệ.');
    }
    const result = await this.call('getRollcallPosts', { week_of_year: int64(week), year: int64(year), source: 'banner' }, session);
    const list = Array.isArray(result.data) ? result.data : result.data?.posts;
    if (!Array.isArray(list)) throw protocol('rollcall');
    return { year, week, posts: list.map(moment) };
  }
}
