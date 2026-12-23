/*
 * Protocol reference: leanhminh2104/locketlam @ 1cc48f8, modules/moments.py.
 * MIT License — Copyright (c) 2026 LAMDev x DaLyMMO.com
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
import { createHash, randomBytes } from 'node:crypto';
import { LocketError, MAX_IMAGE_BYTES, LOCKET_STORAGE_HEADERS, firebaseDownloadToken } from './locket.mjs';
import { LocketSocialAdapter } from './social.mjs';

export const MAX_VIDEO_BYTES = Math.floor(2.5 * 1024 * 1024);
export const MAX_VIDEO_SECONDS = 10;
export const MAX_DIRECT_VIDEO_SECONDS = 30;
export const MAX_DIRECT_THUMBNAIL_BYTES = 300_000;
const STORAGE = 'https://firebasestorage.googleapis.com/v0/b';
const STORAGE_HOSTS = new Set(['firebasestorage.googleapis.com', 'storage.googleapis.com']);
const ID = /^[A-Za-z0-9_-]{1,256}$/;
const present = value => typeof value === 'string' && value.trim().length > 0;
const invalid = message => new LocketError('INVALID_INPUT', message, { status: 400 });
const protocol = operation => new LocketError('UPSTREAM_PROTOCOL', 'Máy chủ chưa trả đủ dữ liệu tải video.', { operation });

function videoAudience(caption, recipients) {
  if (typeof caption !== 'string' || caption.length > 500) throw invalid('Chú thích tối đa 500 ký tự.');
  if (!Array.isArray(recipients) || !recipients.length || recipients.length > 100
    || recipients.some(recipient => typeof recipient !== 'string' || !ID.test(recipient))) {
    throw invalid('Hãy chọn ít nhất một người nhận hợp lệ.');
  }
  return [...new Set(recipients)];
}

function directVideoAssets(uid, assetId, videoBytes, thumbnailBytes, duration) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || typeof assetId !== 'string' || !/^[a-f0-9]{20}$/.test(assetId)) {
    throw invalid('Mã video không hợp lệ.');
  }
  if (!Number.isSafeInteger(videoBytes) || videoBytes <= 0) throw invalid('Kích thước video không hợp lệ.');
  if (!Number.isSafeInteger(thumbnailBytes) || thumbnailBytes <= 0 || thumbnailBytes > MAX_DIRECT_THUMBNAIL_BYTES) {
    throw invalid('Ảnh xem trước cần là JPEG tối đa 300 KB.');
  }
  if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_DIRECT_VIDEO_SECONDS) {
    throw invalid('Video chỉ được dài tối đa 30 giây.');
  }
  return [
    { bucket: 'locket-video', path: `users/${uid}/moments/videos/${assetId}.mp4`, contentType: 'video/mp4', size: videoBytes },
    { bucket: 'locket-img', path: `users/${uid}/moments/thumbnails/${assetId}.jpg`, contentType: 'image/jpeg', size: thumbnailBytes },
  ];
}

function videoMd5(value) {
  // Firebase returns the 16-byte digest as base64. postMomentV2 expects hex.
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(value)) throw protocol('videoUploadMetadata');
  const digest = Buffer.from(value, 'base64');
  if (digest.toString('base64') !== value) throw protocol('videoUploadMetadata');
  return digest.toString('hex');
}

/** Checks the ISO BMFF file signature, not a browser-supplied MIME label. */
export function isMp4(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 16) return false;
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  if (size < 16 || size > bytes.length) return false;
  if (String.fromCharCode(...bytes.subarray(4, 8)) !== 'ftyp') return false;
  const brands = [];
  for (let offset = 8; offset + 4 <= Math.min(size, 64); offset += 4) {
    if (offset !== 12) brands.push(String.fromCharCode(...bytes.subarray(offset, offset + 4)));
  }
  return brands.some(brand => /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV)$/.test(brand));
}

export class LocketVideoAdapter extends LocketSocialAdapter {
  async #startVideoAsset(session, { size, bucket, path, contentType }) {
    const encoded = encodeURIComponent(path);
    const objectUrl = `${STORAGE}/${bucket}/o/${encoded}`;
    const diagnosticSecrets = [session.idToken, session.refreshToken, session.localId, path];
    const { headers } = await this.json(`${objectUrl}?uploadType=resumable&name=${encoded}`, {
      bucket: '', contentType, name: path, metadata: { visibility: 'private', creator: session.localId },
      cacheControl: 'public, max-age=604800',
    }, { operation: 'videoUploadStart', headers: {
      ...this.headers(session, 'Firebase'), ...LOCKET_STORAGE_HEADERS,
      'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Content-Type': contentType, 'X-Goog-Upload-Content-Length': String(size),
    }, diagnosticSecrets });
    let uploadUrl;
    try { uploadUrl = new URL(headers.get('x-goog-upload-url')); } catch { throw protocol('videoUploadStart'); }
    if (uploadUrl.protocol !== 'https:' || uploadUrl.username || uploadUrl.password || uploadUrl.port || uploadUrl.hash
      || !STORAGE_HOSTS.has(uploadUrl.hostname)) {
      throw protocol('videoUploadStart');
    }
    return uploadUrl.href;
  }

  async beginDirectVideo(session, { videoBytes, thumbnailBytes, duration } = {}) {
    this.session(session);
    const assetId = randomBytes(10).toString('hex');
    const assets = directVideoAssets(session.localId, assetId, videoBytes, thumbnailBytes, duration);
    const urls = await Promise.all(assets.map(asset => this.#startVideoAsset(session, asset)));
    const secrets = [session.idToken, session.refreshToken, this.appCheckToken].filter(present);
    for (const url of urls) {
      let decoded;
      try { decoded = decodeURIComponent(url); } catch { throw protocol('videoUploadStart'); }
      if (secrets.some(secret => url.includes(secret) || decoded.includes(secret))) throw protocol('videoUploadStart');
    }
    const [videoUploadUrl, thumbnailUploadUrl] = urls;
    if (videoUploadUrl === thumbnailUploadUrl) throw protocol('videoUploadStart');
    return { assetId, videoUploadUrl, thumbnailUploadUrl };
  }

  async #directMetadata(session, { bucket, path, contentType, size }) {
    const objectUrl = `${STORAGE}/${bucket}/o/${encodeURIComponent(path)}`;
    const { data } = await this.request(objectUrl, {
      method: 'GET', headers: { ...this.headers(session, 'Firebase'), ...LOCKET_STORAGE_HEADERS },
      operation: 'videoUploadMetadata', diagnosticSecrets: [session.idToken, session.refreshToken, session.localId, path],
    });
    const token = firebaseDownloadToken(data);
    if (data.name !== path || data.bucket !== bucket || data.contentType !== contentType
      || (data.size !== size && data.size !== String(size)) || !token || token.length > 256 || /\s/.test(token)
      || [session.idToken, session.refreshToken, this.appCheckToken].includes(token)) {
      throw protocol('videoUploadMetadata');
    }
    return { url: `${objectUrl}?alt=media&token=${encodeURIComponent(token)}`, md5Hash: data.md5Hash };
  }

  async publishDirectVideo(session, { assetId, videoBytes, thumbnailBytes, duration, caption = '', recipients } = {}) {
    this.session(session);
    const audience = videoAudience(caption, recipients);
    const assets = directVideoAssets(session.localId, assetId, videoBytes, thumbnailBytes, duration);
    const [video, thumbnail] = await Promise.all(assets.map(asset => this.#directMetadata(session, asset)));
    return this.#postVideo(session, { videoUrl: video.url, thumbnailUrl: thumbnail.url,
      md5: videoMd5(video.md5Hash), caption, audience });
  }

  async uploadVideoAsset(session, { bytes, bucket, path, contentType }) {
    const uploadUrl = await this.#startVideoAsset(session, { size: bytes.length, bucket, path, contentType });
    const objectUrl = `${STORAGE}/${bucket}/o/${encodeURIComponent(path)}`;
    const diagnosticSecrets = [session.idToken, session.refreshToken, session.localId, path];
    const { data } = await this.request(uploadUrl, {
      method: 'PUT', body: bytes, operation: 'videoUploadBytes', timeoutMs: 90_000, diagnosticSecrets,
      headers: { ...this.headers(session, 'Firebase'), ...LOCKET_STORAGE_HEADERS, 'Content-Type': 'application/octet-stream', 'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'upload, finalize', 'X-Goog-Upload-Offset': '0',
        'X-Goog-Upload-Content-Length': String(bytes.length) },
    });
    let token = firebaseDownloadToken(data);
    if (!token) {
      // Storage may return the issued token only in metadata, as Dio's uploader
      // expects. Read that exact object, never invent a download token.
      const metadata = await this.request(objectUrl, {
        method: 'GET', headers: { ...this.headers(session, 'Firebase'), ...LOCKET_STORAGE_HEADERS }, operation: 'videoUploadMetadata', diagnosticSecrets,
      });
      token = firebaseDownloadToken(metadata.data);
    }
    if (!token) throw protocol('videoUploadMetadata');
    return `${objectUrl}?alt=media&token=${encodeURIComponent(token)}`;
  }

  async publishVideo(session, { bytes, thumbnail, caption = '', recipients, contentType = 'video/mp4', duration } = {}) {
    this.session(session);
    if (contentType !== 'video/mp4' || !isMp4(bytes) || bytes.length > MAX_VIDEO_BYTES) {
      throw invalid('Video cần là MP4 hợp lệ, tối đa 2,5 MB.');
    }
    if (!(thumbnail instanceof Uint8Array) || thumbnail.length < 4 || thumbnail.length > MAX_IMAGE_BYTES
      || thumbnail[0] !== 0xff || thumbnail[1] !== 0xd8 || thumbnail[2] !== 0xff
      || thumbnail.at(-2) !== 0xff || thumbnail.at(-1) !== 0xd9) {
      throw invalid('Ảnh xem trước cần là JPEG hợp lệ dưới 1 MB.');
    }
    if (duration !== undefined && (!Number.isFinite(duration) || duration <= 0 || duration > MAX_VIDEO_SECONDS + 0.1)) {
      throw invalid('Video chỉ được dài tối đa 10 giây.');
    }
    const audience = videoAudience(caption, recipients);
    const assetId = randomBytes(10).toString('hex');
    const thumbnailUrl = await this.uploadVideoAsset(session, { bytes: thumbnail, bucket: 'locket-img',
      path: `users/${session.localId}/moments/thumbnails/${assetId}.jpg`, contentType: 'image/jpeg' });
    const videoUrl = await this.uploadVideoAsset(session, { bytes, bucket: 'locket-video',
      path: `users/${session.localId}/moments/videos/${assetId}.mp4`, contentType });
    return this.#postVideo(session, { videoUrl, thumbnailUrl, caption, audience,
      md5: createHash('md5').update(bytes).digest('hex') });
  }

  async #postVideo(session, { videoUrl, thumbnailUrl, caption, audience, md5 }) {
    const overlays = caption ? [{ overlay_type: 'caption', overlay_id: 'caption:standard', alt_text: caption,
      data: { type: 'standard', text: caption, text_color: '#FFFFFFE6',
        max_lines: { '@type': 'type.googleapis.com/google.protobuf.Int64Value', value: '4' },
        background: { material_blur: 'ultra_thin', colors: [] } } }] : [];
    let result;
    try {
      result = await this.call('postMomentV2', { thumbnail_url: thumbnailUrl, video_url: videoUrl,
        caption, overlays, sent_to_self_only: false, sent_to_all: false, recipients: audience,
        md5 }, session);
    } catch (cause) {
      if (['NETWORK_ERROR', 'UPSTREAM_TIMEOUT', 'UPSTREAM_PROTOCOL'].includes(cause?.code) || cause?.retryable) {
        throw new LocketError('PUBLISH_UNCONFIRMED', 'Chưa xác nhận được video đã đăng. Hãy kiểm tra Locket trước khi gửi lại.', { operation: 'postMomentV2', upstreamStatus: cause.upstreamStatus });
      }
      throw cause;
    }
    const data = result.data;
    const id = data?.canonical_uid || data?.id;
    if (!present(id)) throw new LocketError('PUBLISH_UNCONFIRMED', 'Chưa nhận được xác nhận đăng video. Hãy kiểm tra Locket trước khi gửi lại.', { operation: 'postMomentV2' });
    return { moment: { id, userId: session.localId, caption, imageUrl: thumbnailUrl, videoUrl,
      createdAt: null } };
  }
}
