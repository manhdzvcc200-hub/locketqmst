import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaStorage } from '../src/media-storage.mjs';

const uid = 'user_123';
const storagePath = `users/${uid}/moments/thumbnails/0123456789abcdef0123.jpg`;
const downloadUrl = `https://firebasestorage.googleapis.com/v0/b/locket-img/o/${encodeURIComponent(storagePath)}?alt=media&token=01234567-89ab-cdef-0123-456789abcdef`;
const key = 'a'.repeat(64);

function mediaHarness() {
  const events = [];
  const adapter = {
    async uploadImageAsset(auth, value) {
      events.push(['upload', auth.localId, value.bytes.length]);
      return { storagePath, downloadUrl };
    },
    async deleteStorageAsset(auth, value) { events.push(['delete', auth.localId, value.storagePath]); return true; },
  };
  return { media: createMediaStorage({ adapter, encryptionKey: key }), events };
}

test('encrypted Firebase download URLs authenticate, decrypt, and never accept other origins', () => {
  const { media } = mediaHarness();
  const encrypted = media.encryptDownloadUrl(downloadUrl);
  assert.match(encrypted, /^v1\./);
  assert.notEqual(encrypted, downloadUrl);
  assert.equal(media.decryptDownloadUrl(encrypted), downloadUrl);
  const parts = encrypted.split('.');
  parts[3] = (parts[3][0] === 'A' ? 'B' : 'A') + parts[3].slice(1);
  assert.throws(() => media.decryptDownloadUrl(parts.join('.')));
  assert.throws(() => media.encryptDownloadUrl('https://evil.example/image.jpg'));
});

test('uploads and deletes require matching owner-scoped Storage metadata', async () => {
  const { media, events } = mediaHarness();
  const auth = { localId: uid };
  const asset = await media.uploadImage({ auth, uid, bytes: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  assert.deepEqual(asset, { storagePath, downloadUrl });
  await media.deleteImage({ auth, uid, ...asset });
  assert.deepEqual(events, [['upload', uid, 4], ['delete', uid, storagePath]]);
  await assert.rejects(media.uploadImage({ auth, uid: 'someone_else', bytes: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) }));
  await assert.rejects(media.deleteImage({ auth, uid, storagePath: `users/other/${storagePath.split('/').at(-1)}`, downloadUrl }));
  await assert.rejects(media.deleteImage({ uid, storagePath, downloadUrl }));
});
