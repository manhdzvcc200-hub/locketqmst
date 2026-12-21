const STORAGE_KEY = 'luma.favorite-frames.v1';
const KINDS = ['single', 'booth', 'theme'];
const MAX_PER_KIND = 500;
const MAX_SAVED_LENGTH = 256 * 1024;
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const empty = () => Object.fromEntries(KINDS.map(kind => [kind, new Set()]));

/** Cosmetic frame choices only: local to this browser/PWA, never account tokens. */
export function createFrameFavorites({ storage } = {}) {
  let loaded = false, savedStorage, state = empty();
  const pending = Object.fromEntries(KINDS.map(kind => [kind, new Map()]));
  function load() {
    if (loaded) return;
    loaded = true;
    try { savedStorage = storage === undefined ? globalThis.localStorage : storage; } catch { return; }
    refresh();
  }
  function refresh() {
    try {
      const raw = savedStorage?.getItem(STORAGE_KEY);
      if (!raw) state = empty();
      else {
        if (typeof raw !== 'string' || raw.length > MAX_SAVED_LENGTH) return;
        const value = JSON.parse(raw);
        if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1
          || KINDS.some(kind => !Array.isArray(value[kind]))) return;
        state = Object.fromEntries(KINDS.map(kind => [kind, new Set(value[kind].filter(validId).slice(0, MAX_PER_KIND))]));
      }
    } catch { /* Corrupt or blocked storage must not prevent choosing frames. */ }
    for (const kind of KINDS) for (const [id, favorite] of pending[kind]) {
      if (favorite) state[kind].add(id); else state[kind].delete(id);
    }
  }
  function group(kind) {
    if (!KINDS.includes(kind)) throw new TypeError('Nhóm khung yêu thích không hợp lệ.');
    load(); return state[kind];
  }
  function save() {
    try {
      if (!savedStorage?.setItem || KINDS.some(kind => state[kind].size > MAX_PER_KIND)) return false;
      savedStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1,
        ...Object.fromEntries(KINDS.map(kind => [kind, [...state[kind]]])) }));
      for (const kind of KINDS) pending[kind].clear();
      return true;
    } catch { return false; }
  }
  return {
    has(kind, id) { return group(kind).has(id); },
    order(kind, items) {
      const favorites = group(kind), first = [], rest = [];
      for (const item of items) (favorites.has(item?.id) ? first : rest).push(item);
      return [...first, ...rest];
    },
    toggle(kind, id) {
      if (!validId(id)) throw new TypeError('Mã khung yêu thích không hợp lệ.');
      group(kind);
      // Another tab or the PWA may have saved since this picker was opened.
      refresh();
      const favorites = group(kind), favorite = !favorites.has(id);
      if (favorite) favorites.add(id); else favorites.delete(id);
      pending[kind].set(id, favorite);
      return { favorite, persisted: save() };
    },
  };
}

// Creation is safe during import; storage is first read when the picker uses it.
export const frameFavorites = createFrameFavorites();

const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1.1 6.2-5.7-3-5.7 3 1.1-6.2L3.2 9.6l6.3-.9L12 3Z"/></svg>';

/** Independent action: place beside the selection button, never inside it. */
export function createFrameFavoriteButton({ kind, id, name, onChange = () => {}, notify = () => {}, favorites = frameFavorites } = {}) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'frame-favorite';
  button.innerHTML = STAR;
  const label = document.createElement('span'); button.append(label);
  function sync() {
    const favorite = favorites.has(kind, id);
    const description = `${favorite ? 'Bỏ yêu thích khung' : 'Yêu thích khung'} ${String(name || 'ảnh')}`;
    button.setAttribute('aria-pressed', String(favorite));
    button.setAttribute('aria-label', description); button.title = description;
    label.textContent = favorite ? 'Đã lưu' : 'Yêu thích';
  }
  button.addEventListener('click', () => {
    const result = favorites.toggle(kind, id);
    sync(); onChange(result);
    if (!result.persisted) notify('Đã đổi đánh dấu cho lần mở này; trình duyệt chưa cho lưu khung yêu thích.', true);
  });
  sync(); return { button, sync };
}
