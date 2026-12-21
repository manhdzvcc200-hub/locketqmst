import test from 'node:test';
import assert from 'node:assert/strict';
import { mountBoothSelects } from '../public/booth-workspace.js';

class Element extends EventTarget {
  constructor(tag, document) {
    super(); this.tagName = tag.toUpperCase(); this.ownerDocument = document; this.children = []; this.attributes = new Map();
    this.dataset = {}; this.disabled = false; this.hidden = false; this.className = '';
    this.classList = { add: name => { this.className += ` ${name}`; }, remove: name => { this.className = this.className.split(' ').filter(value => value !== name).join(' '); } };
  }
  append(...children) { children.forEach(child => { child.parentElement = this; this.children.push(child); }); }
  after(node) { node.parentElement = this.parentElement; this.parentElement.children.splice(this.parentElement.children.indexOf(this) + 1, 0, node); }
  contains(node) { return this === node || this.children.some(child => child.contains(node)); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  getAttribute(name) { return this.attributes.get(name); }
  focus() { this.ownerDocument.activeElement = this; }
  fire(type, properties = {}) { const event = new Event(type, { cancelable: true }); Object.assign(event, properties); this.dispatchEvent(event); return event; }
  click() { return this.fire('click'); }
}
const walk = node => [node, ...node.children.flatMap(walk)];
function harness() {
  const document = new EventTarget(), labels = [], native = new Map();
  document.defaultView = { Event };
  document.createElement = tag => new Element(tag, document);
  document.querySelector = selector => native.get(selector.slice(1));
  for (const [id, options, selected] of [
    ['booth-layout-select', [['grid', 'Lưới 2 × 2'], ['strip', 'Dải ảnh']], 'grid'],
    ['booth-delay', [['3', '3 giây'], ['5', '5 giây'], ['10', '10 giây']], '3'],
    ['booth-interval', [['2', '2 giây'], ['3', '3 giây'], ['5', '5 giây'], ['10', '10 giây']], '3'],
  ]) {
    const label = document.createElement('label'), select = document.createElement('select'); select.id = id; select.value = selected;
    select.options = options.map(([value, textContent]) => ({ value, textContent, hidden: false, disabled: false }));
    label.append(select); labels.push(label); native.set(id, select);
  }
  const manager = mountBoothSelects(document);
  const find = id => labels.flatMap(walk).find(node => node.id === id);
  return { document, labels, native, manager, find, trigger: id => find(`${id}-trigger`), menu: id => find(`${id}-options`) };
}

test('three themed comboboxes keep their native IDs and values while exposing labelled listboxes', () => {
  const h = harness();
  for (const [index, id] of [...h.native.keys()].entries()) {
    const select = h.native.get(id), trigger = h.trigger(id), menu = h.menu(id);
    assert.equal(select.id, id); assert.equal(select.hidden, true); assert.equal(select.tabIndex, -1);
    assert.equal(trigger.getAttribute('role'), 'combobox'); assert.equal(trigger.getAttribute('aria-controls'), menu.id);
    assert.equal(menu.getAttribute('role'), 'listbox'); assert.equal(menu.hidden, true);
    assert.equal(h.labels[index].htmlFor, trigger.id);
    assert.equal(menu.children.filter(node => node.getAttribute('aria-selected') === 'true').length, 1);
  }
  h.trigger('booth-delay').click();
  h.trigger('booth-interval').click();
  assert.equal(h.menu('booth-delay').hidden, true, 'opening another picker closes the first');
  assert.equal(h.menu('booth-interval').hidden, false);
});

test('keyboard choices dispatch one existing native change event and sync without replacing focused nodes', () => {
  const h = harness(), native = h.native.get('booth-layout-select'), trigger = h.trigger('booth-layout-select');
  const changes = []; native.addEventListener('change', event => changes.push(event.target.value));
  trigger.focus(); trigger.fire('keydown', { key: 'ArrowDown' });
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  trigger.fire('keydown', { key: 'End' }); trigger.fire('keydown', { key: 'Enter' });
  assert.equal(native.value, 'strip'); assert.deepEqual(changes, ['strip']);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false'); assert.equal(h.document.activeElement, trigger);
  native.value = 'grid'; h.manager.sync();
  assert.equal(h.trigger('booth-layout-select'), trigger); assert.equal(h.document.activeElement, trigger);
  assert.equal(trigger.children[0].textContent, 'Lưới 2 × 2');
  trigger.click(); trigger.fire('keydown', { key: 'Home' }); trigger.fire('keydown', { key: ' ' });
  assert.deepEqual(changes, ['strip'], 'choosing the same value emits no duplicate update');
});

test('Escape, Tab, blur and outside pointer dismiss without committing a hovered or active choice', () => {
  const h = harness(), trigger = h.trigger('booth-delay'), native = h.native.get('booth-delay');
  for (const key of ['Escape', 'Tab']) {
    trigger.click(); trigger.fire('keydown', { key: 'End' });
    const event = trigger.fire('keydown', { key });
    assert.equal(h.menu('booth-delay').hidden, true); assert.equal(native.value, '3');
    if (key === 'Tab') assert.equal(event.defaultPrevented, false, 'Tab keeps normal navigation');
  }
  trigger.click(); trigger.fire('blur'); assert.equal(h.menu('booth-delay').hidden, true);
  trigger.click(); h.document.dispatchEvent(new Event('pointerdown')); assert.equal(h.menu('booth-delay').hidden, true);
});

test('pointer choices prevent label activation, and disabled fields/options cannot change values', () => {
  const h = harness(), trigger = h.trigger('booth-interval'), native = h.native.get('booth-interval');
  trigger.click();
  const choice = h.menu('booth-interval').children[2];
  assert.equal(choice.click().defaultPrevented, true, 'click must not activate the wrapping label and reopen the picker');
  assert.equal(native.value, '5'); assert.equal(h.menu('booth-interval').hidden, true);
  native.options[3].disabled = true; h.manager.sync();
  trigger.click(); trigger.fire('keydown', { key: 'End' }); trigger.fire('keydown', { key: 'Enter' });
  assert.equal(native.value, '5', 'keyboard skips the disabled final option');
  trigger.click(); native.disabled = true; h.manager.sync();
  assert.equal(trigger.disabled, true); assert.equal(trigger.getAttribute('aria-disabled'), 'true');
  assert.equal(h.menu('booth-interval').hidden, true);
  trigger.click(); choice.click(); assert.equal(h.menu('booth-interval').hidden, true); assert.equal(native.value, '5');
  native.disabled = false; native.value = '10'; native.dispatchEvent(new Event('change'));
  assert.equal(trigger.children[0].textContent, '10 giây');
  trigger.click(); native.value = '2'; h.manager.sync();
  assert.equal(trigger.getAttribute('aria-activedescendant'), 'booth-interval-option-0');
  trigger.fire('keydown', { key: 'Enter' }); assert.equal(native.value, '2');
});
