import { decodeUploadImage, prepareImageForUpload } from './locket-image.js';
import { exportMemories } from './memory-zip.js';
import { resolveSocialIdentity } from './social.js';

const el = (tag, className = '', content) => { const node = document.createElement(tag); node.className = className; if (content !== undefined) node.textContent = content; return node; };
const text = value => typeof value === 'string' ? value : '';
const dataUrl = blob => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Chưa đọc được ảnh.')); reader.readAsDataURL(blob); });
const field = (label, input) => { const node = el('label', 'daily-field'); node.append(el('span', '', label), input); return node; };
const button = (label, handler, primary = false) => { const node = el('button', `daily-button${primary ? ' daily-primary' : ''}`, label); node.type = 'button'; if (handler) node.addEventListener('click', handler); return node; };
const input = (type, value = '') => { const node = el('input'); node.type = type; node.value = value; return node; };
const option = (value, label) => { const node = el('option', '', label); node.value = value; return node; };
function statusNode() { const node = el('p', 'daily-status'); node.setAttribute('role', 'status'); return node; }
function safeImage(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.origin === 'https://firebasestorage.googleapis.com' && !url.username && !url.password
      && url.pathname.startsWith('/v0/b/locket-img/o/') && url.searchParams.get('alt') === 'media' && url.searchParams.get('token') ? url.href : '';
  } catch { return ''; }
}
function disclosure(title, description) { const node = el('details', 'daily-tools'); node.append(el('summary', '', title)); const body = el('div', 'daily-tools-body'); if (description) body.append(el('p', 'daily-note', description)); node.append(body); return { node, body }; }
function requireLogin(getSession) { if (!getSession()?.authenticated) throw new Error('Đăng nhập Locket trước khi dùng tính năng này.'); }
function cover(context, image, x, y, width, height) {
  const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height, ratio = Math.max(width / iw, height / ih);
  context.save(); context.beginPath(); context.rect(x, y, width, height); context.clip(); context.drawImage(image, x + (width - iw * ratio) / 2, y + (height - ih * ratio) / 2, iw * ratio, ih * ratio); context.restore();
}
export async function communityImageBlob(momentId, fetchImpl = fetch) {
  if (typeof momentId !== 'string' || !/^[a-f0-9-]{36}$/i.test(momentId)) throw new Error('Ảnh khung đôi chưa hợp lệ.');
  const response = await fetchImpl(`/api/community/moments/${encodeURIComponent(momentId)}/source`, {
    credentials: 'same-origin', redirect: 'error', cache: 'no-store',
  });
  if (!response.ok) throw new Error('Chưa tải được ảnh khung trước.');
  const blob = await response.blob();
  if (blob.type !== 'image/jpeg' || blob.size >= 300_000) throw new Error('Ảnh khung trước chưa hợp lệ.');
  return blob;
}
async function coopImage(firstBlob, secondBlob) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1080;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Chưa ghép được khung ảnh đôi.');
  const first = await decodeUploadImage(firstBlob); let second;
  try {
    second = await decodeUploadImage(secondBlob);
    cover(context, first.image, 0, 0, 1080, 536);
    cover(context, second.image, 0, 544, 1080, 536);
    context.fillStyle = '#f8d776'; context.fillRect(0, 536, 1080, 8);
    return await prepareImageForUpload(canvas, { maxBytes: 299999 });
  } finally { first.release(); second?.release(); }
}
async function secretPreview(blob) {
  const decoded = await decodeUploadImage(blob);
  try {
    const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 16;
    const context = canvas.getContext('2d'); if (!context) throw new Error('Chưa tạo được ảnh xem trước bí mật.');
    context.fillStyle = '#fff'; context.fillRect(0, 0, 16, 16);
    cover(context, decoded.image, 0, 0, 16, 16);
    const preview = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Chưa tạo được ảnh xem trước bí mật.')), 'image/jpeg', .45));
    if (preview.type !== 'image/jpeg' || preview.size > 2048) throw new Error('Ảnh xem trước bí mật chưa hợp lệ.');
    return await dataUrl(preview);
  } finally { decoded.release(); }
}
function download(blob, filename) { const url = URL.createObjectURL(blob), link = el('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); }

export function mountSharing({ api, getSession, getTier, getFriends, getRecipients, getCaption, getPhotoBlob,
  notify, avatar, icon, badges, navigate, mediaEnabled, chooseFriends, loadFriends }) {
  let activeOperations = 0, communityEpoch = 0, loadedAt = 0, pending;
  let moments = [], nextCursor, exportController, sessionKey, requestId = crypto.randomUUID();
  const payloadIds = new Map();
  async function requestFor(kind, payload) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
    const signature = `${kind}:${[...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')}`;
    if (!payloadIds.has(signature)) {
      if (payloadIds.size >= 40) payloadIds.delete(payloadIds.keys().next().value);
      payloadIds.set(signature, crypto.randomUUID());
    }
    return payloadIds.get(signature);
  }
  const key = () => getSession()?.authenticated ? `${getSession().user?.id}|${getSession().csrfToken}` : '';
  const current = value => value === key();
  const notice = (node, message, error = false) => { node.textContent = message; node.classList.toggle('error', error); };
  const act = async (control, messageNode, work) => {
    if (control.disabled) return; control.disabled = true; activeOperations++; control.setAttribute('aria-busy', 'true'); const selected = key();
    try { requireLogin(getSession); await work(selected); }
    catch (error) { if (current(selected)) { notice(messageNode, error.message || 'Chưa hoàn tất. Hãy thử lại.', true); notify(error.message || 'Chưa hoàn tất.', true); } }
    finally { activeOperations--; control.disabled = false; control.removeAttribute('aria-busy'); }
  };
  const archive = disclosure('Xuất kỷ niệm · ZIP', 'Tải toàn bộ ảnh của bạn trong một tháng hoặc năm thành tệp ZIP. Khung đã nằm trong ảnh sẽ được giữ lại.');
  const year = input('number', String(new Date().getFullYear())); year.min = '2015'; year.max = '2100'; const month = el('select'); month.append(option('', 'Cả năm')); for (let index = 1; index <= 12; index++) month.append(option(String(index), `Tháng ${index}`));
  const keepCaption = input('checkbox'); const captionLabel = field('Giữ caption trên ảnh (caption được thêm ở mép dưới)', keepCaption); captionLabel.classList.add('daily-checkbox');
  const exportStatus = statusNode(), stopExport = button('Hủy tải album', () => exportController?.abort()); stopExport.hidden = true;
  const exportButton = button('Tải album ZIP', () => act(exportButton, exportStatus, async selected => {
    if (!['gold', 'diamond'].includes(getTier())) throw new Error('Album ZIP dành cho thành viên Gold hoặc Diamond.');
    exportController = new AbortController(); stopExport.hidden = false;
    try { const result = await exportMemories({ api, year: Number(year.value), tier: getTier(), month: month.value ? Number(month.value) : undefined, preserveCaption: keepCaption.checked, signal: exportController.signal, onProgress: value => { if (current(selected)) notice(exportStatus, value); } }); if (!current(selected)) return; download(result.blob, result.filename); notice(exportStatus, `Đã đóng gói đầy đủ ${result.count} ảnh. Tệp ZIP đang tải về.`); }
    catch (error) { if (error.name === 'AbortError') notice(exportStatus, 'Đã hủy tải album.'); else throw error; }
    finally { exportController = undefined; stopExport.hidden = true; }
  }), true);
  archive.body.append(field('Năm', year), field('Tháng', month), captionLabel, exportButton, stopExport, exportStatus); archive.node.classList.add('profile-archive');
  document.querySelector('#page-profile').append(archive.node);
  const pane = disclosure('Ảnh bí mật & khung bạn thân', 'Chỉ những người bạn chọn mới thấy ảnh này trên LocketQMST.');
  pane.node.setAttribute('name', 'camera-extras');
  const mode = el('select'); mode.append(option('secret','Ảnh bí mật'),option('coop','Khung bạn thân'));
  const sendStatus = statusNode(), choose = button('Chọn người nhận', () => chooseFriends());
  const send = button('Gửi vào bảng tin', () => act(send, sendStatus, async selected => {
    if (getTier() === 'free') throw new Error('Tạo ảnh riêng cần Gold hoặc Diamond.');
    if (mediaEnabled() === false) throw new Error('Máy chủ chưa bật mã hóa ảnh riêng.');
    const intent = mode.value, caption = getCaption(), token = requestId;
    await loadFriends();
    if (!current(selected)) return;
    const recipients = getRecipients();
    if (!recipients.length || (intent === 'coop' && recipients.length !== 1)) throw new Error(intent === 'coop' ? 'Chọn đúng một người bạn để mời.' : 'Chọn người nhận trước khi gửi.');
    notice(sendStatus, 'Đang chuẩn bị ảnh…');
    const blob = await getPhotoBlob();
    const payload = { mode: intent, caption, recipients, image: await dataUrl(blob),
      ...(intent === 'secret' ? { preview: await secretPreview(blob) } : {}) };
    const id = await requestFor(token, payload);
    if (!current(selected)) return;
    const result = await api('/api/community/moments', { ...payload, requestId: id });
    if (!current(selected)) return;
    requestId = crypto.randomUUID();
    upsert(result.moment); renderCommunity();
    notice(sendStatus, intent === 'coop' ? 'Đã gửi lời mời chụp chung.' : 'Đã gửi ảnh bí mật.');
    navigate('feed');
  }), true);
  pane.body.append(field('Kiểu chia sẻ', mode), choose, send, sendStatus);
  document.querySelector('.daily-camera-tools').append(pane.node);
  function syncRecipients() {
    const size = getRecipients().length;
    choose.textContent = size ? `Đã chọn ${size} bạn · Thay đổi` : 'Chọn người nhận';
    send.textContent = mode.value === 'coop' ? 'Mời chụp chung' : 'Gửi ảnh bí mật';
  }
  mode.addEventListener('change', syncRecipients);
  document.querySelector('#recipients-dialog').addEventListener('close', syncRecipients);
  pane.node.addEventListener('toggle', async () => { if (pane.node.open) { await loadFriends(); syncRecipients(); } });
  const community = el('section','shared-feed');
  community.setAttribute('aria-label','Khoảnh khắc riêng');
  const communityState = statusNode(), communityCards = el('div','shared-cards');
  const communityMore = button('Xem thêm khoảnh khắc riêng', () => loadCommunity(true));
  const communityRefresh = button('Thử lại', () => loadCommunity(false));
  community.append(communityCards,communityState,communityRefresh,communityMore);
  community.hidden = communityRefresh.hidden = communityMore.hidden = true;
  document.querySelector('#feed-content').before(community);


  const dismissedKey = () => 'luma.coop.dismissed.' + getSession().user?.id;
  let dismissed = new Set();
  const joinActions = new Map();
  function syncTier() {
    const tier = getTier(), paid = tier === 'gold' || tier === 'diamond';
    pane.node.hidden = !paid;
    archive.node.hidden = !paid;
    const all = month.options[0];
    all.disabled = all.hidden = tier !== 'diamond';
    if (!month.value && all.hidden) month.value = String(new Date().getMonth() + 1);
    archive.body.querySelector('.daily-note').textContent = tier === 'diamond'
      ? 'Tối đa 1.000 ảnh hoặc 150 MB mỗi tháng hoặc năm, kèm captions.json.'
      : 'Tối đa 300 ảnh mỗi tháng, kèm captions.json.';
  }
  function upsert(moment) {
    if (!moment?.id) return;
    communityEpoch++;
    const index = moments.findIndex(item => item.id === moment.id);
    if (index < 0) moments.unshift(moment); else moments[index] = moment;
  }
  function interactions(card, moment) {
    const feedback = statusNode();
    const reactions = el('div','secret-react');
    const form = el('form','secret-message');
    const quick = input('text');
    quick.maxLength = 200; quick.required = true;
    quick.placeholder = 'Phản hồi nhanh để mở khóa…';
    quick.setAttribute('aria-label',quick.placeholder);
    const submit = button('',null,true);
    submit.append(icon('arrow')); submit.type = 'submit'; submit.setAttribute('aria-label','Gửi và mở ảnh');
    async function reveal(payload) {
      if (submit.disabled || payload.message === '') return;
      await act(submit, feedback, async selected => {
        const result = await api('/api/community/reveal', {momentId:moment.id,...payload});
        if (!current(selected)) return;
        if (!result.moment || result.moment.locked || !safeImage(result.moment.image)) throw new Error('Chưa mở được ảnh. Bạn hãy thử lại.');
        upsert(result.moment);
        const photo = el('img','secret-open'); photo.referrerPolicy = 'no-referrer'; photo.alt = 'Ảnh bí mật đã mở';
        photo.src = safeImage(result.moment.image);
        const media = card.querySelector('.shared-media');
        media.append(photo);
        const badge = card.querySelector('.share-badge'); badge.replaceChildren(icon('check'),'Đã mở khóa');
        const finish = () => { media.replaceChildren(photo); media.classList.remove('locked'); };
        photo.addEventListener('animationend',finish,{once:true});
        setTimeout(finish,510);
        form.remove(); reactions.remove(); feedback.remove();
      });
    }
    for (const emoji of (getTier() === 'free' ? ['❤️'] : ['❤️','🔥','😂','😍','👍','🥳'])) {
      const item = button(emoji,() => reveal({emoji})); item.setAttribute('aria-label','Thả '+emoji+' để mở ảnh'); reactions.append(item);
    }
    form.addEventListener('submit',event=>{event.preventDefault();void reveal({message:quick.value.trim()});});
    form.append(quick,submit); card.append(reactions,form,feedback);
  }
  function waiting(media,moment) {
    const panel = el('div','coop-wait');
    panel.append(icon('camera'),el('span','',moment.canJoin ? 'Bạn được mời chụp chung' : 'Đang đợi bạn thân phản hồi…'));
    if (moment.canJoin) {
      const file = input('file'); file.accept = 'image/*'; file.setAttribute('capture','user'); file.hidden = true;
      const feedback = statusNode();
      const join = button('Hưởng ứng chụp chung',()=>file.click(),true);
      joinActions.set(moment.id,()=>join.click());
      file.addEventListener('change',()=>{
        const picture = file.files?.[0]; file.value = ''; if (!picture) return;
        void act(join,feedback,async selected=>{
          notice(feedback,'Đang ghép ảnh…');
          const original = await communityImageBlob(moment.id);
          const payload = {image:await dataUrl(await coopImage(original,picture))};
          const id = await requestFor('join:'+moment.id,payload);
          if (!current(selected)) return;
          const result = await api('/api/community/moments/'+encodeURIComponent(moment.id)+'/join',{...payload,requestId:id});
          if (!current(selected)) return;
          upsert(result.moment); renderCommunity(); notify('Đã ghép ảnh của hai bạn.'); navigate('feed');
        });
      });
      panel.append(file,join,feedback);
    }
    media.append(panel);
  }
  function renderCommunity() {
    joinActions.clear(); communityCards.replaceChildren();
    const invites = [];
    for (const moment of moments) {
      if (moment.canJoin && dismissed.has(moment.id)) continue;
      const isCoop = moment.mode === 'coop';
      const person = moment.userId === getSession().user?.id ? getSession().user
        : resolveSocialIdentity({ id:moment.userId, name:moment.userName }, getFriends());
      const card = el('article','shared-card'), header = el('header','shared-head');
      const meta = el('div','shared-author');
      const time = new Date(moment.createdAt);
      meta.append(badges.decorateName(el('strong','',person?.name || moment.userName || 'Bạn Locket'),person),
        el('time','',Number.isFinite(+time) ? time.toLocaleDateString('vi-VN',{day:'numeric',month:'short'}) : ''));
      const badge = el('span','share-badge');
      badge.append(icon(isCoop ? 'users' : moment.locked ? 'lock' : 'check'),isCoop ? 'Khung bạn thân' : moment.locked ? 'Bí mật' : 'Đã mở khóa');
      header.dataset.author = moment.userId;
      header.append(avatar(person),meta,badge);
      const media = el('div','shared-media');
      const src = safeImage(moment.locked ? moment.preview : moment.image);
      if (src) {
        const photo = el('img'); photo.src = src; photo.loading = 'lazy'; photo.decoding = 'async'; photo.referrerPolicy = 'no-referrer';
        photo.alt = moment.locked ? '' : isCoop ? 'Khung bạn thân' : 'Ảnh bí mật đã mở'; media.append(photo);
      }
      if (moment.locked) {
        media.classList.add('locked');
        const cover = el('div','secret-lock');
        cover.append(icon('lock'),el('strong','','Khoảnh khắc bí mật'),el('span','','Thả cảm xúc / Phản hồi để mở khóa'));
        media.append(cover);
      }
      if (isCoop && moment.status !== 'complete') {
        media.classList.add('split'); waiting(media,moment);
        if (moment.canJoin) invites.push({id:moment.id,imageUrl:src,authorId:moment.userId,createdAt:moment.createdAt,caption:moment.caption});
      }
      card.append(header,media);
      if (moment.caption) {
        const caption = el('p','shared-caption',moment.caption);
        if (isCoop) media.append(caption); else card.append(caption);
      }
      if (moment.canReveal) interactions(card,moment);
      if (moment.interactions?.length) {
        const replies = el('details','shared-replies'); replies.append(el('summary','',moment.interactions.length+' phản hồi'));
        for (const item of moment.interactions) {
          const friend = getFriends().find(p=>p.id===item.userId);
          replies.append(el('p','',(friend?.name || 'Bạn bè')+' · '+text(item.emoji || item.message)));
        }
        card.append(replies);
      }
      communityCards.append(card);
    }
    community.hidden = !communityCards.childElementCount && !nextCursor;
    communityMore.hidden = !nextCursor;
    window.dispatchEvent(new CustomEvent('luma:coop-invites',{detail:{invites}}));
  }
  window.addEventListener('luma:coop-action',({detail})=>{
    if (!joinActions.has(detail?.id)) return;
    if (detail.action === 'join') joinActions.get(detail.id)();
    if (detail.action === 'decline') {
      dismissed.add(detail.id);
      try { localStorage.setItem(dismissedKey(), JSON.stringify([...dismissed].slice(-150))); } catch {}
      renderCommunity(); notify('Đã ẩn lời mời trên thiết bị này.');
    }
  });
  async function loadCommunity(append) {
    const selected = key(), token = ++communityEpoch;
    communityMore.disabled = true; communityRefresh.hidden = true; notice(communityState,'');
    try {
      const result = await api('/api/community/feed'+(append && nextCursor ? '?cursor='+encodeURIComponent(nextCursor) : ''));
      if (!current(selected) || token !== communityEpoch || !Array.isArray(result.moments)) return;
      moments = append ? [...moments,...result.moments.filter(item=>!moments.some(prev=>prev.id===item.id))] : result.moments;
      nextCursor = result.hasMore ? result.nextCursor : null;
      loadedAt = Date.now(); renderCommunity();
    } catch (error) {
      if (current(selected) && token === communityEpoch && (moments.length || append)) {
        notice(communityState,error.message,true); communityRefresh.hidden = false;
      }
    } finally { if (current(selected)) communityMore.disabled = false; }
  }
  function reset() {
    communityEpoch++; moments = []; nextCursor = null; loadedAt = 0; pending = null;
    requestId = crypto.randomUUID(); payloadIds.clear(); exportController?.abort();
    pane.node.open = archive.node.open = false; mode.value = 'secret';
    notice(sendStatus,''); notice(exportStatus,''); notice(communityState,'');
    sessionKey = key(); dismissed = new Set();
    if (sessionKey) { try { dismissed = new Set(JSON.parse(localStorage.getItem(dismissedKey()) || '[]')); } catch {} }
    syncTier(); renderCommunity();
  }
  async function refresh() {
    if (sessionKey !== key()) reset();
    if (!key() || mediaEnabled() === false || Date.now()-loadedAt < 60000 || pending) return pending;
    const promise = loadCommunity(false); pending = promise;
    try { await promise; } finally { if (pending === promise) pending = null; }
  }
  reset();
  function refreshAuthors() {
    if (!moments.length) return;
    const authors = new Map(getFriends().map(person => [person.id, person]));
    for (const header of communityCards.querySelectorAll('.shared-head')) {
      const friend = authors.get(header.dataset.author);
      if (!friend) continue;
      const name = header.querySelector('.shared-author strong');
      const person = resolveSocialIdentity({ id:friend.id, name:name?.textContent }, [friend]);
      header.firstElementChild.replaceWith(avatar(person));
      if (name && person.name) name.replaceWith(badges.decorateName(el('strong','',person.name), person));
    }
  }
  return {refresh,reset,syncTier,refreshAuthors,hasWork:()=>activeOperations>0};
}
