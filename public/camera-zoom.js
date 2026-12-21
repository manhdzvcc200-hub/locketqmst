const clamp = (value, min, max) => Math.min(max, Math.max(min, Number(value) || min));

export function cameraSquareCrop(width, height, zoom = 1) {
  if (!(width > 0 && height > 0)) throw new Error('Camera chưa sẵn sàng. Bạn thử lại nhé.');
  const side = Math.min(width, height) / clamp(zoom, 1, 4);
  return { x: (width - side) / 2, y: (height - side) / 2, side };
}

/** Hardware zoom changes the camera pixels. Digital zoom is used for photo/PTB only. */
export function mountCameraZoom({ video, viewfinder } = {}) {
  const panel = document.createElement('div'); panel.className = 'camera-zoom'; panel.hidden = true;
  const label = document.createElement('label'); label.textContent = 'Thu phóng';
  const range = document.createElement('input'); range.type = 'range'; range.min = '1'; range.max = '3'; range.step = '.1'; range.value = '1';
  range.setAttribute('aria-label', 'Thu phóng camera');
  const output = document.createElement('output'); output.textContent = '1×';
  const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = '1×'; reset.setAttribute('aria-label', 'Đặt lại thu phóng camera về 1 lần');
  label.append(range); panel.append(label, output, reset); viewfinder.append(panel);
  let track, hardware = false, zoom = 1, nativeZoom = 1, min = 1, max = 3, step = .1, locked = false, recording = false, pending, operation;
  const digitalZoom = () => hardware ? 1 : Math.max(1, zoom / nativeZoom);
  function refresh() {
    panel.hidden = !track || video.hidden || recording;
    range.min = String(min); range.max = String(max); range.step = String(step); range.value = String(zoom);
    reset.textContent = `${Number(min.toFixed(1))}×`; reset.setAttribute('aria-label', `Đặt lại thu phóng camera về ${min} lần`);
    range.disabled = reset.disabled = locked || recording;
    range.setAttribute('aria-valuetext', `${zoom.toFixed(1)} lần`);
    output.textContent = `${Number(zoom.toFixed(1))}×`;
    video.style.transform = `scale(${recording ? 1 : digitalZoom()})`;
    video.style.objectFit = recording ? 'contain' : 'cover';
  }
  function applyPending() {
    if (operation) return operation;
    operation = (async () => {
      while (track && hardware && pending !== undefined) {
        const current = track, value = pending; pending = undefined;
        try {
          await current.applyConstraints({ advanced: [{ zoom: value }] });
          const applied = current.getSettings?.().zoom;
          if (Number.isFinite(applied) && Math.abs(applied - value) > Math.max(.01, step / 2)) throw new Error('ZOOM_NOT_APPLIED');
          if (track === current) nativeZoom = value;
        }
        catch {
          if (track === current) {
            hardware = false; step = .1;
            const applied = current.getSettings?.().zoom;
            nativeZoom = Number.isFinite(applied) && applied > 0 ? applied : nativeZoom;
            min = Math.max(1, nativeZoom); max = Math.max(min, Math.min(4, min * 3));
            zoom = clamp(zoom, min, max); pending = undefined;
          }
        }
        if (track === current) refresh();
      }
    })().finally(() => { operation = undefined; });
    return operation;
  }
  function setZoom(value) {
    if (!track || locked || recording) return;
    zoom = clamp(value, min, max);
    zoom = Number((min + Math.round((zoom - min) / step) * step).toFixed(3));
    zoom = clamp(zoom, min, max); refresh();
    if (hardware) { pending = zoom; return applyPending(); }
  }
  const onInput = () => setZoom(range.value), onReset = () => setZoom(min);
  range.addEventListener('input', onInput); reset.addEventListener('click', onReset);
  return {
    attach(stream) {
      track = stream?.getVideoTracks?.().find(candidate => candidate.readyState !== 'ended');
      let capability;
      try { capability = track?.getCapabilities?.().zoom; } catch { /* Digital zoom remains available. */ }
      hardware = !!(track?.applyConstraints && capability?.min <= 1 && capability?.max > 1);
      min = 1; max = hardware ? Math.min(4, capability.max) : 3;
      step = hardware && capability.step > 0 ? capability.step : .1;
      zoom = nativeZoom = 1; pending = undefined; recording = false; refresh();
      if (hardware) { pending = 1; return applyPending(); }
    },
    detach() { track = undefined; pending = undefined; zoom = nativeZoom = 1; hardware = false; refresh(); },
    refresh,
    cropZoom: digitalZoom,
    ready: () => operation || Promise.resolve(),
    setLocked(value) { locked = !!value; refresh(); },
    setRecording(value) { recording = !!value; refresh(); },
    dispose() { track = undefined; pending = undefined; range.removeEventListener('input', onInput); reset.removeEventListener('click', onReset); panel.remove(); },
  };
}
