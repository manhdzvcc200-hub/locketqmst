import { inspectVideo, mp4Mime } from './video-studio.js';

const MAX_BYTES = 24 * 1024 * 1024;
const unavailable = () => new Error('Trình duyệt chưa xuất được clip. Hãy thử phiên bản Chrome hoặc Safari mới hơn.');
const interrupted = () => new Error('Xuất clip bị gián đoạn. Hãy giữ trang này mở rồi thử lại.');

// One constant-rate H.264 track, one chunk, no audio or frame reordering.
// Only flatten the small sample table. Keep the encoded payload in Blob parts.
const zeros = length => Array(length).fill(0);
const ascii = text => Array.from(text, c => c.charCodeAt(0));
const u16 = value => [value >>> 8 & 255, value & 255];
const u32 = value => [...u16(value >>> 16), ...u16(value)];
function box(name, ...parts) {
  const data = parts.flat();
  return [...u32(8 + data.length), ...ascii(name), ...data];
}
function movie(samples, keyframes, description, size, fps) {
  const fileType = box('ftyp', ascii('isom'), u32(512), ascii('isomiso2avc1mp41'));
  const matrix = [65536, 0, 0, 0, 65536, 0, 0, 0, 1 << 30].flatMap(u32);
  const n = samples.length, duration = u32(n * 1000), timing = [...zeros(12), ...u32(fps * 1000), ...duration];
  const mvhd = box('mvhd', timing, u32(65536), u16(256), zeros(10), matrix, zeros(24), u32(2));
  const tkhd = box('tkhd', u32(7), zeros(8), u32(1), zeros(4), duration, zeros(16), matrix, u32(size * 65536), u32(size * 65536));
  const mdhd = box('mdhd', timing, u16(0x55c4), zeros(2)); // und
  const hdlr = box('hdlr', zeros(8), ascii('vide'), zeros(12), ascii('VideoHandler\0'));
  const vmhd = box('vmhd', u32(1), zeros(8));
  const dinf = box('dinf', box('dref', zeros(4), u32(1), box('url ', u32(1))));
  const avc1 = box('avc1', zeros(6), u16(1), zeros(16), u16(size), u16(size), u32(72 << 16), u32(72 << 16),
    zeros(4), u16(1), zeros(32), u16(24), u16(65535), box('avcC', Array.from(description)));
  const stsd = box('stsd', zeros(4), u32(1), avc1);
  const stts = box('stts', zeros(4), u32(1), u32(n), u32(1000));
  const stss = box('stss', zeros(4), u32(keyframes.length), keyframes.flatMap(u32));
  const stsc = box('stsc', zeros(4), u32(1), u32(1), u32(n), u32(1));
  const stsz = box('stsz', zeros(8), u32(n), samples.flatMap(part => u32(part.length)));
  const header = offset => {
    const table = box('stbl', stsd, stts, stss, stsc, stsz, box('stco', zeros(4), u32(1), u32(offset)));
    const mdia = box('mdia', mdhd, hdlr, box('minf', vmhd, dinf, table));
    return box('moov', mvhd, box('trak', tkhd, mdia));
  };
  const moov = header(fileType.length + header(0).length + 8);
  const length = samples.reduce((sum, sample) => sum + sample.length, 8);
  return new Blob([Uint8Array.from([...fileType, ...moov, ...u32(length), ...ascii('mdat')]), ...samples], { type: 'video/mp4' });
}

// Encoder negotiation and hardware flush can stall. Do not leave the dialog
// blocked if the browser never replies or the current session is closed.
function waitFor(task, signal, ms) {
  return new Promise((resolve, reject) => {
    const finish = (fn, value) => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      fn(value);
    };
    const abort = () => finish(reject, signal.reason);
    const timeout = setTimeout(() => finish(reject, interrupted()), ms);
    signal.addEventListener('abort', abort, { once: true });
    task.then(value => finish(resolve, value), error => finish(reject, error));
    if (signal.aborted) abort();
  });
}

async function encodeFrames({ canvas, fps, count, signal, render, progress, bitrate }) {
  if (!globalThis.VideoEncoder?.isConfigSupported || !globalThis.VideoFrame) return;
  const size = canvas.width;
  const config = { codec: 'avc1.420028', width: size, height: size, framerate: fps, bitrate,
    avc: { format: 'avc' }, latencyMode: 'realtime' };
  if (!(await waitFor(VideoEncoder.isConfigSupported(config), signal, 4000)).supported) return;
  const samples = [], keyframes = [];
  let description, error, bytes = 0;
  const timestamp = index => Math.round(index * 1e6 / fps);
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      if (error || signal.aborted) return;
      const desc = meta?.decoderConfig?.description;
      if (desc) {
        const data = new Uint8Array(desc);
        if (description && (data.length !== description.length || data.some((v, i) => v !== description[i]))) {
          error = unavailable(); return;
        }
        description = data;
      }
      bytes += chunk.byteLength;
      if (!chunk.byteLength || bytes > MAX_BYTES || chunk.timestamp !== timestamp(samples.length)) {
        error = unavailable(); return;
      }
      if (chunk.type === 'key') keyframes.push(samples.length + 1);
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data); samples.push(data);
    },
    error() { error = unavailable(); },
  });
  try {
    encoder.configure(config);
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      if (error) throw error;
      render(i / fps);
      const frame = new VideoFrame(canvas, { timestamp: timestamp(i), duration: timestamp(i + 1) - timestamp(i) });
      try { encoder.encode(frame, { keyFrame: i % (2 * fps) === 0 }); }
      finally { frame.close(); }
      // Bound GPU surfaces and yield the main thread regularly, even on fast devices.
      if (encoder.encodeQueueSize >= 6 || i % 12 === 11) {
        await waitFor(encoder.flush(), signal, 10000);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      progress((i + 1) / count);
    }
    await waitFor(encoder.flush(), signal, 10000);
    if (error || samples.length !== count || keyframes[0] !== 1 || description?.[0] !== 1) throw unavailable();
    return movie(samples, keyframes, description, size, fps);
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
}

async function recordFrames({ canvas, fps, count, signal, render, progress, bitrate }) {
  if (!globalThis.MediaRecorder?.isTypeSupported || !canvas.captureStream) throw unavailable();
  const mimeType = mp4Mime(false) || ['video/webm;codecs=vp8', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) throw unavailable();
  const type = mimeType.split(';')[0];
  render(0);
  const stream = canvas.captureStream(fps);
  let recorder, animation, timer;
  try {
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate });
    const chunks = [], duration = Math.min(count / fps, 29.9);
    await waitFor(new Promise((resolve, reject) => {
      let stopping = false, bytes = 0, last = -1;
      recorder.ondataavailable = ({ data }) => {
        if (!data?.size) return;
        bytes += data.size;
        if (bytes > MAX_BYTES) reject(unavailable());
        else chunks.push(data);
      };
      recorder.onerror = () => reject(unavailable());
      recorder.onstop = () => stopping && chunks.length ? resolve() : reject(interrupted());
      recorder.start();
      const started = performance.now();
      const tick = () => {
        if (signal.aborted || stopping) return;
        try {
          const time = Math.min(duration, (performance.now() - started) / 1000);
          const index = Math.min(count - 1, Math.floor(time * fps));
          if (index !== last) { render(index / fps); progress(time / duration); last = index; }
          animation = requestAnimationFrame(tick);
        } catch (error) { reject(error); }
      };
      timer = setTimeout(() => {
        if (recorder.state !== 'recording' || last < count - 1 - .4 * fps) return reject(interrupted());
        stopping = true; recorder.stop();
      }, duration * 1000);
      tick();
    }), signal, duration * 1000 + 10000);
    const blob = new Blob(chunks, { type });
    if (type === 'video/mp4') {
      const info = await inspectVideo(blob, signal);
      if (!info.mp4 || !['avc1', 'avc3'].includes(info.vide)) throw unavailable();
    } else if (new DataView(await blob.slice(0, 4).arrayBuffer()).getUint32(0) !== 0x1a45dfa3) throw unavailable();
    return blob;
  } finally {
    clearTimeout(timer);
    cancelAnimationFrame(animation);
    if (recorder) {
      recorder.ondataavailable = recorder.onerror = recorder.onstop = null;
      if (recorder.state !== 'inactive') recorder.stop();
    }
    stream.getTracks().forEach(track => track.stop());
  }
}

/** Draw synchronous square frames at seconds [0, duration). No media leaves this device. */
export async function encodeClip({ duration, size = 720, fps = 30, draw, signal, onProgress = () => {} }) {
  signal?.throwIfAborted();
  if (!Number.isFinite(duration) || duration < .1 || duration > 30 ||
      !Number.isInteger(size) || size < 2 || size > 1080 || size % 2 ||
      !Number.isInteger(fps) || fps < 1 || fps > 30 || typeof draw !== 'function') {
    throw new RangeError('Chọn clip vuông tối đa 1080 px, từ 0,1 đến 30 giây và tối đa 30 hình/giây.');
  }
  if (document.hidden) throw interrupted();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw unavailable();
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  const visibility = () => { if (document.hidden) controller.abort(interrupted()); };
  signal?.addEventListener('abort', abort, { once: true });
  document.addEventListener('visibilitychange', visibility);
  let high = 0;
  const job = {
    canvas, fps, signal: controller.signal, count: Math.max(1, Math.round(duration * fps)),
    bitrate: Math.max(500000, Math.round(4_000_000 * (size / 1080) ** 1.6)),
    render(time) {
      ctx.save();
      try { draw(ctx, time, size); }
      catch (error) { controller.abort(error); throw error; }
      finally { ctx.restore(); }
    },
    progress(value) {
      const next = Math.min(.99, value);
      if (next > high) { high = next; onProgress(next); }
    },
  };
  try {
    onProgress(0);
    let result;
    try { result = await encodeFrames(job); }
    catch { controller.signal.throwIfAborted(); /* Fall back to the native recorder. */ }
    controller.signal.throwIfAborted();
    result ??= await recordFrames(job);
    controller.signal.throwIfAborted();
    onProgress(1);
    return result;
  } finally {
    document.removeEventListener('visibilitychange', visibility);
    signal?.removeEventListener('abort', abort);
    canvas.width = canvas.height = 0;
  }
}
