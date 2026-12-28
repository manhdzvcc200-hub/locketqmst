import { filterMoments, mountFeedGallery } from '/feed-gallery.js';
import { mountAccount } from '/account.js';
import { mountMembership, mountSystemBanner, sessionMembershipTier } from '/membership.js';
import { createMembershipAccess } from '/membership-access.js';
import { mountStreakView } from '/components/StreakView.js';
import { buildFilter, createStudio } from '/studio.js';
import { mountSocial, orderFriendsForDay, meaningfulName, resolveSocialIdentity } from '/social.js';
import { mountSettings } from '/settings.js';
import { uploadVideoFiles } from '/direct-video.js';
import { mountVideoStudio } from '/video-studio.js';
import { mountClipStudio } from '/clip-studio.js';
import { mountDuoStreak } from '/duo-streak.js';
import { mountCameraZoom, cameraSquareCrop } from '/camera-zoom.js';
import { mountCameraPixelPreview } from '/camera-preview.js';
import { mountCaptureLight } from '/capture-light.js';
import { mountBoothLibrary } from '/booth-library.js';
import { mountBoothWorkspace } from '/booth-workspace.js';
import { frameFavorites, createFrameFavoriteButton } from '/frame-favorites.js';
import { createGoldBadges } from '/gold-badges.js';
import { mountSharing } from '/sharing.js';
import { mountDailyFeatures } from '/daily-features.js';
import { composePhotobooth, composePhotoboothAsset, analyzePhotoboothWindows, PHOTOBOOTH_THEMES } from '/photobooth.js';

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];
const state = {
  session: { authenticated: false, csrfToken: '' },
  status: { capabilities: {} },
  loginBusy: false, loginBlock: null, loginRetryBusy: false, loginSessionError: '',
  friends: [], friendsLoaded: false, friendsLastLoadedAt: 0, friendsError: '', friendsWarning: '',
  moments: [], publishedMoments: [], feedBuffer: [], feedLoaded: false, feedLastLoadedAt: 0, feedError: '', cursor: null, hasMore: false, feedPhase: 'latest', feedPagingBlocked: false,
  selectedRecipients: new Set(), recipientMode: 'all',
  stream: null, facing: 'environment', cameraOpening: false, mode: 'photo', filter: 'none',
  boothFrames: [], boothLayout: 'grid', boothTheme: 'original', boothLabel: '', boothDelay: 3, boothInterval: 3, captureCancelled: false, boothRetakeIndex: null, selectedBoothCell: 0,
  original: null, processing: false, page: 'camera', friendQuery: '', feedScope: 'latest', feedPerson: '', feedQuery: '',
  feedDays: 0, feedMine: false, feedVideos: false, feedGrid: false,
};
const canvas = $('#photo-canvas');
const video = $('#camera-video');
const cameraPreviewCanvas = $('#camera-preview-canvas');
const cameraZoom = mountCameraZoom({ video, viewfinder: $('#viewfinder') });
const cameraPixelPreview = mountCameraPixelPreview({ video, canvas: cameraPreviewCanvas, viewfinder: $('#viewfinder'),
  getZoom: () => cameraZoom.cropZoom(), getFacing: () => state.facing });
const captureLight = mountCaptureLight({ video, viewfinder: $('#viewfinder'), countdownNode: $('#capture-countdown'), toggleButton: $('#capture-light-toggle') });
let videoStudio, videoUploadController, recordingReviewVersion = 0, videoPublishBusy = false;
let toastTimer, feedController, feedRequestId = 0, friendsRequestId = 0, friendsPromise;
const mobileAuthMedia = window.matchMedia('(max-width:800px)');
let decorationPreviewFrame, selectedBoothAsset = null, selectedBoothImage = null, boothSelectionRevision = 0;
let boothPendingFiles = [];
let boothPicker, boothWorkspace;
let creativeAccessKey = '', creativeAccessRevision = 0;
let mobileAuthGateActive = false;
let currentStreakSnapshot = null;
let dailyFeatures, sharing;
const feedCards = new Map();
const gallery = mountFeedGallery({ state, renderFeed, scheduleFeedScroll });
const deletedMomentIds = new Set();
const loadedFeedPages = new Set();
const badges = createGoldBadges({ api, getSession: () => state.session, notify, onChange: renderMembership });
let lastCreativeFrameId = '';
const studio = createStudio({ canvas, mount: $('#studio-editor'), deferControls: true, onChange: (settings, changes) => {
  // Typing and panning do not change the capture or publishing controls.
  if (changes && Object.keys(changes).every(key => ['text', 'creativeCaptionId', 'panX', 'panY', 'textOffsetX', 'textOffsetY'].includes(key))) {
    if ('text' in changes) syncCaption(settings.text);
    syncDecorationPreview();
    return;
  }
  syncCameraFilter(settings);
  updatePublish();
  if (state.mode === 'booth') updateBoothThemeStatus();
  const selectedFrameId = settings.frame === 'custom' ? settings.customFrame?.id || '' : '';
  const frameChanged = selectedFrameId !== lastCreativeFrameId;
  lastCreativeFrameId = selectedFrameId;
  if (frameChanged && state.boothFrames.length === boothShotCount() && state.original && settings.frame === 'custom'
    && ['grid', 'strip'].includes(settings.customFrame?.layout) && state.boothLayout !== settings.customFrame.layout) {
    state.boothLayout = settings.customFrame.layout;
    updatePhotoboothPreview({ review: true }); renderBoothThemes();
  }
}, onTabChange: presentDecorationTab, onPreview: syncDecorationPreview, notify, getStreak: () => currentStreakSnapshot });
const social = mountSocial({ api, getSession: () => state.session, getFriends: () => state.friends, openLogin, notify, navigate, openProfile: person => account.openProfile(person), onFriendsChanged: () => loadFriends(true), onMomentDeleted: removeOwnMoment, badges });
function currentMembershipTier() {
  return sessionMembershipTier(state.session);
}
const settings = mountSettings({ container: $('#settings-root'), notify,
  getMembershipTier: currentMembershipTier, getSession: () => state.session, getCapabilities: () => state.status?.capabilities, onLogout: logout, openLogin,
  canApplyUpdate: () => {
    const active = document.activeElement;
    const editing = active?.matches?.('input, textarea, select, [contenteditable="true"], [role="textbox"]') || active?.isContentEditable;
    return !state.original && state.boothFrames.length === 0 && !videoPublishBusy
      && !state.processing && !state.loginBusy && !videoStudio?.getPrepared() && !dailyFeatures?.hasWork() && !sharing?.hasWork()
      && !document.querySelector('dialog[open]') && !editing;
  } });
const account = mountAccount({ onRecap: month => clips.openRecap(month), profileMount: $('#account-profile-root'), getShield: () => dailyFeatures?.getShield?.(), friendProfileMount: $('#friend-profile-root'), friendDirectoryMount: $('#friends-directory'), notificationsMount: $('#notifications-root'), api, getSession: () => state.session, getFriends: () => state.friends, openLogin, notify, navigate, badges, onOpenNotification: item => social.openNotification(item), getStreak: () => currentStreakSnapshot, onMomentMenu: (card, moment) => social.enhanceMomentMenu(card, moment) });
const membershipAccess = createMembershipAccess({ api, getSession: () => state.session,
  onChange: () => { renderMembership(); social.refreshMembership(); account.refreshMembership(); } });
const membershipRoot = document.createElement('div'); membershipRoot.id = 'membership-root';
$('#settings-root').before(membershipRoot);
const membership = mountMembership({ container: membershipRoot, api, getSession: () => state.session, badges,
  openLogin, onRedeemed: async () => { await restoreLoginSession(); await membershipAccess.refresh({ force: true }); await badges.load([state.session.user?.id], { force: true }); renderAccount(); account.refresh('profile', { force: true }); }, navigate });

const duoStreak = mountDuoStreak({ container: $('#duo-streak-root'), getSession: () => state.session });
const streak = mountStreakView({
  container: $('#streak-root'), api, getSession: () => state.session,
  getFriends: () => state.friends, getMoments: () => [...state.moments, ...state.feedBuffer, ...state.publishedMoments],
  openLogin, navigate, badges, getShield: () => dailyFeatures?.getShield?.(), restoreShield: () => dailyFeatures?.restoreShield?.(), getProtectedDays: () => dailyFeatures?.getProtectedDays?.() || [],
  onChoosePhoto: () => { navigate('camera'); $('[data-mode="photo"]').click(); openImagePicker(); },
  onChange: snapshot => {
    currentStreakSnapshot = snapshot;
    duoStreak.sync(snapshot);
    const stats = $('#sidebar-stats');
    const remaining = dailyFeatures?.getShield?.()?.remaining ?? snapshot?.shield?.remaining;
    if (stats) stats.textContent = `🔥 ${snapshot?.currentCount || 0} ngày` + (remaining == null ? '' : `  ·  ${remaining} khiên`);
    const memberCount = $('#member-streak-count');
    if (memberCount) memberCount.textContent = `${snapshot?.currentCount || 0} ngày chuỗi`;
    window.dispatchEvent(new CustomEvent('luma:streak', { detail: snapshot }));
    $$('[data-streak-badge]').forEach(badge => {
      const count = snapshot?.currentCount || 0;
      badge.hidden = !count; badge.textContent = String(count);
      badge.setAttribute('aria-label', `${count} ngày chuỗi${snapshot?.isPartial ? ' trong lịch sử đã tải' : ''}`);
    });
  },
});

dailyFeatures = mountDailyFeatures({
  api, getSession: () => state.session, getFriends: () => state.friends, notify, navigate, getTier: currentMembershipTier,
  getCaption: () => $('#caption').value, onShieldChanged: () => streak.sync(),
});

sharing = mountSharing({
  api, getSession: () => state.session, getTier: currentMembershipTier, getFriends: () => state.friends,
  getRecipients: () => [...state.selectedRecipients], notify, avatar, icon, badges, navigate,
  getCaption: () => dailyFeatures.composeCaption($('#caption').value),
  getPhotoBlob: async () => {
    if (!state.original || state.processing) throw new Error('Hãy chụp hoặc chọn một ảnh trước.');
    flushBoothPreview();
    return studio.getBlob({ type: 'image/jpeg', maxBytes: 299999 });
  },
  mediaEnabled: () => state.status.capabilities?.mediaEncryption,
  chooseFriends: () => {
    const dialog = $('#recipients-dialog');
    dialog.dataset.privateShare = 'true';
    dialog.addEventListener('close', () => { delete dialog.dataset.privateShare; }, {once:true});
    return openRecipients();
  }, loadFriends,
});
window.addEventListener('luma:friend-sync', event => { if (event.detail?.enabled) void loadFriends(true); });
videoStudio = mountVideoStudio({ mount: $('#video-studio-root'), notify, onPrepared: () => updateVideoPublish() });

const clips = mountClipStudio({
  api, getSession: () => state.session, getTier: currentMembershipTier, notify,
  canReview: () => Boolean(state.status.capabilities?.video) && !state.processing && !videoPublishBusy,
  onReview: (file, source) => importVideo(file, source),
});
$('#booth-live').addEventListener('click', () => {
  if (state.processing || state.cameraOpening || state.mode !== 'booth' || !boothWorkspace?.isReady() || !requireAuthenticatedCapture()) return;
  clips.openLive(state.boothFrames, studio.getSettings());
});

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function safeUrl(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value, location.origin);
    if (url.protocol === 'https:' || (url.origin === location.origin && url.protocol === location.protocol)) return url.href;
  } catch { /* Invalid upstream media is omitted. */ }
  return '';
}
function avatar(user, small = false) {
  const node = element('span', `avatar${small ? ' small' : ''}`);
  const url = safeUrl(user?.avatar);
  if (url) {
    const image = document.createElement('img');
    image.src = url; image.alt = ''; image.loading = 'lazy'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => { image.remove(); node.textContent = (user?.name || user?.username || '?').slice(0, 1).toUpperCase(); }, { once: true });
    node.append(image);
  } else node.textContent = (user?.name || user?.username || '?').slice(0, 1).toUpperCase();
  return badges.decorateAvatar(node, user);
}
function message(error) {
  if (typeof error === 'string') return error;
  const text = error?.message || 'Chưa thể thực hiện. Bạn thử lại sau một chút nhé.';
  const details = [error?.code, error?.status && `HTTP ${error.status}`,
    error?.upstreamStatus && `Locket HTTP ${error.upstreamStatus}`, error?.stage].filter(value => value && !text.includes(value));
  return details.length ? `${text} (${details.join(' · ')})` : text;
}
function notify(text, isError = false, duration = isError ? 6500 : 4000) {
  const toast = $('#toast');
  $('span', toast).textContent = text;
  toast.classList.toggle('error', isError);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, duration);
}
function studioMessage(text = '', isError = false) {
  $('#studio-message').textContent = text;
  $('#studio-message').classList.toggle('error', isError);
}
// SESSION_RECOVERY_BEGIN
let sessionRecovery;
async function verifySessionAfterUnauthorized({ required = false } = {}) {
  const csrfToken = state.session.csrfToken;
  if (!sessionRecovery) sessionRecovery = (async () => {
    const sessionOptions = { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } };
    // AbortSignal.timeout is unavailable in older Safari/WebViews. The
    // session check remains safe without it because it is read-only.
    if (typeof globalThis.AbortSignal?.timeout === 'function') sessionOptions.signal = globalThis.AbortSignal.timeout(45_000);
    const response = await fetch('/api/session', sessionOptions);
    if (!response.ok) throw new Error(`Lỗi HTTP ${response.status}: Chưa kiểm tra được phiên đăng nhập. Hãy thử lại.`);
    const snapshot = await response.json();
    if (typeof snapshot?.authenticated !== 'boolean' || !snapshot.csrfToken) throw new Error('Chưa đọc được phiên đăng nhập. Hãy thử lại.');
    // A delayed upstream failure must not overwrite a newer login.
    if (state.session.csrfToken !== csrfToken) return;
    if (snapshot.authenticated === false) {
      state.session = snapshot;
      clearPrivateAccountData();
      renderAccount(); renderFriends(); renderFeed(); updateRecipients();
    } else if (snapshot.authenticated === true) {
      const changedAccount = state.session.user?.id && snapshot.user?.id !== state.session.user.id;
      state.session = snapshot;
      if (changedAccount) { clearPrivateAccountData(); renderFriends(); renderFeed(); updateRecipients(); }
      renderAccount();
    }
    return snapshot;
  })();
  const pending = sessionRecovery;
  try { return await pending; }
  catch (error) {
    // A failed health check never proves logout; a publish must wait for it.
    if (required) throw new Error(error.message || 'Chưa kiểm tra được phiên đăng nhập. Hãy thử lại.');
  } finally { if (sessionRecovery === pending) sessionRecovery = undefined; }
}
let lastResumeValidationAt = 0;
function refreshSessionOnResume() {
  if (document.visibilityState === 'visible' && state.session.authenticated && !state.processing) {
    if (Date.now() - lastResumeValidationAt < 60_000) return;
    lastResumeValidationAt = Date.now();
    void verifySessionAfterUnauthorized(); void membershipAccess.refresh();
  }
}
// SESSION_RECOVERY_END
function clearPrivateAccountData() {
  state.initialReads = undefined;
  clips.reset();
  resetRecordedVideo();
  badges.reset();
  state.captureCancelled = true;
  imagePickerToken = undefined;
  $('#booth-slot-input').value = '';
  // Text and previews can belong to the previous account even before the first shot.
  resetCameraAfterPublish();
  for (const preview of [cameraPreviewCanvas, $('#decoration-preview')]) {
    preview.hidden = true;
    preview.getContext('2d')?.clearRect(0, 0, preview.width, preview.height);
  }
  $('#login-email').value = '';
  $('#login-password').value = '';
  setPasswordVisible(false);
  $('#feed-search').value = '';
  feedController?.abort(); feedRequestId++; friendsRequestId++;
  gallery.reset();
  state.feedScope = $('#feed-scope').value = 'latest';
  $('#feed-content').replaceChildren(); $('#feed-summary').textContent = '';
  feedCards.clear(); loadedFeedPages.clear(); deletedMomentIds.clear();
  state.friends = []; state.moments = []; state.publishedMoments = [];
  state.friendsLastLoadedAt = 0; friendsPromise = undefined;
  state.feedBuffer = []; state.feedPagingBlocked = false;
  state.friendsLoaded = false; state.friendsLoading = false; state.feedLoaded = false; state.feedLoading = false;
  state.feedLastLoadedAt = 0;
  state.friendsError = ''; state.friendsWarning = ''; state.feedError = ''; state.cursor = null; state.hasMore = false; state.feedPhase = 'latest';
  state.friendQuery = ''; state.feedPerson = ''; state.feedQuery = ''; state.feedDays = 0; state.feedVideos = state.feedMine = false; state.selectedRecipients.clear(); state.recipientMode = 'all';
  social.reset(); account.reset(); streak.reset(); membership.refresh(); dailyFeatures?.reset(); sharing?.reset();
  $('#friend-stories').replaceChildren(); $('#friend-stories').hidden = true;
  $('#rail-friends-list').replaceChildren(element('p', 'modal-intro', 'Kết nối tài khoản để xem bạn bè Locket.'));
  $('#recipient-list').replaceChildren(); $('#feed-person').replaceChildren(new Option('Tất cả', ''));
  $('#recipients-dialog').close();
}
function setPasswordVisible(show) {
  $('#login-password').type = show ? 'text' : 'password';
  $('#toggle-password').textContent = show ? 'Ẩn' : 'Hiện';
  $('#toggle-password').setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
}
async function api(path, body, requestOptions = {}) {
  // Only initial component reads may reuse bootstrap. No user actions,
  // retries, account changes or later refreshes are served from this map.
  const initial = state.initialReads;
  if (body === undefined && initial?.session === state.session && initial.pages.has(path)) {
    const data = initial.pages.get(path);
    if (data) return data;
  }
  const timeout = typeof globalThis.AbortSignal?.timeout === 'function' ? globalThis.AbortSignal.timeout(90_000) : undefined;
  const signal = requestOptions.signal && timeout && typeof globalThis.AbortSignal?.any === 'function'
    ? globalThis.AbortSignal.any([requestOptions.signal, timeout]) : requestOptions.signal || timeout;
  const options = { credentials: 'same-origin', signal, headers: { Accept: 'application/json' } };
  if (path === '/api/bootstrap' && body === undefined) options.headers['X-QMST-Guest'] = 'defer';
  if (body !== undefined) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.headers['X-CSRF-Token'] = state.session.csrfToken || '';
    options.body = JSON.stringify(body);
  }
  let response;
  try { response = await fetch(path, options); }
  catch (error) {
    if (requestOptions.signal?.aborted) throw error;
    if (timeout?.aborted) throw new Error('Máy chủ phản hồi quá lâu. Hãy kiểm tra kết nối rồi tải lại dữ liệu.');
    throw new Error('Không kết nối được với máy chủ LocketQMST. Kiểm tra kết nối mạng rồi thử lại.');
  }
  let data;
  try { data = await response.json(); }
  catch (error) {
    if (requestOptions.signal?.aborted) throw error;
    if (timeout?.aborted) throw new Error('Máy chủ phản hồi quá lâu. Hãy kiểm tra kết nối rồi tải lại dữ liệu.');
    throw new Error('Máy chủ trả về phản hồi chưa đọc được.');
  }
  if (!response.ok) {
    if (response.status === 401 && state.session.authenticated) {
      await verifySessionAfterUnauthorized();
    }
    const error = new Error(typeof data.error === 'string' ? data.error : data.error?.message || data.message || `Yêu cầu chưa thành công (${response.status}).`);
    error.code = data.error?.code || data.code;
    error.status = response.status; error.upstreamStatus = data.error?.upstreamStatus; error.stage = data.error?.stage;
    throw error;
  }
  return data;
}

function apiWithUploadProgress(path, body, { onProgress, onUploadComplete, onResponse } = {}) {
  return new Promise((resolve, reject) => {
    const httpError = (status, data) => {
      const detail = typeof data?.error === 'string' ? data.error : data?.error?.message || data?.message;
      const fallback = status === 413 ? 'Ảnh vượt giới hạn máy chủ.' : status === 401 ? 'Token đăng nhập đã hết hạn. Hãy kết nối lại Locket.' : 'Máy chủ chưa xử lý được yêu cầu.';
      const code = data?.error?.code || data?.code;
      const upstreamStatus = data?.error?.upstreamStatus;
      const service = data?.error?.service === 'firebase-storage' ? 'Firebase Storage' : data?.error?.service === 'firebase-auth' ? 'Token' : '';
      const error = new Error(`Lỗi HTTP ${status}${service ? ` · ${service}` : ''}${Number.isInteger(upstreamStatus) && upstreamStatus !== status ? ` · Locket HTTP ${upstreamStatus}` : ''}${/^[A-Z][A-Z0-9_]{0,63}$/.test(code || '') ? ` (${code})` : ''}: ${detail || fallback}`);
      error.status = status; error.code = code; error.upstreamStatus = upstreamStatus; error.stage = data?.error?.stage;
      return error;
    };
    const sessionToken = state.session.csrfToken;
    const request = new XMLHttpRequest();
    request.open('POST', path);
    request.withCredentials = true;
    request.timeout = 90_000;
    request.setRequestHeader('Accept', 'application/json');
    request.setRequestHeader('Content-Type', 'application/json');
    request.setRequestHeader('X-CSRF-Token', state.session.csrfToken || '');
    request.upload.addEventListener('progress', event => {
      if (event.lengthComputable && event.total > 0) onProgress?.(Math.min(1, event.loaded / event.total));
    });
    request.upload.addEventListener('load', () => onUploadComplete?.());
    request.addEventListener('readystatechange', () => {
      if (request.readyState === XMLHttpRequest.HEADERS_RECEIVED) onResponse?.(request.status);
    });
    request.addEventListener('load', () => {
      void (async () => {
        let data;
        try { data = JSON.parse(request.responseText); }
        catch { /* Vercel can return an HTML or text error; retain its HTTP status. */ }
        if (request.status < 200 || request.status >= 300) {
          if (request.status === 401 && state.session.authenticated && state.session.csrfToken === sessionToken) await verifySessionAfterUnauthorized();
          throw httpError(request.status, data);
        }
        if (!data || typeof data !== 'object') throw new Error(`Lỗi HTTP ${request.status}: Máy chủ trả về phản hồi chưa đọc được.`);
        return data;
      })().then(resolve, reject);
    });
    request.addEventListener('abort', () => reject(new Error('Đã dừng tải ảnh.')));
    request.addEventListener('error', () => reject(new Error('Không kết nối được với máy chủ LocketQMST. Kiểm tra kết nối mạng rồi thử lại.')));
    request.addEventListener('timeout', () => reject(new Error('Chưa xác nhận được bài đăng vì máy chủ phản hồi quá lâu. Hãy kiểm tra Locket trước khi gửi lại.')));
    request.send(JSON.stringify(body));
  });
}

let publishProgressTimer;
function setPublishProgress(label, value) {
  clearTimeout(publishProgressTimer);
  const progress = $('#publish-progress');
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  const bar = $('#publish-progress-meter');
  progress.hidden = false;
  $('#publish-progress-label').textContent = label;
  $('#publish-progress-value').textContent = `${percent}%`;
  $('.publish-progress-meter > span', progress).style.width = `${percent}%`;
  bar.setAttribute('aria-valuenow', String(percent));
  bar.setAttribute('aria-valuetext', `${label} ${percent}%`);
  const announcement = $('#publish-progress-announcement');
  if (announcement.textContent !== label) announcement.textContent = label;
}

function resetCameraAfterPublish() {
  clearTimeout(boothLabelPreviewTimer);
  boothLabelPreviewTimer = undefined;
  boothSelectionRevision++;
  boothPendingFiles = [];
  $('#image-input').value = '';
  stopCamera();
  video.hidden = true;
  video.classList.remove('back-camera');
  state.original = null;
  state.mode = 'photo';
  syncMediaPicker();
  state.filter = 'none';
  state.boothFrames = [];
  state.boothRetakeIndex = null;
  state.selectedBoothCell = 0;
  state.boothLayout = 'grid';
  state.boothTheme = 'original';
  state.boothLabel = '';
  state.boothDelay = 3;
  state.boothInterval = 3;
  selectedBoothAsset = null;
  selectedBoothImage = null;
  boothPicker?.setSelected('');
  $('#booth-label').value = '';
  $('#booth-delay').value = '3';
  $('#booth-interval').value = '3';
  document.body.dataset.captureMode = 'photo';
  $$('[data-mode]').forEach(button => {
    const selected = button.dataset.mode === 'photo';
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  $('#booth-layout-options').hidden = true;
  $('#booth-theme-library').hidden = true;
  $('#shutter-label').textContent = 'MỘT LẦN CHẠM, MỘT KỶ NIỆM';
  $$('[data-booth-layout]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.boothLayout === 'grid')));
  studio.clearSource();
  studio.setText('');
  closeDecoration();
  $('.filter-row').hidden = true;
  $$('[data-filter]').forEach(button => {
    const selected = button.dataset.filter === 'none';
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  applyFilter();
  canvas.hidden = true;
  $('#viewfinder-empty').hidden = false;
  $('#retake').hidden = true;
  $('#viewfinder-label').textContent = 'LOCKETQMST';
  $('#caption').value = '';
  $('#caption-count').textContent = '0/140';
  renderBoothReview();
  renderBoothThemes();
  updateBoothThemeStatus();
  updatePublish();
  studioMessage();
}

function navigate(page, updateHash = true) {
  if (page === 'home') page = 'feed';
  if (page === 'messages') page = 'chat';
  if (!['camera', 'feed', 'friends', 'streak', 'chat', 'rollcall', 'settings', 'profile', 'notifications'].includes(page)) page = 'camera';
  if (page !== 'camera') {
    resetRecordedVideo();
    stopCamera();
    video.hidden = true;
    if (!state.original) $('#viewfinder-empty').hidden = false;
    $('#shutter').disabled = true;
    $('#switch-camera').disabled = true;
  }
  if (page !== 'camera') closeDecoration();
  if (page !== state.page) {
    gallery.close(false);
    if (state.page === 'feed') $$('#feed-content video').forEach(player => player.pause());
    clips.reset();
  }
  state.page = page; document.body.dataset.page = page;
  // Every top-level page starts at its own beginning.  This matters after
  // opening a friend profile or browsing a long history, then tapping
  // “Trang chủ”: the feed should not retain the previous document offset.
  $$('.page').forEach(node => { const active = node.id === `page-${page}`; node.hidden = !active; node.classList.toggle('active', active); });
  $$('.nav-item[data-page]').forEach(node => { node.classList.toggle('active', node.dataset.page === page); if (node.dataset.page === page) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current'); });
  const moreActive = ['streak', 'chat', 'rollcall', 'settings'].includes(page);
  $('#more-navigation').classList.toggle('active', moreActive);
  if (moreActive) $('#more-navigation').setAttribute('aria-current', 'page'); else $('#more-navigation').removeAttribute('aria-current');
  $('#breadcrumb').textContent = { camera: 'CAMERA', feed: 'KHOẢNH KHẮC BẠN BÈ', friends: 'BẠN BÈ', streak: 'CHUỖI NGÀY & THÁCH THỨC', chat: 'TIN NHẮN', rollcall: 'ROLLCALL', settings: 'CÀI ĐẶT & THÀNH VIÊN GOLD', profile: 'LOCKET CỦA BẠN', notifications: 'THÔNG BÁO & HOẠT ĐỘNG' }[page];
  const scrollOptions = { top: 0, left: 0, behavior: 'instant' };
  window.scrollTo?.(scrollOptions);
  $('.main-area')?.scrollTo?.(scrollOptions);
  if (updateHash) history.replaceState(null, '', page === 'chat' ? '#messages' : `#${page}`);
  if (page === 'feed' || page === 'notifications') void sharing?.refresh();
  syncMobileAuthGate();
  if (page === 'camera') syncCreativeAccess();
  if (page === 'feed') { loadFeed(); if (settings.syncFriendsEnabled?.() !== false) loadFriends(); }
  if (page === 'friends') loadFriends();
  if (page === 'streak') { streak.refresh(); loadFriends(); }
  if (['friends', 'chat', 'rollcall'].includes(page)) social.refresh(page);
  if (page === 'settings') { renderProfileSettings(); membership.refresh({ force: true }); }
  if (state.session.authenticated && ['feed', 'friends', 'chat', 'notifications', 'profile', 'settings'].includes(page)) badges.load([state.session.user?.id, ...state.friends.map(person => person.id)]);
  if (['profile', 'notifications'].includes(page)) account.refresh(page);
}
window.addEventListener('luma:camera-recipient', event => {
  const userId = event.detail?.userId;
  if (!state.session.authenticated || !state.friends.some(friend => friend.id === userId)) return;
  state.recipientMode = 'custom'; state.selectedRecipients = new Set([userId]);
  updateRecipients(); renderRecipientList(); navigate('camera');
});
window.addEventListener('luma:friends-changed', () => loadFriends(true));
for (const [eventName, selector] of [['luma:inbox-count', '[data-messages-count]'], ['luma:notifications-count', '[data-notifications-count]']]) {
  window.addEventListener(eventName, event => {
    const count = Math.max(0, Number(event.detail?.count) || 0);
    $$(selector).forEach(node => { node.hidden = !count; node.textContent = count > 99 ? '99+' : String(count); });
  });
}
function navigateHome() {
  const sourceChanged = state.feedScope !== 'latest' || !!state.feedPerson;
  state.feedScope = 'latest'; state.feedPerson = ''; state.feedQuery = ''; state.feedDays = 0; state.feedVideos = state.feedMine = false;
  $('#feed-scope').value = 'latest'; $('#feed-person').value = ''; $('#feed-search').value = '';
  $('.feed-options').open = false;
  if (sourceChanged) resetFeedPaging();
  navigate('feed');
}
function syncMobileAuthGate() {
  const gated = mobileAuthMedia.matches && !state.session.authenticated && state.page !== 'camera';
  const dialog = $('#login-dialog');
  document.body.classList.toggle('mobile-auth', gated);
  if (gated) {
    if (!mobileAuthGateActive) {
      mobileAuthGateActive = true;
      // A modal opened on desktop becomes the full-page mobile sign-in view.
      if (dialog.open) dialog.close();
    }
    if (!dialog.open) {
      renderLoginAvailability();
      dialog.show();
    }
  } else if (mobileAuthGateActive) {
    mobileAuthGateActive = false;
    if (dialog.open) dialog.close();
    if (state.session.authenticated) window.scrollTo?.({ top: 0, left: 0, behavior: 'instant' });
  }
}
function openLogin() {
  if (state.session.authenticated) { navigate('friends'); return; }
  if (mobileAuthMedia.matches && state.page !== 'camera') { syncMobileAuthGate(); return; }
  $('#login-error').textContent = '';
  renderLoginAvailability();
  syncMobileAuthGate();
  const dialog = $('#login-dialog');
  if (!dialog.open) dialog.showModal();
}
// LOGIN_CONNECTION_BEGIN
let loginStatusVersion = 0;
function loginConnection() {
  return state.loginBlock || state.status.connection;
}
function renderLoginAvailability() {
  const connection = loginConnection();
  const blocked = connection?.state === 'blocked';
  const initializing = !state.session.csrfToken && !state.session.deferredGuest;
  const availability = $('#login-availability');
  availability.hidden = !blocked && !initializing && !state.loginSessionError;
  availability.textContent = state.loginSessionError || (initializing ? 'Đang kết nối máy chủ…' : blocked
    ? connection.message || 'Kết nối đăng nhập Locket chưa sẵn sàng. Chưa cần nhập lại mật khẩu.'
    : '');
  const disabled = blocked || initializing || state.loginBusy || state.loginRetryBusy;
  for (const id of ['login-email', 'login-password', 'toggle-password', 'submit-login']) $(`#${id}`).disabled = disabled;
  const retry = $('#retry-login-connection');
  retry.hidden = !blocked && !state.loginSessionError && !state.loginRetryBusy;
  retry.disabled = state.loginBusy || state.loginRetryBusy;
  retry.textContent = state.loginRetryBusy ? 'Đang kết nối lại…' : 'Thử kết nối lại';
}
function blockLogin(code) {
  const text = code === 'AUTH_SERVICE_DENIED'
    ? 'Kết nối đăng nhập Locket đang bị máy chủ từ chối. Chưa cần nhập lại mật khẩu.'
    : 'Kết nối đăng nhập Locket chưa sẵn sàng. Chưa cần nhập lại mật khẩu.';
  state.loginBlock = { state: 'blocked', code, message: text };
  renderLoginAvailability();
  studioMessage(text);
}
async function loadLoginStatus() {
  const revision = ++loginStatusVersion;
  const result = await api('/api/status');
  if (revision !== loginStatusVersion) return;
  state.status = result;
  if (result.connection?.state !== 'blocked') state.loginBlock = null;
  renderLoginAvailability(); updatePublish(); updateVideoPublish(); renderFeedProgress();
}
async function restoreLoginSession({ bootstrap = false } = {}) {
  const token = state.session.csrfToken;
  const previousAccountId = state.session.authenticated ? state.session.user?.id : null;
  const data = await api(bootstrap ? '/api/bootstrap' : '/api/session');
  if (state.session.csrfToken !== token) return;
  const { system, membership: tierDetails, streak: streakData, feed, history, ...session } = data;
  const deferred = bootstrap && session.authenticated === false && session.deferredGuest === true;
  if ((!session.csrfToken && !deferred) || typeof session.authenticated !== 'boolean') throw new Error('Chưa đọc được phiên đăng nhập. Hãy thử lại.');
  state.session = session; state.loginSessionError = '';
  if (system) {
    state.status = { capabilities: system.capabilities || {} };
    state.initialReads = { session, pages: new Map([
      ['/api/gold', tierDetails], ['/api/streak-shield', streakData?.shield],
      ['/api/feed?limit=18', feed], ['/api/history?limit=30', history],
      ['/api/status', state.status], ['/api/profile', session.user ? { user: session.user } : null],
    ]) };
    if (streakData) currentStreakSnapshot = streakData;
  }
  if (previousAccountId && (!session.authenticated || session.user?.id !== previousAccountId)) clearPrivateAccountData();
  renderLoginAvailability(); renderAccount(); renderFriends();
  if (!state.session.authenticated) {
    social.render();
    if (state.page === 'feed') renderFeed();
  }
  if (state.session.authenticated) {
    if (settings.syncFriendsEnabled?.() !== false || ['friends','chat','streak'].includes(state.page)) loadFriends();
    if (state.page === 'feed') loadFeed(); social.refresh(state.page);
    streak.refresh();
    if (['profile', 'notifications'].includes(state.page)) account.refresh(state.page, { force: true });
  }
  state.initialReads = undefined;
  return system;
}
async function retryLoginConnection() {
  if (state.loginBusy || state.loginRetryBusy) return;
  state.loginRetryBusy = true; state.loginSessionError = ''; $('#login-error').textContent = '';
  renderLoginAvailability();
  const status = loadLoginStatus().catch(error => { $('#login-error').textContent = message(error); });
  try { await restoreLoginSession(); }
  catch (error) { state.loginSessionError = message(error); }
  await status;
  state.loginRetryBusy = false; renderLoginAvailability();
}
// LOGIN_CONNECTION_END
function syncCreativeAccess(tab = $('#decoration-dialog').open ? state.decorationTab : '') {
  const authenticated = state.session.authenticated === true;
  const tier = currentMembershipTier();
  const features = { fancyCaptions: tier !== 'free' && state.session.features?.fancyCaptions === true,
    photoboothFrames: tier !== 'free' && state.session.features?.photoboothFrames === true };
  studio.setFeatures({ ...features, basicCaptions: authenticated });
  boothPicker?.setAccess(features.photoboothFrames);
  const label = $('#booth-frame-access');
  if (label) label.textContent = features.photoboothFrames ? 'Chọn khung Photobooth' : 'Khung Photobooth · Gold';
  const frameStatus = $('#booth-frame-status');
  if (frameStatus && !selectedBoothAsset) frameStatus.textContent = features.photoboothFrames ? 'Chọn mẫu để bắt đầu' : 'Đăng nhập để dùng toàn bộ khung ảnh';
  const key = `${authenticated ? state.session.user?.id + '|' + state.session.csrfToken : ''}|${features.fancyCaptions}|${features.photoboothFrames}`;
  // Invalidate old access immediately, including while another page is open.
  if (key !== creativeAccessKey) {
    creativeAccessKey = key;
    creativeAccessRevision++;
    if (state.cameraLibraries?.has('/api/frame-library')) studio.setPublicFrames([]);
    state.cameraLibraries = new Set();
    studio.setCreativeContent({ captions: [], frames: [] });
    boothPicker?.setFrames([]);
    if (!features.photoboothFrames) {
      const changed = selectedBoothAsset || state.boothTheme !== 'original';
      state.boothTheme = 'original'; state.boothLabel = ''; $('#booth-label').value = '';
      if (changed) clearBoothFrame();
    }
    renderBoothThemes();
  }
  // Opening Camera alone needs no catalog. Re-check an open tab when the
  // session or membership arrives after the user has already opened it.
  if (state.page !== 'camera' || !authenticated || !tab) return;
  const revision = creativeAccessRevision;
  function loadLibrary(path, apply, onError) {
    if (state.cameraLibraries.has(path)) return;
    state.cameraLibraries.add(path);
    api(path).then(content => {
      if (revision === creativeAccessRevision) apply(content);
    }).catch(() => {
      if (revision !== creativeAccessRevision) return;
      state.cameraLibraries.delete(path);
      onError?.();
    });
  }
  const frames = tab === 'frames' && features.photoboothFrames;
  const boothFrames = frames && state.mode === 'booth';
  if ((tab === 'decorate' && features.fancyCaptions) || (frames && !boothFrames)) {
    loadLibrary('/api/creative-content', content => studio.setCreativeContent(content));
  }
  if (frames && !boothFrames) {
    loadLibrary('/api/frame-library', content => studio.setPublicFrames(content), () => studio.setPublicFrames([], { error: true }));
  }
  if (boothFrames && !state.cameraLibraries.has('/api/photobooth-library')) {
    boothPicker?.setLibraryNotice('Đang tải khung Photobooth…');
    loadLibrary('/api/photobooth-library', manifest => boothPicker?.setFrames(manifest), () => {
      boothPicker?.setLibraryNotice('Chưa tải được khung Photobooth. Mở lại mục này để thử lại.');
      notify('Chưa tải được khung PTB. Bạn có thể thử lại sau.', true);
    });
  }
}
function renderMembership() {
  document.body.dataset.tier = currentMembershipTier();
  clips.syncAccess();
  sharing?.syncTier();
  dailyFeatures?.syncSchedule?.();
  syncCreativeAccess();
  settings.refreshMembership?.();
  const connected = !!state.session.authenticated;
  const tier = currentMembershipTier();
  const gold = tier === 'gold';
  const side = $('.sidebar-user');
  if (side) side.hidden = !connected;
  $('#sidebar-logout').hidden = !connected;
  $('#sidebar-tier').textContent = gold ? 'Locket Gold' : 'Tài khoản Locket';
  const label = $('#member-label'), footer = $('#member-footer');
  if (label) label.textContent = gold ? 'Thành viên Locket Gold' : 'Locket của bạn';
  if (footer) footer.textContent = connected ? `Đã kết nối Locket${gold ? ' · Gold' : ''}` : 'Chưa kết nối Locket';
  const edition = $('#sidebar-edition');
  if (edition) edition.dataset.tier = tier;
  const editionLabel = $('#sidebar-edition-label'), editionIcon = $('#sidebar-edition-icon');
  if (editionLabel) editionLabel.textContent = gold ? 'Locket Gold' : 'Locket của bạn';
  if (editionIcon) editionIcon.textContent = gold ? '♥' : '♡';
  $('#account-card')?.classList.toggle('is-gold', gold);
}
function syncAdminLinks() {
  const allowed = state.session.authenticated === true && state.session.isAdmin === true;
  $$('[data-admin-link]').forEach(link => { link.hidden = !allowed; });
}
function renderAccount() {
  syncAdminLinks();
  void membershipAccess.refresh();
  const connected = !!state.session.authenticated;
  if (connected && $('#studio-message').textContent === 'Đăng nhập Locket để chụp hoặc tải ảnh lên.') studioMessage();
  syncMobileAuthGate();
  const user = state.session.user || {};
  document.body.classList.toggle('connected', connected);
  $('#connection-label').textContent = connected ? 'Đã kết nối Locket' : 'Kết nối Locket';
  $$('.self-name').forEach(node => { node.textContent = connected ? user.name || user.username || 'Tài khoản của bạn' : 'Góc nhỏ của bạn'; badges.decorateName(node, connected ? user : {}); });
  $$('.self-subtitle').forEach(node => { node.textContent = connected ? user.username ? `@${user.username.replace(/^@/, '')}` : 'Đã kết nối Locket' : 'Kết nối với Locket'; });
  $$('.self-avatar').forEach(node => { node.replaceChildren(...avatar(connected ? user : { name: '?' }, true).childNodes); badges.decorateAvatar(node, connected ? user : {}); });
  if (connected) badges.load([user.id]);
  $('#account-card').classList.toggle('is-connected', connected);
  if (connected) {
    $('#account-card-title').textContent = `Chào ${user.name || user.username || 'bạn'}.`;
    $('#account-card-text').textContent = 'Bạn đang dùng tài khoản Locket của mình. Một khoảnh khắc mới đang chờ.';
  } else {
    $('#account-card-title').replaceChildren(document.createTextNode('Bạn bè cũ.'), document.createElement('br'), document.createTextNode('Trải nghiệm mới.'));
    $('#account-card-text').textContent = 'Kết nối Locket để gặp lại bạn bè và những khoảnh khắc quen thuộc.';
  }
  $('#rail-login').hidden = connected;
  $('#logout').hidden = !connected;
  $('#mobile-logout').hidden = !connected;
  renderMembership();
  social.refreshMembership(); account.refreshMembership();
  membership.refresh(); void dailyFeatures?.refresh();
  if (['feed','notifications'].includes(state.page)) void sharing?.refresh();
  updatePublish(); updateVideoPublish(); renderProfileSettings();
}
function emptyState(target, { title, text, iconName = 'heart', action, onAction }) {
  const box = element('div', 'empty-state');
  box.append(icon(iconName), element('h2', '', title), element('p', '', text));
  if (action) { const button = element('button', 'button secondary', action); button.type = 'button'; button.addEventListener('click', onAction); box.append(button); }
  target.replaceChildren(box);
}
function loadingState(target, text) {
  const box = element('div', 'empty-state');
  box.append(element('p', 'loading-dots', text)); target.replaceChildren(box);
}
function friendDisplayName(friend) {
  return meaningfulName(friend?.name) || friend?.username?.trim().replace(/^@/, '') || 'Chưa tải được tên';
}
function mergeFriendDetails(previous = [], incoming = []) {
  const previousById = new Map(previous.map(friend => [friend.id || friend.uid, friend]));
  return incoming.map(friend => {
    const id = friend.id || friend.uid;
    const old = previousById.get(id);
    return resolveSocialIdentity(old || { id }, [friend]);
  });
}
// Either request may finish first. Only enrich IDs in the current friend list.
function fillFriendProfiles(moments) {
  const people = new Map(state.friends.map(friend => [friend.id, friend]));
  let changed = false;
  for (const moment of moments) {
    const friend = people.get(moment.userId);
    if (!friend) continue;
    if (!meaningfulName(friend.name) && meaningfulName(moment.userName)) {
      friend.name = moment.userName.trim(); changed = true;
    }
    if (!friend.avatar && moment.avatar) { friend.avatar = moment.avatar; changed = true; }
  }
  return changed;
}
function friendNode(friend, className = 'friend-card') {
  const name = friendDisplayName(friend);
  const node = element('button', `${className} profile-link`);
  node.type = 'button';
  node.setAttribute('aria-label', `Xem trang cá nhân của ${name}`);
  node.addEventListener('click', () => account.openProfile({ ...friend, name }));
  const details = element('span');
  details.append(badges.decorateName(element('strong', '', name), friend));
  if (friend.username) details.append(element('small', '', `@${friend.username.replace(/^@/, '')}`));
  node.append(avatar(friend), details);
  return node;
}
function renderFriends() {
  const count = state.session.authenticated ? state.friends.length : 0;
  $('#friend-count').textContent = state.session.authenticated ? `(${count})` : '—';
  $$('[data-friends-count]').forEach(node => { node.hidden = !count; node.textContent = count ? String(count) : ''; });
  sharing?.refreshAuthors?.();
  renderStoryFriends();
  const target = $('#friends-content');
  target.removeAttribute?.('aria-busy');
  if (!state.session.authenticated) {
    emptyState(target, { title: 'Bạn bè vẫn ở đó.', text: 'Kết nối tài khoản Locket để xem vòng bạn bè của bạn.', iconName: 'users', action: 'Kết nối tài khoản', onAction: openLogin });
    return;
  }
  if (state.friendsLoading && !state.friendsLoaded) {
    target.setAttribute?.('aria-busy', 'true');
    const status = element('span', 'sr-only', 'Đang tải danh sách bạn bè…');
    status.setAttribute('role', 'status');
    const skeletons = Array.from({ length: 5 }, () => {
      const row = element('div', 'friend-card friend-skeleton');
      row.setAttribute('aria-hidden', 'true');
      const copy = element('span', 'friend-skeleton-copy');
      copy.append(element('span', 'friend-skeleton-line friend-skeleton-name'), element('span', 'friend-skeleton-line friend-skeleton-username'));
      row.append(element('span', 'friend-skeleton-avatar'), copy);
      return row;
    });
    target.replaceChildren(status, ...skeletons);
    return;
  }
  if (state.friendsError) {
    emptyState(target, { title: 'Chưa gặp được bạn bè.', text: state.friendsError, iconName: 'users', action: 'Thử lại', onAction: () => loadFriends(true) });
    return;
  }
  if (!state.friends.length) emptyState(target, { title: 'Vòng tròn đang chờ.', text: 'Locket chưa trả về bạn bè cho tài khoản này. Bạn có thể thêm bạn từ ứng dụng Locket.', iconName: 'users' });
  else {
    const query = state.friendQuery.toLocaleLowerCase('vi');
    const visible = state.friends.filter(friend => `${friend.name} ${friend.username}`.toLocaleLowerCase('vi').includes(query));
    target.replaceChildren(...visible.map(friend => friendNode(friend)));
    if (!visible.length) emptyState(target, { title: 'Chưa thấy người bạn này.', text: 'Thử một tên khác trong vòng bạn bè của bạn.', iconName: 'users' });
  }
  const rail = $('#rail-friends-list');
  const hydratedFriends = state.friends.filter(friend => meaningfulName(friend.name) || friend.username);
  if (hydratedFriends.length) rail.replaceChildren(...hydratedFriends.slice(0, 5).map(friend => { const node = friendNode(friend, 'rail-friend'); node.append(element('span', 'friend-point')); return node; }));
  else {
    const note = element('div', 'rail-empty');
    note.append(element('p', '', state.friends.length ? 'Locket chưa trả về tên bạn bè.' : 'Bạn bè sẽ xuất hiện ở đây khi tài khoản có kết nối.'));
    rail.replaceChildren(note);
  }
  if (hydratedFriends.length < state.friends.length) {
    const retry = element('button', 'text-button', 'Tải lại tên bạn bè'); retry.type = 'button';
    retry.addEventListener('click', () => retryFriendProfiles(retry));
    rail.append(retry);
  }
  renderRecipientList();
}
async function retryFriendProfiles(button) {
  if (state.friendsLoading) return;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.lastChild.textContent = 'Đang tải…';
  try { await loadFriends(true); }
  finally { if (button.isConnected) renderFriends(); }
}
async function loadFriends(force = false) {
  if (!state.session.authenticated) { renderFriends(); return; }
  if (state.friendsLoading && !force) {
    if (state.page === 'friends' && !state.friendsLoaded) renderFriends();
    return friendsPromise;
  }
  if (state.friendsLoaded && !force && Date.now() - state.friendsLastLoadedAt < 60_000) return;
  const revision = ++friendsRequestId, sessionToken = state.session.csrfToken;
  const current = () => revision === friendsRequestId && state.session.authenticated && state.session.csrfToken === sessionToken;
  state.friendsLoading = true;
  if (state.page === 'friends' && !state.friendsLoaded) renderFriends();
  const request = (async () => {
    try {
      const data = await api('/api/friends');
      if (!current()) return;
      state.friends = mergeFriendDetails(state.friends, (Array.isArray(data.friends) ? data.friends : []).map(friend => ({ ...friend, id: friend.id || friend.uid })).filter(friend => friend.id));
      fillFriendProfiles([...state.moments, ...state.feedBuffer]);
      badges.load(state.friends.map(person => person.id));
      state.friendsError = '';
      state.friendsWarning = typeof data.warning === 'string' ? data.warning : '';
      state.friendsLoaded = true; state.friendsLastLoadedAt = Date.now();
      if (data.retryProfiles && !force && state.friends.some(friend => !meaningfulName(friend.name) && !friend.username)) {
        setTimeout(() => {
          if (current() && !state.friendsLoading && document.visibilityState === 'visible'
              && ['feed', 'friends', 'chat', 'streak'].includes(state.page) && settings.syncFriendsEnabled?.() !== false
              && state.friends.some(friend => !meaningfulName(friend.name) && !friend.username)) void loadFriends(true);
        }, 6000);
      }
      syncRecipientsWithFriends();
      renderFriends(); social.render(); updateFeedPeople(); void dailyFeatures?.refresh(); streak.sync(); if (state.feedLoaded && state.page === 'feed') renderFeed();
      if (data.warning && state.page === 'friends') $('#friends-content').prepend(element('p', 'data-warning', data.warning));
    } catch (error) {
      if (current()) {
        if (!state.friendsLoaded) { state.friendsLoading = false; state.friendsError = message(error); renderFriends(); }
        else if (state.page === 'friends') notify(message(error), true);
      }
    } finally {
      if (current()) { state.friendsLoading = false; friendsPromise = undefined; updateRecipients(); }
    }
  })();
  friendsPromise = request;
  return request;
}
const feedDateFormat = new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'short' });
function dateLabel(value) {
  if (!value) return '';
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
  if (Number.isNaN(date.getTime())) return '';
  return feedDateFormat.format(date);
}
// FEED_HELPERS_BEGIN
const FEED_PAGE_SIZE = 18;
function setFeedImagePriority(image, index) {
  const priority = index < 2 ? 'high' : 'auto';
  const loading = index < 2 ? 'eager' : 'lazy';
  if (image.fetchPriority !== priority) image.fetchPriority = priority;
  if (image.loading !== loading) image.loading = loading;
  if (image.decoding !== 'async') image.decoding = 'async';
}
function feedMomentKey(moment) {
  return moment.id || [moment.userId, moment.createdAt, moment.imageUrl, moment.videoUrl].join('|');
}
function discardFeedCard(key) {
  const card = feedCards.get(key);
  if (!card) return;
  social.releaseMoment(card);
  feedCards.delete(key);
}
function mergeFeedMoments(existing, incoming) {
  const keys = new Set(existing.map(feedMomentKey));
  const result = [...existing];
  for (const moment of incoming) {
    const key = feedMomentKey(moment);
    if (!keys.has(key)) { keys.add(key); result.push(moment); }
  }
  return result;
}
function takeFeedBatch(existing, buffered, incoming = [], person = '') {
  const eligible = incoming.filter(moment => !person || moment.userId === person);
  const pending = mergeFeedMoments([...existing, ...buffered], eligible).slice(existing.length);
  return { moments: [...existing, ...pending.slice(0, FEED_PAGE_SIZE)], buffer: pending.slice(FEED_PAGE_SIZE) };
}
function nextFeedPage({ scope, person, phase, hasMore, cursor }, append) {
  if (!append) return { phase: person || scope === 'history' ? 'history' : 'latest', cursor: null };
  if (hasMore && cursor) return { phase, cursor };
  if (!person && scope === 'latest' && phase === 'latest') return { phase: 'history', cursor: null };
  return null;
}
function feedBrowseActive() {
  return !!(state.feedQuery || state.feedDays || state.feedVideos || state.feedMine || state.feedGrid);
}
// FEED_HELPERS_END
function canLoadMoreFeed() {
  return state.feedLoaded && (state.feedBuffer.length > 0 || (!state.feedPagingBlocked && (state.hasMore || (!state.feedPerson && state.feedScope === 'latest' && state.feedPhase === 'latest' && state.status.capabilities?.history !== false))));
}
function renderFeedProgress() {
  const more = $('#load-more');
  const progress = $('#feed-load-status');
  const connected = state.session.authenticated;
  more.hidden = !connected || (!state.feedError && !canLoadMoreFeed());
  more.disabled = state.feedLoading;
  more.textContent = state.feedPagingBlocked ? 'Làm mới thư viện' : state.feedError ? 'Thử lại' : 'Tải thêm ảnh cũ';
  $('#feed-content').setAttribute('aria-busy', String(!!state.feedLoading));
  progress.classList.toggle('error', !!state.feedError);
  progress.textContent = !connected ? '' : state.feedLoading ? 'Đang lấy khoảnh khắc từ Locket…'
    : state.feedError ? state.feedError
    : !state.feedLoaded ? ''
    : feedBrowseActive() ? (canLoadMoreFeed() ? 'Chỉ tìm trong các khoảnh khắc đã tải.' : 'Đã xem hết khoảnh khắc có sẵn.')
    : canLoadMoreFeed() ? 'Cuộn xuống để xem thêm khoảnh khắc.'
    : state.feedPhase === 'history' ? (state.feedPerson ? 'Đã xem hết ảnh của người này mà Locket cho phép truy cập.' : 'Đã xem hết ảnh mà Locket trả về.')
    : 'Đây là các khoảnh khắc mới nhất. Lịch sử chưa sẵn sàng trên máy chủ này.';
}
function reconcileFeedNodes(target, nodes) {
  const keep = new Set(nodes);
  for (const child of [...target.childNodes]) if (!keep.has(child)) child.remove();
  let anchor = target.firstChild;
  for (const node of nodes) {
    if (node === anchor) anchor = anchor.nextSibling;
    else target.insertBefore(node, anchor);
  }
}
function updateMomentAuthor(card, moment, friends) {
  const displayPerson = momentAuthor(moment, friends);
  const name = displayPerson.name;
  const meta = $('.moment-meta', card);
  const signature = `${name}|${displayPerson?.avatar || ''}`;
  if (meta.dataset.person === signature) return;
  meta.dataset.person = signature;
  $('.moment-profile-link', meta)?.setAttribute?.('aria-label', `Xem trang cá nhân của ${name}`);
  $('strong', meta).textContent = name;
  badges.decorateName($('strong', meta), displayPerson);
  $('.avatar', meta)?.replaceWith(avatar(displayPerson));
}
function momentAuthor(moment, friends = state.friends) {
  if (moment.userId && moment.userId === state.session.user?.id) return state.session.user;
  return resolveSocialIdentity({ id: moment.userId, name: moment.userName, avatar: moment.avatar }, friends);
}
function renderWelcomeHome(target) {
  const welcome = element('div', 'welcome-home');
  const halo = element('div', 'welcome-halo');
  halo.setAttribute('aria-hidden', 'true');
  halo.append(icon('heart'));
  const heading = element('h2', '', 'Giữ một chút '); heading.append(element('span', '', 'của hôm nay.'));
  const intro = element('p', 'welcome-intro', 'Một tấm ảnh, vài lời nhắn. Chia sẻ những điều bé xíu với những người bạn thương.');
  const actions = element('div', 'welcome-actions');
  const connect = element('button', 'button primary', 'Kết nối Locket');
  connect.type = 'button';
  connect.append(icon('arrow'));
  connect.addEventListener('click', openLogin);
  const camera = element('button', 'button secondary', 'Mở camera');
  camera.type = 'button';
  camera.prepend(icon('camera'));
  camera.addEventListener('click', () => navigate('camera'));
  actions.append(connect, camera);
  const features = element('div', 'welcome-features');
  for (const [name, description, iconName] of [
    ['Camera', 'Chụp điều bạn đang thấy', 'camera'],
    ['Photobooth', 'Bốn ảnh, một câu chuyện', 'grid'],
    ['Lời nhắn', 'Thêm vài lời cho khoảnh khắc', 'chat'],
  ]) {
    const feature = element('div', 'welcome-feature');
    feature.append(icon(iconName), element('strong', '', name), element('span', '', description));
    features.append(feature);
  }
  const note = element('p', 'welcome-note', 'Ảnh ở lại trên thiết bị cho đến khi bạn chọn gửi.');
  note.prepend(icon('lock'));
  const copy = element('div', 'welcome-copy');
  copy.append(halo, element('p', 'eyebrow', 'GẦN NHAU TỪ NHỮNG ĐIỀU NHỎ'), heading, intro, actions, note);
  const artwork = element('div', 'welcome-art');
  artwork.setAttribute('aria-hidden', 'true');
  for (const variant of ['dawn', 'dusk', 'close']) {
    const print = element('div', `welcome-print welcome-print--${variant}`);
    if (variant === 'close') print.append(icon('heart'));
    artwork.append(print);
  }
  artwork.append(element('span', 'welcome-art-caption', 'Những điều bé xíu.'));
  welcome.append(copy, artwork, features);
  target.replaceChildren(welcome);
}
function renderFeed() {
  streak.sync();
  const target = $('#feed-content');
  const guest = !state.session.authenticated;
  $('#page-feed').classList.toggle('guest-home', guest);
  gallery.sync(guest);
  $('#refresh-feed').hidden = guest;
  $('#feed-summary').textContent = '';
  renderFeedProgress();
  if (guest) return renderWelcomeHome(target);
  // Search only hides cards, so keep drafts and listeners until a row leaves the feed.
  const retained = new Set([...state.moments, ...state.feedBuffer].map(feedMomentKey));
  for (const key of feedCards.keys()) if (!retained.has(key)) discardFeedCard(key);
  if (!state.moments.length) gallery.close(false);
  if (state.feedError && !state.moments.length) return emptyState(target, { title: 'Khoảnh khắc chưa đến.', text: state.feedError, iconName: 'image', action: 'Thử lại', onAction: () => loadFeed(state.feedPagingBlocked || !state.feedLoaded, state.feedLoaded && !state.feedPagingBlocked) });
  if (!state.moments.length) return emptyState(target, { title: state.feedPerson ? 'Chưa có ảnh của người này.' : 'Một album còn để ngỏ.', text: canLoadMoreFeed() ? 'Chọn “Tải thêm ảnh cũ” để tìm tiếp.' : state.feedPerson ? 'Locket chưa trả về ảnh được chia sẻ bởi người này trong lịch sử bạn có quyền xem.' : 'Máy chủ Locket chưa trả về khoảnh khắc. Hãy bắt đầu bằng một tấm ảnh hôm nay.', iconName: 'image', action: 'Về camera', onAction: () => navigate('camera') });
  let imageIndex = 0;
  // Index once per render so newly fetched profiles are visible immediately.
  const friendsById = new Map();
  for (const friend of state.friends) {
    const id = friend.id || friend.uid || friend.userId;
    if (!friendsById.has(id)) friendsById.set(id, friend);
  }
  const visible = filterMoments(state, moment => momentAuthor(moment, friendsById), new Date(), safeUrl);
  $('#feed-summary').textContent = feedBrowseActive()
    ? [visible.length, state.moments.length].join(' / ') + ' khoảnh khắc đã tải'
    : visible.length + ' khoảnh khắc';
  const nodes = visible.map(moment => {
    const key = feedMomentKey(moment);
    const cached = feedCards.get(key);
    const content = [moment.imageUrl, moment.videoUrl, moment.caption, moment.createdAt];
    if (cached?.momentContent?.every((value, index) => value === content[index])) {
      if (cached.feedImage) setFeedImagePriority(cached.feedImage, imageIndex++);
      updateMomentAuthor(cached, moment, friendsById); return cached;
    }
    if (cached) discardFeedCard(key);
    const card = element('article', 'moment'); card.momentContent = content;
    const imageUrl = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(moment.imageUrl || '') ? moment.imageUrl : safeUrl(moment.imageUrl);
    const videoUrl = safeUrl(moment.videoUrl);
    const mediaWrap = element('div', 'moment-media-wrap');
    if (videoUrl) {
      const media = document.createElement('video'); media.className = 'moment-media'; media.src = videoUrl; if (imageUrl) media.poster = imageUrl; media.controls = true; media.playsInline = true; media.preload = 'none'; media.setAttribute('aria-label', moment.caption || 'Video khoảnh khắc'); mediaWrap.append(media);
    } else if (imageUrl) {
      const media = document.createElement('img'); media.className = 'moment-media'; media.alt = moment.caption || 'Khoảnh khắc từ Locket';
      setFeedImagePriority(media, imageIndex++); media.referrerPolicy = 'no-referrer';
      media.src = imageUrl; card.feedImage = media; mediaWrap.append(media);
    } else { const placeholder = element('div', 'moment-media moment-no-media'); placeholder.append(icon('image')); mediaWrap.append(placeholder); }
    const body = element('div', 'moment-body');
    const meta = element('header', 'moment-meta');
    const self = moment.userId === state.session.user?.id;
    if (self && imageUrl && !videoUrl) {
      mediaWrap.setAttribute('role', 'button'); mediaWrap.tabIndex = 0;
      mediaWrap.setAttribute('aria-label', 'Mở khoảnh khắc của bạn');
      mediaWrap.addEventListener('click', () => account.openMoment(moment));
      mediaWrap.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); account.openMoment(moment); }
      });
    }
    const author = momentAuthor(moment, friendsById);
    const authorName = author.name || author.username || (self ? 'Bạn' : 'Bạn Locket');
    const person = element('span', 'moment-author');
    const time = element('time', '', dateLabel(moment.createdAt));
    if (moment.createdAt) time.dateTime = moment.createdAt;
    meta.dataset.person = `${authorName}|${author.avatar || ''}`;
    person.append(badges.decorateName(element('strong', '', authorName), author), time);
    const profileLink = element('button', 'moment-profile-link profile-link'); profileLink.type = 'button';
    profileLink.setAttribute('aria-label', `Xem trang cá nhân của ${authorName}`);
    profileLink.disabled = !author.id;
    profileLink.append(avatar(author), person);
    profileLink.addEventListener('click', () => account.openProfile(momentAuthor(moment)));
    meta.append(profileLink);
    card.prepend(meta);
    if (moment.caption) body.append(element('p', 'moment-caption', moment.caption));
    mediaWrap.append(body); card.append(mediaWrap); social.enhanceMoment(card, moment); dailyFeatures?.enhanceMoment(card, moment); feedCards.set(key, card); return card;
  });
  if (!visible.length) {
    gallery.close(false);
    return emptyState(target, { title: 'Không có kết quả', iconName: 'find',
      text: canLoadMoreFeed() ? 'Thử đổi bộ lọc hoặc tải thêm ảnh cũ.' : 'Thử tìm tên, lời nhắn hoặc khoảng ngày khác.' });
  }
  if (state.feedError) nodes.unshift(element('p', 'data-warning', state.feedError));
  reconcileFeedNodes(target, nodes);
  gallery.update(nodes.filter(node => node.momentContent));
}
// MOMENT_DELETE_SYNC_BEGIN
function removeOwnMoment(momentId) {
  if (!state.session.authenticated || !momentId) return;
  deletedMomentIds.add(momentId);
  for (const key of ['moments', 'feedBuffer', 'publishedMoments']) state[key] = state[key].filter(moment => moment.id !== momentId);
  for (const [key, card] of feedCards) if (key === momentId) { card.remove(); feedCards.delete(key); }
  account.removeOwnMoment(momentId);
  streak.removeOwnMoment(momentId);
  renderFeed();
}
// MOMENT_DELETE_SYNC_END
// FEED_LOADING_BEGIN
function resetFeedPaging({ preserveMoments = false } = {}) {
  feedController?.abort(); feedRequestId++;
  if (!preserveMoments) {
    for (const key of feedCards.keys()) discardFeedCard(key);
    state.moments = [];
  }
  loadedFeedPages.clear();
  state.feedBuffer = []; state.feedLoaded = preserveMoments && state.feedLoaded; state.feedLoading = false;
  state.feedError = ''; state.cursor = null; state.hasMore = false; state.feedPagingBlocked = false; state.feedLastLoadedAt = 0;
  state.feedPhase = state.feedPerson || state.feedScope === 'history' ? 'history' : 'latest';
}
async function loadFeed(force = false, append = false) {
  if (!state.session.authenticated) { renderFeed(); return; }
  if (force) resetFeedPaging({ preserveMoments: true });
  if (state.feedLoading && !force) return;
  if (state.feedLoaded && !force && !append) return renderFeed();
  if (append && state.feedBuffer.length) {
    const batch = takeFeedBatch(state.moments, state.feedBuffer);
    state.moments = batch.moments; state.feedBuffer = batch.buffer; renderFeed(); scheduleFeedScroll(); return;
  }
  if (append && state.feedPagingBlocked) return;
  const person = state.feedPerson, scope = state.feedScope, sessionToken = state.session.csrfToken;
  let page = nextFeedPage({ scope, person, phase: state.feedPhase, hasMore: state.hasMore, cursor: state.cursor }, append);
  if (!page) return;
  const revision = ++feedRequestId;
  feedController = new AbortController();
  state.feedLoading = true; state.feedError = '';
  renderFeedProgress();
  if (!append && !state.moments.length) loadingState($('#feed-content'), 'Đang tải khoảnh khắc…');
  const existing = append ? state.moments : [];
  let pending = append ? state.feedBuffer : [];
  // The first history page can overlap the latest feed. Continue past duplicate
  // pages within this batch, while limiting both visible rows and network work.
  const maxPages = append && !feedBrowseActive() ? 4 : 1;
  try {
    for (let pages = 0; page && pages < maxPages; pages++) {
      const pageKey = `${person}|${page.phase}|${page.cursor || 'first'}`;
      if (loadedFeedPages.has(pageKey)) {
        state.feedPagingBlocked = true;
        state.feedError = 'Locket trả lại mốc đã tải. Bấm làm mới để bắt đầu lại.';
        break;
      }
      const params = new URLSearchParams();
      params.set('limit', String(FEED_PAGE_SIZE));
      if (page.cursor) params.set('cursor', page.cursor);
      if (person) params.set('userId', person);
      const endpoint = page.phase === 'history' ? '/api/history' : '/api/feed';
      const data = await api(`${endpoint}${params.size ? `?${params}` : ''}`, undefined, { signal: feedController.signal });
      if (revision !== feedRequestId || !state.session.authenticated || state.session.csrfToken !== sessionToken || state.feedPerson !== person || state.feedScope !== scope) return;
      badges.load((data.moments || []).map(moment => moment.userId));
      const moments = Array.isArray(data.moments) ? data.moments.filter(moment => !deletedMomentIds.has(moment.id)) : [];
      if (state.friendsLoaded && fillFriendProfiles(moments)) {
        renderFriends(); social.render(); updateFeedPeople(); streak.sync();
      }
      const confirmedIds = new Set(moments.map(feedMomentKey));
      state.publishedMoments = (state.publishedMoments || []).filter(moment => {
        if (!confirmedIds.has(feedMomentKey(moment))) return true;
        discardFeedCard(feedMomentKey(moment));
        return false;
      });
      loadedFeedPages.add(pageKey);
      pending = mergeFeedMoments(pending, moments.filter(moment => !person || moment.userId === person));
      // A read started before publication may not contain the committed post yet.
      const published = (state.publishedMoments || []).filter(moment => !person || moment.userId === person);
      const batch = takeFeedBatch(append ? mergeFeedMoments(published, existing.filter(moment => !deletedMomentIds.has(moment.id))) : [], [], mergeFeedMoments(published, pending.filter(moment => !deletedMomentIds.has(moment.id))), person);
      state.moments = batch.moments; state.feedBuffer = batch.buffer;
      state.feedPhase = page.phase;
      const nextCursor = typeof data.cursor === 'string' && data.cursor ? data.cursor : null;
      const repeatedCursor = nextCursor && (nextCursor === page.cursor || loadedFeedPages.has(`${person}|${page.phase}|${nextCursor}`));
      state.feedPagingBlocked = !!data.hasMore && (!nextCursor || !!repeatedCursor);
      state.cursor = state.feedPagingBlocked ? null : nextCursor;
      state.hasMore = !!data.hasMore && !!state.cursor;
      state.feedLoaded = true; state.feedLastLoadedAt = Date.now();
      state.feedError = state.feedPagingBlocked ? 'Locket chưa trả về mốc ảnh tiếp theo hợp lệ. Bấm làm mới để thử lại.' : '';
      if (state.feedPagingBlocked || feedBrowseActive() || state.page !== 'feed' || document.visibilityState === 'hidden'
        || state.moments.length - existing.length >= FEED_PAGE_SIZE) break;
      page = nextFeedPage({ scope, person, phase: state.feedPhase, hasMore: state.hasMore, cursor: state.cursor }, true);
    }
  } catch (error) {
    if (revision !== feedRequestId || error.name === 'AbortError' || !state.session.authenticated || state.session.csrfToken !== sessionToken || state.feedPerson !== person || state.feedScope !== scope) return;
    state.feedError = message(error);
  } finally {
    if (revision === feedRequestId) {
      state.feedLoading = false; renderFeed();
      // Fill a short viewport, but stop chaining pages that add no new photos.
      if (!append || state.moments.length > existing.length) scheduleFeedScroll();
    }
  }
}
function selectFeedPerson(userId, { navigateToFeed = false } = {}) {
  state.feedPerson = userId || '';
  updateFeedPeople();
  resetFeedPaging();
  if (navigateToFeed) { $('.feed-options').open = true; navigate('feed'); }
  else loadFeed();
}
// FEED_LOADING_END

// FEED_INFINITE_SCROLL_BEGIN
let feedScrollFrame;
function scheduleFeedScroll() {
  if (feedScrollFrame !== undefined) return;
  feedScrollFrame = window.requestAnimationFrame(() => {
    feedScrollFrame = undefined;
    if (state.page !== 'feed' || !state.session.authenticated || document.visibilityState === 'hidden'
      || state.feedLoading || state.feedError || state.feedPagingBlocked || feedBrowseActive()
      || !canLoadMoreFeed()) return;
    const end = $('#feed-sentinel').getBoundingClientRect();
    if (end.top <= window.innerHeight + 600) loadFeed(false, true);
  });
}
function watchFeedScroll() {
  window.addEventListener('resize', scheduleFeedScroll);
  document.addEventListener('visibilitychange', scheduleFeedScroll);
  if (typeof IntersectionObserver === 'function') {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) scheduleFeedScroll();
    }, { rootMargin: '0px 0px 600px 0px' });
    observer.observe($('#feed-sentinel'));
  } else {
    window.addEventListener('scroll', scheduleFeedScroll, { passive: true });
    $('.main-area')?.addEventListener('scroll', scheduleFeedScroll, { passive: true });
  }
}
// FEED_INFINITE_SCROLL_END

let cameraRequestVersion = 0;
function requireAuthenticatedCapture() {
  if (state.session.authenticated) return true;
  studioMessage('Đăng nhập Locket để chụp hoặc tải ảnh lên.', true);
  openLogin();
  return false;
}
function stopCamera() {
  cameraRequestVersion++;
  state.captureCancelled = true;
  cameraZoom.detach(); cameraPixelPreview.stop();
  state.stream?.getTracks().forEach(track => track.stop()); state.stream = null; video.srcObject = null;
  document.body.dataset.cameraActive = 'false';
  captureLight?.clearCountdown();
}
function restoreCameraPreview() {
  const tracks = state.stream?.getVideoTracks?.();
  const live = tracks ? tracks.some(track => track.readyState === 'live') : !!state.stream;
  if (!live || !state.session.authenticated || state.page !== 'camera') return false;
  video.srcObject = state.stream;
  video.hidden = false; canvas.hidden = true;
  cameraPixelPreview.start();
  $('#viewfinder-empty').hidden = true; $('#retake').hidden = true;
  $('#switch-camera').disabled = false; $('#shutter').disabled = false;
  $('#viewfinder-label').textContent = state.mode === 'booth' ? `${boothShotCount()} LITTLE MOMENTS` : 'LOCKETQMST';
  applyFilter(); cameraZoom.refresh(); updatePublish(); studioMessage();
  return true;
}
async function cameraFacing(stream, requested) {
  const track = stream.getVideoTracks?.()[0];
  const facing = track?.getSettings?.().facingMode;
  if (facing === 'user' || facing === 'environment') return facing;
  if (/back|rear|environment|sau/i.test(track?.label || '')) return 'environment';
  if (/front|user|facetime|trước/i.test(track?.label || '')) return 'user';
  // Desktop webcams often omit facingMode entirely, even when the browser
  // accepts an environment preference. A single unnamed camera is a webcam.
  try {
    const devices = await navigator.mediaDevices.enumerateDevices?.();
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!mobile && devices?.filter(device => device.kind === 'videoinput').length === 1) return 'user';
  } catch { /* Camera permission can work even when device enumeration fails. */ }
  return requested;
}
async function toggleCamera() {
  if (state.cameraOpening || state.processing) return false;
  return startCamera(true, state.facing === 'user' ? 'environment' : 'user');
}
async function startCamera(restart = false, requestedFacing = state.facing) {
  restart = restart === true;
  if (state.cameraOpening || state.processing) return false;
  if (!requireAuthenticatedCapture()) return false;
  if (!restart && restoreCameraPreview()) return true;
  if (!navigator.mediaDevices?.getUserMedia) { studioMessage('Trình duyệt chưa hỗ trợ camera ở địa chỉ này. Bạn có thể chọn ảnh từ máy.', true); return false; }
  requestedFacing = requestedFacing === 'user' ? 'user' : 'environment';
  const preferredFacing = requestedFacing;
  state.cameraOpening = true;
  studioMessage('Đang mở camera…');
  $('#start-camera').disabled = $('#switch-camera').disabled = $('#shutter').disabled = true;
  // Release every old track before asking Safari/Chrome for the other camera.
  stopCamera();
  const revision = cameraRequestVersion;
  let pendingStream;
  const current = () => revision === cameraRequestVersion && state.page === 'camera' && state.session.authenticated;
  const open = facingMode => navigator.mediaDevices.getUserMedia({ video: { facingMode, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false });
  try {
    try {
      pendingStream = await open(restart ? { exact: requestedFacing } : { ideal: requestedFacing });
    } catch (error) {
      if (!current() || !['NotFoundError', 'OverconstrainedError'].includes(error.name)) throw error;
      requestedFacing = requestedFacing === 'environment' ? 'user' : 'environment';
      pendingStream = await open({ ideal: requestedFacing });
    }
    const stream = pendingStream;
    if (!current()) { stream.getTracks().forEach(track => track.stop()); return false; }
    const facing = await cameraFacing(stream, requestedFacing);
    if (!current()) { stream.getTracks().forEach(track => track.stop()); return false; }
    state.facing = facing;
    state.stream = stream; video.srcObject = stream;
    await video.play();
    if (!current()) { stream.getTracks().forEach(track => track.stop()); return false; }
    await cameraZoom.attach(stream);
    if (!current()) { stream.getTracks().forEach(track => track.stop()); return false; }
    video.classList.toggle('back-camera', state.facing === 'environment');
    state.original = null;
    if (state.boothRetakeIndex === null) studio.clearSource({ preserveSettings: true });
    closeDecoration(); $('.filter-row').hidden = true;
    canvas.hidden = true; video.hidden = false; cameraZoom.refresh(); cameraPixelPreview.start(); $('#viewfinder-empty').hidden = true; $('#retake').hidden = true;
    $('#shutter-label').textContent = state.boothRetakeIndex !== null
      ? `CHỤP LẠI KHUNG ${state.boothRetakeIndex + 1}`
      : state.mode === 'booth' ? `${boothShotCount()} KHUNG HÌNH, MỘT CÂU CHUYỆN` : 'MỘT LẦN CHẠM, MỘT KỶ NIỆM';
    applyFilter(); updatePublish();
    studioMessage(restart && facing !== preferredFacing ? `Thiết bị hiện chỉ mở được camera ${facing === 'environment' ? 'sau' : 'trước'}.` : ''); return true;
  } catch (error) {
    pendingStream?.getTracks().forEach(track => track.stop());
    if (!current()) return false;
    stopCamera();
    video.hidden = true; canvas.hidden = !state.original; $('#viewfinder-empty').hidden = !!state.original;
    const errors = { NotAllowedError: 'Camera chưa được cấp quyền. Cho phép camera trong trình duyệt hoặc chọn ảnh từ máy.', NotFoundError: 'Không tìm thấy camera. Bạn vẫn có thể chọn ảnh từ máy.', NotReadableError: 'Camera đang bận hoặc không mở được. Đóng ứng dụng đang dùng camera rồi thử lại.', OverconstrainedError: 'Camera chưa dùng được với cấu hình này. Bạn có thể chọn ảnh từ máy.' };
    studioMessage(errors[error.name] || 'Chưa mở được camera. Bạn có thể chọn ảnh từ máy.', true); return false;
  } finally {
    state.cameraOpening = false;
    $('#start-camera').disabled = state.processing;
    $('#switch-camera').disabled = state.processing || !state.stream || state.page !== 'camera';
    $('#shutter').disabled = state.processing || !!state.original || state.page !== 'camera';
  }
}
function squareSource(source) {
  const width = source.videoWidth || source.naturalWidth || source.width;
  const height = source.videoHeight || source.naturalHeight || source.height;
  if (!width || !height) throw new Error('Ảnh chưa sẵn sàng. Bạn thử lại nhé.');
  const { x, y, side } = cameraSquareCrop(width, height, source === video ? cameraZoom.cropZoom() : 1);
  const result = document.createElement('canvas'); result.width = 1024; result.height = 1024;
  const context = result.getContext('2d');
  if (source === video && state.facing === 'user') {
    context.save();
    context.translate(1024, 0);
    context.scale(-1, 1);
    context.drawImage(source, x, y, side, side, 0, 0, 1024, 1024);
    context.restore();
  } else context.drawImage(source, x, y, side, side, 0, 0, 1024, 1024);
  return result;
}
function syncCameraFilter(settings) {
  state.filter = settings.preset;
  video.dataset.filter = settings.preset;
  video.style.filter = buildFilter(settings);
  captureLight.setFilter(video.style.filter);
}
function applyFilter() {
  studio.setPreset(state.filter);
  syncCameraFilter(studio.getSettings());
}
// BOOTH_RENDERING_BEGIN
let boothLabelPreviewTimer;
function boothShotCount() { return selectedBoothAsset?.windows?.length || 4; }
function composeCurrentPhotobooth(frames = state.boothFrames) {
  if (selectedBoothAsset && selectedBoothImage) return composePhotoboothAsset(frames, { image: selectedBoothImage, windows: selectedBoothAsset.windows });
  return composePhotobooth(frames, { layout: state.boothLayout, theme: state.boothTheme, label: state.boothLabel });
}
const boothSampleFrames = [];
let boothThemePreviewLayout = '';
const boothThemePreviews = new Map();
function renderBoothThemes() {
  if ($('#booth-theme-library').hidden) return;
  if ($('#booth-theme-grid').hidden) { updateBoothThemeStatus(); return; }
  if (!boothSampleFrames.length) {
    const palettes = [['#f5dfbc', '#789d81'], ['#e8d2d6', '#a17f94'], ['#cedce3', '#6a89a4'], ['#ece6c2', '#a5a260']];
    for (const [sky, hill] of palettes) {
      const sample = document.createElement('canvas'); sample.width = 256; sample.height = 256;
      const context = sample.getContext('2d'); context.fillStyle = sky; context.fillRect(0, 0, 256, 256);
      context.fillStyle = '#fffbeb'; context.beginPath(); context.arc(185, 65, 27, 0, Math.PI * 2); context.fill();
      context.fillStyle = hill; context.beginPath(); context.moveTo(0, 256); context.lineTo(0, 185); context.lineTo(92, 103); context.lineTo(189, 208); context.lineTo(256, 156); context.lineTo(256, 256); context.closePath(); context.fill();
      boothSampleFrames.push(sample);
    }
  }
  const grid = $('#booth-theme-grid');
  const previewLayoutChanged = boothThemePreviewLayout !== state.boothLayout;
  const orderedThemes = frameFavorites.order('theme', PHOTOBOOTH_THEMES);
  for (const theme of orderedThemes) {
    let entry = boothThemePreviews.get(theme.id);
    if (!entry) {
      const button = element('button', 'booth-theme-card'); button.type = 'button';
      button.dataset.theme = theme.id; button.setAttribute('aria-label', `Khung PTB ${theme.name}`);
      button.append(element('span', 'booth-theme-name', theme.name));
      button.addEventListener('click', () => {
        if (theme.id !== 'original' && state.session.features?.photoboothFrames !== true) return notify('Đăng nhập để dùng khung Photobooth.');
        state.boothTheme = theme.id;
        for (const entry of boothThemePreviews.values()) entry.button.setAttribute('aria-pressed', String(entry.button === button));
        updateBoothThemeStatus(); updatePhotoboothPreview();
      });
      const card = element('div', 'frame-favorite-card booth-theme-favorite-card'); card.dataset.theme = theme.id;
      const favorite = createFrameFavoriteButton({ kind: 'theme', id: theme.id, name: theme.name, notify,
        onChange: renderBoothThemes });
      card.append(button, favorite.button);
      entry = { button, card, favorite, preview: null }; boothThemePreviews.set(theme.id, entry);
    }
    entry.favorite.sync();
    entry.button.disabled = state.processing || theme.id !== 'original' && state.session.features?.photoboothFrames !== true;
    entry.button.setAttribute('aria-pressed', String(theme.id === state.boothTheme));
    if (previewLayoutChanged || !entry.preview) {
      const preview = composePhotobooth(boothSampleFrames, { layout: state.boothLayout, theme: theme.id, label: 'four little moments', size: 256 });
      preview.className = 'booth-theme-preview'; preview.setAttribute('aria-hidden', 'true');
      if (entry.preview) entry.preview.replaceWith(preview); else entry.button.prepend(preview);
      entry.preview = preview;
    }
  }
  const cards = orderedThemes.map(theme => boothThemePreviews.get(theme.id).card);
  if (cards.some((card, index) => grid.children[index] !== card)) {
    const focused = document.activeElement;
    grid.replaceChildren(...cards);
    if (focused && cards.some(card => card.contains(focused))) focused.focus({ preventScroll: true });
  }
  boothThemePreviewLayout = state.boothLayout;
  updateBoothThemeStatus();
}
function clearPendingImport() {
  boothPendingFiles = [];
  $('#image-input').value = '';
  updateBoothThemeStatus();
}
function updateBoothThemeStatus() {
  const name = selectedBoothAsset?.name || 'Bố cục cơ bản';
  const frameButton = $('#choose-booth-frame');
  const frameStatus = $('#booth-frame-status');
  if (frameButton) frameButton.classList.toggle('has-selection', !!selectedBoothAsset);
  if (frameStatus) frameStatus.textContent = selectedBoothAsset
    ? `${selectedBoothAsset.name} · ${boothShotCount()} ảnh`
    : state.session.features?.photoboothFrames === true ? 'Chọn mẫu để bắt đầu' : 'Đăng nhập để dùng toàn bộ khung ảnh';
  const required = boothShotCount(), selected = typeof boothPendingFiles === 'undefined' ? 0 : boothPendingFiles.length;
  $('#import-booth-photos').lastChild.textContent = selected
    ? `Thêm ảnh · ${selected}/${required}`
    : `Chọn ${required} ảnh để ghép`;
  const importStatus = $('#booth-import-status');
  if (importStatus) importStatus.textContent = selected
    ? `Đã chọn ${selected}/${required} ảnh. Chọn thêm ${required - selected} ảnh nữa để ghép.`
    : `Mẫu này cần ${required} ảnh. Chọn đủ ${required} ảnh cùng lúc hoặc chọn lần lượt.`;
  const welcomeImport = $('#capture-import-feedback'), welcomeCount = $('#capture-import-count');
  if (welcomeImport) welcomeImport.hidden = state.mode !== 'booth' || selected === 0 || state.processing;
  if (welcomeCount) welcomeCount.textContent = 'Đã chọn ' + selected + '/' + required + ' ảnh. Chọn thêm để ghép.';
  const clearImport = $('#clear-booth-import');
  if (clearImport) clearImport.hidden = selected === 0 || state.processing;
  if (state.mode === 'booth') $('#tool-frame-value').textContent = selectedBoothAsset?.name || 'Chọn khung PTB';
  const layout = selectedBoothAsset ? `${boothShotCount()} ảnh` : state.boothLayout === 'grid' ? 'Lưới 2 × 2' : 'Dải phim 4 ảnh';
  const captured = state.boothFrames.filter(Boolean).length;
  $('#booth-theme-selected').textContent = `${name} · ${layout} · ${selected ? 'Đang chọn bộ ảnh mới' : captured === required ? 'Đã áp dụng vào ảnh' : captured ? `${captured}/${required} ảnh` : 'Sẵn sàng chụp'}`;
  $('#booth-label').disabled = state.processing || state.boothTheme === 'original';
}
function renderBoothReview() {
  updateBoothThemeStatus();
  $$('[data-booth-layout]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.boothLayout === state.boothLayout)));
  boothWorkspace?.render();
}
function updatePhotoboothPreview({ review = false } = {}) {
  clearTimeout(boothLabelPreviewTimer); boothLabelPreviewTimer = undefined;
  if (state.boothFrames.length !== boothShotCount() || !state.original) return;
  const composed = composeCurrentPhotobooth();
  state.original = composed; studio.setSource(composed, { preserveSettings: true }); updatePublish();
  if (review) renderBoothReview(); else updateBoothThemeStatus();
}
function scheduleBoothLabelPreview() {
  clearTimeout(boothLabelPreviewTimer); boothLabelPreviewTimer = undefined;
  if (state.boothFrames.length === boothShotCount() && state.original) boothLabelPreviewTimer = setTimeout(updatePhotoboothPreview, 140);
}
function flushBoothPreview() {
  if (boothLabelPreviewTimer !== undefined) updatePhotoboothPreview();
}
// BOOTH_RENDERING_END
function showPhoto(original, { preserveSettings = true, keepCamera = false } = {}) {
  cameraPixelPreview.stop();
  state.original = original; studio.setSource(original, { preserveSettings }); studio.setPreset(state.filter);
  closeDecoration(); $('.filter-row').hidden = true;
  canvas.hidden = false; video.hidden = true; $('#viewfinder-empty').hidden = true; $('#retake').hidden = false;
  $('#shutter').disabled = true; $('#switch-camera').disabled = true;
  if (!keepCamera) stopCamera();
  updatePublish();
  $('#viewfinder-label').textContent = state.mode === 'booth' ? `${boothShotCount()} LITTLE MOMENTS` : 'YOUR LITTLE MOMENT';
  studioMessage('Thêm lời nhắn, lưu về máy hoặc gửi đến bạn bè.');
  // Keep the photo and its retake button below the sticky header after scrolling.
  if (state.mode === 'photo') $('#viewfinder')?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
}
function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
async function countdown(seconds, shot = 1, total = 1) {
  if (state.mode === 'booth') $('#viewfinder')?.scrollIntoView?.({ block:'nearest', behavior:'instant' });
  const end = performance.now() + seconds * 1000;
  try {
    while (performance.now() < end) {
      if (state.captureCancelled) throw new Error('Đã huỷ hẹn giờ. Nhấn chụp khi bạn sẵn sàng.');
      if (!state.stream) throw new Error('Camera đã dừng. Bật lại camera để chụp tiếp.');
      captureLight.setCountdown((end - performance.now()) / 1000, { duration: seconds, shot, total });
      await wait(Math.min(100, Math.max(1, end - performance.now())));
    }
    if (state.captureCancelled) throw new Error('Đã huỷ hẹn giờ. Nhấn chụp khi bạn sẵn sàng.');
  } finally { captureLight.clearCountdown(); }
}
async function capture() {
  if (!requireAuthenticatedCapture()) return;
  if (!state.stream || state.cameraOpening || state.processing) return;
  state.captureCancelled = false; state.processing = true; setProcessing(true);
  const revision = cameraRequestVersion, sessionToken = state.session.csrfToken;
  const currentSession = () => state.session.authenticated && state.session.csrfToken === sessionToken;
  const ensureActive = () => {
    if (state.captureCancelled) throw new Error('Đã huỷ hẹn giờ. Nhấn chụp khi bạn sẵn sàng.');
    if (!currentSession() || state.page !== 'camera' || revision !== cameraRequestVersion || !state.stream) throw new Error('Camera đã dừng. Bật lại camera để chụp tiếp.');
  };
  $('#cancel-booth-capture').hidden = state.mode !== 'booth';
  $('#cancel-booth-capture').textContent = 'Huỷ chụp';
  try {
    await cameraZoom.ready();
    ensureActive();
    let photo;
    if (state.boothRetakeIndex !== null && state.boothFrames.length === boothShotCount()) {
      await countdown(state.boothDelay, state.boothRetakeIndex + 1, boothShotCount());
      ensureActive();
      const flash = captureLight.flash();
      const frame = squareSource(video);
      await flash;
      ensureActive();
      state.boothFrames[state.boothRetakeIndex] = frame; state.selectedBoothCell = state.boothRetakeIndex; state.boothRetakeIndex = null;
      photo = composeCurrentPhotobooth();
      showPhoto(photo, { preserveSettings: true, keepCamera: true }); renderBoothReview();
    } else if (state.mode === 'booth') {
      const shotCount = boothShotCount();
      const existing = Array.from({ length: shotCount }, (_, index) => state.boothFrames[index] || null);
      const frames = existing.every(Boolean) ? Array(shotCount).fill(null) : existing;
      let firstShot = true;
      for (let i = 0; i < shotCount; i++) {
        if (frames[i]) continue;
        state.selectedBoothCell = i; renderBoothReview();
        studioMessage(`Photobooth · khung ${i + 1}/${shotCount}. Sẵn sàng nhé!`);
        await countdown(firstShot ? state.boothDelay : state.boothInterval, i + 1, shotCount);
        firstShot = false;
        ensureActive();
        const flash = captureLight.flash();
        const frame = squareSource(video);
        await flash;
        ensureActive();
        frames[i] = frame;
        state.boothFrames = [...frames]; state.selectedBoothCell = i;
        renderBoothReview();
      }
      state.boothFrames = frames; state.selectedBoothCell = 0;
      photo = composeCurrentPhotobooth(frames);
      showPhoto(photo, { keepCamera: true }); renderBoothReview();
    } else {
      state.boothFrames = []; state.boothRetakeIndex = null;
      ensureActive();
      const flash = captureLight.flash();
      photo = squareSource(video);
      await flash;
      ensureActive();
      showPhoto(photo, { keepCamera: true }); renderBoothReview();
    }
  } catch (error) { if (currentSession() && state.page === 'camera') studioMessage(message(error), true); }
  finally {
    if (currentSession()) { state.processing = false; setProcessing(false); captureLight.clearCountdown(); $('#cancel-booth-capture').hidden = true; if (state.mode === 'booth') renderBoothReview(); }
  }
}
function setProcessing(active) {
  const cameraBusy = active || state.cameraOpening;
  cameraZoom.setLocked(cameraBusy);
  captureLight.setLocked(cameraBusy);
  $$('.mode-switch button, .filter-chip').forEach(button => { button.disabled = cameraBusy; });
  $$('.booth-theme-card, [data-booth-layout]').forEach(button => { button.disabled = cameraBusy || !!button.dataset.theme && button.dataset.theme !== 'original' && state.session.features?.photoboothFrames !== true; });
  $('#booth-label').disabled = cameraBusy || state.boothTheme === 'original';
  $('#booth-delay').disabled = cameraBusy; $('#booth-interval').disabled = cameraBusy;
  $('#caption').disabled = cameraBusy;
  $('#choose-image').disabled = cameraBusy;
  $('#choose-image-empty').disabled = cameraBusy;
  $('#import-booth-photos').disabled = cameraBusy;
  $('#start-camera').disabled = cameraBusy;
  $('#retake').disabled = cameraBusy;
  $('#switch-camera').disabled = cameraBusy || !state.stream;
  $('#shutter').disabled = active || state.cameraOpening || !!state.original;
  updatePublish(); updateVideoPublish();
}
async function importImage(file) {
  if (!file) return;
  const revision = cameraRequestVersion;
  state.boothFrames = []; state.boothRetakeIndex = null; renderBoothReview();
  if (file.size > 25 * 1024 * 1024) { studioMessage('Chọn ảnh nhỏ hơn 25 MB để chỉnh sửa mượt hơn.', true); return; }
  state.processing = true; setProcessing(true); studioMessage('Đang mở ảnh…');
  let objectUrl;
  try {
    objectUrl = URL.createObjectURL(file);
    const image = new Image(); image.src = objectUrl;
    await image.decode();
    if (!state.session.authenticated || cameraRequestVersion !== revision) return;
    showPhoto(image);
  } catch { studioMessage('Chưa đọc được định dạng ảnh này. Bạn thử JPEG, PNG hoặc WebP nhé.', true); }
  finally { if (objectUrl) URL.revokeObjectURL(objectUrl); state.processing = false; setProcessing(false); $('#image-input').value = ''; }
}
async function importBoothPhotos(files) {
  if (state.processing) return;
  const required = boothShotCount();
  const emptySlots = Array.from({ length: required }, (_, i) => i).filter(i => !state.boothFrames[i]);
  // A partial import fills real empty slots, so the next photo can be duplicated, captured, or uploaded.
  if (!boothPendingFiles.length && files.length < required && files.length <= emptySlots.length) {
    const sessionToken = state.session.csrfToken, revision = cameraRequestVersion;
    for (const [index, file] of files.entries()) {
      if (sessionToken !== state.session.csrfToken || revision !== cameraRequestVersion || state.mode !== 'booth' || state.page !== 'camera') break;
      await boothWorkspace.upload(file, emptySlots[index]);
    }
    return;
  }
  if (files.length === required) boothPendingFiles = [...files];
  else if (boothPendingFiles.length + files.length <= required) boothPendingFiles.push(...files);
  else {
    boothPendingFiles = [];
    const errorText = `Bạn vừa chọn ${files.length} ảnh, mẫu cần ${required}. Hãy chọn lại tối đa ${required} ảnh; có thể chọn lần lượt.`;
    const clearImport = $('#clear-booth-import'); if (clearImport) clearImport.hidden = true;
    renderBoothReview(); const importStatus = $('#booth-import-status'); if (importStatus) importStatus.textContent = errorText;
    studioMessage(errorText, true);
    $('#image-input').value = ''; return;
  }
  if (boothPendingFiles.length < required) {
    renderBoothReview();
    studioMessage(`Đã chọn ${boothPendingFiles.length}/${required} ảnh. Chọn thêm ${required - boothPendingFiles.length} ảnh nữa bằng nút Tải ảnh lên.`);
    $('#image-input').value = ''; return;
  }
  if (boothPendingFiles.some(file => file.size > 25 * 1024 * 1024)) {
    boothPendingFiles = []; renderBoothReview();
    const importStatus = $('#booth-import-status'); if (importStatus) importStatus.textContent = 'Mỗi ảnh cần nhỏ hơn 25 MB. Hãy chọn bộ ảnh khác nhé.';
    studioMessage('Mỗi ảnh cần nhỏ hơn 25 MB. Hãy chọn bộ ảnh khác nhé.', true);
    $('#image-input').value = ''; return;
  }
  const selectedFiles = boothPendingFiles; state.processing = true; setProcessing(true); updateBoothThemeStatus(); studioMessage(`Đang ghép ${required} khoảnh khắc…`);
  const frames = [];
  try {
    for (const file of selectedFiles) {
      const objectUrl = URL.createObjectURL(file);
      try {
        const image = new Image(); image.src = objectUrl;
        await image.decode();
        if (!state.session.authenticated || selectedFiles !== boothPendingFiles) return;
        frames.push(squareSource(image));
      }
      finally { URL.revokeObjectURL(objectUrl); }
    }
    state.boothFrames = frames; state.boothRetakeIndex = null; state.selectedBoothCell = 0;
    boothPendingFiles = []; const importStatus = $('#booth-import-status'); if (importStatus) importStatus.textContent = 'Đã ghép xong. Bạn có thể xem lại từng ảnh và lưu thành phẩm.';
    showPhoto(composeCurrentPhotobooth()); renderBoothReview();
    studioMessage('Đã ghép xong. Bạn có thể xem lại từng ảnh và lưu thành phẩm.');
    // Keep the current page position when imported photos finish loading.
  } catch {
    boothPendingFiles = []; renderBoothReview();
    const importStatus = $('#booth-import-status'); if (importStatus) importStatus.textContent = 'Chưa mở được một trong các ảnh. Thử JPEG, PNG hoặc WebP nhé.';
    studioMessage('Chưa đọc được một trong các ảnh. Bạn thử ảnh JPEG, PNG hoặc WebP nhé.', true);
  }
  finally { state.processing = false; setProcessing(false); updateBoothThemeStatus(); $('#image-input').value = ''; }
}
function syncCaption(text) {
  const input = $('#caption');
  if (input.value !== text) input.value = text;
  $('#caption-count').textContent = `${text.length}/140`;
  const hasCaption = String(!!text.trim());
  if (document.body.dataset.hasCaption !== hasCaption) document.body.dataset.hasCaption = hasCaption;
  $('#tool-caption-value').textContent = text || 'Viết lên ảnh';
  $('#open-decoration').classList.toggle('has-selection', !!text);
}
function updatePublish() {
  document.body.dataset.hasPhoto = String(!!state.original);
  document.body.dataset.cameraActive = String(!!state.stream && !video.hidden);
  document.body.dataset.boothFrame = String(!!selectedBoothAsset);
  $('#booth-options').hidden = true;
  document.body.dataset.cameraBusy = String(state.processing);
  const settings = studio.getSettings();
  syncCaption(settings.text);
  $('#tool-frame-value').textContent = state.mode === 'booth' ? selectedBoothAsset?.name || 'Chọn khung PTB' : settings.frame === 'asset' ? settings.frameAsset.name : settings.frame === 'none' ? 'Chọn khung xinh' : 'Đã chọn khung';
  $('#tool-color-value').textContent = { none: 'Tự nhiên', warm: 'Nắng ấm', film: 'Máy phim', cool: 'Sớm mai', mono: 'Đen trắng', vintage: 'Hoài niệm', fade: 'Mơ màng', vivid: 'Rực rỡ' }[settings.preset] || 'Đã chỉnh màu';
  $$('[data-editor-tab]').forEach(button => {
    const tab = button.dataset.editorTab;
    button.classList.toggle('has-selection', tab === 'decorate' ? !!settings.text : tab === 'stickers' ? !!settings.sticker : tab === 'frames' ? state.mode === 'booth' ? !!selectedBoothAsset : settings.frame !== 'none' : tab === 'color' ? settings.preset !== 'none' : settings.zoom !== 1 || settings.rotation !== 0 || settings.flip);
    button.disabled = state.processing;
  });
  $('#shutter').setAttribute('aria-label', state.stream ? state.mode === 'booth' ? 'Chụp Photobooth' : 'Chụp ảnh' : 'Bật camera');
  syncDecorationPreview();
  boothWorkspace?.sync();
  const available = !!state.original && !state.processing && (state.mode !== 'booth' || boothWorkspace?.isReady());
  $('#download-photo').disabled = !available;
  const supported = !!state.status.capabilities?.publishImage;
  $('#publish-photo').disabled = !available || !state.session.authenticated || !supported;
  $('#publish-photo').title = !state.session.authenticated ? 'Kết nối Locket để gửi ảnh.' : !supported ? 'Đăng ảnh chưa được bật trong bộ kết nối hiện tại.' : '';
  if (state.original && state.session.authenticated && !supported && !state.processing) studioMessage('Bạn có thể lưu ảnh. Đăng lên Locket chưa được bật trong bộ kết nối hiện tại.');
}
// RECORDED_VIDEO_BEGIN
function clearRecordingReview() {
  recordingReviewVersion++;
  videoStudio?.reset();
  const dialog = $('#recording-review-dialog');
  if (dialog.open) dialog.close();
  $('#recorded-video-caption').value = '';
  $('#recorded-video-status').textContent = '';
  updateVideoPublish();
}
function resetRecordedVideo() {
  videoUploadController?.abort();
  videoUploadController = undefined;
  clearRecordingReview();
}
async function importVideo(file, source = 'gallery') {
  if (!file || !state.session.authenticated || state.processing || videoPublishBusy) return;
  if (source === 'recap' ? state.page !== 'profile' || currentMembershipTier() !== 'gold'
    : state.page !== 'camera' || (state.mode === 'booth') !== (source === 'live')) return;
  $('#recording-review-source').textContent = source === 'recap' ? 'QMST RECAP' : source === 'live' ? 'PHOTOBOOTH LIVE' : 'VIDEO TỪ THƯ VIỆN';
  const token = state.session.csrfToken, revision = ++recordingReviewVersion;
  const status = $('#recorded-video-status');
  $('#recorded-video-caption').value = '';
  status.classList.remove('error');
  status.textContent = '';
  const dialog = $('#recording-review-dialog');
  if (!dialog.open) dialog.showModal();
  $('#recording-review-heading').focus();
  updateRecipients();
  if (!state.friendsLoaded) void loadFriends();
  await videoStudio.loadFile(file);
  if (revision !== recordingReviewVersion || !state.session.authenticated || state.session.csrfToken !== token) return;
  updateVideoPublish();
}
function updateVideoPublish() {
  const button = $('#publish-recorded-video');
  if (!button) return;
  const size = state.selectedRecipients.size;
  $('#recorded-video-recipient-summary').textContent = state.recipientMode === 'all' ? `Tất cả bạn bè (${size})` : size ? `${size} người bạn` : 'Chọn người nhận';
  const limit = $('#recorded-video-limit');
  limit.textContent = size > 100 ? `Đang chọn ${size} người. Video hỗ trợ tối đa 100 người nhận. Hãy chọn lại.`
    : !state.status.capabilities?.video ? 'Đăng video chưa được bật trong kết nối hiện tại.' : 'Có thể gửi cho tối đa 100 người bạn.';
  limit.classList.toggle('error', size > 100);
  button.disabled = !videoStudio?.getPrepared() || state.processing || videoPublishBusy || !state.session.authenticated || !state.status.capabilities?.video || !size || size > 100;
  $('#video-studio-root').inert = videoPublishBusy;
  $('#recorded-video-recipients').disabled = videoPublishBusy;
  $('#recorded-video-caption').disabled = videoPublishBusy;
  $('#recording-review-dialog').querySelector('[data-close-dialog]').disabled = videoPublishBusy;
}
async function publishRecordedVideo() {
  const prepared = videoStudio.getPrepared();
  if (!prepared || state.processing || videoPublishBusy) return;
  if (!state.session.authenticated) return openLogin();
  if (!state.status.capabilities?.video) return;
  let sessionToken = state.session.csrfToken;
  const accountId = state.session.user?.id, revision = recordingReviewVersion;
  const sameSession = () => state.session.authenticated && state.session.csrfToken === sessionToken && state.session.user?.id === accountId;
  const currentDraft = () => sameSession() && revision === recordingReviewVersion;
  const status = $('#recorded-video-status'), button = $('#publish-recorded-video');
  let completed = false, writeStarted = false;
  videoPublishBusy = true; state.processing = true; setProcessing(true); updateVideoPublish();
  status.classList.remove('error'); status.textContent = 'Đang kiểm tra phiên đăng nhập…'; button.setAttribute('aria-busy', 'true');
  try {
    const restored = await verifySessionAfterUnauthorized({ required: true });
    if (!restored) return;
    if (restored.user?.id === accountId && state.session === restored) sessionToken = restored.csrfToken;
    if (!currentDraft()) return;
    if (state.recipientMode === 'all' && !state.friendsLoaded) {
      await loadFriends();
      if (!currentDraft()) return;
      if (!state.friendsLoaded || state.friendsError) throw new Error(state.friendsError || 'Chưa tải được danh sách người nhận.');
    }
    const recipients = [...state.selectedRecipients];
    if (!recipients.length || recipients.length > 100) throw new Error('Chọn từ 1 đến 100 người nhận cho video này.');
    const caption = dailyFeatures.composeCaption($('#recorded-video-caption').value);
    const metadata = {
      videoBytes: prepared.blob.size, thumbnailBytes: prepared.thumbnail.size,
      duration: prepared.duration, caption, recipients,
    };
    const controller = new AbortController();
    videoUploadController = controller;
    status.textContent = 'Đang kết nối với Locket…';
    const upload = await api('/api/video/start', metadata, { signal: controller.signal });
    if (!currentDraft()) return;
    const deadline = globalThis.AbortSignal?.timeout?.(15 * 60_000);
    const uploadSignal = deadline && globalThis.AbortSignal?.any
      ? AbortSignal.any([controller.signal, deadline]) : controller.signal;
    await uploadVideoFiles(upload, prepared, {
      signal: uploadSignal,
      onProgress(percent) {
        if (!currentDraft()) return;
        status.textContent = percent === 0 ? 'Đang tải ảnh bìa lên Locket…'
          : percent < 100 ? 'Đang tải video trực tiếp lên Locket…' : 'Đang xác nhận bài đăng…';
      },
    });
    if (!currentDraft()) return;
    // Never retry a publication after an uncertain response.
    writeStarted = true;
    const result = await api('/api/video/publish', { ...metadata, assetId: upload.assetId });
    if (!currentDraft()) return;
    if (result?.published !== true || typeof result.id !== 'string' || !result.id.trim()) throw new Error('Chưa nhận được ID xác nhận video đã đăng. Hãy kiểm tra Locket trước khi gửi lại.');
    completed = true;
    resetRecordedVideo();
    const confirmation = `Đã đăng video lên Locket · ID: ${result.id}${result.sessionWarning ? ` · ${result.sessionWarning}` : ''}`;
    notify(confirmation); studioMessage(confirmation);
    const videoUrl = safeUrl(result.videoUrl);
    if (videoUrl) insertPublishedMoment(result, { image: safeUrl(result.imageUrl), videoUrl, caption });
    else { state.feedLoaded = false; if (state.page === 'feed') void loadFeed(true); }
    streak.refresh({ force: true });
  } catch (error) {
    if (!completed && currentDraft()) {
      const text = message(error);
      const uncertain = writeStarted && (!Number.isInteger(error.status) || error.code === 'PUBLISH_UNCONFIRMED');
      const feedback = uncertain && !/kiểm tra Locket/i.test(text) ? `${text} Chưa xác nhận được video đã đăng. Hãy kiểm tra Locket trước khi gửi lại.` : text;
      status.textContent = feedback; status.classList.add('error');
      status.scrollIntoView?.({ block: 'nearest' });
      notify(feedback, true);
    }
  } finally {
    button.removeAttribute('aria-busy');
    videoUploadController = undefined;
    videoPublishBusy = false; state.processing = false; setProcessing(false); updateRecipients(); updateVideoPublish();
  }
}
// RECORDED_VIDEO_END

// RECIPIENTS_BEGIN
function syncRecipientsWithFriends() {
  const friendIds = new Set(state.friends.map(friend => friend.id));
  if (state.recipientMode === 'all') {
    state.selectedRecipients.clear();
    for (const id of friendIds) state.selectedRecipients.add(id);
  } else {
    for (const id of state.selectedRecipients) if (!friendIds.has(id)) state.selectedRecipients.delete(id);
  }
}
function renderRecipientList() {
  const list = $('#recipient-list');
  if (!state.session.authenticated) { list.replaceChildren(element('p', 'modal-intro', 'Kết nối Locket để chọn bạn bè.')); return; }
  if (state.friendsError) { list.replaceChildren(element('p', 'form-error', state.friendsError)); return; }
  if (!state.friendsLoaded) { list.replaceChildren(element('p', 'modal-intro loading-dots', 'Đang tải bạn bè…')); return; }
  if (!state.friends.length) { list.replaceChildren(element('p', 'modal-intro', 'Chưa có bạn bè để chọn.')); return; }
  list.replaceChildren(...state.friends.map(friend => {
    const label = element('label', 'recipient-option');
    const details = element('span'); details.append(badges.decorateName(element('strong', '', friendDisplayName(friend)), friend)); if (friend.username) details.append(element('small', '', `@${friend.username.replace(/^@/, '')}`));
    const input = document.createElement('input'); input.type = 'checkbox'; input.checked = state.selectedRecipients.has(friend.id); input.value = friend.id;
    input.addEventListener('change', () => { state.recipientMode = 'custom'; input.checked ? state.selectedRecipients.add(friend.id) : state.selectedRecipients.delete(friend.id); updateRecipients(); });
    label.append(avatar(friend), details, input); return label;
  }));
}
function updateRecipients() {
  const size = state.selectedRecipients.size;
  const summary = state.recipientMode === 'all' ? 'Tất cả bạn bè' : size ? `${size} người bạn` : 'Chọn người nhận';
  $('#recipient-summary').textContent = summary;
  const count = $('#recipient-count');
  if (count) count.textContent = state.friendsLoaded && state.friends.length
    ? `Đã chọn ${size}/${state.friends.length} bạn bè` : '';
  $('#select-all-friends').textContent = size && size === state.friends.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả';
  $('#select-all-friends').disabled = !state.friends.length || state.processing;
  const post = $('#publish-selected');
  if (post) {
    post.hidden = Boolean($('#recipients-dialog')?.dataset?.privateShare) || state.page !== 'camera' || !!$('#recording-review-dialog')?.open;
    post.disabled = !state.original || state.processing || !state.session.authenticated || !size || !state.status.capabilities?.publishImage;
  }
  if ($('#recording-review-dialog')?.open) updateVideoPublish();
}
// RECIPIENTS_END
function insertPublishedMoment(result, { image, caption, videoUrl }) {
  const user = state.session.user || {};
  const moment = { id: result.id || `local-${Date.now()}-${state.publishedMoments.length}`,
    userId: user.id, userName: user.name || user.username || 'Bạn', avatar: user.avatar || '',
    imageUrl: image, ...(videoUrl ? { videoUrl } : {}), caption, createdAt: new Date().toISOString() };
  state.publishedMoments = mergeFeedMoments([moment], state.publishedMoments);
  if (!state.feedPerson || state.feedPerson === user.id) {
    state.moments = mergeFeedMoments([moment], state.moments);
    state.feedBuffer = state.feedBuffer.filter(item => feedMomentKey(item) !== feedMomentKey(moment));
    state.feedLastLoadedAt = Date.now();
    renderFeed();
  }
  account.addOwnMoment(moment);
}
async function publish() {
  if (!state.original || state.processing) return;
  if (!state.session.authenticated) return openLogin();
  let sessionToken = state.session.csrfToken;
  const accountId = state.session.user?.id;
  const sameSession = () => state.session.authenticated && state.session.csrfToken === sessionToken;
  state.processing = true; setProcessing(true);
  const button = $('#publish-photo'); const label = button.firstChild;
  const oldLabel = label.textContent;
  let completed = false;
  setPublishProgress('Đang chuẩn bị ảnh', 0);
  try {
    const restored = await verifySessionAfterUnauthorized({ required: true });
    if (!restored) return;
    if (accountId && restored?.user?.id === accountId && state.session === restored) sessionToken = restored.csrfToken;
    if (!sameSession()) {
      if (!state.session.authenticated) {
        const text = 'Lỗi HTTP 401 · Token: Phiên đăng nhập đã hết hạn. Kết nối lại Locket để đăng ảnh.';
        studioMessage(text, true); notify(text, true);
      }
      return;
    }
    if (state.recipientMode === 'all' && !state.friendsLoaded) {
      studioMessage('Đang tải danh sách người nhận…');
      await loadFriends();
      if (!sameSession()) return;
      if (!state.friendsLoaded || state.friendsError) { studioMessage(state.friendsError || 'Chưa tải được người nhận. Bạn hãy thử lại.', true); return; }
    }
    if (!sameSession()) return;
    if (!state.selectedRecipients.size) { await openRecipients(); return; }
    const recipients = [...state.selectedRecipients];
    const caption = dailyFeatures.composeCaption($('#caption').value);
    const nativeCaption = studio.getNativeCaption();
    const captionStyle = caption === $('#caption').value.trim() ? nativeCaption : undefined;
    $('#recipients-dialog')?.close();
    button.setAttribute('aria-busy', 'true');
    label.textContent = 'Đang đăng…'; studioMessage('');
    updateRecipients();
    setPublishProgress('Đang nén ảnh', 12);
    flushBoothPreview();
    const image = await blobDataUrl(await studio.getBlob({ type: 'image/jpeg', maxBytes: 300_000, ...(captionStyle ? { includeCaption: false } : {}) }));
    if (!sameSession()) return;
    setPublishProgress('Đang gửi ảnh đến máy chủ', 25);
    // The bar shows workflow stages. Byte progress is measured only from this
    // browser to our server; Locket processing waits for a confirmed response.
    const result = await apiWithUploadProgress('/api/locket/post-moment', { image, caption, recipients, ...(captionStyle ? { captionStyle } : {}) }, {
      onProgress: ratio => { if (sameSession()) setPublishProgress('Đang gửi ảnh đến máy chủ', 25 + ratio * 40); },
      onUploadComplete: () => { if (sameSession()) setPublishProgress('Đang xử lý trên Locket', 70); },
      onResponse: status => { if (sameSession() && status >= 200 && status < 300) setPublishProgress('Đang hoàn tất', 90); },
    });
    if (!sameSession()) return;
    if (result?.published !== true || typeof result.id !== 'string' || !result.id.trim()) throw new Error('Chưa nhận được ID xác nhận ảnh đã đăng. Hãy kiểm tra Locket trước khi gửi lại.');
    completed = true;
    setPublishProgress('Đã đăng lên Locket thật', 100);
    resetCameraAfterPublish();
    const confirmation = `Đã đăng lên Locket thật · ID: ${result.id}${result.sessionWarning ? ` · ${result.sessionWarning}` : ''}`;
    studioMessage(confirmation); notify(confirmation);
    insertPublishedMoment(result, { image, caption });
    streak.sync();
  } catch (error) {
    if (!completed && (sameSession() || (!state.session.authenticated && error.status === 401))) {
      studioMessage(message(error), true); notify(message(error), true);
    }
  } finally {
    button.removeAttribute('aria-busy');
    if (completed) publishProgressTimer = setTimeout(() => { $('#publish-progress').hidden = true; }, 1500);
    else $('#publish-progress').hidden = true;
    label.textContent = oldLabel;
    state.processing = false; setProcessing(false); updateRecipients();
  }
}
async function openRecipients() {
  if (!state.session.authenticated) return openLogin();
  $('#recipients-dialog').showModal(); renderRecipientList(); updateRecipients();
  if (!state.friendsLoaded) await loadFriends();
}

document.addEventListener('click', event => {
  const brand = event.target.closest('.brand,.topbar-brand');
  if (brand) { event.preventDefault(); navigateHome(); return; }
  const button = event.target.closest('button[data-page]');
  if (!button) return;
  if (button.dataset.page === 'feed') { button.closest('dialog')?.close(); navigateHome(); return; }
  if (button.dataset.page === 'profile') account.showOwnProfile();
  button.closest('dialog')?.close(); navigate(button.dataset.page);
});
window.addEventListener('luma:navigate', event => { if (event.detail?.page === 'profile') account.showOwnProfile(); navigate(event.detail?.page); });
$('#recorded-video-recipients').addEventListener('click', openRecipients);
$('#publish-recorded-video').addEventListener('click', publishRecordedVideo);
$('#recording-review-dialog').addEventListener('cancel', event => { if (videoPublishBusy) event.preventDefault(); });
$('#recording-review-dialog').addEventListener('close', () => { if (!videoPublishBusy) resetRecordedVideo(); updateRecipients(); });
$('#more-navigation').addEventListener('click', () => $('#more-dialog').showModal());
$$('[data-open-login]').forEach(button => button.addEventListener('click', openLogin));
mobileAuthMedia.addEventListener('change', syncMobileAuthGate);
$('#login-dialog').addEventListener('close', syncMobileAuthGate);
$('#login-dialog').addEventListener('cancel', event => {
  if (mobileAuthGateActive && !state.session.authenticated) {
    event.preventDefault();
    syncMobileAuthGate();
  }
});
$$('[data-close-dialog]').forEach(button => button.addEventListener('click', () => {
  const dialog = button.closest('dialog');
  if (dialog.id === 'recording-review-dialog' && videoPublishBusy) return;
  dialog.close();
}));
$$('dialog').forEach(dialog => dialog.addEventListener('click', event => { if (event.target === dialog && !(dialog.id === 'recording-review-dialog' && videoPublishBusy)) { const rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close(); } }));
window.addEventListener('hashchange', () => navigate(location.hash.slice(1), false));
document.addEventListener('visibilitychange', refreshSessionOnResume);
window.addEventListener('pageshow', refreshSessionOnResume);
$('#toggle-password').addEventListener('click', () => setPasswordVisible($('#login-password').type === 'password'));
$('#retry-login-connection').addEventListener('click', retryLoginConnection);
$('#login-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (loginConnection()?.state === 'blocked' || state.loginBusy) return;
  state.loginBusy = true;
  const button = $('#submit-login'); button.classList.add('loading-dots'); $('#login-error').textContent = '';
  renderLoginAvailability();
  try {
    // Restore the current cookie session before sending credentials, including
    // tabs opened before a deployment or another tab's login/logout.
    state.session = await api('/api/session');
    const result = await api('/api/login', { identifier: $('#login-email').value.trim(), password: $('#login-password').value });
    state.session = result.csrfToken ? result : await api('/api/session');
    if (!state.session.authenticated) throw new Error('Đăng nhập chưa hoàn tất. Máy chủ chưa tạo được phiên.');
    clearPrivateAccountData();
    $('#login-dialog').close(); navigate('camera'); renderAccount(); social.reset(); account.reset(); if (['profile','notifications'].includes(state.page)) account.refresh(state.page, { force: true }); notify(result.warning || 'Đã kết nối tài khoản Locket.');
    loadFriends(true); if (state.page === 'feed') loadFeed(true); streak.refresh({ force: true });
  } catch (error) {
    if (['AUTH_SERVICE_DENIED', 'INTEGRATION_CONFIG', 'APP_CHECK_REQUIRED'].includes(error.code)) blockLogin(error.code);
    else $('#login-error').textContent = message(error);
  }
  finally {
    $('#login-password').value = '';
    state.loginBusy = false;
    button.classList.remove('loading-dots');
    renderLoginAvailability();
  }
});
$('#sidebar-logout').addEventListener('click', () => $('#logout').click());
for (const chip of $$('.rail-suggest button')) chip.addEventListener('click', () => {
  const field = $('#caption');
  const next = [field.value.trim(),chip.textContent].filter(Boolean).join(' · ');
  if (field.maxLength > 0 && next.length > field.maxLength) return notify('Lời nhắn đã đầy.',true);
  field.value = next; field.dispatchEvent(new Event('input',{bubbles:true}));
  navigate('camera'); notify('Đã thêm gợi ý vào lời nhắn.');
});
async function logout() {
  const token = state.session.csrfToken;
  try {
    await api('/api/logout', {});
    if (state.session.csrfToken !== token) return;
    state.session = { authenticated: false, deferredGuest: true };
    state.loginSessionError = '';
    clearPrivateAccountData(); renderAccount(); renderFriends(); renderFeed(); updateRecipients();
    $('#rail-friends-list').replaceChildren(element('p', 'modal-intro', 'Kết nối để gặp lại vòng bạn bè của bạn.'));
    notify('Đã đăng xuất khỏi LocketQMST.');
    renderLoginAvailability();
  } catch (error) { notify(message(error), true); }
}
$('#logout').addEventListener('click', logout);
$('#mobile-logout').addEventListener('click', logout);
$('#start-camera').addEventListener('click', startCamera);
function openImagePicker() {
  if (!requireAuthenticatedCapture()) return;
  syncMediaPicker();
  $('#image-input').click();
}
function syncMediaPicker() {
  const booth = state.mode === 'booth';
  const input = $('#image-input');
  input.multiple = booth;
  input.accept = booth ? 'image/*' : 'image/*,video/*';
  $('#choose-media-label').textContent = booth ? 'Chọn ảnh từ máy' : 'Chọn ảnh hoặc video';
  $('#choose-image').setAttribute('aria-label', booth ? 'Chọn ảnh từ thư viện' : 'Chọn ảnh hoặc video từ thư viện');
}
$('#choose-image').addEventListener('click', openImagePicker);
$('#choose-image-empty').addEventListener('click', openImagePicker);
// The system picker can outlive the session that opened it, including in Photobooth.
let imagePickerToken;
$('#image-input').addEventListener('click', () => { imagePickerToken = state.session.csrfToken; });
$('#image-input').addEventListener('change', async event => {
  const input = event.target;
  const token = imagePickerToken;
  imagePickerToken = undefined;
  try {
    if (!requireAuthenticatedCapture() || !token || token !== state.session.csrfToken) return;
    const files = [...(input.files || [])]; if (!files.length) return;
    const isVideo = file => file.type?.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(file.name || '');
    if (state.mode === 'booth') {
      if (files.some(isVideo)) return studioMessage('Photobooth chỉ nhận ảnh. Chuyển sang Chụp thường để chọn video.', true);
      await importBoothPhotos(files);
    } else if (isVideo(files[0])) {
      if (state.stream) {
        stopCamera(); video.hidden = true; $('#viewfinder-empty').hidden = false;
        $('#switch-camera').disabled = true; updatePublish();
      }
      await importVideo(files[0]);
    } else await importImage(files[0]);
  } finally { input.value = ''; }
});
$('#import-booth-photos').addEventListener('click', openImagePicker);
$('#clear-capture-import')?.addEventListener('click', () => { if (!state.processing) $('#clear-booth-import').click(); });
$('#clear-booth-import').addEventListener('click', () => { clearPendingImport(); studioMessage('Đã xoá các ảnh đang chờ.'); });
$('#switch-camera').addEventListener('click', toggleCamera);
$('#shutter').addEventListener('click', () => state.stream ? capture() : startCamera());
$('#retake').addEventListener('click', () => {
  boothSelectionRevision++;
  boothPendingFiles = [];
  state.boothFrames = []; state.boothRetakeIndex = null; state.selectedBoothCell = 0; renderBoothReview();
  state.original = null; studio.clearSource(); closeDecoration(); $('.filter-row').hidden = true; canvas.hidden = true; $('#retake').hidden = true; $('#viewfinder-empty').hidden = false;
  $('#viewfinder-label').textContent = 'LOCKETQMST';
  if (restoreCameraPreview()) return;
  updatePublish(); studioMessage();
});
$$('[data-mode]').forEach(button => button.addEventListener('click', () => {
  if (state.cameraOpening || state.processing) return;
  const previousMode = state.mode;
  state.mode = button.dataset.mode === 'booth' ? 'booth' : 'photo';
  if (previousMode === 'booth' && state.mode === 'photo') {
    studio.clearBoothEffects?.();
    if (['retro', 'soft', 'dazz-classic', 'dazz-instant'].includes(state.filter)) {
      state.filter = 'none'; studio.setPreset('none'); applyFilter();
    }
  }
  if (previousMode !== state.mode) $('#booth-options').open = false;
  if (previousMode !== state.mode) {
    boothSelectionRevision++; studio.clearFrame(); closeDecoration();
    boothPendingFiles = [];
    state.boothFrames = []; state.boothRetakeIndex = null; state.selectedBoothCell = 0;
    state.original = null; studio.clearSource({ preserveSettings: true });
    canvas.hidden = true; $('#retake').hidden = true; $('#viewfinder-empty').hidden = !!state.stream;
    $('#shutter').disabled = state.processing; $('#switch-camera').disabled = !state.stream;
    if (!restoreCameraPreview()) { video.hidden = true; $('#viewfinder-empty').hidden = false; }
  }
  document.body.dataset.captureMode = state.mode;
  $$('[data-mode]').forEach(node => { const selected = node === button; node.classList.toggle('selected', selected); node.setAttribute('aria-pressed', selected); });
  $('#shutter-label').textContent = state.mode === 'booth' ? `${boothShotCount()} KHUNG HÌNH, MỘT CÂU CHUYỆN` : 'MỘT LẦN CHẠM, MỘT KỶ NIỆM';
  $('#booth-layout-options').hidden = state.mode !== 'booth';
  $('#booth-theme-library').hidden = state.mode !== 'booth';
  syncMediaPicker();
  if (state.mode === 'booth') renderBoothThemes();
  updatePublish(); renderBoothReview();
  if (state.mode === 'booth' && !state.original) studioMessage(`Photobooth sẽ chụp ${boothShotCount()} ảnh theo khung bạn chọn.`); else studioMessage();
}));
function setBoothLayout(layout) {
  if (!['grid', 'strip'].includes(layout) || state.boothLayout === layout || state.processing) return;
  if (selectedBoothAsset) {
    if (boothShotCount() !== 4 && state.boothFrames.some(Boolean) && !window.confirm('Đổi sang bố cục 4 ô sẽ xóa bộ ảnh khác số ô. Tiếp tục?')) {
      boothWorkspace?.sync(); return;
    }
    clearBoothFrame();
  }
  state.boothLayout = layout;
  $$('[data-booth-layout]').forEach(option => option.setAttribute('aria-pressed', String(option.dataset.boothLayout === state.boothLayout)));
  if (state.boothFrames.length === boothShotCount() && state.original) updatePhotoboothPreview({ review: true });
  else renderBoothReview();
  renderBoothThemes();
}
$$('[data-booth-layout]').forEach(button => button.addEventListener('click', () => setBoothLayout(button.dataset.boothLayout)));
$('#booth-delay').addEventListener('change', event => { const value = Number(event.target.value); if ([3, 5, 10].includes(value)) state.boothDelay = value; });
$('#booth-interval').addEventListener('change', event => { const value = Number(event.target.value); if ([2, 3, 5, 10].includes(value)) state.boothInterval = value; });
$('#cancel-booth-capture').addEventListener('click', () => { state.captureCancelled = true; $('#cancel-booth-capture').hidden = true; });
$('#booth-label').addEventListener('input', event => {
  state.boothLabel = event.target.value;
  scheduleBoothLabelPreview();
});
function syncDecorationPreview() {
  const dialog = $('#decoration-dialog');
  if (!dialog.open) return;
  cancelAnimationFrame(decorationPreviewFrame);
  decorationPreviewFrame = requestAnimationFrame(() => {
    const preview = $('#decoration-preview');
    preview.hidden = !state.original;
    $('.sheet-preview-empty').hidden = !!state.original;
    if (state.original) preview.getContext('2d').drawImage(canvas, 0, 0, preview.width, preview.height);
    $('#decoration-summary').textContent = state.original ? 'Xem ngay khung và caption trên ảnh.' : 'Chọn trước, chụp sau cũng được.';
  });
}
function presentDecorationTab(tab) {
  state.decorationTab = tab;
  syncCreativeAccess(tab);
  const boothFrames = tab === 'frames' && state.mode === 'booth';
  $('#booth-picker-panel').hidden = !boothFrames;
  $('#studio-editor').hidden = boothFrames;
  $('#decoration-title').textContent = { decorate: 'Caption của bạn', stickers: 'Nhãn dán', frames: state.mode === 'booth' ? 'Khung Photobooth' : 'Chọn khung xinh', color: 'Một chút màu', crop: 'Căn lại tấm ảnh' }[tab] || 'Chỉnh ảnh';
}
function openDecoration(tab = 'decorate') {
  if (state.processing) return;
  const dialog = $('#decoration-dialog');
  if (tab === 'frames' && state.mode === 'booth') presentDecorationTab(tab);
  else studio.openTab(tab);
  if (!dialog.open) dialog.showModal();
  document.body.classList.add('editing-photo');
  $$('[data-editor-tab]').forEach(button => button.setAttribute('aria-expanded', String(button.dataset.editorTab === tab)));
  syncDecorationPreview();
}
function closeDecoration() {
  if ($('#decoration-dialog').open) $('#decoration-dialog').close();
}
$('#decoration-dialog').addEventListener('close', () => {
  document.body.classList.remove('editing-photo');
  $$('[data-editor-tab]').forEach(button => button.setAttribute('aria-expanded', 'false'));
  cancelAnimationFrame(decorationPreviewFrame);
});
$('#close-decoration').addEventListener('click', closeDecoration);
$('#done-decoration').addEventListener('click', closeDecoration);
$('#reset-decoration').addEventListener('click', () => { studio.reset(); if (state.mode === 'booth') clearBoothFrame(); syncDecorationPreview(); });
$('#decoration-dialog').addEventListener('click', event => {
  const button = event.target.closest('.studio-caption-actions button');
  if (button?.textContent === 'Kéo chữ trên ảnh' && button.getAttribute('aria-pressed') === 'true') closeDecoration();
});
$$('[data-editor-tab]').forEach(button => button.addEventListener('click', () => openDecoration(button.dataset.editorTab)));
$('#choose-booth-frame').addEventListener('click', () => openDecoration('frames'));
function clearBoothFrame() {
  boothSelectionRevision++; selectedBoothAsset = null; selectedBoothImage = null;
  boothPendingFiles = [];
  boothPicker?.setSelected('');
  if (state.boothFrames.length === 4 && state.original) updatePhotoboothPreview();
  else if (state.boothFrames.length && state.boothFrames.length !== 4) {
    state.boothFrames = []; state.boothRetakeIndex = null; state.selectedBoothCell = 0; state.original = null; studio.clearSource({ preserveSettings: true }); canvas.hidden = true; $('#viewfinder-empty').hidden = !state.stream; $('#retake').hidden = true; renderBoothReview();
  }
  updatePublish(); renderBoothReview();
}
$('#clear-booth-frame').addEventListener('click', clearBoothFrame);
boothPicker = mountBoothLibrary({ mount: $('#booth-frame-picker'), notify, onSelect: async frame => {
  if (state.processing) return false;
  if (currentMembershipTier() === 'free' || state.session.features?.photoboothFrames !== true) { notify('Đăng nhập để dùng khung Photobooth.'); return false; }
  const revision = ++boothSelectionRevision;
  const image = new Image(); image.src = frame.imageUrl; await image.decode();
  if (revision !== boothSelectionRevision || state.processing || state.mode !== 'booth' || currentMembershipTier() === 'free' || state.session.features?.photoboothFrames !== true) return false;
  const windows = analyzePhotoboothWindows(image, { expectedCount: frame.windows.length });
  const nextAsset = { ...frame, windows };
  const oldCount = boothShotCount();
  selectedBoothAsset = nextAsset; selectedBoothImage = image;
  boothPendingFiles = [];
  if (state.boothFrames.length === windows.length && state.original) updatePhotoboothPreview();
  else if (state.boothFrames.length && oldCount !== windows.length) {
    state.boothFrames = []; state.boothRetakeIndex = null; state.selectedBoothCell = 0; state.original = null; studio.clearSource({ preserveSettings: true }); canvas.hidden = true; $('#viewfinder-empty').hidden = !state.stream; $('#retake').hidden = true; renderBoothReview();
    studioMessage(`Khung này có ${windows.length} ô. Chụp hoặc chọn đủ ${windows.length} ảnh để ghép.`);
  }
  $('#shutter-label').textContent = `${boothShotCount()} KHUNG HÌNH, MỘT CÂU CHUYỆN`;
  updatePublish(); renderBoothReview(); syncDecorationPreview(); return true;
} });
function resetBoothWorkspacePreview() {
  state.original = null; studio.clearSource({ preserveSettings: true }); closeDecoration();
  canvas.hidden = true; $('#retake').hidden = true; $('.filter-row').hidden = true;
  if (!restoreCameraPreview()) { video.hidden = true; $('#viewfinder-empty').hidden = false; updatePublish(); }
}
boothWorkspace = mountBoothWorkspace({ state, studio, getShotCount: boothShotCount, getRevision: () => cameraRequestVersion,
  requireAuthenticated: requireAuthenticatedCapture, openCamera: startCamera, ready: () => cameraZoom.ready(),
  countdown, flash: () => captureLight.flash(), captureFrame: () => squareSource(video),
  loadFrame: async file => {
    const url = URL.createObjectURL(file);
    try { const image = new Image(); image.src = url; await image.decode(); return squareSource(image); }
    finally { URL.revokeObjectURL(url); }
  },
  complete: ({ original = composeCurrentPhotobooth(), keepCamera = true } = {}) =>
    showPhoto(original, { preserveSettings: true, keepCamera }),
  resetPreview: resetBoothWorkspacePreview, clearPendingImport, setProcessing, setLayout: setBoothLayout,
  setPreset: preset => { state.filter = preset; studio.setPreset(preset); applyFilter(); },
  auto: capture, message: studioMessage,
});
$$('[data-filter]').forEach(button => button.addEventListener('click', () => {
  state.filter = button.dataset.filter;
  $$('[data-filter]').forEach(node => { const selected = node === button; node.classList.toggle('selected', selected); node.setAttribute('aria-pressed', selected); });
  applyFilter();
}));
$('#caption').addEventListener('input', event => { studio.setText(event.target.value); });
$('#caption').addEventListener('focus', () => { document.body.dataset.captionEditing = 'true'; studio.setCaptionEditing(true); });
$('#caption').addEventListener('blur', () => { document.body.dataset.captionEditing = 'false'; studio.setCaptionEditing(false); });
$('#download-photo').addEventListener('click', async () => {
  if (!state.original) return;
  try { flushBoothPreview(); downloadBlob(await studio.getBlob({ type: 'image/png', quality: .98, maxBytes: 25 * 1024 * 1024 }), `locketqmst-${new Date().toISOString().slice(0, 10)}.png`); notify('Đã chuẩn bị ảnh PNG giữ nguyên chất lượng để lưu về máy.'); }
  catch (error) { notify(message(error), true); }
});
$('#recipients-button').addEventListener('click', openRecipients);
$('#select-all-friends').addEventListener('click', () => {
  if (state.processing || !state.friends.length) return;
  if (state.selectedRecipients.size === state.friends.length) { state.recipientMode = 'custom'; state.selectedRecipients.clear(); }
  else { state.recipientMode = 'all'; syncRecipientsWithFriends(); }
  renderRecipientList(); updateRecipients();
});
$('#confirm-recipients').addEventListener('click', () => { $('#recipients-dialog').close(); updateRecipients(); });
$('#publish-selected').addEventListener('click', publish);
$('#publish-photo').addEventListener('click', publish);
$('#refresh-feed').addEventListener('click', () => loadFeed(true));
// Shortcuts only move focus or reveal the existing presentation controls.
$('.booth-layout-link').addEventListener('click', () => {
  const layout = $('#booth-layout-disclosure');
  layout.open = true;
  layout.querySelector('summary').focus({ preventScroll: true });
  layout.scrollIntoView({ block: 'center' });
});
$('#notification-filter-toggle').addEventListener('click', event => {
  const toggle = event.currentTarget;
  toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
});
$('#load-more').addEventListener('click', () => {
  if (!state.feedLoaded || state.feedPagingBlocked) loadFeed(true);
  else loadFeed(false, true);
});
watchFeedScroll();
$('#refresh-friends').addEventListener('click', () => loadFriends(true));
window.addEventListener('pagehide', () => { resetRecordedVideo(); stopCamera(); });

async function init() {
  syncMobileAuthGate();
  navigate(location.hash.slice(1) || ({ '/': 'camera', '/messages': 'chat' }[location.pathname] || location.pathname.slice(1)) || 'camera', false);
  let system;
  try {
    system = await restoreLoginSession({ bootstrap: true });
  } catch (error) { state.loginSessionError = message(error); studioMessage(message(error), true); renderLoginAvailability(); }
  finally { state.initialReads = undefined; }
  mountSystemBanner({ api, initial: system?.banner });
  // Probe login health only for a guest. Signed-in users already have capabilities.
  if (!state.session.authenticated) void loadLoginStatus().catch(() => {});
}


function blobDataUrl(blob) {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Chưa đọc được tệp đã xử lý.')); reader.readAsDataURL(blob); });
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function updateFeedPeople() {
  const select = $('#feed-person');
  const entries = [{id:'',name:'Tất cả'}, ...(state.session.user ? [{id:state.session.user.id,name:'Chính tôi'}] : []), ...state.friends];
  select.replaceChildren(...entries.map(person => { const option = element('option', '', person.name || person.username || 'Bạn Locket'); option.value = person.id; return option; }));
  select.value = state.feedPerson;
}
function renderProfileSettings() {
  const target = $('#profile-settings'); if (!target) return;
  const card = element('section', 'panel-card account-settings');
  card.append(element('h2', '', 'Tài khoản Locket'));
  if (state.session.authenticated) {
    card.append(avatar(state.session.user), badges.decorateName(element('strong', '', state.session.user?.name || 'Tài khoản của bạn'), state.session.user));
    if (state.session.user?.username) card.append(element('p', '', `@${state.session.user.username}`));
    const reload = element('button', 'button secondary', 'Tải lại hồ sơ'); reload.type = 'button';
    reload.addEventListener('click', async () => {
      const token = state.session.csrfToken, id = state.session.user?.id;
      reload.disabled = true;
      try {
        const data = await api('/api/profile');
        if (!state.session.authenticated || state.session.csrfToken !== token || state.session.user?.id !== id) return;
        state.session.user = data.user; renderAccount(); badges.load([id], { force: true }); notify('Đã cập nhật hồ sơ.');
      } catch(error) { if (state.session.csrfToken === token) notify(message(error),true); }
      finally { reload.disabled = false; }
    });
    const signout = element('button', 'text-button', 'Đăng xuất'); signout.type = 'button'; signout.addEventListener('click', logout); card.append(reload,signout,badges.createToggle());
  } else { const connect = element('button','button primary','Kết nối tài khoản'); connect.type='button'; connect.addEventListener('click',openLogin); card.append(element('p','','Bạn chưa kết nối tài khoản Locket.'),connect); }
  target.replaceChildren(card);
}
$('#feed-scope').addEventListener('change',event=>{ state.feedScope=event.target.value;loadFeed(true); });
$('#feed-person').addEventListener('change',event=>selectFeedPerson(event.target.value));
$('#export-moments').addEventListener('click',()=>{
  if (!state.session.authenticated || !state.moments.length) return notify('Tải khoảnh khắc trước khi xuất.',true);
  const data={format:'luma-moments-v1',exportedAt:new Date().toISOString(),scope:state.feedScope,completeHistory:false,hasMore:state.hasMore,moments:state.moments};
  downloadBlob(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),`luma-moments-${new Date().toISOString().slice(0,10)}.json`);
});
window.addEventListener('luma:friend-filter',event=>{state.friendQuery=event.detail?.query||'';renderFriends();});
init();

function renderStoryFriends() {
  const row = $('#friend-stories');
  if (!state.session.authenticated) { row.replaceChildren(); row.hidden = true; return; }
  row.hidden = false;
  const add = element('button', 'friend-story story-add'); add.type = 'button';
  const circle = element('span', 'story-avatar'); circle.append(icon('plus'));
  add.append(circle, element('span', '', 'Thêm bạn')); add.addEventListener('click', () => navigate('friends'));
  const named = state.friends.filter(friend => meaningfulName(friend.name) || friend.username);
  const friends = orderFriendsForDay(named, { accountId: state.session.user?.id || state.session.user?.uid || '' }).slice(0, 12).map(friend => {
    const name = friendDisplayName(friend);
    const button = element('button', 'friend-story'); button.type = 'button';
    const face = element('span', 'story-avatar'); face.append(avatar(friend));
    button.append(face, badges.decorateName(element('span', '', name), friend));
    button.setAttribute('aria-label', `Mở Locket của ${name}`);
    button.addEventListener('click', () => account.openProfile({ ...friend, name }));
    return button;
  });
  if (named.length < state.friends.length) {
    const retry = element('button', 'friend-story story-retry'); retry.type = 'button';
    retry.setAttribute('aria-label', 'Tải lại tên bạn bè');
    const face = element('span', 'story-avatar'); face.append(icon('rotate'));
    retry.append(face, element('span', '', 'Tải lại tên'));
    retry.addEventListener('click', () => retryFriendProfiles(retry));
    friends.push(retry);
  }
  const own = element('button', 'friend-story story-self'); own.type = 'button'; own.dataset.page = 'profile';
  const face = element('span', 'story-avatar'); face.append(avatar(state.session.user));
  own.append(face, element('span', '', 'Bạn'));
  row.replaceChildren(own, ...friends, add);
}

// PROFILE_SYNC_BEGIN
function syncOwnProfile(event) {
  const user = event.detail?.user, current = state.session.user;
  if (!state.session.authenticated || !user?.id || user.id !== current?.id) return;
  state.session.user = { ...current, ...user };
  for (const moments of [state.moments, state.feedBuffer, state.publishedMoments]) {
    for (const moment of moments) {
      if (moment.userId !== user.id) continue;
      moment.avatar = state.session.user.avatar || '';
      moment.userName = state.session.user.name || state.session.user.username || moment.userName;
      const card = feedCards.get(feedMomentKey(moment));
      if (card) updateMomentAuthor(card, moment);
    }
  }
  renderAccount(); renderStoryFriends();
}
// PROFILE_SYNC_END
window.addEventListener('luma:profileupdated', syncOwnProfile);
