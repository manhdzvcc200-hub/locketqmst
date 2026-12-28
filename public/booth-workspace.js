/** Keep the form values/events while replacing platform popups with the page's themed controls. */
export function mountBoothSelects(root = document) {
  const controls = [];
  let opened = null;
  function close() {
    if (!opened) return;
    opened.menu.hidden = true; opened.trigger.setAttribute('aria-expanded', 'false');
    opened.trigger.removeAttribute('aria-activedescendant'); opened.wrap.classList.remove('is-open');
    opened = null;
  }
  for (const [id, label] of [['booth-layout-select', 'Bố cục'], ['booth-delay', 'Đếm ngược'], ['booth-interval', 'Giữa mỗi ảnh']]) {
    const select = root.querySelector(`#${id}`);
    if (!select?.options || !select.parentElement || select.dataset.boothEnhanced) continue;
    const make = (tag, className) => { const node = root.createElement(tag); node.className = className; return node; };
    const wrap = make('span', 'booth-select'), trigger = make('button', 'booth-select-trigger');
    const value = make('span', 'booth-select-value'), chevron = make('span', 'booth-select-chevron');
    trigger.type = 'button'; trigger.id = `${id}-trigger`; trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-label', label); trigger.setAttribute('aria-haspopup', 'listbox'); trigger.setAttribute('aria-expanded', 'false');
    const menu = make('span', 'booth-select-menu'); menu.id = `${id}-options`; menu.hidden = true;
    menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', label); trigger.setAttribute('aria-controls', menu.id);
    chevron.setAttribute('aria-hidden', 'true'); trigger.append(value, chevron); wrap.append(trigger, menu);
    const options = [...select.options].map((source, index) => {
      const option = make('span', 'booth-select-option'); option.id = `${id}-option-${index}`;
      option.setAttribute('role', 'option'); option.textContent = source.textContent; menu.append(option);
      return { source, option };
    });
    const control = { select, wrap, trigger, value, menu, options, active: -1 };
    const enabled = () => options.map((entry, index) => !entry.source.disabled && !entry.source.hidden ? index : -1).filter(index => index >= 0);
    const selected = () => options.findIndex(entry => entry.source.value === select.value);
    function highlight(index) {
      control.active = index;
      for (const [position, entry] of options.entries()) entry.option.dataset.active = String(position === index);
      if (index >= 0) trigger.setAttribute('aria-activedescendant', options[index].option.id);
    }
    function open(index = selected()) {
      if (select.disabled || !enabled().length) return;
      close(); opened = control; menu.hidden = false; trigger.setAttribute('aria-expanded', 'true'); wrap.classList.add('is-open');
      highlight(enabled().includes(index) ? index : enabled()[0]);
    }
    let previousValue = select.value;
    function sync() {
      value.textContent = options[selected()]?.source.textContent || '';
      trigger.disabled = select.disabled; trigger.setAttribute('aria-disabled', String(select.disabled));
      for (const entry of options) {
        entry.option.hidden = entry.source.hidden;
        entry.option.setAttribute('aria-selected', String(entry.source.value === select.value));
        entry.option.setAttribute('aria-disabled', String(entry.source.disabled));
      }
      if (opened === control) {
        if (select.disabled || !enabled().length) close();
        else if (previousValue !== select.value || !enabled().includes(control.active)) highlight(enabled().includes(selected()) ? selected() : enabled()[0]);
      }
      previousValue = select.value;
    }
    function choose(index) {
      const entry = options[index];
      if (select.disabled || !entry || entry.source.disabled || entry.source.hidden) return;
      const changed = select.value !== entry.source.value;
      select.value = entry.source.value; close(); sync(); trigger.focus({ preventScroll: true });
      if (changed) select.dispatchEvent(new (root.defaultView?.Event || Event)('change', { bubbles: true }));
      sync();
    }
    trigger.addEventListener('click', () => { if (opened === control) close(); else open(); });
    trigger.addEventListener('keydown', event => {
      if (select.disabled) return;
      const indices = enabled();
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        if (opened !== control) { open(event.key === 'Home' ? indices[0] : event.key === 'End' ? indices.at(-1) : selected()); return; }
        const current = indices.indexOf(control.active);
        const index = event.key === 'Home' ? indices[0] : event.key === 'End' ? indices.at(-1)
          : indices[Math.max(0, Math.min(indices.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)))];
        highlight(index);
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault(); if (opened === control) choose(control.active); else open();
      } else if (event.key === 'Escape' && opened === control) { event.preventDefault(); close(); }
      else if (event.key === 'Tab') close();
    });
    trigger.addEventListener('blur', close);
    for (const [index, entry] of options.entries()) {
      entry.option.addEventListener('pointerdown', event => event.preventDefault());
      entry.option.addEventListener('pointermove', () => { if (opened === control && !entry.source.disabled) highlight(index); });
      entry.option.addEventListener('click', event => { event.preventDefault(); choose(index); });
    }
    select.addEventListener('change', sync);
    select.hidden = true; select.tabIndex = -1; select.setAttribute('aria-hidden', 'true'); select.dataset.boothEnhanced = 'true';
    const labelNode = select.parentElement;
    select.after(wrap); if (labelNode.tagName.toLowerCase() === 'label') labelNode.htmlFor = trigger.id;
    control.sync = sync; controls.push(control); sync();
  }
  root.addEventListener?.('pointerdown', event => { if (opened && !opened.wrap.contains(event.target)) close(); });
  return { sync: () => controls.forEach(control => control.sync()), close };
}

/** Photobooth controls share the camera session, while each slot keeps its own source. */
export function mountBoothWorkspace({
  root = document, state, studio, getShotCount, getRevision, requireAuthenticated,
  openCamera, ready, countdown, flash, captureFrame, loadFrame, complete,
  resetPreview, clearPendingImport, setProcessing, setLayout, setPreset, auto, message,
}) {
  const $ = selector => root.querySelector(selector);
  const $$ = selector => [...root.querySelectorAll(selector)];
  const selects = mountBoothSelects(root);
  let selectedUpload = null;
  const thumbnails = new WeakMap();
  let slots = [];
  const make = (tag, className, text) => {
    const node = root.createElement(tag); node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const button = (className, text, label, action) => {
    const node = make('button', className, text); node.type = 'button';
    node.setAttribute('aria-label', label); node.addEventListener('click', action); return node;
  };
  const frames = () => Array.from({ length: getShotCount() }, (_, index) => state.boothFrames[index] || null);
  const count = () => frames().filter(Boolean).length;
  const isReady = () => count() === getShotCount();
  const session = () => ({ token: state.session.csrfToken, revision: getRevision() });
  const sameSession = current => state.session.authenticated && state.session.csrfToken === current.token;
  const active = current => sameSession(current)
    && getRevision() === current.revision && state.mode === 'booth' && state.page === 'camera';
  const nextEmpty = () => frames().findIndex(frame => !frame);
  // Reuse the real camera controls and caption input, including their listeners.
  const quickTools = $('#booth-quick-tools'), compose = $('.compose-area'), cameraActions = $('.camera-controls-actions');
  const composeHome = compose?.parentElement, actionsHome = cameraActions?.parentElement;
  function dockTools() {
    if (!quickTools || !composeHome || !actionsHome) return;
    if (state.mode === 'booth') {
      if (compose.parentElement !== quickTools) quickTools.append(cameraActions, compose);
    } else if (compose.parentElement === quickTools) {
      composeHome.append(compose); actionsHome.append(cameraActions);
    }
  }
  function render() {
    dockTools();
    for (const selector of ['.booth-capture-actions', '.booth-look-controls', '.booth-timer-options']) {
      const node = $(selector); if (node) node.hidden = state.mode !== 'booth';
    }
    const review = $('#booth-review'), target = $('#booth-cells');
    if (!review || !target) return;
    review.hidden = state.mode !== 'booth';
    if (state.mode !== 'booth') { selectedUpload = null; if (slots.length) target.replaceChildren(); slots = []; sync(); return; }
    target.classList.toggle('is-strip', state.boothLayout === 'strip');
    const currentFrames = frames();
    if (slots.length !== currentFrames.length) {
      slots = currentFrames.map(createSlot);
      target.replaceChildren(...slots.map(slot => slot.card));
    } else {
      currentFrames.forEach((frame, index) => {
        if (slots[index].frame === frame) return;
        const replacement = createSlot(frame, index);
        slots[index].card.replaceWith(replacement.card);
        slots[index] = replacement;
      });
    }
    sync();
  }
  function createSlot(frame, index) {
    const card = make('article', `booth-cell${frame ? '' : ' is-empty'}`);
    card.setAttribute('role', 'listitem');
    const select = button('booth-cell-preview', '', `Chọn ảnh ${index + 1}`, () => { if (!state.processing) { state.selectedBoothCell = index; sync(); } });
    if (frame) {
      if (!thumbnails.has(frame)) {
        const thumbnail = root.createElement('canvas'); thumbnail.width = 192; thumbnail.height = 192;
        const context = thumbnail.getContext('2d');
        context.drawImage(frame, 0, 0, 192, 192);
        thumbnails.set(frame, thumbnail.toDataURL('image/jpeg', .78));
      }
      const image = make('img', ''); image.src = thumbnails.get(frame);
      image.alt = `Ảnh photobooth số ${index + 1}`; image.decoding = 'async'; select.append(image);
    } else {
      select.append(make('span', 'booth-slot-placeholder', '+'), make('span', 'booth-slot-hint', 'Chụp hoặc tải ảnh lên'));
    }
    select.append(make('span', 'booth-cell-number', `Ảnh ${index + 1}`));
    const actions = make('div', 'booth-cell-actions');
    const upload = button('booth-slot-upload', frame ? 'Thay ảnh' : 'Tải ảnh', `Tải ảnh cho ô ${index + 1}`, () => chooseSlot(index));
    actions.append(upload);
    let retake, before, after;
    if (frame) {
      retake = button('booth-cell-retake', 'Chụp lại', `Chụp lại ảnh ${index + 1}`, () => manual(index));
      actions.append(retake);
      before = button('booth-cell-action is-before', '←', `Đưa ảnh ${index + 1} lên trước`, () => move(index, -1));
      after = button('booth-cell-action', '→', `Đưa ảnh ${index + 1} xuống sau`, () => move(index, 1));
      actions.append(before, after);
    }
    card.append(select, actions);
    return { frame, card, select, upload, retake, before, after };
  }
  function sync() {
    for (const selector of ['.booth-capture-actions', '.booth-look-controls', '.booth-timer-options']) {
      const node = $(selector); if (node) node.hidden = state.mode !== 'booth';
    }
    const busy = state.processing || state.cameraOpening;
    const live = $('#booth-live');
    if (live) {
      live.hidden = state.mode !== 'booth' || getShotCount() < 2;
      live.disabled = busy || !isReady();
      live.title = isReady() ? 'Tạo video lặp từ các ảnh trong dải' : 'Chụp hoặc chọn đủ ' + getShotCount() + ' ảnh để tạo video';
    }
    const duplicate = $('#booth-duplicate');
    if (duplicate) duplicate.disabled = busy || !count();
    const selectedIndex = state.selectedBoothCell, activeSlot = slots[selectedIndex];
    const tools = $('.booth-slot-tools');
    if (tools) {
      tools.hidden = !activeSlot?.frame || state.mode !== 'booth';
      const number = $('#booth-selected-number');
      if (number) number.textContent = `Ảnh ${selectedIndex + 1}`;
      const before = $('#booth-move-before'), after = $('#booth-move-after');
      if (before) before.disabled = busy || !state.boothFrames[selectedIndex - 1];
      if (after) after.disabled = busy || !state.boothFrames[selectedIndex + 1];
    }
    for (const selector of ['#booth-selected-upload', '#booth-selected-retake', '#choose-booth-frame', '#booth-manual', '#booth-auto', '#booth-reset', '#booth-upload', '#booth-layout-select', '#booth-delay', '#booth-interval']) {
      const node = $(selector); if (node) node.disabled = busy;
    }
    slots.forEach((slot, index) => {
      const selected = state.selectedBoothCell === index;
      slot.card.classList.toggle('is-selected', selected);
      slot.select.setAttribute('aria-pressed', String(selected));
      slot.upload.disabled = busy; slot.select.disabled = busy;
      if (slot.retake) slot.retake.disabled = busy;
      if (slot.before) slot.before.disabled = busy || index === 0 || !state.boothFrames[index - 1];
      if (slot.after) slot.after.disabled = busy || index === getShotCount() - 1 || !state.boothFrames[index + 1];
    });
    const progress = $('#booth-workspace-count'); if (progress) progress.textContent = `${count()}/${getShotCount()} ảnh`;
    const layout = $('#booth-layout-select'); if (layout) layout.value = state.boothLayout;
    for (const [id, key] of [['booth-delay', 'boothDelay'], ['booth-interval', 'boothInterval']]) {
      const select = $(`#${id}`); if (select && state[key] != null) select.value = String(state[key]);
    }
    if (state.mode !== 'booth') selects.close();
    selects.sync();
    const settings = studio.getSettings();
    $$('[data-booth-preset]').forEach(node => {
      node.disabled = busy; node.setAttribute('aria-pressed', String(node.dataset.boothPreset === settings.preset));
    });
    $$('[data-booth-effect]').forEach(node => {
      node.disabled = busy; node.setAttribute('aria-pressed', String((settings.boothEffects || []).includes(node.dataset.boothEffect)));
    });
  }
  function chooseSlot(index) {
    if (state.processing || state.cameraOpening || !requireAuthenticated()) return;
    selectedUpload = { index, ...session() }; const input = $('#booth-slot-input');
    if (input) { input.value = ''; input.click(); }
  }
  function commit(index, frame) {
    state.boothFrames[index] = frame; state.boothRetakeIndex = null;
    state.selectedBoothCell = nextEmpty() < 0 ? index : nextEmpty();
    if (isReady()) complete();
    else { state.original = null; resetPreview(); message(`Đã có ${count()}/${getShotCount()} ảnh. Chụp hoặc tải ảnh cho ô tiếp theo.`); }
    render();
  }
  function move(index, offset) {
    if (state.processing) return;
    const other = index + offset;
    if (!state.boothFrames[other]) return;
    [state.boothFrames[index], state.boothFrames[other]] = [state.boothFrames[other], state.boothFrames[index]];
    state.selectedBoothCell = other; if (isReady()) complete(); render();
  }
  async function withCamera(take) {
    if (state.processing || state.cameraOpening || !requireAuthenticated() || state.mode !== 'booth') return;
    // Opening the camera clears the canvas, even before the countdown begins.
    const previous = state.original && isReady()
      ? { original: state.original, keepCamera: !!state.stream } : null;
    const priorFrames = previous && [...state.boothFrames];
    const before = session();
    if (!state.stream && !await openCamera()) return;
    // Opening a camera changes its revision. Authentication may also change while permission is pending.
    if (!sameSession(before) || state.mode !== 'booth' || state.page !== 'camera') return;
    const current = session();
    resetPreview();
    try { await take(current); }
    finally {
      // Never restore a previous session or overwrite a newly started strip.
      if (previous && active(current) && !state.original && isReady()
        && priorFrames.every((frame, i) => frame === state.boothFrames[i])) {
        const cancelled = state.captureCancelled;
        complete(previous);
        message(cancelled ? 'Đã huỷ chụp. Bộ ảnh trước vẫn được giữ.' : 'Chưa chụp được ảnh mới. Bộ ảnh trước vẫn được giữ.', !cancelled);
      }
    }
  }
  function manual(index) {
    return withCamera(current => captureSlot(current, index));
  }
  async function captureSlot(current, index) {
    if (!Number.isInteger(index)) index = !state.boothFrames[state.selectedBoothCell] || isReady() ? state.selectedBoothCell || 0 : nextEmpty();
    state.selectedBoothCell = index;
    state.processing = true; state.captureCancelled = false; setProcessing(true); sync();
    const cancel = $('#cancel-booth-capture'); if (cancel) cancel.hidden = false;
    try {
      await ready();
      await countdown(state.boothDelay, index + 1, getShotCount());
      if (!active(current) || state.captureCancelled || !state.stream) return;
      const flashing = flash(), frame = captureFrame();
      await flashing;
      if (!active(current) || state.captureCancelled || !state.stream) return;
      commit(index, frame);
    } catch (error) { if (active(current)) message(error.message || 'Chưa chụp được ảnh. Bạn thử lại nhé.', !state.captureCancelled); }
    finally {
      if (sameSession(current)) { state.processing = false; setProcessing(false); if (cancel) cancel.hidden = true; render(); }
    }
  }
  async function upload(file, index) {
    if (!file || !Number.isInteger(index) || index < 0 || index >= getShotCount() || state.processing || !requireAuthenticated()) return;
    if (file.size > 25 * 1024 * 1024) { message('Chọn ảnh nhỏ hơn 25 MB để chỉnh sửa mượt hơn.', true); return; }
    const current = session(); state.processing = true; setProcessing(true); sync();
    try {
      const frame = await loadFrame(file);
      if (active(current)) commit(index, frame);
    } catch (error) { if (active(current)) message('Chưa đọc được ảnh. Bạn thử JPEG, PNG hoặc WebP nhé.', true); }
    finally { if (sameSession(current)) { state.processing = false; setProcessing(false); render(); } }
  }
  function reset() {
    if (state.processing || state.cameraOpening) return;
    state.boothFrames = []; state.boothRetakeIndex = null; state.selectedBoothCell = 0; state.original = null;
    selectedUpload = null;
    clearPendingImport?.();
    resetPreview(); render(); message('Sẵn sàng cho một bộ ảnh mới.');
  }
  function duplicate() {
    if (state.mode !== 'booth' || state.processing || state.cameraOpening || !requireAuthenticated()) return;
    const source = state.boothFrames[state.selectedBoothCell] || frames().find(Boolean);
    if (!source) return;
    if (frames().some(frame => frame && frame !== source) && !root.defaultView?.confirm('Thay các ảnh còn lại bằng ảnh đã chọn?')) return;
    // Originals are immutable. Replacing an individual slot replaces only its reference.
    state.boothFrames = Array(getShotCount()).fill(source);
    state.boothRetakeIndex = null;
    complete(); render();
  }
  $('#booth-duplicate')?.addEventListener('click', duplicate);
  $('#booth-move-before')?.addEventListener('click', () => move(state.selectedBoothCell, -1));
  $('#booth-move-after')?.addEventListener('click', () => move(state.selectedBoothCell, 1));
  $('#booth-selected-upload')?.addEventListener('click', () => chooseSlot(state.selectedBoothCell));
  $('#booth-selected-retake')?.addEventListener('click', () => manual(state.selectedBoothCell));
  $('#booth-manual')?.addEventListener('click', () => manual());
  $('#booth-auto')?.addEventListener('click', () => withCamera(() => {
    state.boothRetakeIndex = null;
    return auto();
  }));
  $('#booth-reset')?.addEventListener('click', reset);
  $('#booth-upload')?.addEventListener('click', () => {
    if (!requireAuthenticated() || state.processing) return;
    const input = $('#image-input'); if (input) { input.multiple = true; input.click(); }
  });
  $('#booth-slot-input')?.addEventListener('change', async event => {
    const selection = selectedUpload;
    selectedUpload = null;
    const file = event.target.files?.[0];
    event.target.value = '';
    if (selection && active(selection)) await upload(file, selection.index);
  });
  $('#booth-layout-select')?.addEventListener('change', event => { if (!state.processing) setLayout(event.target.value); });
  $$('[data-booth-preset]').forEach(node => node.addEventListener('click', () => { if (!state.processing) { setPreset(node.dataset.boothPreset); sync(); } }));
  $$('[data-booth-effect]').forEach(node => node.addEventListener('click', () => { if (!state.processing) { studio.setBoothEffect?.(node.dataset.boothEffect); sync(); } }));
  render();
  return { render, sync, manual, upload, reset, isReady };
}
