import { test } from 'node:test';
import assert from 'node:assert/strict';
import { livePlan, recapPlan } from '../public/clip-studio.js';

test('Photobooth Live loops 1–2–3–4–3–2 without pausing twice at either end', () => {
  const plan = livePlan(4);
  assert.equal(plan.duration, 4.8);
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => plan.at(i * 8 / 30)), [0, 1, 2, 3, 2, 1, 0, 1]);
  for (const count of [2, 3, 4, 6, 12]) for (const hold of [5, 8, 12]) {
    const loop = livePlan(count, hold);
    assert.equal(loop.at(loop.duration), 0);
    assert.equal(loop.at(loop.duration - 1 / 30), 1);
    assert.ok(loop.duration > 0 && loop.duration <= 30);
    const keys = new Set(Array.from({length:Math.round(loop.duration * 30)}, (_, i) => loop.at(i / 30)));
    assert.deepEqual([...keys], Array.from({length:count}, (_, i) => i));
  }
  for (const count of [0, 1, 4.2, 100]) assert.throws(() => livePlan(count));
  assert.throws(() => livePlan(4, 0));
});

test('QMST Recap title, Vietnam dates, timeline and centered square crops match the selected period', () => {
  const source = { width: 1200, height: 800 };
  const photos = [1,2,3].map((day, i) => ({ image: i ? { width:640, height:900 } : source,
    createdAt: Date.parse('2026-04-0' + day + 'T17:20:00Z') }));
  const seen = [], titles = [];
  const ctx = { fillRect() {}, scale() {}, drawImage(...v) { seen.push(v); }, fillText(s) { titles.push(s); },
    createLinearGradient() { return {addColorStop(){}}; } };
  const plan = recapPlan(photos, 2026, 4);
  plan.draw(ctx, 0, 720);
  assert.deepEqual(seen[0], [source,200,0,800,800,0,0,720,720]);
  assert.ok(titles.includes('Tháng 4/2026'));
  for (let i = 0; i < photos.length; i++) {
    plan.draw(ctx, 2.5 + 2 * i, 720);
    assert.equal(seen.at(-1)[0], photos[i].image);
    assert.ok(titles.includes('0' + (i + 2) + ' / 04 / 2026'));
  }
  plan.draw(ctx, plan.duration - 1/30, 720);
  assert.equal(seen.at(-1)[0], photos.at(-1).image);
  assert.throws(() => recapPlan([], 2026));
  for (const n of [1, 4, 9, 18]) {
    const year = recapPlan(Array(n).fill(photos[0]), 2026);
    year.draw(ctx, 0, 720);
    assert.ok(titles.includes('Năm 2026'));
    assert.ok(year.duration > 2 && year.duration <= 30);
  }
});
