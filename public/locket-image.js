export const LOCKET_IMAGE_SIDE = 1080;
export const LOCKET_IMAGE_MAX_BYTES = 300_000;

const MEMORY_LIMIT = 4 * 1024 * 1024;
const MEMORY_TYPES = new Set(['', 'image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/x-png', 'image/webp',
  'application/octet-stream', 'binary/octet-stream']);

// Old storage objects can have a generic MIME type. Only return a supported
// raster format identified from bytes, including when the label says JPEG.
function memoryType(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value)) return 'image/png';
  if (String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP') return 'image/webp';
}

/** Shared by the private image endpoint and the on-device Recap reader. */
export async function readMemoryImage(response) {
  const length = Number(response.headers.get('content-length'));
  const label = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (length > MEMORY_LIMIT || !MEMORY_TYPES.has(label)) {
    await response.body?.cancel?.().catch(() => {});
    return { reason: length > MEMORY_LIMIT ? 'size' : 'format' };
  }
  let bytes;
  if (response.body?.getReader) {
    const reader = response.body.getReader(), chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MEMORY_LIMIT) {
        await reader.cancel().catch(() => {});
        return { reason: 'size' };
      }
      chunks.push(value);
    }
    bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  } else {
    // Older WebViews expose arrayBuffer but no readable response stream.
    if (!(length > 0) || typeof response.arrayBuffer !== 'function') return { reason: 'empty' };
    bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MEMORY_LIMIT) return { reason: 'size' };
  }
  if (!bytes.length) return { reason: 'empty' };
  const type = memoryType(bytes);
  return type ? { bytes, type } : { reason: 'format' };
}

// Enforce the same allowlist on the server and in the browser. Other URLs
// still go through the authenticated, owner-checked image endpoint.
export function ownRecapImageUrl(value, ownerId) {
  if (typeof value !== 'string' || value.length > 1024 || typeof ownerId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(ownerId)) return;
  try {
    const url = new URL(value);
    const prefix = '/v0/b/locket-img/o/' + encodeURIComponent('users/' + ownerId + '/moments/thumbnails/');
    const path = url.pathname.replace(/%2f/g, '%2F');
    if (url.origin !== 'https://firebasestorage.googleapis.com' || url.username || url.password || url.hash
      || !path.startsWith(prefix) || !/^[a-zA-Z0-9_-]{1,128}[.](?:jpg|jpeg|png|webp)$/i.test(path.slice(prefix.length))
      || [...url.searchParams].length !== 2 || url.searchParams.get('alt') !== 'media'
      || !/^[a-zA-Z0-9_-]{1,256}$/.test(url.searchParams.get('token') || '')) return;
    return url.href;
  } catch { return; }
}

/** Decode pixels, including Android gallery files whose MIME type is empty. */
export async function decodeUploadImage(source) {
  if (typeof globalThis.createImageBitmap === 'function') {
    try {
      const image = await createImageBitmap(source);
      return { image, release: () => image.close() };
    } catch { /* Some mobile codecs only work through the Image decoder. */ }
  }
  const url = URL.createObjectURL(source);
  try {
    const image = new Image();
    if (typeof image.decode === 'function') {
      image.src = url;
      await image.decode();
    } else {
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('Chưa đọc được ảnh. Hãy thử JPEG, PNG hoặc WebP.'));
        image.src = url;
      });
    }
    return { image, release: () => URL.revokeObjectURL(url) };
  } catch (error) { URL.revokeObjectURL(url); throw error; }
}

/**
 * @param {File | Blob | HTMLCanvasElement} input
 * @returns {Promise<File>}
 * Normalize the finished composition once, before JSON/base64 increases its size.
 */
export async function prepareImageForUpload(input, options) {
  let decoded;
  try {
    const source = typeof input?.getContext === 'function' ? input : (decoded = await decodeUploadImage(input)).image;
    const blob = await compressImage(source, options);
    return new File([blob], `locket_${Date.now()}.jpg`, { type: 'image/jpeg' });
  } finally { decoded?.release(); }
}

// Retain compatibility for callers preparing a Blob outside the editor.
export { prepareImageForUpload as prepareLocketImage };

// Keep the decoded image small before base64 expands it in the API request.
// The byte limit is exclusive, including when a caller asks for a larger one.
export async function compressImage(source, { maxBytes = LOCKET_IMAGE_MAX_BYTES, quality = .82 } = {}) {
  const width = source?.naturalWidth || source?.videoWidth || source?.width;
  const height = source?.naturalHeight || source?.videoHeight || source?.height;
  if (!(width > 0 && height > 0)) throw new Error('Ảnh chưa sẵn sàng để nén.');
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) throw new Error('Giới hạn ảnh chưa hợp lệ.');
  const limit = Math.min(maxBytes, LOCKET_IMAGE_MAX_BYTES);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Trình duyệt chưa xử lý được ảnh.');
  const start = Math.min(.82, Math.max(.1, Number(quality) || .82));
  const qualities = [...new Set([start, .72, .62].filter(value => value <= start))];
  // Preserve detail at 1080px first, then reduce pixels for unusually noisy images.
  for (const side of [LOCKET_IMAGE_SIDE, 864, 648, 432, 256, 128]) {
    canvas.width = side; canvas.height = side;
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, side, side);
    context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
    // Contain the complete composition so every photobooth cell stays visible.
    const scale = Math.min(side / width, side / height);
    const outputWidth = width * scale, outputHeight = height * scale;
    context.drawImage(source, (side - outputWidth) / 2, (side - outputHeight) / 2, outputWidth, outputHeight);
    for (const value of qualities) {
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(result => result ? resolve(result) : reject(new Error('Trình duyệt chưa xuất được ảnh.')), 'image/jpeg', value);
      });
      if (blob.type !== 'image/jpeg' || !blob.size) throw new Error('Trình duyệt chưa xuất được ảnh JPEG hợp lệ.');
      if (blob.size < limit) return blob;
    }
  }
  throw new Error(`Chưa nén được ảnh xuống dưới ${Math.round(limit / 1000)} KB. Hãy chọn ảnh khác rồi thử lại.`);
}

export { compressImage as encodeLocketImage };
