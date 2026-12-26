import { encodeClip } from './clip-encoder.js';
import { loadRecapPhotos } from './recap-photos.js';
import { buildFilter, applyPhotoColorFilter, drawBoothEffects, drawPhotoEffect } from './studio.js';

const FPS = 30, SIDE = 720;
const vietnamDate = time => new Date(time + 7 * 3600000).toISOString().slice(0, 10);
const pad = value => String(value).padStart(2, '0');
const periodLabel = (year, month) => month ? 'Tháng ' + month + '/' + year : 'Năm ' + year;

// End just before the first frame so neither endpoint gets a double hold.
export function livePlan(count, hold = 8) {
  if (!Number.isInteger(count) || count < 2 || count > 12 || ![5, 8, 12].includes(hold)) {
    throw new Error('Hãy chọn đủ các ảnh trong dải Photobooth.');
  }
  const cycle = (count - 1) * 2;
  const repeats = Math.max(2, Math.round(4.8 * FPS / (cycle * hold)));
  return {
    duration: repeats * cycle * hold / FPS,
    at(time) {
      const i = Math.floor((time * FPS + 1e-6) / hold) % cycle;
      return Math.min(i, cycle - i);
    },
  };
}

// The strip layout belongs to the still. Process each separate shot once,
// preserving the selected color and effects without changing the original.
function liveImage(source, settings, size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Không đủ bộ nhớ để xử lý dải ảnh.');
  const native = 'filter' in ctx;
  ctx.save();
  if (native) ctx.filter = buildFilter(settings);
  ctx.drawImage(source, 0, 0, size, size);
  ctx.restore();
  if (!native && buildFilter(settings) !== buildFilter()) {
    ctx.putImageData(applyPhotoColorFilter(ctx.getImageData(0, 0, size, size), settings), 0, 0);
  }
  drawPhotoEffect(ctx, settings.effect, size);
  drawBoothEffects(ctx, settings, size);
  return canvas;
}

function cover(ctx, image, size, zoom) {
  const side = Math.min(image.width, image.height) / zoom;
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
}

export function recapPlan(photos, year, month) {
  if (!photos.length || photos.length > 18) throw new Error('Cần từ 1 đến 18 ảnh để tạo video.');
  const intro = 45, hold = photos.length === 1 ? 90 : photos.length <= 6 ? 60 : photos.length <= 12 ? 48 : 42;
  const title = periodLabel(year, month);
  const dates = photos.map(photo => vietnamDate(photo.createdAt).split('-').reverse().join(' / '));
  const duration = (intro + hold * photos.length) / FPS;
  function draw(ctx, time, size) {
    const frame = Math.min(Math.round(time * FPS), intro + hold * photos.length - 1);
    const index = Math.max(0, Math.floor((frame - intro) / hold));
    const position = (frame - intro - index * hold) / hold;
    const scale = 1 + .045 * (index % 2 ? 1 - position : Math.max(0, position));
    cover(ctx, photos[index].image, size, scale);
    const fade = Math.max(0, (frame - intro) % hold);
    if (index && fade < 9) {
      ctx.globalAlpha = 1 - fade / 9;
      cover(ctx, photos[index - 1].image, size, index % 2 ? 1.045 : 1);
      ctx.globalAlpha = 1;
    }
    ctx.scale(size / SIDE, size / SIDE);
    const opacity = Math.min(1, Math.max(0, (intro - frame) / 12));
    if (opacity > 0) {
      ctx.fillStyle = 'rgba(12,10,18,' + (.48 * opacity) + ')';
      ctx.fillRect(0, 0, SIDE, SIDE);
      ctx.globalAlpha = opacity;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffde87';
      ctx.font = '600 22px system-ui,sans-serif';
      ctx.fillText('Q M S T    /    R E C A P', 360, 291);
      ctx.fillStyle = '#fffaf2';
      ctx.font = 'italic 76px Georgia,serif';
      ctx.fillText(title, 360, 396, 628);
      ctx.fillStyle = '#ffde87';
      ctx.fillRect(324, 442, 72, 3);
    }
    if (opacity >= 1) return;
    ctx.globalAlpha = 1 - opacity;
    const gradient = ctx.createLinearGradient(0, 536, 0, 720);
    gradient.addColorStop(0, 'rgba(8,8,11,0)');
    gradient.addColorStop(1, 'rgba(8,8,11,.74)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 536, SIDE, 184);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = '600 26px system-ui,sans-serif';
    ctx.fillText(dates[index], 42, 646);
    ctx.textAlign = 'right';
    ctx.font = '500 22px system-ui,sans-serif';
    ctx.fillText(pad(index + 1) + '  /  ' + pad(photos.length), 678, 646);
    ctx.fillStyle = 'rgba(255,255,255,.32)';
    ctx.fillRect(42, 670, 636, 3);
    ctx.fillStyle = '#ffda7a';
    ctx.fillRect(42, 670, 636 * Math.max(0, (frame - intro + 1) / (photos.length * hold)), 3);
  }
  return { draw, duration };
}

function releaseCanvases(images) {
  for (const image of images) image.width = image.height = 0;
}

export function mountClipStudio({ api, getSession, getTier, canReview, onReview, notify }) {
  const dialog = document.getElementById('clip-dialog');
  const part = name => dialog.querySelector('#clip-' + name);
  const year = part('year'), month = part('month'), strip = part('strip');
  const preview = part('preview'), progress = part('progress'), status = part('status');
  const create = part('create'), cancel = part('cancel'), review = part('review');
  const download = part('download'), again = part('again');
  let draft, controller, output, url;
  const owner = () => {
    const session = getSession();
    return session.authenticated && (session.user?.id || session.user?.uid);
  };
  function clearVideo() {
    if (!url) return;
    preview.pause();
    preview.removeAttribute('src');
    preview.load();
    download.removeAttribute('href');
    URL.revokeObjectURL(url);
    output = url = undefined;
  }
  function reset() {
    if (!draft) return;
    controller?.abort();
    controller = draft = undefined;
    clearVideo();
    releaseCanvases(strip.children);
    strip.replaceChildren();
    status.textContent = '';
    if (dialog.open) dialog.close();
  }
  const allowed = () => draft && draft.owner === owner() && (draft.live || getTier() === 'gold');
  function syncAccess() {
    if (!draft) return;
    if (!allowed()) reset();
    else if (output) review.hidden = !canReview() || output.type !== 'video/mp4';
  }
  function setView(view, text, error = false) {
    const ready = view === 'ready', busy = view === 'busy';
    part('period').hidden = draft.live || busy || ready;
    part('speed').hidden = !draft.live || busy || ready;
    preview.hidden = again.hidden = download.hidden = !ready;
    progress.hidden = cancel.hidden = !busy;
    create.hidden = ready || busy;
    create.disabled = !allowed();
    review.hidden = !ready || !canReview() || output.type !== 'video/mp4';
    status.classList.toggle('clip-error', error);
    status.textContent = text;
    dialog.scrollTop = 0;
  }
  function updatePeriod() {
    const current = vietnamDate(Date.now());
    const limit = year.value === current.slice(0, 4) ? Number(current.slice(5, 7)) : 12;
    for (const option of month.options) option.disabled = Number(option.value) > limit;
    if (Number(month.value) > limit) month.value = '';
    part('cover-name').textContent = periodLabel(year.value, month.value);
  }
  function setup() {
    clearVideo();
    setView('edit', !allowed() ? 'QMST Recap sử dụng kho ảnh cá nhân dành cho thành viên Gold.'
      : 'Video không âm thanh. Chỉ bạn xem được cho đến khi bạn chọn đăng.');
  }
  function open(live, values) {
    reset();
    if (!owner()) return;
    draft = { live, owner: owner(), ...values };
    part('heading').textContent = live ? 'Photobooth Live' : 'QMST Recap';
    part('kicker').textContent = live ? 'DẢI ẢNH ĐỘNG' : 'VIDEO KỶ NIỆM';
    part('description').textContent = live
      ? 'Phát lần lượt ' + draft.frames.length + ' ảnh rồi đảo ngược. Video giữ màu và hiệu ứng của từng ảnh, bỏ khung ghép.'
      : 'Tự chọn tối đa 18 ảnh bạn đã đăng, xếp theo thời gian và ghép thành video trên thiết bị này.';
    create.textContent = live ? 'Tạo video lặp' : 'Tạo Recap';
    again.textContent = live ? 'Đổi tốc độ' : 'Chọn thời gian khác';
    if (live) {
      part('speed').querySelector('input[value="8"]').checked = true;
      try {
        for (const frame of draft.frames) strip.append(liveImage(frame, draft.settings, 144));
      } catch {
        reset();
        notify('Chưa mở được dải ảnh. Hãy đóng bớt ứng dụng rồi thử lại.', true);
        return;
      }
    } else {
      const current = vietnamDate(Date.now()).slice(0, 7);
      const value = /^20\d\d-(0[1-9]|1[0-2])$/.test(draft.month) && draft.month <= current ? draft.month : current;
      year.replaceChildren();
      for (let y = Number(current.slice(0, 4)); y >= 2015; y--) year.add(new Option(String(y), String(y)));
      month.replaceChildren(new Option('Cả năm', ''));
      for (let m = 1; m <= 12; m++) month.add(new Option('Tháng ' + m, String(m)));
      year.value = value.slice(0, 4);
      month.value = String(Number(value.slice(5)));
      updatePeriod();
    }
    setup();
    dialog.showModal();
    part('heading').focus();
  }
  async function render() {
    if (controller || !dialog.open || !allowed()) return;
    const job = controller = new AbortController(), { signal } = job;
    const current = () => job === controller && dialog.open && allowed();
    const live = draft.live, images = [];
    let album, plan, info, filename;
    const y = Number(year.value), m = Number(month.value) || undefined;
    progress.removeAttribute('value');
    setView('busy', live ? 'Đang chuẩn bị dải ảnh…' : 'Đang tìm ảnh đã đăng…');
    cancel.focus();
    try {
      if (live) {
        const sequence = livePlan(draft.frames.length, Number(dialog.querySelector('input[name="clip-speed"]:checked').value));
        for (const frame of draft.frames) images.push(liveImage(frame, draft.settings, SIDE));
        plan = { duration: sequence.duration, draw: (ctx, t, size) => ctx.drawImage(images[sequence.at(t)], 0, 0, size, size) };
        info = images.length + ' ảnh';
        filename = 'Photobooth-Live';
      } else {
        album = await loadRecapPhotos({ api, ownerId: draft.owner, tier: getTier(), year: y, month: m, signal,
          onProgress: message => { if (current()) status.textContent = message; } });
        if (!current()) return;
        plan = recapPlan(album.photos, y, m);
        info = album.photos.length + '/' + album.total + ' ảnh' + (album.truncated ? ' trong phần lịch sử đã tải' : '')
          + (album.skipped ? ' · Bỏ qua ' + album.skipped + ' ảnh không mở được' : '');
        filename = 'QMST-Recap-' + y + (m ? '-' + pad(m) : '');
      }
      status.textContent = 'Đang tạo video trên máy. Hãy giữ trang này mở.';
      const blob = await encodeClip({ ...plan, size: SIDE, fps: FPS, signal,
        onProgress: fraction => { if (current()) progress.value = Math.round(100 * fraction); } });
      if (!current()) return;
      const mp4 = blob.type === 'video/mp4';
      output = new File([blob], filename + (mp4 ? '.mp4' : '.webm'), { type: blob.type });
      url = URL.createObjectURL(output);
      download.download = output.name;
      download.href = preview.src = url;
      preview.loop = live;
      preview.muted = true;
      const duration = plan.duration.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
      setView('ready', info + ' · ' + duration + ' giây · ' + (mp4 ? 'MP4' : 'WebM · Chỉ tải về trên trình duyệt này'));
      download.focus();
      if (document.documentElement.dataset.lumaMotion !== 'reduce' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        preview.play().catch(() => {});
      }
    } catch (error) {
      if (current()) {
        clearVideo();
        setView('edit', error.message || 'Chưa tạo được video. Hãy thử lại.', true);
        create.focus();
      }
    } finally {
      album?.release();
      releaseCanvases(images);
      if (controller === job) {
        controller = undefined;
        syncAccess();
      }
    }
  }

  dialog.addEventListener('close', () => { if (!dialog.open) reset(); });
  year.addEventListener('change', updatePeriod);
  month.addEventListener('change', updatePeriod);
  create.addEventListener('click', render);
  cancel.addEventListener('click', () => {
    controller?.abort();
    controller = undefined;
    setView('edit', 'Đã hủy tạo video.');
    create.focus();
  });
  review.addEventListener('click', () => {
    if (!allowed() || !canReview() || output?.type !== 'video/mp4') return;
    const file = output, source = draft.live ? 'live' : 'recap';
    reset();
    onReview(file, source);
  });
  again.addEventListener('click', () => { setup(); part('heading').focus(); });
  return {
    openLive: (frames, settings) => open(true, { frames: [...frames], settings }),
    openRecap: month => open(false, { month }),
    syncAccess, reset,
  };
}
