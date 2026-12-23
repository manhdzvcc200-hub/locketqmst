// The server starts both resumable uploads. Their URLs are short-lived write
// destinations and must never appear in diagnostics, progress or storage.
function uploadDestination(value) {
  if (typeof value === 'string' && /^https:\/\/(?:firebasestorage|storage)\.googleapis\.com(?::443)?\//i.test(value)
      && !/[\s\\#]/.test(value)) {
    try { return new URL(value).href; } catch { /* Keep the original URL out of the error. */ }
  }
  throw new Error('Địa chỉ tải tệp lên Locket không hợp lệ.');
}

function cancelled() {
  return new DOMException('Đã hủy tải video lên Locket.', 'AbortError');
}

async function uploadFile(url, file, label, signal) {
  if (signal?.aborted) throw cancelled();
  let response;
  try {
    response = await fetch(url, {
      method: 'POST', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer',
      redirect: 'error', cache: 'no-store', signal,
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'upload, finalize',
        'X-Goog-Upload-Offset': '0',
      },
      body: file,
    });
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') throw cancelled();
    // Browsers report CORS, refused redirects and connectivity failures alike.
    throw new Error(`Không thể tải ${label} trực tiếp lên Locket. Kiểm tra kết nối mạng hoặc quyền tải lên của trình duyệt (CORS).`);
  }
  if (signal?.aborted) throw cancelled();
  const status = response.headers?.get('X-Goog-Upload-Status');
  if (!response.ok || response.redirected || (status && status !== 'final')) {
    throw new Error(`Locket chưa xác nhận tải xong ${label}.`);
  }
}

export async function uploadVideoFiles({ videoUploadUrl, thumbnailUploadUrl }, { blob, thumbnail }, { signal, onProgress } = {}) {
  const video = uploadDestination(videoUploadUrl);
  const cover = uploadDestination(thumbnailUploadUrl);
  if (video === cover) throw new Error('Địa chỉ tải video và ảnh xem trước phải khác nhau.');
  if (!(blob instanceof Blob) || !blob.size) throw new Error('Video chưa sẵn sàng để tải lên.');
  if (!(thumbnail instanceof Blob) || !thumbnail.size || thumbnail.size > 300_000) {
    throw new Error('Ảnh xem trước cần là JPEG tối đa 300 KB.');
  }
  if (signal?.aborted) throw cancelled();
  onProgress?.(0);
  // Finalize the smaller asset first. If CORS blocks it, stop before sending
  // the much larger video. Never repeat a write after a lost response.
  await uploadFile(cover, thumbnail, 'ảnh xem trước', signal);
  onProgress?.(Math.min(99, Math.ceil(100 * thumbnail.size / (thumbnail.size + blob.size))));
  await uploadFile(video, blob, 'video', signal);
  onProgress?.(100);
}
