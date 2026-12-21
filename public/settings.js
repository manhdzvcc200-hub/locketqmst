const STORAGE_KEY = 'luma.preferences.v1';
const FRIEND_SYNC_KEY = 'luma.friend-sync.v1';

function readSyncFriends() {
  try { return localStorage.getItem(FRIEND_SYNC_KEY) !== 'off'; }
  catch { return true; }
}

function settingsIcon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'use');
  path.setAttribute('href', '#i-' + name); svg.append(path);
  return svg;
}
// Locket's capture experience is dark-first. Keep the first visit and a
// settings reset consistent with the immersive camera surface.
const DEFAULTS = Object.freeze({ version: 1, theme: 'dark', accent: 'gold', motion: 'system' });
const THEMES = ['system', 'light', 'dark'];
const ACCENTS = ['gold', 'diamond'];
const LEGACY_ACCENTS = ['sage', 'rose'];
const MOTIONS = ['system', 'reduce'];

export function normalizePreferences(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1
    || !THEMES.includes(value.theme) || ![...ACCENTS, ...LEGACY_ACCENTS].includes(value.accent)
    || !MOTIONS.includes(value.motion ?? 'system')) {
    throw new Error('Tệp cài đặt chưa đúng định dạng LocketQMST.');
  }
  return { version: 1, theme: value.theme, accent: LEGACY_ACCENTS.includes(value.accent) ? 'gold' : value.accent, motion: value.motion ?? 'system' };
}

function readPreferences() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return { ...DEFAULTS };
    const parsed = JSON.parse(saved), preferences = normalizePreferences(parsed);
    if (parsed.accent !== preferences.accent) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences)); } catch { /* Migration still applies to this visit. */ }
    }
    return preferences;
  } catch { return { ...DEFAULTS }; }
}

function node(tag, className = '', text) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}

function button(text, className = 'button secondary') {
  const result = node('button', className, text);
  result.type = 'button';
  return result;
}

function listenMedia(media, callback) {
  if (media.addEventListener) {
    media.addEventListener('change', callback);
    return () => media.removeEventListener('change', callback);
  }
  media.addListener(callback);
  return () => media.removeListener(callback);
}

export function createServiceWorkerUpdateCoordinator({
  canReload = () => true, reload = () => {}, schedule = setTimeout, cancel = clearTimeout, retryMs = 1000,
} = {}) {
  let requested = false;
  let timer = null;
  function tryReload() {
    if (!requested || timer !== null) return;
    timer = schedule(() => {
      timer = null;
      if (!requested) return;
      if (canReload()) { requested = false; reload(); return; }
      tryReload();
    }, retryMs);
  }
  return {
    activate(worker) {
      if (!worker || requested) return false;
      requested = true;
      try { worker.postMessage({ type: 'SKIP_WAITING' }); }
      catch (error) { requested = false; throw error; }
      return true;
    },
    controllerChanged: tryReload,
    destroy() {
      requested = false;
      if (timer !== null) cancel(timer);
      timer = null;
    },
  };
}

/** Membership is supplied by the account's verified badge state, without extra requests. */
export function mountSettings({ container, notify = () => {}, getMembershipTier = () => 'free', getSession = () => null, getCapabilities = () => null, onLogout, openLogin, canApplyUpdate = () => true } = {}) {
  if (!(container instanceof HTMLElement)) throw new TypeError('Cần vùng hiển thị cài đặt.');
  let preferences = readPreferences(), syncFriends = readSyncFriends();
  let deferredInstall;
  let installationCompleted = false;
  let registration;
  let destroyed = false;
  const cleanup = [];
  const updateCoordinator = createServiceWorkerUpdateCoordinator({
    canReload: () => !destroyed && canApplyUpdate(),
    reload: () => location.reload(),
  });
  const themeMedia = matchMedia('(prefers-color-scheme: dark)');
  const motionMedia = matchMedia('(prefers-reduced-motion: reduce)');
  const standaloneMedia = matchMedia('(display-mode: standalone)');
  const panel = node('div', 'settings-panel');
  const status = node('p', 'settings-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  function resolvedTheme() {
    return preferences.theme === 'system' ? (themeMedia.matches ? 'dark' : 'light') : preferences.theme;
  }

  function hasVipAccent() { return getMembershipTier() === 'diamond'; }

  function apply() {
    const theme = resolvedTheme();
    renderSecurity();
    const membership = document.getElementById('membership-root');
    if (membership && membership.parentElement !== panel) appearance.after(membership);
    document.documentElement.dataset.lumaTheme = theme;
    const accent = preferences.accent === 'diamond' && !hasVipAccent() ? 'gold' : preferences.accent;
    document.documentElement.dataset.lumaAccent = accent;
    document.documentElement.dataset.lumaMotion = preferences.motion === 'reduce' || motionMedia.matches ? 'reduce' : 'normal';
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.content = theme === 'dark' ? '#0D0A07' : '#FAF7F2';
    document.querySelectorAll('[data-theme-toggle]').forEach(themeToggle => {
      const nextTheme = theme === 'dark' ? 'light' : 'dark';
      const label = `Chuyển sang giao diện ${nextTheme === 'dark' ? 'tối' : 'sáng'}`;
      themeToggle.setAttribute('aria-label', label);
      themeToggle.title = label;
      const currentLabel = themeToggle.querySelector('.theme-current');
      if (currentLabel) currentLabel.textContent = theme === 'dark' ? 'Chế độ · Tối Gold' : 'Chế độ · Sáng Kem';
      themeToggle.querySelector('use')?.setAttribute('href', nextTheme === 'dark' ? '#i-moon' : '#i-sun');
    });
    panel.querySelectorAll('input[type="radio"]').forEach(input => {
      input.checked = input.value === (input.dataset.preference === 'accent' ? accent : preferences[input.dataset.preference]);
      if (input.dataset.preference === 'accent' && input.value === 'diamond') input.disabled = !hasVipAccent();
    });
    window.dispatchEvent(new CustomEvent('luma:preferences', { detail: { ...preferences, resolvedAccent: accent, resolvedTheme: theme } }));
  }

  function report(text, error = false) {
    if (destroyed) return;
    status.textContent = text;
    status.classList.toggle('error', error);
    notify(text, error);
  }

  function save(next) {
    preferences = normalizePreferences(next);
    apply();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences)); }
    catch { report('Đã đổi giao diện cho lần mở này; trình duyệt chưa cho lưu cài đặt.', true); }
  }

  function card(title, description) {
    const section = node('section', 'settings-card');
    section.append(node('h2', '', title), node('p', 'settings-description', description));
    panel.append(section);
    return section;
  }

  function choiceGroup(section, { name, legend, options }) {
    const field = node('fieldset', 'settings-choices');
    field.append(node('legend', '', legend));
    for (const [value, label, description] of options) {
      const item = node('label', `settings-choice${name === 'accent' ? ' settings-accent' : ''}${name === 'theme' ? ' settings-theme-choice' : ''}`);
      const input = node('input');
      input.type = 'radio'; input.name = `luma-${name}`; input.value = value; input.id = `luma-${name}-${value}`; item.htmlFor = input.id;
      input.dataset.preference = name;
      input.addEventListener('change', () => {
        if (!input.checked) return;
        if (name === 'accent' && value === 'diamond' && !hasVipAccent()) { apply(); return; }
        save({ ...preferences, [name]: value });
      });
      const content = node('span', 'settings-choice-content');
      if (name === 'theme') {
        const preview = node('span', `settings-theme-preview ${value}`); preview.setAttribute('aria-hidden', 'true');
        content.append(preview);
      }
      if (name === 'accent') {
        const swatch = node('span', `settings-accent-swatch ${value}`);
        swatch.setAttribute('aria-hidden', 'true'); content.append(swatch);
      }
      content.append(node('strong', '', label));
      if (description) content.append(node('small', '', description));
      item.append(input, content); field.append(item);
    }
    section.append(field);
  }

  const appearance = card('Giao diện của bạn', 'Chọn giao diện và điểm nhấn phù hợp với bạn.');
  choiceGroup(appearance, { name: 'theme', legend: 'Chế độ hiển thị', options: [
    ['light', 'Sáng Kem', 'Nhẹ nhàng, rõ nét'], ['dark', 'Tối Gold', 'Ấm áp và tinh tế'], ['system', 'Tự động', 'Theo giao diện thiết bị'],
  ] });
  choiceGroup(appearance, { name: 'accent', legend: 'Tông viền & điểm nhấn đặc quyền', options: [
    ['gold', 'Vàng Gold (Mặc định)'], ['diamond', 'Xanh Diamond', 'Dành cho Diamond'],
  ] });
  const security = card('Tài khoản & Bảo mật Locket', '');
  const connected = node('span', 'settings-security-value');
  const sync = node('input', 'settings-sync');
  sync.type = 'checkbox'; sync.setAttribute('role', 'switch');
  sync.addEventListener('change', () => {
    syncFriends = sync.checked;
    try { localStorage.setItem(FRIEND_SYNC_KEY, syncFriends ? 'on' : 'off'); }
    catch { report('Lựa chọn đồng bộ chỉ có hiệu lực trong lần mở này.', true); }
    window.dispatchEvent(new CustomEvent('luma:friend-sync', { detail: { enabled: syncFriends } }));
  });
  const encryption = node('span', 'settings-security-value');
  const sign = button('', 'button secondary settings-sign');
  sign.addEventListener('click', () => getSession()?.authenticated ? onLogout?.() : openLogin?.());
  for (const [glyph, label, value] of [
    ['person', 'Tài khoản Locket', connected],
    ['users', 'Tự động đồng bộ bạn bè', sync],
    ['lock', 'Mã hóa liên kết ảnh bí mật (AES-256)', encryption],
    ['logout', 'Phiên đăng nhập', sign],
  ]) {
    const row = node(value === sync ? 'label' : 'div', 'settings-security-row');
    row.append(settingsIcon(glyph), node('span', '', label), value); security.append(row);
  }
  function renderSecurity() {
    const session = getSession(), user = session?.user || {}, signedIn = !!session?.authenticated;
    connected.textContent = signedIn ? (user.email || (user.username ? '@' + user.username : user.name) || 'Tài khoản của bạn') : 'Chưa kết nối';
    if (signedIn) connected.append(node('span', 'settings-signed-in', 'Đã kết nối'));
    const configured = getCapabilities()?.mediaEncryption;
    encryption.textContent = configured === true ? 'Đang bảo vệ' : configured === false ? 'Chưa cấu hình' : 'Chưa có thông tin';
    encryption.classList.toggle('is-active', configured === true);
    sync.checked = syncFriends; sync.disabled = !signedIn;
    sign.textContent = signedIn ? 'Đăng xuất' : 'Kết nối Locket';
  }
  const motion = card('Hiệu ứng giao diện', '');
  choiceGroup(motion, { name: 'motion', legend: 'Chuyển động', options: [
    ['system', 'Theo thiết bị', 'Tôn trọng cài đặt trợ năng'], ['reduce', 'Giảm chuyển động', 'Giảm hiệu ứng và chuyển cảnh'],
  ] });

  const installation = card('LocketQMST trên thiết bị', 'Thêm vào màn hình chính để mở nhanh như một ứng dụng.');
  const installText = node('p', 'settings-description');
  const installButton = button('Cài LocketQMST', 'button primary');
  const installActions = node('div', 'settings-actions');
  installActions.append(installButton); installation.append(installText, installActions);
  function refreshInstall() {
    const installed = installationCompleted || standaloneMedia.matches || navigator.standalone === true;
    installButton.hidden = installed;
    installButton.disabled = !deferredInstall;
    installText.textContent = installed
      ? 'Bạn đang dùng LocketQMST ở chế độ ứng dụng.'
      : deferredInstall
        ? 'Trình duyệt đã sẵn sàng cài LocketQMST.'
        : 'Nếu nút cài chưa bật, dùng menu trình duyệt → Cài ứng dụng hoặc Thêm vào màn hình chính khi tùy chọn này xuất hiện.';
  }
  const onInstallPrompt = event => { event.preventDefault(); deferredInstall = event; refreshInstall(); };
  const onInstalled = () => { installationCompleted = true; deferredInstall = undefined; refreshInstall(); report('LocketQMST đã được cài trên thiết bị.'); };
  window.addEventListener('beforeinstallprompt', onInstallPrompt);
  window.addEventListener('appinstalled', onInstalled);
  cleanup.push(() => window.removeEventListener('beforeinstallprompt', onInstallPrompt));
  cleanup.push(() => window.removeEventListener('appinstalled', onInstalled));
  installButton.addEventListener('click', async () => {
    if (!deferredInstall) return;
    const prompt = deferredInstall; deferredInstall = undefined; refreshInstall();
    try {
      await prompt.prompt();
      const result = await prompt.userChoice;
      if (result.outcome !== 'accepted') report('Bạn có thể cài LocketQMST vào lúc khác.');
    } catch { report('Trình duyệt chưa hoàn tất yêu cầu cài LocketQMST.', true); }
  });

  const offline = card('Kết nối và bộ nhớ giao diện', 'Khi đã tải giao diện, bạn có thể mở lại một số công cụ ảnh lúc mất mạng. Bạn bè, khoảnh khắc và tin nhắn cần kết nối máy chủ.');
  const connection = node('p', 'settings-connection');
  const workerStatus = node('p', 'settings-description', 'Đang kiểm tra hỗ trợ bộ nhớ giao diện…');
  workerStatus.setAttribute('role', 'status');
  const updateButton = button('Kiểm tra bản cập nhật');
  const cacheButton = button('Xóa cache giao diện');
  const offlineActions = node('div', 'settings-actions');
  offlineActions.append(updateButton, cacheButton); offline.append(connection, workerStatus, offlineActions);
  const setNetwork = () => {
    connection.textContent = navigator.onLine ? 'Thiết bị đang có kết nối mạng.' : 'Thiết bị đang ngoại tuyến.';
    connection.classList.toggle('offline', !navigator.onLine);
  };
  window.addEventListener('online', setNetwork); window.addEventListener('offline', setNetwork);
  cleanup.push(() => window.removeEventListener('online', setNetwork));
  cleanup.push(() => window.removeEventListener('offline', setNetwork));

  function showWorkerState() {
    if (destroyed || !registration) return;
    if (registration.waiting) {
      workerStatus.textContent = 'Có giao diện mới. Ứng dụng sẽ tự áp dụng khi nội dung đang chỉnh đã an toàn.';
      updateButton.textContent = 'Đang áp dụng bản mới';
      updateButton.disabled = true;
    } else {
      workerStatus.textContent = registration.active ? 'Bộ nhớ giao diện đã sẵn sàng trên trình duyệt này.' : 'Đang chuẩn bị bộ nhớ giao diện cho lần mở sau.';
      updateButton.textContent = 'Kiểm tra bản cập nhật';
      updateButton.disabled = false;
    }
  }
  async function checkForUpdates() {
    if (!registration) { report('Bộ nhớ giao diện chưa sẵn sàng trên trình duyệt này.', true); return; }
    if (registration.waiting) {
      updateCoordinator.activate(registration.waiting);
      return;
    }
    updateButton.disabled = true;
    try {
      await registration.update(); showWorkerState();
      if (!registration.waiting && !registration.installing) report('Chưa có bản cập nhật mới.');
    } catch { report('Chưa kiểm tra được bản cập nhật. Hãy kiểm tra máy chủ LocketQMST.', true); }
    finally { if (!destroyed) updateButton.disabled = false; }
  }
  updateButton.addEventListener('click', checkForUpdates);
  cacheButton.addEventListener('click', async () => {
    if (!('caches' in window)) { report('Trình duyệt này chưa hỗ trợ bộ nhớ giao diện.', true); return; }
    cacheButton.disabled = true;
    try {
      const names = await caches.keys();
      await Promise.all(names.filter(name => name.startsWith('luma-static-')).map(name => caches.delete(name)));
      report('Đã xóa cache giao diện. Giao diện sẽ được tải lại từ máy chủ khi bạn mở trang.');
    } catch { report('Chưa xóa được cache giao diện.', true); }
    finally { if (!destroyed) cacheButton.disabled = false; }
  });

  async function initializeWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) {
      workerStatus.textContent = 'Trình duyệt này chưa hỗ trợ bộ nhớ giao diện ở địa chỉ hiện tại.';
      updateButton.disabled = true; cacheButton.disabled = !('caches' in window); return;
    }
    const onControllerChange = () => updateCoordinator.controllerChanged();
    const automaticUpdateCheckInterval = 60 * 60 * 1000;
    let lastAutomaticUpdateCheck = 0;
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    cleanup.push(() => navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange));
    const checkRegistration = () => {
      if (document.visibilityState !== 'visible' || !registration) return;
      const now = Date.now();
      if (now - lastAutomaticUpdateCheck < automaticUpdateCheckInterval) return;
      lastAutomaticUpdateCheck = now;
      registration.update().catch(() => {});
    };
    window.addEventListener('focus', checkRegistration);
    document.addEventListener('visibilitychange', checkRegistration);
    cleanup.push(() => window.removeEventListener('focus', checkRegistration));
    cleanup.push(() => document.removeEventListener('visibilitychange', checkRegistration));
    try {
      registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
      lastAutomaticUpdateCheck = Date.now();
      if (destroyed) return;
      const onUpdateFound = () => {
        const installing = registration.installing;
        if (!installing) return;
        const onStateChange = () => {
          showWorkerState();
          if (installing.state === 'installed' && registration.waiting) updateCoordinator.activate(registration.waiting);
        };
        installing.addEventListener('statechange', onStateChange);
        cleanup.push(() => installing.removeEventListener('statechange', onStateChange));
      };
      registration.addEventListener('updatefound', onUpdateFound);
      cleanup.push(() => registration.removeEventListener('updatefound', onUpdateFound));
      onUpdateFound(); showWorkerState();
      if (registration.waiting) updateCoordinator.activate(registration.waiting);
    } catch {
      workerStatus.textContent = 'Chưa chuẩn bị được bộ nhớ giao diện. Các chức năng trực tuyến vẫn dùng bình thường khi máy chủ đang chạy.';
      updateButton.disabled = true;
    }
  }

  const transfer = card('Mang theo cài đặt', 'Xuất hoặc nhập màu sắc và giao diện bằng tệp JSON. Tệp này chỉ chứa lựa chọn giao diện của bạn.');
  const exportButton = button('Xuất cài đặt');
  const importButton = button('Nhập cài đặt');
  const importInput = node('input'); importInput.type = 'file'; importInput.accept = '.json,application/json'; importInput.hidden = true;
  const transferActions = node('div', 'settings-actions');
  transferActions.append(exportButton, importButton, importInput); transfer.append(transferActions);
  exportButton.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(preferences, null, 2)], { type: 'application/json' }));
    const link = node('a'); link.href = url; link.download = 'luma-cai-dat.json';
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
  importButton.addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0]; importInput.value = '';
    if (!file) return;
    if (file.size > 16_384) { report('Tệp cài đặt cần nhỏ hơn 16 KB.', true); return; }
    try { save(normalizePreferences(JSON.parse(await file.text()))); report('Đã áp dụng cài đặt từ tệp.'); }
    catch (error) { report(error instanceof SyntaxError ? 'Tệp chưa phải JSON hợp lệ.' : error.message, true); }
  });

  const reset = card('Bắt đầu lại với giao diện mặc định', 'Đặt chế độ Tối Gold và điểm nhấn Vàng Gold.');
  const resetButton = button('Đặt lại cài đặt giao diện');
  const resetConfirmation = node('div', 'settings-reset-confirmation'); resetConfirmation.hidden = true;
  resetConfirmation.setAttribute('role', 'group'); resetConfirmation.setAttribute('aria-label', 'Xác nhận đặt lại giao diện');
  const cancelReset = button('Giữ cài đặt'); const confirmReset = button('Đặt lại', 'button primary');
  const resetActions = node('div', 'settings-actions'); resetActions.append(cancelReset, confirmReset);
  resetConfirmation.append(node('p', '', 'Đặt lại các lựa chọn giao diện trên trình duyệt này?'), resetActions);
  reset.append(resetButton, resetConfirmation);
  resetButton.addEventListener('click', () => { resetConfirmation.hidden = false; confirmReset.focus(); });
  cancelReset.addEventListener('click', () => { resetConfirmation.hidden = true; resetButton.focus(); });
  confirmReset.addEventListener('click', () => {
    preferences = { ...DEFAULTS }; apply();
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* Applied for this page. */ }
    resetConfirmation.hidden = true; resetButton.focus(); report('Đã đặt lại giao diện mặc định.');
  });

  const utilities = node('details', 'settings-utilities'); utilities.append(node('summary', '', 'Tiện ích & bộ nhớ'));
  const profile = document.getElementById('profile-settings');
  if (profile) utilities.append(profile);
  for (const section of [motion, installation, offline, transfer, reset]) utilities.append(section);
  panel.append(utilities, status); container.replaceChildren(panel);
  cleanup.push(listenMedia(themeMedia, apply), listenMedia(motionMedia, apply), listenMedia(standaloneMedia, refreshInstall));
  apply(); refreshInstall(); setNetwork(); initializeWorker();
  return {
    getPreferences: () => ({ ...preferences }),
    syncFriendsEnabled: () => syncFriends,
    refreshMembership: apply,
    toggleTheme() { save({ ...preferences, theme: resolvedTheme() === 'dark' ? 'light' : 'dark' }); },
    checkForUpdates,
    destroy() { destroyed = true; updateCoordinator.destroy(); cleanup.forEach(dispose => dispose()); panel.remove(); },
  };
}
