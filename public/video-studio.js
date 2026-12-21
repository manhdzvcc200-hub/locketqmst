import { encodeLocketImage, LOCKET_IMAGE_SIDE } from './locket-image.js';

// Video and thumbnail are sent as base64 JSON to a serverless function with a
// 4.5 MB request-body ceiling. This leaves room for base64 expansion and JSON.
const MAX_BYTES = Math.floor(2.5 * 1024 * 1024);
const MAX_THUMBNAIL_BYTES = 256 * 1024;
const MAX_SECONDS = 10;
const LIMIT_INPUT = 100 * 1024 * 1024;
const el = (tag, className = '', text) => {
  const node = document.createElement(tag); node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const seconds = value => `${Number(value).toFixed(1)} giây`;
const mp4Mime = () => {
  if (!window.MediaRecorder?.isTypeSupported) return '';
  return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E', 'video/mp4']
    .find(type => MediaRecorder.isTypeSupported(type)) || '';
};

function eventOnce(target, type, { signal, timeout = 20_000 } = {}) {
  return new Promise((resolve, reject) => {
    const dispose = () => {
      clearTimeout(timer); target.removeEventListener(type, done); target.removeEventListener('error', fail);
      signal?.removeEventListener('abort', abort);
    };
    const done = event => { dispose(); resolve(event); };
    const fail = () => { dispose(); reject(new Error('Trình duyệt chưa đọc được video này. Hãy thử MP4 H.264.')); };
    const abort = () => { dispose(); reject(new DOMException('Đã hủy', 'AbortError')); };
    const timer = setTimeout(() => { dispose(); reject(new Error('Video phản hồi quá lâu. Hãy thử tệp khác.')); }, timeout);
    target.addEventListener(type, done, { once: true }); target.addEventListener('error', fail, { once: true });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}

async function seek(video, time, signal) {
  if (Math.abs(video.currentTime - time) < 0.025 && video.readyState >= 2) return;
  const pending = eventOnce(video, 'seeked', { signal }); video.currentTime = time; await pending;
}

export function mountVideoStudio({ mount, notify = () => {}, onPrepared = () => {} } = {}) {
  if (!(mount instanceof HTMLElement)) throw new TypeError('Cần vùng hiển thị video.');
  let file; let sourceUrl; let sourceDuration = 0; let resultUrl; let prepared; let controller; let busy = false; let generation = 0;
  const root = el('div', 'video-studio');
  const description = el('p', 'video-studio-intro', 'Quay hoặc chọn video, lấy khung vuông và đoạn tối đa 10 giây. Video chỉ gửi khi bạn bấm đăng.');
  const input = el('input'); input.type = 'file'; input.accept = 'video/mp4,.mp4'; input.hidden = true;
  const choose = el('button', 'button secondary', 'Chọn video MP4'); choose.type = 'button';
  const fileLabel = el('span', 'video-file-label', 'Chưa chọn video');
  const fileRow = el('div', 'video-file-row'); fileRow.append(choose, fileLabel, input);
  const previewWrap = el('div', 'video-preview');
  const source = el('video'); source.controls = true; source.playsInline = true; source.muted = true; source.preload = 'metadata';
  source.setAttribute('aria-label', 'Xem trước video gốc trong khung vuông');
  const empty = el('p', 'video-empty', 'Một chút chuyển động của hôm nay.'); previewWrap.append(source, empty);
  const controls = el('div', 'video-edit-controls'); controls.hidden = true;
  const controlsLabel = el('h2', '', 'Chọn đoạn và khung hình');
  const timeSummary = el('p', 'video-time-summary'); timeSummary.setAttribute('role', 'status');
  function range(label, min, max, step, value) {
    const field = el('label', 'video-range'); const name = el('span', '', label);
    const input = el('input'); input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = value;
    const output = el('output'); field.append(name, input, output); controls.append(field);
    return { input, output, field };
  }
  controls.append(controlsLabel, timeSummary);
  const start = range('Bắt đầu', 0, 1, .1, 0);
  const end = range('Kết thúc', .1, 1, .1, 1);
  const zoom = range('Phóng to', 1, 3, .05, 1);
  const panX = range('Khung ngang', 0, 100, 1, 50);
  const panY = range('Khung dọc', 0, 100, 1, 50);
  const silenceLabel = el('label', 'video-audio-choice');
  const silence = el('input'); silence.type = 'checkbox';
  silenceLabel.append(silence, el('span', '', 'Cho phép xuất đoạn đã chỉnh không có âm thanh nếu trình duyệt không thu được âm thanh.'));
  const capability = el('p', 'video-capability');
  const actions = el('div', 'video-actions');
  const previewSegment = el('button', 'button secondary', 'Xem đoạn đã chọn'); previewSegment.type = 'button';
  const prepare = el('button', 'button primary', 'Chuẩn bị video'); prepare.type = 'button';
  const cancel = el('button', 'button secondary', 'Hủy xử lý'); cancel.type = 'button'; cancel.hidden = true;
  actions.append(previewSegment, prepare, cancel); controls.append(silenceLabel, capability, actions);
  const progress = el('progress', 'video-progress'); progress.max = 100; progress.value = 0; progress.hidden = true;
  progress.setAttribute('aria-label', 'Tiến trình chuẩn bị video');
  const status = el('p', 'video-studio-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const result = el('div', 'video-result'); result.hidden = true;
  const resultHeading = el('h2', '', 'Video sẵn sàng');
  const resultVideo = el('video'); resultVideo.controls = true; resultVideo.playsInline = true; resultVideo.preload = 'metadata';
  resultVideo.setAttribute('aria-label', 'Video đã chuẩn bị để đăng');
  const resultDetails = el('p', 'video-result-details');
  const download = el('a', 'button secondary', 'Tải bản đã chuẩn bị'); download.download = 'luma-video.mp4';
  result.append(resultHeading, resultVideo, resultDetails, download);
  root.append(description, fileRow, previewWrap, controls, progress, status, result); mount.replaceChildren(root);

  function report(message, error = false) {
    status.textContent = message; status.classList.toggle('error', error); notify(message, error);
  }
  function clearPrepared() {
    prepared = undefined; result.hidden = true; resultVideo.pause(); resultVideo.removeAttribute('src'); resultVideo.load();
    if (resultUrl) URL.revokeObjectURL(resultUrl); resultUrl = undefined; download.removeAttribute('href'); onPrepared(null);
  }
  function setBusy(value) {
    busy = value; choose.disabled = value;
    controls.querySelectorAll('input,button').forEach(item => { item.disabled = value; });
    cancel.disabled = false; cancel.hidden = !value; prepare.hidden = value;
    progress.hidden = !value; source.controls = !value;
  }
  function cropRect() {
    const size = Math.min(source.videoWidth, source.videoHeight) / Number(zoom.input.value);
    return { size, x: (source.videoWidth - size) * Number(panX.input.value) / 100,
      y: (source.videoHeight - size) * Number(panY.input.value) / 100 };
  }
  function draw(canvas) {
    const ctx = canvas.getContext('2d'); const crop = cropRect();
    ctx.drawImage(source, crop.x, crop.y, crop.size, crop.size, 0, 0, canvas.width, canvas.height);
  }
  function updateControls(changed) {
    let from = Number(start.input.value); let to = Number(end.input.value);
    const duration = sourceDuration;
    if (!Number.isFinite(duration)) return;
    if (changed === start.input) {
      to = Math.min(duration, Math.max(from + .1, Math.min(to, from + MAX_SECONDS)));
    } else if (changed === end.input) {
      from = Math.max(0, Math.min(from, to - .1));
      if (to - from > MAX_SECONDS) from = Math.max(0, to - MAX_SECONDS);
    }
    start.input.value = from; end.input.value = to;
    start.output.value = seconds(from); end.output.value = seconds(to);
    zoom.output.value = `${Number(zoom.input.value).toFixed(2)}×`;
    panX.output.value = `${panX.input.value}%`; panY.output.value = `${panY.input.value}%`;
    timeSummary.textContent = `${seconds(from)} → ${seconds(to)} · độ dài ${seconds(to - from)}`;
    source.style.objectPosition = `${panX.input.value}% ${panY.input.value}%`;
    source.style.transform = `scale(${zoom.input.value})`;
    clearPrepared();
  }
  [start, end, zoom, panX, panY].forEach(control => control.input.addEventListener('input', () => updateControls(control.input)));
  silence.addEventListener('change', clearPrepared);
  choose.addEventListener('click', () => input.click());
  async function loadFile(selected, { recording = false, durationHint } = {}) {
    if (!selected) return false;
    input.value = '';
    controller?.abort(); controller = undefined; const revision = ++generation; setBusy(false); clearPrepared(); source.pause(); sourceDuration = 0;
    if (sourceUrl) URL.revokeObjectURL(sourceUrl); sourceUrl = undefined; file = undefined;
    controls.hidden = true; source.removeAttribute('src'); source.load(); empty.hidden = false;
    if (selected.size > LIMIT_INPUT) { report('Hãy chọn video dưới 100 MB để xử lý trên trình duyệt.', true); return false; }
    try {
      const header = new Uint8Array(await selected.slice(0, 64).arrayBuffer());
      const isMp4 = String.fromCharCode(...header.subarray(4, 8)) === 'ftyp';
      const isWebm = header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3;
      if (!isMp4 && !(recording && isWebm)) throw new Error('Tệp chưa phải MP4. Hãy chuyển video sang MP4 H.264 trước.');
      if (revision !== generation) return false;
      sourceUrl = URL.createObjectURL(selected);
      const loaded = eventOnce(source, 'loadeddata'); source.src = sourceUrl; source.load(); await loaded;
      if (revision !== generation) return false;
      // Native WebM recordings can omit their duration; use only the recorder's
      // measured duration, never a hint from an imported file.
      const duration = Number.isFinite(source.duration) ? source.duration
        : recording && isWebm && Number.isFinite(durationHint) && durationHint >= .1 && durationHint <= 30 ? durationHint : NaN;
      if (!Number.isFinite(duration) || duration < .1 || !source.videoWidth || !source.videoHeight) {
        throw new Error('Chưa đọc được độ dài hoặc kích thước video. Hãy thử MP4 H.264.');
      }
      file = selected; sourceDuration = duration; fileLabel.textContent = `${selected.name} · ${(selected.size / 1024 / 1024).toFixed(1)} MB · ${seconds(duration)}`;
      start.input.max = Math.max(0, duration - .1); start.input.value = 0;
      end.input.max = duration; end.input.value = Math.min(MAX_SECONDS, duration);
      zoom.input.value = 1; panX.input.value = 50; panY.input.value = 50;
      empty.hidden = true; controls.hidden = false; updateControls();
      capability.textContent = recording && isWebm && !mp4Mime()
        ? 'Thiết bị quay WebM nhưng trình duyệt không mã hóa được MP4. Có thể xem và lưu video; chưa thể đăng định dạng này.'
        : mp4Mime() && source.captureStream && HTMLCanvasElement.prototype.captureStream
        ? 'Trình duyệt hỗ trợ xuất MP4. Cắt và xử lý diễn ra theo thời lượng video; hãy giữ trang mở.'
        : mp4Mime() && HTMLCanvasElement.prototype.captureStream
          ? 'Có thể xuất MP4; trình duyệt này chưa hỗ trợ giữ âm thanh từ video nguồn. Bạn có thể chọn xuất không âm thanh.'
          : 'Trình duyệt chưa hỗ trợ mã hóa MP4. Chỉ có thể dùng tệp MP4 vuông, tối đa 10 giây và 2,5 MB mà không chỉnh sửa.';
      report('Đã đọc video. Chọn đoạn và bấm Chuẩn bị video.');
      return true;
    } catch (error) {
      if (revision === generation) { fileLabel.textContent = 'Chưa có video hợp lệ'; report(error.message, true); }
      return false;
    }
  }
  input.addEventListener('change', () => { void loadFile(input.files?.[0]); });

  let previewTo;
  const stopAtEnd = () => {
    if (!busy && previewTo !== undefined && source.currentTime >= previewTo) { source.pause(); previewTo = undefined; }
  };
  source.addEventListener('timeupdate', stopAtEnd);
  previewSegment.addEventListener('click', async () => {
    try { await seek(source, Number(start.input.value)); previewTo = Number(end.input.value); await source.play(); }
    catch (error) { report(error.message, true); }
  });
  cancel.addEventListener('click', () => controller?.abort());

  async function thumbnailAt(time, signal) {
    source.pause(); await seek(source, time, signal);
    const canvas = document.createElement('canvas');
    canvas.width = LOCKET_IMAGE_SIDE; canvas.height = LOCKET_IMAGE_SIDE; draw(canvas);
    return encodeLocketImage(canvas, { maxBytes: MAX_THUMBNAIL_BYTES, quality: .78 });
  }

  async function transcode(from, to, signal) {
    const mimeType = mp4Mime();
    if (!mimeType || !HTMLCanvasElement.prototype.captureStream) throw new Error('Trình duyệt chưa xuất được MP4. Hãy dùng trình duyệt hỗ trợ mã hóa MP4.');
    source.pause(); await seek(source, from, signal);
    const canvas = document.createElement('canvas'); canvas.width = 720; canvas.height = 720; draw(canvas);
    const canvasStream = canvas.captureStream(30);
    let capturedSource; let stream; let recorder; let animation; let timeout;
    try {
      // Start muted playback after the user's prepare action, then inspect actual
      // capture tracks. No WebM file is ever relabeled as MP4.
      await source.play(); source.pause(); await seek(source, from, signal);
      if (typeof source.captureStream === 'function') {
        try { capturedSource = source.captureStream(); } catch { /* Explicit silent consent below. */ }
      }
      const audioTracks = capturedSource?.getAudioTracks() || [];
      if (!audioTracks.length && !silence.checked) throw new Error('Chưa thu được âm thanh nguồn. Chọn cho phép xuất không có âm thanh, hoặc dùng tệp vuông ngắn nguyên bản để giữ âm thanh.');
      stream = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_750_000, audioBitsPerSecond: 96_000 });
      const chunks = [];
      const output = new Promise((resolve, reject) => {
        const stop = () => {
          if (recorder.state !== 'inactive') recorder.stop();
        };
        recorder.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data); });
        recorder.addEventListener('error', () => reject(new Error('Trình duyệt chưa xuất được video. Hãy thử tệp MP4 khác.')), { once: true });
        recorder.addEventListener('stop', () => {
          signal.removeEventListener('abort', abort);
          if (signal.aborted) reject(new DOMException('Đã hủy', 'AbortError'));
          else resolve(new Blob(chunks, { type: 'video/mp4' }));
        }, { once: true });
        const abort = () => stop(); signal.addEventListener('abort', abort, { once: true });
        const tick = () => {
          draw(canvas); progress.value = Math.min(99, (source.currentTime - from) / (to - from) * 100);
          if (signal.aborted || source.currentTime >= to || source.ended) stop();
          else animation = requestAnimationFrame(tick);
        };
        recorder.start(200); source.play().then(() => { animation = requestAnimationFrame(tick); }, () => {
          stop(); reject(new Error('Trình duyệt chưa phát được video để xử lý. Hãy thử lại.'));
        });
        timeout = setTimeout(() => { stop(); reject(new Error('Xử lý video quá lâu. Hãy giữ trang hiển thị rồi thử lại.')); }, (to - from) * 3000 + 15_000);
        if (signal.aborted) stop();
      });
      const blob = await output;
      return { blob, silent: !audioTracks.length };
    } finally {
      clearTimeout(timeout); cancelAnimationFrame(animation); source.pause();
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      [...(stream?.getTracks() || []), ...canvasStream.getTracks(), ...(capturedSource?.getTracks() || [])].forEach(track => track.stop());
    }
  }

  async function makePrepared() {
    if (!file || busy) return;
    clearPrepared(); const preparation = new AbortController(); controller = preparation; const { signal } = preparation;
    const revision = generation; setBusy(true); status.classList.remove('error'); progress.value = 0;
    try {
      const from = Number(start.input.value); const to = Number(end.input.value); const duration = to - from;
      if (duration <= 0 || duration > MAX_SECONDS + .01) throw new Error('Chọn một đoạn dài từ 0,1 đến 10 giây.');
      const unchanged = file.type.startsWith('video/mp4') && from === 0 && Math.abs(to - sourceDuration) < .1 && source.videoWidth === source.videoHeight
        && Number(zoom.input.value) === 1 && file.size <= MAX_BYTES;
      const thumbnail = await thumbnailAt(from, signal);
      status.textContent = unchanged ? 'Đang chuẩn bị video gốc…' : 'Đang cắt và xuất MP4 trên thiết bị…';
      const output = unchanged ? { blob: new Blob([file], { type: 'video/mp4' }), silent: false } : await transcode(from, to, signal);
      if (signal.aborted || revision !== generation) throw new DOMException('Đã hủy', 'AbortError');
      const header = new Uint8Array(await output.blob.slice(0, 64).arrayBuffer());
      if (signal.aborted || revision !== generation) throw new DOMException('Đã hủy', 'AbortError');
      if (String.fromCharCode(...header.subarray(4, 8)) !== 'ftyp') throw new Error('Trình duyệt chưa tạo được MP4 hợp lệ. Video chưa được chuẩn bị.');
      if (output.blob.size > MAX_BYTES || output.blob.size < 32) throw new Error('Video sau xử lý cần dưới 2,5 MB để gửi qua máy chủ. Hãy chọn đoạn ngắn hơn hoặc giảm độ dài.');
      prepared = { blob: output.blob, thumbnail, duration, width: unchanged ? source.videoWidth : 720,
        height: unchanged ? source.videoHeight : 720, contentType: 'video/mp4', silent: output.silent };
      resultUrl = URL.createObjectURL(output.blob); resultVideo.src = resultUrl; download.href = resultUrl;
      resultDetails.textContent = `${seconds(duration)} · ${(output.blob.size / 1024 / 1024).toFixed(1)} MB / 2,5 MB · ${prepared.width} × ${prepared.height}${output.silent ? ' · không có âm thanh' : unchanged ? ' · giữ nguyên tệp nguồn' : ''}`;
      result.hidden = false; progress.value = 100; onPrepared({ ...prepared });
      report('Video đã sẵn sàng. Chọn người nhận rồi bấm đăng khi bạn muốn gửi.');
    } catch (error) {
      if (revision !== generation || controller !== preparation) return;
      if (error.name === 'AbortError') report('Đã hủy xử lý video.');
      else report(error.message || 'Chưa chuẩn bị được video.', true);
    } finally { if (revision === generation && controller === preparation) { controller = undefined; setBusy(false); } }
  }
  prepare.addEventListener('click', makePrepared);
  return {
    getPrepared: () => prepared ? { ...prepared } : null,
    prepare: makePrepared,
    loadRecording(blob, filename = 'locketqmst-camera-video', durationHint) {
      if (!(blob instanceof Blob) || blob.size < 32) {
        report('Chưa nhận được dữ liệu video để mở trong Video studio.', true);
        return Promise.resolve(false);
      }
      const extension = blob.type.startsWith('video/mp4') ? '.mp4' : blob.type.startsWith('video/webm') ? '.webm' : '';
      if (!extension) {
        report('Định dạng video quay được chưa được hỗ trợ để chuẩn bị đăng.', true);
        return Promise.resolve(false);
      }
      const name = filename.replace(/\.(?:mp4|webm)$/i, '');
      return loadFile(new File([blob], `${name}${extension}`, { type: blob.type }), { recording: true, durationHint });
    },
    reset() {
      controller?.abort(); controller = undefined; generation++; setBusy(false); file = undefined; sourceDuration = 0; clearPrepared(); source.pause();
      source.removeAttribute('src'); source.load();
      if (sourceUrl) URL.revokeObjectURL(sourceUrl); sourceUrl = undefined;
      controls.hidden = true; empty.hidden = false; fileLabel.textContent = 'Chưa chọn video'; status.textContent = '';
    },
    destroy() {
      controller?.abort(); controller = undefined; generation++; file = undefined; clearPrepared(); source.pause(); resultVideo.pause();
      if (sourceUrl) URL.revokeObjectURL(sourceUrl); if (resultUrl) URL.revokeObjectURL(resultUrl); root.remove();
    },
  };
}
