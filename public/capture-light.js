const FLASH_MS = 150;

/** Presentation only: this never changes camera tracks or the exported pixels. */
export function mountCaptureLight({ viewfinder, video, countdownNode, toggleButton } = {}) {
  const value = countdownNode.querySelector('.capture-countdown-value');
  const progress = countdownNode.querySelector('.capture-countdown-progress');
  const shotLabel = viewfinder.querySelector('.capture-shot-label');
  let enabled = false, locked = false, disposed = false, flashTimer, finishFlash;
  const setFilter = filter => {
    if (filter && filter !== 'none') video.style.setProperty('--capture-preview-filter', filter);
    else video.style.removeProperty('--capture-preview-filter');
  };
  setFilter(video.style.filter);

  function clearFlash() {
    clearTimeout(flashTimer); flashTimer = undefined;
    viewfinder.dataset.captureFlash = 'false';
    const finish = finishFlash; finishFlash = undefined; finish?.();
  }
  function setEnabled(next) {
    if (disposed) return;
    enabled = next === true;
    viewfinder.dataset.captureLight = String(enabled);
    toggleButton.setAttribute('aria-pressed', String(enabled));
    const label = enabled ? 'Tắt đèn màn hình' : 'Bật đèn màn hình';
    toggleButton.setAttribute('aria-label', label); toggleButton.title = label;
    if (!enabled) clearFlash();
  }
  const toggle = () => { if (!locked) setEnabled(!enabled); };
  toggleButton.addEventListener('click', toggle);
  setEnabled(false);

  function setCountdown(remainingSeconds, { duration = remainingSeconds, shot, total } = {}) {
    if (disposed || !Number.isFinite(remainingSeconds) || remainingSeconds <= 0) return clearCountdown();
    const remaining = Math.max(0, remainingSeconds);
    const ratio = duration > 0 ? Math.min(1, remaining / duration) : 0;
    countdownNode.hidden = false;
    value.textContent = String(Math.ceil(remaining));
    progress.style.strokeDashoffset = String(100 * (1 - ratio));
    countdownNode.setAttribute('aria-label', `Chụp sau ${Math.ceil(remaining)} giây`);
    const hasShot = Number.isInteger(shot) && Number.isInteger(total) && shot > 0 && shot <= total;
    shotLabel.hidden = !hasShot;
    shotLabel.textContent = hasShot ? `Tấm ${shot}/${total}` : '';
    viewfinder.dataset.captureCounting = 'true';
  }
  function clearCountdown() {
    countdownNode.hidden = true; shotLabel.hidden = true;
    viewfinder.dataset.captureCounting = 'false';
  }
  function flash() {
    clearFlash();
    if (!enabled || disposed) return Promise.resolve();
    viewfinder.dataset.captureFlash = 'true';
    return new Promise(resolve => {
      finishFlash = resolve;
      flashTimer = setTimeout(clearFlash, FLASH_MS);
    });
  }
  function setLocked(next) {
    locked = next === true; toggleButton.disabled = locked;
  }
  function dispose() {
    disposed = true; clearCountdown(); clearFlash();
    viewfinder.dataset.captureLight = 'false';
    toggleButton.removeEventListener('click', toggle);
    video.style.removeProperty('--capture-preview-filter');
  }
  clearCountdown();
  return { setCountdown, clearCountdown, flash, setFilter, setEnabled, setLocked, dispose };
}
