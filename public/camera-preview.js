const clampZoom = value => Math.min(4, Math.max(1, Number(value) || 1));

export function cameraPreviewCrop(sourceWidth, sourceHeight, targetWidth, targetHeight, zoom = 1) {
  if (!(sourceWidth > 0 && sourceHeight > 0 && targetWidth > 0 && targetHeight > 0)) return null;
  const targetAspect = targetWidth / targetHeight;
  let width = sourceWidth, height = sourceHeight;
  if (sourceWidth / sourceHeight > targetAspect) width = sourceHeight * targetAspect;
  else height = sourceWidth / targetAspect;
  width /= clampZoom(zoom); height /= clampZoom(zoom);
  return { x: (sourceWidth - width) / 2, y: (sourceHeight - height) / 2, width, height };
}

/** Render the stream into a canvas with the same left/right orientation used by photo capture. */
export function mountCameraPixelPreview({ video, canvas, viewfinder, getZoom = () => 1,
  getFacing = () => 'environment',
  requestFrame = callback => requestAnimationFrame(callback), cancelFrame = handle => cancelAnimationFrame(handle),
  getPixelRatio = () => Math.min(2, window.devicePixelRatio || 1) } = {}) {
  const context = canvas.getContext('2d');
  const interval = 1000 / 30;
  let active = false, frame, nextDraw = 0;
  function draw(timestamp = 0) {
    if (!active) return;
    frame = requestFrame(draw);
    // Allow for rounded animation timestamps before reading layout.
    if (timestamp + 0.5 < nextDraw || video.hidden || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    const width = viewfinder.clientWidth, height = viewfinder.clientHeight;
    if (width && height) {
      // Keep the 30 fps cadence across small delays and start fresh after a missed interval.
      if (!nextDraw || timestamp - nextDraw >= interval) nextDraw = timestamp;
      nextDraw += interval;
      const ratio = getPixelRatio();
      const pixelWidth = Math.max(1, Math.round(width * ratio)), pixelHeight = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth; canvas.height = pixelHeight;
      }
      const crop = cameraPreviewCrop(video.videoWidth, video.videoHeight, width, height, getZoom());
      if (getFacing() === 'user') {
        context.save();
        context.translate(pixelWidth, 0);
        context.scale(-1, 1);
        context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, pixelWidth, pixelHeight);
        context.restore();
      } else context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, pixelWidth, pixelHeight);
    }
  }
  return {
    start() {
      if (active) return;
      active = true; nextDraw = 0; canvas.hidden = false; video.style.visibility = 'hidden';
      frame = requestFrame(draw);
    },
    stop() {
      active = false;
      if (frame !== undefined) cancelFrame(frame);
      frame = undefined; canvas.hidden = true; video.style.visibility = '';
    },
  };
}
