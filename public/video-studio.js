import { encodeLocketImage, LOCKET_IMAGE_SIDE } from './locket-image.js';

const MAX_SECONDS = 30;
const MAX_SIDE = 1080;
const FPS = 30;
const seconds = value => `${Number(value).toFixed(1)} giây`;
const megabytes = value => `${(value / 1048576).toFixed(1)} MB`;
const el = (tag, className = '', text) => {
  const node = document.createElement(tag); node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export function mp4Mime(audio) {
  const recorder = window.MediaRecorder;
  if (!recorder?.isTypeSupported) return '';
  const codecs = ['avc1.42E028', 'avc1.4D4028', 'avc1'];
  return [...codecs.map(codec => `video/mp4;codecs=${codec}${audio ? ',mp4a.40.2' : ''}`), 'video/mp4']
    .find(type => recorder.isTypeSupported(type)) || '';
}

function eventOnce(target, type, signal) {
  return new Promise((resolve, reject) => {
    const dispose = () => {
      clearTimeout(timer); target.removeEventListener(type, done); target.removeEventListener('error', fail);
      signal?.removeEventListener('abort', abort);
    };
    const done = event => { dispose(); resolve(event); };
    const fail = () => { dispose(); reject(new Error('Trình duyệt chưa đọc được video này. Hãy thử MP4 H.264.')); };
    const abort = () => { dispose(); reject(new DOMException('Đã hủy', 'AbortError')); };
    const timer = setTimeout(() => { dispose(); reject(new Error('Video phản hồi quá lâu. Hãy thử tệp khác.')); }, 20_000);
    target.addEventListener(type, done, { once: true }); target.addEventListener('error', fail, { once: true });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}
async function seek(video, time, signal) {
  signal?.throwIfAborted();
  if (Math.abs(video.currentTime - time) < .001 && video.readyState >= 2) return;
  const pending = eventOnce(video, 'seeked', signal); video.currentTime = time; await pending;
}

// Read only container headers and track metadata. Skip the video payload even
// when the phone writes its track table at the very end of a large file.
const fourCC = (view, offset) => String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, 4));
function* boxes(data) {
  for (let pos = 0; pos + 8 <= data.byteLength;) {
    const size = data.getUint32(pos);
    if (size < 8 || pos + size > data.byteLength) return;
    yield [fourCC(data, pos + 4), new DataView(data.buffer, data.byteOffset + pos + 8, size - 8)];
    pos += size;
  }
}
function child(data, type) {
  if (data) for (const [name, part] of boxes(data)) if (name === type) return part;
}
function trackInfo(movie) {
  const tracks = {};
  for (const [type, track] of boxes(movie)) {
    if (type !== 'trak') continue;
    const media = child(track, 'mdia'), handler = child(media, 'hdlr');
    if (!handler || handler.byteLength < 12) continue;
    const kind = fourCC(handler, 8), table = child(child(media, 'minf'), 'stbl');
    const descriptions = child(table, 'stsd');
    if (kind === 'soun') tracks.soun = 'unknown';
    if (!descriptions || descriptions.byteLength < 16) continue;
    tracks[kind] = fourCC(descriptions, 12);
    if (kind !== 'vide') continue;
    const timing = child(table, 'stts'), header = child(media, 'mdhd');
    if (!timing || timing.byteLength < 16 || !header || header.byteLength < 24) continue;
    const scale = header.getUint32(header.getUint8(0) === 1 ? 20 : 12);
    let samples = 0, ticks = 0;
    for (let i = 8; i + 8 <= timing.byteLength; i += 8) {
      const count = timing.getUint32(i);
      samples += count; ticks += count * timing.getUint32(i + 4);
    }
    if (ticks && scale) tracks.fps = samples * scale / ticks;
  }
  return tracks;
}
export async function inspectVideo(blob, signal) {
  let mp4 = false;
  for (let offset = 0, n = 0; n < 128 && offset + 8 <= blob.size; n++) {
    const data = new DataView(await blob.slice(offset, offset + 16).arrayBuffer());
    signal.throwIfAborted();
    const type = fourCC(data, 4);
    if (!offset) {
      if (data.getUint32(0) === 0x1a45dfa3) return { mp4: false };
      if (!['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(type)) throw new Error('Chọn video MP4, MOV hoặc WebM.');
      mp4 = type === 'ftyp' && data.byteLength >= 12 && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV)$/.test(fourCC(data, 8));
    }
    const large = data.getUint32(0) === 1;
    const header = large ? 16 : 8;
    if (data.byteLength < header) break;
    const size = large ? Number(data.getBigUint64(8)) : data.getUint32(0);
    if (size < header || offset + size > blob.size) break;
    if (type === 'moov') {
      if (size > 8 * 1024 * 1024) break;
      const table = await blob.slice(offset + header, offset + size).arrayBuffer();
      signal.throwIfAborted();
      const tracks = trackInfo(new DataView(table));
      return { mp4, ...tracks, audio: tracks.vide ? Boolean(tracks.soun) : undefined };
    }
    offset += size;
  }
  return { mp4 };
}

export function mountVideoStudio({ mount, notify = () => {}, onPrepared = () => {} } = {}) {
  if (!(mount instanceof HTMLElement)) throw new TypeError('Cần vùng hiển thị video.');
  let file, sourceUrl, metadata, resultUrl, prepared, controller, previewTo, audioContext, audioNode;
  let sourceDuration = 0, selectionLength = 0, generation = 0, busy = false;
  const root = el('div', 'video-studio');
  const fileLabel = el('span', 'video-file-label');
  const previewWrap = el('div', 'video-preview');
  const source = el('video');
  source.controls = true; source.playsInline = true; source.muted = true; source.preload = 'auto';
  source.setAttribute('aria-label', 'Khung hình video gốc');
  const resultVideo = el('video');
  resultVideo.controls = true; resultVideo.playsInline = true; resultVideo.preload = 'auto'; resultVideo.hidden = true;
  resultVideo.setAttribute('aria-label', 'Xem video đã xử lý');
  previewWrap.append(source, resultVideo);
  const status = el('p', 'video-studio-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const progress = el('progress', 'video-progress'); progress.max = 100; progress.value = 0; progress.hidden = true;
  progress.setAttribute('aria-label', 'Tiến trình xử lý video');
  const controls = el('details', 'video-edit-controls');
  const title = el('summary', '', 'Chỉnh đoạn và khung hình');
  const timeSummary = el('p', 'video-time-summary');
  controls.append(title, timeSummary);
  function range(label, min, max, step, value) {
    const field = el('label', 'video-range'), name = el('span', '', label);
    const input = el('input'); input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = value;
    const output = el('output'); field.append(name, input, output); controls.append(field);
    return { input, output };
  }
  const start = range('Bắt đầu', 0, 1, .01, 0), end = range('Kết thúc', .1, 1, .01, 1);
  const zoom = range('Phóng to', 1, 3, .05, 1);
  const panX = range('Khung ngang', 0, 100, 1, 50), panY = range('Khung dọc', 0, 100, 1, 50);
  const silenceLabel = el('label', 'video-audio-choice');
  const silence = el('input'); silence.type = 'checkbox'; silenceLabel.hidden = true;
  silenceLabel.append(silence, el('span', '', 'Tôi đồng ý xuất video không có âm thanh.'));
  const actions = el('div', 'video-actions');
  const previewSegment = el('button', 'button secondary', 'Xem đoạn đã chọn'); previewSegment.type = 'button';
  const prepare = el('button', 'button primary', 'Xử lý video'); prepare.type = 'button';
  const cancel = el('button', 'button secondary video-cancel', 'Hủy xử lý'); cancel.type = 'button'; cancel.hidden = true;
  actions.append(previewSegment, prepare); controls.append(silenceLabel, actions);
  const result = el('div', 'video-result'); result.hidden = true;
  const resultDetails = el('p', 'video-result-details');
  const download = el('a', 'video-download', 'Lưu MP4'); download.download = 'locketqmst.mp4';
  result.append(resultDetails, download);
  root.append(fileLabel, previewWrap, progress, status, cancel, result, controls); mount.replaceChildren(root);
  controls.hidden = previewWrap.hidden = true;

  function report(message, error = false) {
    status.textContent = message; status.classList.toggle('error', error);
    if (error) notify(message, true);
  }
  function clearPrepared() {
    prepared = undefined; result.hidden = resultVideo.hidden = true; source.hidden = false;
    resultVideo.pause(); resultVideo.removeAttribute('src'); resultVideo.load();
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = undefined; download.removeAttribute('href'); onPrepared(null);
  }
  function setBusy(value) {
    busy = value;
    controls.querySelectorAll('input,button').forEach(item => { item.disabled = value; });
    cancel.hidden = progress.hidden = !value; source.controls = !value;
    root.setAttribute('aria-busy', String(value));
  }
  function cropRect() {
    const size = Math.min(source.videoWidth, source.videoHeight) / Number(zoom.input.value);
    return { size, x: (source.videoWidth - size) * Number(panX.input.value) / 100,
      y: (source.videoHeight - size) * Number(panY.input.value) / 100 };
  }
  function draw(canvas) {
    const ctx = canvas.getContext('2d', { alpha: false }), crop = cropRect();
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý khung hình.');
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, crop.x, crop.y, crop.size, crop.size, 0, 0, canvas.width, canvas.height);
  }
  function updateControls(changed) {
    let from = Number(start.input.value), to = Math.min(sourceDuration, Number(end.input.value));
    if (changed === start.input) {
      to = Math.min(sourceDuration, from + selectionLength);
    } else if (changed === end.input) {
      from = Math.max(0, to - MAX_SECONDS, Math.min(from, to - .1));
    }
    if (changed !== start.input) selectionLength = Math.min(MAX_SECONDS, to - from);
    start.input.value = from; end.input.value = to;
    start.output.value = seconds(from); end.output.value = seconds(to);
    zoom.output.value = `${Number(zoom.input.value).toFixed(2)}×`;
    panX.output.value = `${panX.input.value}%`; panY.output.value = `${panY.input.value}%`;
    timeSummary.textContent = `${seconds(from)} → ${seconds(to)} · ${seconds(to - from)}`;
    const position = `${panX.input.value}% ${panY.input.value}%`;
    source.style.objectPosition = source.style.transformOrigin = position;
    source.style.transform = `scale(${zoom.input.value})`;
    if (!changed) return;
    source.pause(); previewTo = undefined; clearPrepared();
    if (changed === start.input || changed === end.input) source.currentTime = changed === end.input ? Math.max(from, to - 1 / FPS) : from;
    report('Bấm Xử lý video để áp dụng thay đổi.');
  }
  [start, end, zoom, panX, panY].forEach(control => control.input.addEventListener('input', () => updateControls(control.input)));
  silence.addEventListener('change', clearPrepared);
  cancel.addEventListener('click', () => controller?.abort());
  source.addEventListener('timeupdate', () => {
    if (!busy && previewTo !== undefined && source.currentTime >= previewTo) { source.pause(); previewTo = undefined; }
  });
  previewSegment.addEventListener('click', async () => {
    const revision = generation;
    if (prepared) {
      resultVideo.currentTime = 0;
      try { await resultVideo.play(); }
      catch { if (revision === generation) report('Bấm phát trực tiếp trên video để xem lại.', true); }
      return;
    }
    primeAudio();
    resultVideo.pause(); resultVideo.hidden = true; source.hidden = false;
    try {
      await seek(source, Number(start.input.value));
      if (revision !== generation || busy) return;
      previewTo = Number(end.input.value); await source.play();
    } catch { if (revision === generation && !busy) report('Chưa phát được đoạn này. Hãy thử lại.', true); }
  });
  controls.addEventListener('toggle', () => {
    if (controls.open || !prepared) return;
    source.pause(); source.hidden = true; resultVideo.hidden = false;
  });

  // Resume on the file-picker or retry gesture, before the first asynchronous
  // read. A Web Audio destination works where Safari lacks video.captureStream.
  function primeAudio() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context || !mp4Mime(true)) return;
    try {
      audioContext ??= new Context();
      audioContext.resume?.().catch(() => {});
    } catch { /* A source stream or explicit silent export may still work. */ }
  }
  function audioUnavailable() {
    silenceLabel.hidden = false; controls.open = true;
    return new Error('Chưa xác nhận được âm thanh. Bấm Xử lý video để thử lại hoặc chọn xuất không âm thanh.');
  }
  async function loadFile(selected) {
    if (!selected) return false;
    reset(); primeAudio();
    const revision = generation;
    const reading = new AbortController(); controller = reading;
    progress.value = 0; setBusy(true); report('Đang đọc video trên thiết bị…');
    try {
      const info = await inspectVideo(selected, reading.signal);
      reading.signal.throwIfAborted();
      sourceUrl = URL.createObjectURL(selected);
      const loaded = eventOnce(source, 'loadeddata', reading.signal);
      source.src = sourceUrl; source.load(); await loaded;
      reading.signal.throwIfAborted();
      if (!Number.isFinite(source.duration) || source.duration < .1 || !source.videoWidth || !source.videoHeight) {
        throw new Error('Chưa đọc được độ dài hoặc kích thước video. Hãy thử MP4 H.264.');
      }
      file = selected; metadata = info; sourceDuration = source.duration;
      fileLabel.textContent = `${file.name || 'Video'} · ${megabytes(file.size)} · ${seconds(sourceDuration)}`;
      start.input.max = sourceDuration - .1; start.input.value = 0;
      end.input.max = sourceDuration; end.input.value = Math.min(MAX_SECONDS, sourceDuration);
      zoom.input.value = 1; panX.input.value = 50; panY.input.value = 50;
      controls.hidden = previewWrap.hidden = false; updateControls();
    } catch (error) {
      if (revision === generation) {
        reset();
        report(error.name === 'AbortError' ? 'Đã hủy mở video.' : error.message, error.name !== 'AbortError');
      }
      return false;
    }
    controller = undefined; setBusy(false);
    await makePrepared();
    return revision === generation;
  }

  async function transcode(from, to, side, bitrate, signal) {
    const canvas = document.createElement('canvas');
    canvas.width = side; canvas.height = side;
    const audioWanted = metadata.audio !== false && !silence.checked;
    const mimeType = mp4Mime(audioWanted);
    if (!mimeType || !canvas.captureStream) throw new Error('Trình duyệt chưa xuất được MP4. Hãy chọn MP4 H.264 vuông, tối đa 1080 px, 30 giây và 30 hình/giây.');
    draw(canvas);
    const videoStream = canvas.captureStream(FPS);
    let destination, analyser, samples, captured, heard = false, recorder, animation, timeout, stopTimer;
    try {
      if (audioWanted && audioContext?.state === 'running') {
        try {
          destination = audioContext.createMediaStreamDestination();
          analyser = audioContext.createAnalyser(); analyser.fftSize = 1024;
          samples = new Uint8Array(analyser.frequencyBinCount);
          audioNode ??= audioContext.createMediaElementSource(source);
          audioNode.disconnect(); audioNode.connect(analyser); analyser.connect(destination);
        } catch {
          destination?.stream.getTracks().forEach(track => track.stop());
          destination = undefined; analyser?.disconnect(); analyser = undefined;
        }
      }
      if (audioWanted && !destination && !audioNode) {
        try { captured = source.captureStream?.() || source.mozCaptureStream?.(); } catch { /* No audio route. */ }
      }
      const audioTracks = (destination?.stream || captured)?.getAudioTracks() || [];
      if (audioWanted && !audioTracks.length) throw audioUnavailable();
      source.muted = !destination;
      source.playbackRate = 1;
      const stream = new MediaStream([...videoStream.getVideoTracks(), ...audioTracks]);
      const options = { mimeType, videoBitsPerSecond: bitrate, ...(audioWanted ? { audioBitsPerSecond: 128000 } : {}) };
      recorder = new MediaRecorder(stream, options);
      const chunks = [];
      await new Promise((resolve, reject) => {
        let stopping = false, started = 0;
        const stop = error => {
          if (stopping) return;
          stopping = true; source.pause(); cancelAnimationFrame(animation);
          if (error) reject(error);
          if (recorder.state !== 'inactive') recorder.stop();
        };
        recorder.addEventListener('dataavailable', event => { if (event.data?.size) chunks.push(event.data); });
        recorder.addEventListener('error', () => reject(new Error('Trình duyệt chưa xuất được MP4. Hãy thử lại.')), { once: true });
        recorder.addEventListener('stop', () => stopping ? resolve() : reject(new Error('Quá trình nén đã bị gián đoạn.')), { once: true });
        signal.addEventListener('abort', () => stop(signal.reason), { once: true });
        const finishSegment = () => {
          if (source.currentTime < to - .4) stop(new Error('Video phát không liên tục. Hãy giữ trang mở rồi thử lại.'));
          else stop();
        };
        const tick = () => {
          if (stopping || signal.aborted) return;
          try {
            const elapsed = source.currentTime - from;
            if (analyser && !heard) {
              analyser.getByteFrequencyData(samples);
              heard = samples.some(value => value > 0);
            }
            draw(canvas);
            progress.value = Math.min(99, elapsed / (to - from) * 100);
            if (source.ended || source.currentTime >= to || performance.now() - started >= 29900) {
              finishSegment();
            } else animation = requestAnimationFrame(tick);
          } catch (error) { stop(error); }
        };
        timeout = setTimeout(() => {
          stopping = true;
          reject(new Error('Xử lý quá lâu. Hãy giữ trang hiển thị rồi thử lại.'));
        }, (to - from) * 1000 + 10000);
        source.play().then(() => {
          if (stopping || signal.aborted) return;
          started = performance.now();
          recorder.start();
          // Follow playback time on slow devices, even when a frame is
          // delayed. Leave a small margin for encoder padding at 30 seconds.
          const checkEnd = () => {
            if (stopping || signal.aborted) return;
            const remaining = Math.min((to - source.currentTime) * 1000, 29900 - (performance.now() - started));
            if (source.ended || remaining <= 0) finishSegment();
            else stopTimer = setTimeout(checkEnd, Math.ceil(remaining));
          };
          tick();
          checkEnd();
        }).catch(() => stop(new Error('Hãy bấm Xử lý video để cho phép trình duyệt phát và nén đoạn này.')));
      });
      signal.throwIfAborted();
      if (audioWanted && destination && !heard) throw audioUnavailable();
      const blob = new Blob(chunks, { type: 'video/mp4' });
      const info = await inspectVideo(blob, signal);
      if (!info.mp4 || !['avc1', 'avc3'].includes(info.vide)) {
        throw Object.assign(new Error('Trình duyệt chưa tạo được video MP4 H.264 hợp lệ.'), { missingVideo: !info.vide });
      }
      if (audioWanted && !info.audio) throw audioUnavailable();
      return { blob, silent: !info.audio };
    } finally {
      clearTimeout(timeout); clearTimeout(stopTimer); cancelAnimationFrame(animation);
      if (controller?.signal === signal) source.pause();
      if (recorder?.state && recorder.state !== 'inactive') recorder.stop();
      for (const stream of [videoStream, destination?.stream, captured]) stream?.getTracks().forEach(track => track.stop());
      analyser?.disconnect();
      if (destination && audioNode) { audioNode.disconnect(); audioNode.connect(audioContext.destination); }
      source.muted = true;
    }
  }

  async function makePrepared() {
    if (!file || busy) return false;
    primeAudio(); clearPrepared(); source.pause(); previewTo = undefined;
    const preparation = new AbortController(); controller = preparation; const { signal } = preparation;
    const revision = generation; setBusy(true); progress.value = 0;
    const background = () => { if (document.hidden) preparation.abort(new Error('Nén video bị gián đoạn. Hãy giữ trang mở rồi thử lại.')); };
    document.addEventListener?.('visibilitychange', background);
    try {
      const from = Number(start.input.value), to = Math.min(sourceDuration, Number(end.input.value));
      const duration = to - from;
      if (duration < .099 || duration > MAX_SECONDS + .001) throw new Error('Chọn một đoạn dài từ 0,1 đến 30 giây.');
      const side = Math.max(2, 2 * Math.floor(Math.min(MAX_SIDE, cropRect().size) / 2));
      const qualityTarget = Math.max(500000, Math.round(4_500_000 * (side / MAX_SIDE) ** 1.6));
      const sourceRate = Math.round(file.size * 8 / sourceDuration);
      const bitrate = Math.min(qualityTarget, Math.max(Math.round(qualityTarget / 2), sourceRate));
      const compatible = metadata.mp4 && ['avc1', 'avc3'].includes(metadata.vide)
        && (!metadata.audio || metadata.soun === 'mp4a') && metadata.fps <= FPS + .01
        && sourceDuration <= MAX_SECONDS && from === 0 && Math.abs(to - sourceDuration) < .011
        && source.videoWidth === side && source.videoHeight === side && Number(zoom.input.value) === 1 && !silence.checked;
      const unchanged = compatible && (sourceRate <= qualityTarget + 128000
        || !mp4Mime(metadata.audio) || !HTMLCanvasElement.prototype.captureStream);
      const initialTrim = from === 0 && sourceDuration > MAX_SECONDS && to === MAX_SECONDS;
      report(unchanged ? 'Đang chuẩn bị ảnh bìa…' : initialTrim
        ? 'Đang nén 30 giây đầu. Bạn có thể hủy để chọn đoạn khác.'
        : 'Đang nén MP4 trên thiết bị. Hãy giữ trang này mở.');
      await seek(source, from, signal);
      const cover = document.createElement('canvas');
      cover.width = cover.height = LOCKET_IMAGE_SIDE; draw(cover);
      const thumbnail = await encodeLocketImage(cover, { maxBytes: 256 * 1024, quality: .82 });
      signal.throwIfAborted();
      let output;
      if (unchanged) output = { blob: new Blob([file], { type: 'video/mp4' }), silent: !metadata.audio };
      else {
        try { output = await transcode(from, to, side, bitrate, signal); }
        catch (error) {
          // A cold hardware encoder can emit audio only for a short clip.
          // Retry locally once after it has warmed up. Never publish such a file.
          if (!error.missingVideo || duration > 5 || signal.aborted) throw error;
          progress.value = 0;
          report('Đang xử lý lại hình ảnh trên thiết bị…');
          await seek(source, from, signal);
          output = await transcode(from, to, side, bitrate, signal);
        }
      }
      signal.throwIfAborted();
      resultUrl = URL.createObjectURL(output.blob);
      const ready = eventOnce(resultVideo, 'loadeddata', signal);
      resultVideo.src = resultUrl; resultVideo.load(); await ready;
      signal.throwIfAborted();
      const actualDuration = resultVideo.duration;
      if (!Number.isFinite(actualDuration) || actualDuration <= 0 || actualDuration > MAX_SECONDS || actualDuration < duration - .5) {
        throw new Error('Chưa xác nhận được thời lượng MP4. Hãy chọn đoạn ngắn hơn và thử lại.');
      }
      if (resultVideo.videoWidth !== side || resultVideo.videoHeight !== side) throw new Error('Khung hình xuất ra chưa đúng. Hãy thử lại.');
      prepared = { ...output, thumbnail, duration: actualDuration, width: side, height: side, contentType: 'video/mp4' };
      source.hidden = true; resultVideo.hidden = false;
      download.href = resultUrl;
      resultDetails.textContent = `${seconds(actualDuration)} · ${megabytes(output.blob.size)} · ${side} × ${side}${output.silent ? ' · Không âm thanh' : ''}`;
      controls.open = false; result.hidden = false; progress.value = 100;
      report(initialTrim ? 'Đã chọn 30 giây đầu. Mở phần chỉnh sửa để chọn đoạn khác.' : 'Video đã sẵn sàng.');
      onPrepared({ ...prepared });
      return true;
    } catch (error) {
      if (revision !== generation || controller !== preparation) return false;
      clearPrepared(); controls.open = true;
      if (error.name === 'AbortError') report('Đã hủy xử lý. Bạn có thể chỉnh lại đoạn video.');
      else report(error.message || 'Chưa chuẩn bị được video.', true);
      return false;
    } finally {
      document.removeEventListener?.('visibilitychange', background);
      if (revision === generation && controller === preparation) {
        controller = undefined; setBusy(false);
        if (prepared) audioContext?.suspend?.().catch(() => {});
      }
    }
  }

  function reset() {
    generation++; controller?.abort(); controller = undefined;
    setBusy(false); clearPrepared(); file = undefined; metadata = undefined;
    source.pause(); source.removeAttribute('src'); source.load();
    if (audioContext) audioContext.suspend?.().catch(() => {});
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    sourceUrl = undefined; sourceDuration = 0; previewTo = undefined;
    silence.checked = controls.open = false; silenceLabel.hidden = controls.hidden = previewWrap.hidden = true;
    fileLabel.textContent = ''; report('');
  }
  prepare.addEventListener('click', makePrepared);
  return {
    loadFile, prepare: makePrepared,
    getPrepared: () => prepared ? { ...prepared } : null,
    reset,
    destroy() { reset(); audioNode?.disconnect(); audioContext?.close().catch(() => {}); root.remove(); },
  };
}
