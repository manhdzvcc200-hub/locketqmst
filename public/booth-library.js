import { frameFavorites, createFrameFavoriteButton } from './frame-favorites.js';

/** A focused, incremental picker for supported multi-photo PTB frames. */
export function mountBoothLibrary({ mount, onSelect = async () => true, notify = () => {}, favorites = frameFavorites } = {}) {
  if (!mount?.append) throw new TypeError('Thiếu vùng chọn khung Photobooth.');
  const PAGE_SIZE = 24;
  const COUNT_TABS = [
    { value: '2', label: '2 ảnh' },
    { value: '3', label: '3 ảnh' },
    { value: '4', label: '4 ảnh' },
    { value: 'other', label: 'Khác' },
  ];
  const node = (tag, className = '', text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const fold = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi');
  const assetUrl = value => {
    if (typeof value !== 'string') return '';
    if (/^\/api\/photobooth-library\/image\/(?:optimized\/|thumbnails\/)?[a-z0-9_.-]+\.(?:png|jpe?g|webp)$/i.test(value)) return value;
    if (/^\/assets\/(?:optimized|photobooth|thumbnails)\/[a-z0-9_.-]+\.(?:png|jpe?g|webp)$/i.test(value)) return value;
    try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; }
    catch { return ''; }
  };
  const listeners = [];
  const listen = (element, event, handler) => { element.addEventListener(event, handler); listeners.push(() => element.removeEventListener(event, handler)); };
  const root = node('section', 'booth-frame-picker');
  root.setAttribute('aria-label', 'Thư viện khung Photobooth');
  const searchField = node('label', 'studio-frame-search-field booth-frame-search-field');
  searchField.append(node('span', 'sr-only', 'Tìm khung Photobooth'));
  const search = node('input', 'studio-frame-search booth-frame-search');
  search.type = 'search'; search.placeholder = 'Tìm theo tên khung…'; search.autocomplete = 'off'; search.style.fontSize = '16px';
  searchField.append(search);
  const countTabs = node('div', 'booth-frame-count-tabs');
  countTabs.setAttribute('role', 'group'); countTabs.setAttribute('aria-label', 'Số ảnh trong khung');
  const themeField = node('label', 'booth-frame-theme-field');
  themeField.append(node('span', '', 'Chủ đề'));
  const theme = node('select', 'booth-frame-theme');
  theme.setAttribute('aria-label', 'Lọc khung theo chủ đề'); themeField.append(theme);
  const selection = node('p', 'booth-frame-selection');
  selection.setAttribute('role', 'status'); selection.setAttribute('aria-live', 'polite');
  const status = node('p', 'booth-frame-results');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const grid = node('div', 'studio-public-frame-grid booth-frame-grid');
  grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', 'Chọn khung Photobooth');
  const more = node('button', 'booth-frame-more', 'Xem thêm khung');
  more.type = 'button';
  root.append(searchField, countTabs, themeField, selection, status, grid, more); mount.append(root);

  let frames = [], cards = [], countButtons = [], activeCount = '4', selectedId = '', pendingId = '', visibleCount = PAGE_SIZE, revision = 0, disposed = false, allowed = false;
  let libraryNotice = '';
  const loadingIds = new Set();
  function frameCount(frame) { return Number(frame.photoCount) || frame.windows?.length || 0; }
  function countGroup(frame) { const count = frameCount(frame); return count > 4 ? 'other' : String(count); }
  function filteredCards() {
    const query = fold(search.value.trim());
    return favorites.order('booth', cards.filter(card => countGroup(card.frame) === activeCount
      && (!query || card.search.includes(query))
      && (!theme.value || card.frame.category === theme.value)));
  }
  function resetScroll() {
    if (root.closest?.('[hidden]')) return;
    grid.scrollTop = 0;
    const scroller = root.closest?.('.sheet-editor-scroll');
    if (scroller) scroller.scrollTop = 0;
  }
  function syncSelection() {
    const chosen = frames.find(frame => frame.id === selectedId);
    selection.textContent = pendingId
      ? `Đang mở ${frames.find(frame => frame.id === pendingId)?.name || 'khung'}…`
      : chosen ? `Đang chọn: ${chosen.name} · ${frameCount(chosen)} ảnh` : 'Chưa chọn khung';
    for (const card of cards) {
      const visible = card.button?.isConnected;
      if (visible) {
        card.button.setAttribute('aria-pressed', String(card.frame.id === selectedId));
        card.button.setAttribute('aria-busy', String(loadingIds.has(card.frame.id)));
        card.button.disabled = loadingIds.has(card.frame.id);
      }
    }
  }
  function createCard(card) {
    const { frame } = card;
    const shell = node('div', 'frame-favorite-card booth-frame-favorite-card'); shell.dataset.value = frame.id;
    const count = frameCount(frame);
    const button = node('button', 'studio-public-frame booth-frame-card'); button.type = 'button'; button.dataset.value = frame.id;
    button.setAttribute('aria-label', `Khung Photobooth ${frame.name}, ${count} ảnh${frame.category ? `, ${frame.category}` : ''}`);
    const artwork = node('span', 'studio-public-frame-art booth-frame-art');
    artwork.style.aspectRatio = '3 / 4';
    const image = node('img', 'studio-public-frame-image booth-frame-image');
    image.alt = ''; image.loading = 'lazy'; image.decoding = 'async'; image.style.objectFit = 'contain';
    image.src = frame.thumbnailUrl;
    listen(image, 'error', () => { image.hidden = true; artwork.classList.add('is-unavailable'); });
    artwork.append(image, node('span', 'studio-public-frame-check', '✓'));
    artwork.append(node('span', 'booth-frame-count', `${count} ảnh`));
    const meta = node('span', 'studio-public-frame-meta booth-frame-meta');
    meta.append(node('span', 'studio-public-frame-name', frame.name));
    button.append(artwork, meta);
    listen(button, 'click', () => { if (!loadingIds.has(frame.id)) return choose(frame); });
    const favorite = createFrameFavoriteButton({ kind: 'booth', id: frame.id, name: frame.name,
      favorites, notify, onChange: () => { if (!disposed) render(); } });
    shell.append(button, favorite.button);
    Object.assign(card, { button, shell, favorite });
    return shell;
  }
  function render(reset = false) {
    if (disposed) return;
    for (const control of [searchField, countTabs, themeField, selection, grid]) control.hidden = !allowed;
    if (!allowed) { grid.replaceChildren(); more.hidden = true; status.textContent = 'Đăng nhập để dùng toàn bộ khung Photobooth. Bạn vẫn có thể chụp không khung.'; return; }
    if (reset) { visibleCount = PAGE_SIZE; resetScroll(); }
    const matches = filteredCards();
    const limit = Math.min(visibleCount, matches.length);
    const visible = matches.slice(0, limit).map(card => {
      if (!card.shell) createCard(card);
      card.favorite.sync();
      return card.shell;
    });
    if (grid.childNodes.length !== visible.length || visible.some((shell, index) => grid.childNodes[index] !== shell)) {
      const focused = document.activeElement;
      const focusedIndex = [...grid.childNodes].findIndex(shell => shell.contains?.(focused));
      const restoreFocus = focused && visible.some(shell => shell.contains?.(focused));
      grid.replaceChildren(...visible);
      if (restoreFocus) focused.focus({ preventScroll: true });
      else if (focusedIndex >= 0 && visible.length) {
        matches[Math.min(focusedIndex, visible.length - 1)].favorite.button.focus({ preventScroll: true });
      }
    }
    const tabCounts = new Map(COUNT_TABS.map(tab => [tab.value, 0]));
    for (const frame of frames) tabCounts.set(countGroup(frame), (tabCounts.get(countGroup(frame)) || 0) + 1);
    for (const entry of countButtons) {
      entry.button.textContent = `${entry.label} · ${tabCounts.get(entry.value) || 0}`;
      entry.button.setAttribute('aria-pressed', String(entry.value === activeCount));
    }
    const total = frames.filter(frame => countGroup(frame) === activeCount).length;
    const shown = Math.min(visibleCount, matches.length);
    status.textContent = !frames.length ? libraryNotice || 'Chưa có khung phù hợp.'
      : !total ? `Chưa có khung ${COUNT_TABS.find(tab => tab.value === activeCount)?.label || 'khác'} trong thư viện.`
      : !matches.length ? 'Không thấy khung phù hợp. Thử tên khác hoặc đổi chủ đề nhé.'
      : `Đang xem ${shown} trong ${matches.length} khung${theme.value ? ` · ${theme.value}` : ''}`;
    more.hidden = shown >= matches.length;
    more.textContent = `Xem thêm ${Math.min(PAGE_SIZE, matches.length - shown)} khung`;
    syncSelection();
  }
  async function choose(frame) {
    if (!allowed) return;
    const request = ++revision;
    pendingId = frame.id; loadingIds.add(frame.id); syncSelection();
    try {
      const accepted = await onSelect(frame);
      if (!disposed && allowed && request === revision && accepted === true) selectedId = frame.id;
    } catch (error) {
      if (!disposed && request === revision) notify(error?.message || 'Chưa mở được khung Photobooth. Thử lại nhé.', true);
    } finally {
      loadingIds.delete(frame.id);
      if (pendingId === frame.id) pendingId = '';
      if (!disposed) { syncSelection(); render(); }
    }
  }
  function setFrames(manifest) {
    if (disposed) return;
    libraryNotice = '';
    revision++; loadingIds.clear(); pendingId = '';
    frames = [];
    const seen = new Set();
    for (const item of (Array.isArray(manifest) ? manifest : manifest?.frames || [])) {
      if (!item || typeof item.id !== 'string' || seen.has(item.id)) continue;
      const imageUrl = assetUrl(item.imageUrl);
      const count = Number(item.photoCount) || item.windows?.length || 0;
      if (!imageUrl || item.photoboothCompatible !== true || count < 2 || count > 8) continue;
      seen.add(item.id);
      const frame = { ...item, imageUrl, thumbnailUrl: assetUrl(item.thumbnailUrl) || imageUrl,
        name: String(item.name || 'Khung Photobooth'), category: String(item.category || 'Khung khác') };
      frames.push(frame);
    }
    if (!frames.some(frame => frame.id === selectedId)) selectedId = '';
    if (!frames.some(frame => countGroup(frame) === activeCount)) activeCount = '4';
    const subjects = [...new Set(frames.map(frame => frame.category))].sort((a, b) => a.localeCompare(b, 'vi'));
    const previousTheme = theme.value;
    theme.replaceChildren();
    const allSubjects = node('option', '', 'Tất cả chủ đề'); allSubjects.value = ''; theme.append(allSubjects);
    for (const subject of subjects) { const option = node('option', '', subject); option.value = subject; theme.append(option); }
    theme.value = subjects.includes(previousTheme) ? previousTheme : '';
    countTabs.replaceChildren();
    countButtons = COUNT_TABS.map(({ value, label }) => {
      const button = node('button', 'booth-frame-count-tab', label); button.type = 'button'; button.setAttribute('aria-pressed', String(value === activeCount));
      listen(button, 'click', () => { if (activeCount === value) return; activeCount = value; render(true); });
      countTabs.append(button); return { value, label, button };
    });
    cards = frames.map(frame => ({ id: frame.id, frame, button: null, shell: null, search: fold(`${frame.name} ${frame.category} ${frameCount(frame)} ảnh`) }));
    render(true);
  }
  listen(search, 'input', () => render(true));
  listen(theme, 'change', () => render(true));
  listen(more, 'click', () => { visibleCount += PAGE_SIZE; render(); });
  selection.textContent = 'Chưa chọn khung'; render();
  return {
    setFrames,
    setLibraryNotice(message) { libraryNotice = message; render(); },
    setAccess(value) { if (disposed || allowed === (value === true)) return; allowed = value === true; revision++; selectedId = ''; pendingId = ''; loadingIds.clear(); render(); },
    setSelected(id = '') { if (disposed) return; revision++; selectedId = allowed && frames.some(frame => frame.id === id) ? id : ''; pendingId = ''; loadingIds.clear(); render(); },
    getSelected() { return allowed ? frames.find(frame => frame.id === selectedId) || null : null; },
    destroy() { if (disposed) return; disposed = true; revision++; listeners.splice(0).forEach(remove => remove()); root.remove(); frames = []; cards = []; countButtons = []; loadingIds.clear(); },
  };
}
