import { storageDownloadUrl, MAX_UPLOAD_IMAGE_BYTES } from './locket.mjs';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const OBJECT_PATH = /^users\/([A-Za-z0-9_-]{1,128})\/moments\/thumbnails\/([a-f0-9]{20})\.jpg$/;
const BUCKET_PATH = '/v0/b/locket-img/o/';

function keyBytes(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('SERVER_ENCRYPTION_KEY is required for hosted media storage.');
  const key = value.trim();
  if (/^[a-f0-9]{64}$/i.test(key)) return Buffer.from(key, 'hex');
  let decoded;
  try { decoded = Buffer.from(key, 'base64'); } catch { /* validated below */ }
  if (decoded?.length === 32 && decoded.toString('base64').replace(/=+$/, '') === key.replace(/=+$/, '')) return decoded;
  throw new Error('SERVER_ENCRYPTION_KEY must be a 32-byte hex or base64 key.');
}

function ownedPath(uid, storagePath) {
  if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw new Error('Invalid media owner.');
  const match = OBJECT_PATH.exec(storagePath || '');
  if (!match || match[1] !== uid) throw new Error('Storage object is outside the authenticated owner namespace.');
  return storagePath;
}

/** Firebase Storage adapter. Image bytes are passed through in memory and never written to PostgreSQL. */
export function createMediaStorage({ adapter, encryptionKey } = {}) {
  if (!adapter || typeof adapter.uploadImageAsset !== 'function' || typeof adapter.deleteStorageAsset !== 'function') {
    throw new Error('A Firebase Storage-capable Locket adapter is required.');
  }
  const key = keyBytes(encryptionKey);
  function validateUrl(value) {
    let url;
    try { url = new URL(value); } catch { throw new Error('Invalid Firebase Storage URL.'); }
    const path = decodeURIComponent(url.pathname.slice(BUCKET_PATH.length));
    const owner = OBJECT_PATH.exec(path)?.[1];
    return storageDownloadUrl(url.href, owner, path);
  }
  return Object.freeze({
    async uploadImage({ auth, uid, bytes, contentType = 'image/jpeg' } = {}) {
      if (!auth || auth.localId !== uid || !(bytes instanceof Uint8Array) || bytes.length < 4
        || bytes.length > MAX_UPLOAD_IMAGE_BYTES || contentType !== 'image/jpeg'
        || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error('Invalid image upload.');
      const asset = await adapter.uploadImageAsset(auth, { bytes, contentType });
      const storagePath = ownedPath(uid, asset?.storagePath);
      const downloadUrl = storageDownloadUrl(asset?.downloadUrl, uid, storagePath);
      return { storagePath, downloadUrl };
    },
    async deleteImage({ auth, uid, storagePath, downloadUrl } = {}) {
      if (!auth || auth.localId !== uid) throw new Error('Authenticated owner is required to delete media.');
      ownedPath(uid, storagePath);
      storageDownloadUrl(downloadUrl, uid, storagePath);
      return adapter.deleteStorageAsset(auth, { storagePath, downloadUrl });
    },
    encryptDownloadUrl(value) {
      const url = validateUrl(value);
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(url, 'utf8'), cipher.final()]);
      return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
    },
    decryptDownloadUrl(value) {
      if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid encrypted media URL.');
      const match = /^v1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{1,2048})$/.exec(value);
      if (!match) throw new Error('Unsupported encrypted media URL.');
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(match[1], 'base64url'));
      decipher.setAuthTag(Buffer.from(match[2], 'base64url'));
      return validateUrl(Buffer.concat([decipher.update(Buffer.from(match[3], 'base64url')), decipher.final()]).toString('utf8'));
    },
  });
}
