export const HOLD_DELAY_MS = 300;
export const MAX_RECORDING_SECONDS = 30;
export const MAX_RECORDING_BYTES = 256 * 1024 * 1024;
export const RECORDING_VIDEO_BITRATE = 8_000_000;
export const RECORDING_AUDIO_BITRATE = 128_000;
export const STOP_EVENT_TIMEOUT_MS = 5000;
const MIME_TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4',
  'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

export function chooseRecordingMime(Recorder) {
  return MIME_TYPES.find(type => Recorder?.isTypeSupported?.(type)) || '';
}
export function recordingFilename(mimeType, date = new Date()) {
  const extension = /^video\/mp4(?:;|$)/i.test(mimeType) ? 'mp4' : /^video\/webm(?:;|$)/i.test(mimeType) ? 'webm' : 'bin';
  return `locketqmst-${date.toISOString().replace(/[:.]/g, '-')}.${extension}`;
}
export function recordingElapsed(start, now) {
  return Math.min(MAX_RECORDING_SECONDS, Math.max(0, (now - start) / 1000));
}
const clock = () => globalThis.performance?.now?.() ?? Date.now();
const time = value => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;

/** Records the native camera stream; CSS preview filters do not alter its pixels. */
export function mountCameraRecorder({ shutter, video, viewfinder, getStream, getMode = () => 'photo',
  getFacing = () => 'user', onTap = () => {}, onBusy = () => {}, onStatus = () => {}, onReady = () => {} } = {}) {
  if (!shutter?.addEventListener || !viewfinder?.parentElement || typeof getStream !== 'function') throw new TypeError('Thiếu vùng camera để quay video.');
  const make = (tag, className, text) => {
    const node = document.createElement(tag); node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const panel = make('div', 'camera-recorder');
  const controls = make('div', 'camera-recorder-controls');
  const toggle = make('button', 'camera-record-toggle', 'Quay video'); toggle.type = 'button';
  toggle.setAttribute('aria-pressed', 'false');
  const silent = make('button', 'camera-record-silent', 'Quay không âm thanh'); silent.type = 'button'; silent.hidden = true;
  const status = make('p', 'camera-record-status', 'Chạm để chụp · giữ để quay bản gốc tối đa 30 giây.');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const indicator = make('span', 'camera-record-indicator'); indicator.hidden = true;
  indicator.setAttribute('aria-hidden', 'true'); viewfinder.append(indicator);
  const result = make('div', 'camera-record-result'); result.hidden = true;
  const preview = make('video', 'camera-record-preview'); preview.controls = true; preview.playsInline = true; preview.preload = 'metadata';
  preview.setAttribute('aria-label', 'Video gốc vừa quay');
  const details = make('p', 'camera-record-details');
  const actions = make('div', 'camera-record-actions');
  const save = make('a', 'camera-record-save', 'Lưu video gốc');
  const reset = make('button', 'camera-record-reset', 'Quay lại'); reset.type = 'button';
  controls.append(toggle, silent); actions.append(save, reset); result.append(preview, details, actions); panel.append(controls, status, result);
  const cameraControls = viewfinder.parentElement.querySelector('.camera-controls');
  (cameraControls || viewfinder).after(panel);
  let phase = 'idle', disposed = false, generation = 0, press, armTimer, tickTimer, limitTimer, stopTimer, current, resultUrl, suppressPointerClick = false;
  const listeners = [];
  const listen = (node, event, handler) => { node.addEventListener(event, handler); listeners.push(() => node.removeEventListener(event, handler)); };
  const isBusy = () => !disposed && ['preparing', 'recording', 'stopping'].includes(phase);
  const canRecord = () => ['photo', 'video'].includes(getMode());
  function refresh() {
    panel.hidden = getMode() === 'booth';
    if (phase === 'idle' && !resultUrl) status.textContent = getMode() === 'video'
      ? 'Chạm để bắt đầu/dừng · giữ rồi thả để quay video tối đa 30 giây.'
      : 'Chạm để chụp · giữ để quay bản gốc tối đa 30 giây.';
  }
  function activateShutter() {
    if (getMode() === 'video' && getStream()) void start();
    else onTap();
  }
  function report(message, error = false) {
    if (disposed) return;
    status.textContent = message; status.classList.toggle('error', error); onStatus(message, error);
  }
  function setPhase(next) {
    const wasBusy = isBusy(); phase = next;
    toggle.textContent = next === 'preparing' ? 'Hủy mở mic' : next === 'recording' ? 'Dừng quay' : next === 'stopping' ? 'Đang hoàn tất…' : 'Quay video';
    toggle.setAttribute('aria-pressed', String(next === 'recording')); toggle.disabled = next === 'stopping';
    status.setAttribute('aria-live', next === 'recording' ? 'off' : 'polite');
    silent.disabled = isBusy(); reset.disabled = isBusy(); shutter.classList.toggle('is-recording', next === 'recording');
    indicator.hidden = !isBusy();
    indicator.textContent = next === 'preparing' ? 'Đang mở micro…' : next === 'stopping' ? 'Đang hoàn tất…' : 'Đang quay · 0:00';
    if (!disposed && wasBusy !== isBusy()) onBusy(isBusy());
  }
  function clearTimers() { clearTimeout(armTimer); clearTimeout(limitTimer); clearTimeout(stopTimer); clearInterval(tickTimer); armTimer = tickTimer = limitTimer = stopTimer = undefined; }
  function clearPreview() {
    preview.pause(); preview.removeAttribute('src'); preview.load();
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = undefined; save.removeAttribute('href'); result.hidden = true;
  }
  function releasePointer() {
    const held = press; press = undefined;
    try { if (held && shutter.hasPointerCapture?.(held.id)) shutter.releasePointerCapture(held.id); }
    catch { /* The browser may already have released capture while opening a permission prompt. */ }
  }
  function finish(session) {
    if (!session.cleaned) {
      session.cleaned = true;
      session.stream?.getTracks().forEach(track => track.stop()); session.mic?.getTracks().forEach(track => track.stop());
      session.sourceTrack?.removeEventListener('ended', session.ended);
      session.micEnded && session.mic?.getAudioTracks().forEach(track => track.removeEventListener('ended', session.micEnded));
    }
    if (current !== session) { session.chunks = []; session.resolve?.(); session.resolve = undefined; return; }
    current = undefined; clearTimers();
    const duration = session.duration ?? recordingElapsed(session.startedAt, clock());
    setPhase('idle');
    if (!disposed && !session.failure && session.bytes) {
      const mimeType = session.recorder.mimeType || session.mimeType;
      const blob = new Blob(session.chunks, { type: mimeType });
      clearPreview(); resultUrl = URL.createObjectURL(blob); preview.src = resultUrl;
      const filename = recordingFilename(mimeType); save.href = resultUrl; save.download = filename;
      details.textContent = `${time(duration)} · ${session.width} × ${session.height} · ${(blob.size / 1024 / 1024).toFixed(1)} MB · ${mimeType.split(';')[0]}`;
      result.hidden = false;
      onReady({ blob, duration, width: session.width, height: session.height, mimeType, filename });
      report(session.audioLost
        ? 'Micro đã ngắt kết nối; âm thanh có thể không đầy đủ. Video đang ở trang này; bấm “Lưu video gốc” để giữ tệp.'
        : 'Video đang ở trang này, chưa gửi lên Locket. Bấm “Lưu video gốc” để giữ tệp hoặc chọn đoạn tối đa 10 giây để đăng. Video giữ màu gốc của camera.');
    } else if (!disposed) report(session.failure || 'Video chưa có dữ liệu. Hãy thử quay lại.', true);
    session.chunks = []; session.resolve?.(); session.resolve = undefined;
  }
  function stop() {
    clearTimeout(armTimer); armTimer = undefined; releasePointer();
    if (phase === 'preparing') {
      generation++; setPhase('idle');
      report('Chưa bắt đầu quay. Sau khi cho phép micro, giữ lại nút chụp hoặc bấm “Quay video”.');
      return Promise.resolve();
    }
    if (!current || phase !== 'recording') return current?.done || Promise.resolve();
    const session = current; session.duration = recordingElapsed(session.startedAt, clock());
    clearTimers(); setPhase('stopping');
    stopTimer = setTimeout(() => {
      session.failure ||= 'Trình duyệt không hoàn tất lưu video. Hãy thử quay lại.';
      finish(session);
    }, STOP_EVENT_TIMEOUT_MS);
    try { session.recorder.stop(); } catch { session.failure ||= 'Chưa lưu được video. Hãy thử quay lại.'; finish(session); }
    return session.done;
  }
  async function start(silentMode = false, held = false) {
    if (disposed || isBusy() || !canRecord()) return;
    let sourceTrack, Recorder, mimeType;
    try {
      sourceTrack = getStream()?.getVideoTracks?.().find(track => track.readyState !== 'ended');
      Recorder = globalThis.MediaRecorder; mimeType = chooseRecordingMime(Recorder);
    } catch { report('Không đọc được camera hoặc định dạng video trên thiết bị này.', true); return; }
    if (!sourceTrack) { report('Bật camera trước khi quay video.', true); return; }
    if (typeof Recorder !== 'function') { report('Trình duyệt chưa hỗ trợ quay video. Hãy thử trình duyệt khác.', true); return; }
    const revision = ++generation; let mic, stream, recorder, session;
    setPhase('preparing'); report(silentMode ? 'Đang mở quay không âm thanh…' : 'Cho phép micro để quay video có âm thanh.');
    try {
      if (!silentMode) {
        try {
          mic = await navigator.mediaDevices.getUserMedia({ video: false, audio: { echoCancellation: true, noiseSuppression: true } });
          if (!mic.getAudioTracks().length) throw new Error('NO_AUDIO');
        } catch (error) {
          if (disposed || revision !== generation) return;
          silent.hidden = false;
          throw new Error('Chưa mở được micro. Cho phép micro rồi thử lại, hoặc bấm “Quay không âm thanh”.');
        }
      }
      if (disposed || revision !== generation || (held && !press) || !canRecord() || sourceTrack.readyState === 'ended') return;
      stream = new MediaStream([sourceTrack.clone(), ...(mic?.getAudioTracks() || [])]);
      recorder = new Recorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: RECORDING_VIDEO_BITRATE, audioBitsPerSecond: RECORDING_AUDIO_BITRATE });
      const settings = sourceTrack.getSettings?.() || {};
      session = { recorder, stream, mic, sourceTrack, mimeType, chunks: [], bytes: 0,
        width: settings.width || video?.videoWidth || 0, height: settings.height || video?.videoHeight || 0 };
      session.done = new Promise(resolve => { session.resolve = resolve; });
      session.ended = () => stop(); sourceTrack.addEventListener('ended', session.ended);
      session.micEnded = () => { session.audioLost = true; stop(); };
      mic?.getAudioTracks().forEach(track => track.addEventListener('ended', session.micEnded, { once: true }));
      current = session;
      recorder.addEventListener('dataavailable', event => {
        if (disposed || current !== session || !event.data?.size || session.failure) return;
        if (session.bytes + event.data.size > MAX_RECORDING_BYTES) {
          session.failure = 'Video vượt giới hạn an toàn 256 MB. Hãy quay đoạn ngắn hơn.'; session.chunks = []; stop(); return;
        }
        session.chunks.push(event.data); session.bytes += event.data.size;
      });
      recorder.addEventListener('error', () => { if (current !== session) return; session.failure = 'Thiết bị ngừng quay video. Hãy thử quay lại.'; stop(); });
      recorder.addEventListener('stop', () => finish(session), { once: true });
      session.startedAt = clock(); recorder.start(1000); clearPreview(); silent.hidden = true; setPhase('recording');
      const update = () => {
        const elapsed = recordingElapsed(session.startedAt, clock());
        indicator.textContent = `Đang quay · ${time(elapsed)} / ${time(MAX_RECORDING_SECONDS)}`;
        status.textContent = `${time(elapsed)} / ${time(MAX_RECORDING_SECONDS)} · ${session.width} × ${session.height}${settings.frameRate ? ` · ${Math.round(settings.frameRate)} fps` : ''}${silentMode ? ' · không âm thanh' : ''}`;
        if (elapsed >= MAX_RECORDING_SECONDS) stop();
      };
      update(); tickTimer = setInterval(update, 100); limitTimer = setTimeout(stop, MAX_RECORDING_SECONDS * 1000);
      onStatus(`Đang quay camera ${getFacing() === 'environment' ? 'sau' : 'trước'} ở độ phân giải gốc. Thu phóng số tạm tắt; bộ lọc xem trước không áp dụng vào video.`, false);
    } catch (error) {
      if (!disposed && revision === generation) {
        if (session) {
          session.failure = error.message || 'Chưa bắt đầu được video.';
          if (current === session) current = undefined;
          session.sourceTrack.removeEventListener('ended', session.ended);
          session.mic?.getAudioTracks().forEach(track => track.removeEventListener('ended', session.micEnded));
          session.resolve?.();
        }
        if (recorder?.state && recorder.state !== 'inactive') { try { recorder.stop(); } catch {} }
        setPhase('idle'); report(session?.failure || error.message || 'Chưa bắt đầu được video.', true);
      }
    } finally {
      if (!current || current.mic !== mic) { mic?.getTracks().forEach(track => track.stop()); stream?.getTracks().forEach(track => track.stop()); }
      if (!disposed && revision === generation && phase === 'preparing') setPhase('idle');
    }
  }
  listen(shutter, 'pointerdown', event => {
    if (press) return;
    suppressPointerClick = false;
    if (disposed || shutter.disabled || isBusy() || !canRecord() || (event.pointerType === 'mouse' && event.button !== 0)) return;
    suppressPointerClick = true; press = { id: event.pointerId };
    try { shutter.setPointerCapture?.(event.pointerId); }
    catch { /* Document release handlers keep the gesture usable without pointer capture. */ }
    armTimer = setTimeout(() => { armTimer = undefined; if (press) start(false, true); }, HOLD_DELAY_MS);
  });
  const endPress = (event, cancelled = false) => {
    if (!press || event.pointerId !== press.id) return;
    const wasArmed = armTimer !== undefined; clearTimeout(armTimer); armTimer = undefined;
    releasePointer();
    if (isBusy()) stop();
    else if (wasArmed && !cancelled) activateShutter();
  };
  listen(shutter, 'pointerup', event => endPress(event));
  listen(shutter, 'pointercancel', event => endPress(event, true));
  listen(document, 'pointerup', event => endPress(event));
  listen(document, 'pointercancel', event => endPress(event, true));
  listen(shutter, 'lostpointercapture', event => endPress(event, true));
  listen(shutter, 'contextmenu', event => event.preventDefault());
  listen(shutter, 'click', event => {
    event.preventDefault();
    if (event.detail > 0 && suppressPointerClick) { suppressPointerClick = false; return; }
    if (isBusy()) { stop(); return; }
    if (!isBusy() && !disposed) activateShutter();
  });
  listen(toggle, 'click', () => { if (isBusy()) stop(); else start(); });
  listen(silent, 'click', () => start(true));
  listen(reset, 'click', () => { clearPreview(); onReady(null); refresh(); });
  listen(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') stop(); });
  if (globalThis.window?.addEventListener) listen(window, 'blur', () => stop());
  refresh();
  return {
    stop, isBusy, refresh,
    reset() {
      if (disposed) return;
      generation++; clearTimers(); releasePointer();
      if (current) {
        const session = current; current = undefined; finish(session);
        try { if (session.recorder.state !== 'inactive') session.recorder.stop(); } catch { /* Already discarded. */ }
      }
      setPhase('idle'); clearPreview(); silent.hidden = true;
      status.classList.toggle('error', false); onReady(null); refresh();
    },
    dispose() {
      if (disposed) return;
      const busy = isBusy(); disposed = true; generation++; clearTimers(); releasePointer();
      listeners.splice(0).forEach(remove => remove());
      if (current) {
        const session = current; current = undefined; session.failure = 'DISPOSED'; finish(session);
        try { if (session.recorder.state !== 'inactive') session.recorder.stop(); } catch { session.resolve?.(); }
      }
      clearPreview(); panel.remove(); indicator.remove(); if (busy) onBusy(false);
    },
  };
}
