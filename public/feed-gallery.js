// No stored search history or network requests. Reuse the feed's existing media and replies.
export function searchText(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('vi').replace(/đ/g, 'd').trim().replace(/\s+/g, ' ');
}

export function filterMoments(state, author, now = new Date(), videoSource = value => value) {
  const phrase = searchText(state.feedQuery);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (state.feedDays === 7 ? 6 : 0));
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return state.moments.filter(moment => {
    if (state.feedPerson && moment.userId !== state.feedPerson) return false;
    const own = !!moment.userId && moment.userId === state.session.user?.id;
    if (state.feedMine && !own) return false;
    if (state.feedVideos && !videoSource(moment.videoUrl)) return false;
    if (state.feedDays) {
      let date = moment.createdAt;
      if (!date) return false;
      if (typeof date === 'number' && date < 1e12) date *= 1000;
      date = new Date(date);
      if (!(date >= start && date < end)) return false;
    }
    if (!phrase || searchText(moment.caption).includes(phrase)) return true;
    const person = author(moment);
    return searchText(person?.name || moment.userName).includes(phrase) || searchText(person?.username).includes(phrase)
      || (own && 'ban'.includes(phrase));
  });
}

export function mountFeedGallery({ state, renderFeed, scheduleFeedScroll }) {
  const controls = document.getElementById('feed-browse');
  const content = document.getElementById('feed-content');
  const search = document.getElementById('feed-search');
  const reset = document.getElementById('feed-reset');
  const dialog = document.getElementById('feed-viewer');
  const media = dialog.querySelector('.feed-stage');
  const previous = dialog.querySelector('[data-step="-1"]');
  const next = dialog.querySelector('[data-step="1"]');
  const filters = { today: ['feedDays', 1], week: ['feedDays', 7], video: ['feedVideos', true], mine: ['feedMine', true] };
  let timer, selected, origin, swipe;
  const tiles = () => [...content.querySelectorAll('.feed-tile')];
  function putBack() {
    const item = media.firstElementChild;
    if (item && origin) {
      item.pause?.();
      if (item.tagName === 'VIDEO') item.controls = !state.feedGrid;
      origin.prepend(item);
    }
    origin = undefined;
    swipe = undefined;
  }
  function close(focus = true) {
    if (!selected) return;
    const tile = selected;
    selected = undefined;
    putBack();
    dialog.close();
    for (const node of dialog.querySelectorAll('[data-viewer-copy]')) node.textContent = '';
    if (focus && tile.isConnected) tile.focus({ preventScroll: false });
  }
  function open(tile) {
    const items = tiles();
    const index = items.indexOf(tile);
    if (index < 0 || !state.feedGrid || !state.session.authenticated) return;
    const card = tile.closest('.moment');
    if (selected !== tile) {
      putBack();
      selected = tile;
      origin = card.querySelector('.moment-media-wrap');
      const item = origin.querySelector('.moment-media');
      if (item?.tagName === 'VIDEO') item.controls = true;
      if (item) media.append(item);
    }
    dialog.querySelector('.feed-viewer-name').textContent = card.querySelector('.moment-author strong').textContent;
    dialog.querySelector('.feed-viewer-caption').textContent = card.querySelector('.moment-caption')?.textContent || '';
    dialog.querySelector('.feed-viewer-index').textContent = (index + 1) + ' / ' + items.length;
    previous.disabled = index === 0;
    next.disabled = index === items.length - 1;
    if (!dialog.open) dialog.showModal();
  }
  function step(delta) {
    const items = tiles();
    const index = items.indexOf(selected);
    if (index >= 0 && items[index + delta]) open(items[index + delta]);
  }
  function sync(guest) {
    controls.hidden = guest;
    content.classList.toggle('is-gallery', !guest && state.feedGrid);
    if (guest || !state.feedGrid) close(false);
    reset.hidden = !state.feedQuery && !state.feedDays && !state.feedMine && !state.feedVideos;
    for (const button of controls.querySelectorAll('[data-filter]')) {
      const [key, value] = filters[button.dataset.filter];
      button.setAttribute('aria-pressed', String(state[key] === value));
    }
    for (const button of controls.querySelectorAll('[data-layout]')) {
      button.setAttribute('aria-pressed', String(state.feedGrid === (button.dataset.layout === 'grid')));
    }
  }
  function update(cards) {
    for (const card of cards) {
      const wrap = card.querySelector('.moment-media-wrap');
      wrap.inert = state.feedGrid;
      const video = wrap.querySelector('video');
      if (video) video.controls = !state.feedGrid;
      if (!state.feedGrid) continue;
      video?.pause();
      let tile = card.querySelector('.feed-tile');
      if (!tile) {
        tile = document.createElement('button');
        tile.type = 'button'; tile.className = 'feed-tile';
        tile.setAttribute('aria-haspopup', 'dialog');
        if (video) tile.append(document.getElementById('feed-video-icon').content.cloneNode(true));
        tile.addEventListener('click', () => open(tile));
        card.append(tile);
      }
      const type = tile.firstElementChild ? 'video' : 'ảnh';
      tile.setAttribute('aria-label', 'Mở ' + type + ' của ' + [card.querySelector('.moment-author strong').textContent,
        card.querySelector('time')?.textContent, card.querySelector('.moment-caption')?.textContent].filter(Boolean).join(', '));
    }
    if (selected) {
      if (content.contains(selected)) open(selected);
      else close(false);
    }
  }
  function refresh() {
    clearTimeout(timer);
    renderFeed();
    scheduleFeedScroll();
  }
  function clear() {
    state.feedQuery = search.value = ''; state.feedDays = 0; state.feedVideos = state.feedMine = false;
    refresh();
    search.focus({ preventScroll: true });
  }
  search.addEventListener('input', () => {
    state.feedQuery = search.value.trim();
    clearTimeout(timer);
    timer = setTimeout(refresh, 120);
  });
  reset.addEventListener('click', clear);
  controls.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const filter = filters[button.dataset.filter];
    if (filter) {
      const [key, value] = filter;
      state[key] = state[key] === value ? (value === true ? false : 0) : value;
    } else if (button.dataset.layout) {
      state.feedGrid = button.dataset.layout === 'grid';
    } else return;
    refresh();
  });
  dialog.querySelector('[data-close-viewer]').addEventListener('click', () => close());
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', () => { if (!dialog.open) close(false); });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) close();
    const button = event.target.closest('[data-step]');
    if (button) step(Number(button.dataset.step));
  });
  dialog.querySelector('[data-open-list]').addEventListener('click', () => {
    const card = selected?.closest('.moment');
    close(false); state.feedGrid = false; refresh();
    card?.querySelector('.moment-profile-link')?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'center' });
  });
  document.addEventListener('keydown', event => {
    if (state.page !== 'feed' || !state.session.authenticated || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (dialog.open) {
      if (event.target.closest('video')) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault(); step(event.key === 'ArrowRight' ? 1 : -1);
      }
    } else if (event.key === '/' && !document.querySelector('dialog[open]') && !event.target.closest('input,textarea,select,[contenteditable]')) {
      event.preventDefault(); search.focus(); search.select();
    }
  });
  media.addEventListener('touchstart', event => {
    swipe = event.touches.length === 1 && !event.target.closest('video') ? event.touches[0] : null;
  }, { passive: true });
  media.addEventListener('touchcancel', () => { swipe = null; });
  media.addEventListener('touchend', event => {
    if (!swipe) return;
    const dx = event.changedTouches[0].clientX - swipe.clientX;
    const dy = event.changedTouches[0].clientY - swipe.clientY;
    swipe = null;
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  }, { passive: true });
  return { sync, update, close, reset() {
    clearTimeout(timer); close(false); state.feedGrid = false; sync(true);
  } };
}
