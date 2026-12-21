const AVATAR_SIZE = 512;
const MAX_AVATAR_BYTES = 150_000;

async function decodeAvatar(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch { /* Safari may support the image through its normal decoder. */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image(); image.decoding = 'async'; image.src = url;
    await image.decode();
    return { image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('Chưa đọc được ảnh này. Hãy chọn ảnh JPG, PNG hoặc WebP.');
  }
}

/** Center-crop on the device; only a compact square JPEG leaves the browser. */
export async function prepareAvatarImage(file) {
  if (!file || file.type && !file.type.startsWith('image/')) throw new Error('Hãy chọn một tệp ảnh.');
  const decoded = await decodeAvatar(file);
  try {
    const { width, height } = decoded;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) throw new Error('Ảnh chưa có kích thước hợp lệ.');
    const canvas = document.createElement('canvas'); canvas.width = AVATAR_SIZE; canvas.height = AVATAR_SIZE;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Trình duyệt chưa xử lý được ảnh. Hãy thử lại.');
    const side = Math.min(width, height);
    context.fillStyle = '#FAF7F2'; context.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    context.drawImage(decoded.image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    for (const quality of [.85, .75, .65, .55, .45, .35]) {
      const image = canvas.toDataURL('image/jpeg', quality);
      const base64 = image.split(',')[1] || '';
      const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
      const bytes = base64.length * 3 / 4 - padding;
      if (image.startsWith('data:image/jpeg;base64,') && bytes > 0 && bytes < MAX_AVATAR_BYTES) return image;
    }
    throw new Error('Ảnh vẫn lớn sau khi nén. Hãy chọn một ảnh khác.');
  } finally { decoded.release(); }
}
