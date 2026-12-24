import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DECISION_SCHEMA, TYPES, normalizeDecision, normalizeSpec, SpecError } from '../../public/js/shared/spec.js';

const golden = JSON.parse(readFileSync(new URL('../golden.json', import.meta.url)));
const sha = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex');
const base = { title: 'X', color: 'sari', w: 3, h: 3 };

test('golden set 10 niyet içerir ve bütün kutu türlerini kapsar', () => {
  assert.equal(golden.cases.length, 10);
  assert.deepEqual(new Set(golden.cases.map((c) => c.expect.widget.type)), new Set(TYPES));
});

for (const c of golden.cases) {
  test(`golden: ${c.id} şemaya uyar ve aynı girdi aynı hash'i verir`, () => {
    const ids = (c.boxes ?? []).map((b) => b.id);
    const out = normalizeDecision(c.expect, ids);
    assert.equal(out.widget.type, c.expect.widget.type);
    for (const [k, v] of Object.entries(c.expect.widget)) assert.deepEqual(out.widget[k], v, k);
    // Alan sırası değişse de normalleştirme aynı baytları üretir.
    const shuffled = { ...c.expect, widget: Object.fromEntries(Object.entries(c.expect.widget).reverse()) };
    assert.equal(sha(normalizeDecision(shuffled, ids)), sha(out));
  });
}

test('bilinen kötü tanımlar reddedilir', () => {
  const bad = [
    null, [], 'metin',
    { ...base, type: 'html', text: '<b>x</b>' },
    { ...base, type: 'constructor' },
    { ...base, type: 'note' },
    { ...base, type: 'note', text: 'a', title: ' ' },
    { ...base, type: 'countdown', target: 'yarın' },
    { ...base, type: 'countdown', target: '2027-02-31T09:00' },
    { ...base, type: 'clock', timezone: 'Mars/Olympus' },
    { ...base, type: 'chart', labels: ['a', 'b'], values: [1] },
    { ...base, type: 'chart', labels: ['a', 'b'], values: [1, '2'] },
    { ...base, type: 'link', links: [{ label: 'x', url: 'javascript:alert(1)' }] },
    { ...base, type: 'timer', minutes: 0 },
    { ...base, type: 'counter', value: Infinity },
  ];
  for (const b of bad) assert.throws(() => normalizeSpec(b), SpecError, JSON.stringify(b));
});

test('boyut sınıra çekilir, bilinmeyen alan ve renk ayıklanır', () => {
  const s = normalizeSpec({ ...base, type: 'note', text: 'a', w: 99, h: -4, color: 'neon', onclick: 'x' });
  assert.deepEqual([s.w, s.h, s.color, 'onclick' in s], [12, 2, 'sari', false]);
});

test('olmayan kutuyu hedefleyen karar reddedilir', () => {
  assert.throws(() => normalizeDecision({ action: 'delete', targetId: 'yok', message: '' }, ['b1']), SpecError);
  assert.throws(() => normalizeDecision({ action: 'patlat', message: '' }), SpecError);
});

test('LLM şeması kataloğun bütün alanlarını tanımlar', () => {
  const known = Object.keys(DECISION_SCHEMA.properties.widget.properties);
  for (const c of golden.cases) for (const k of Object.keys(c.expect.widget)) assert.ok(known.includes(k), k);
});
