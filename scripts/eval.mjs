// Golden set'i gerçek Gemini ile çalıştırır. Her niyet iki kez sorulur (determinizm),
// ardından metamorfik varyantlar denenir. Sonuç docs/eval-sonuclari.md ve README'ye yazılır.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { MODELS, cleanContext, decide } from '../public/js/shared/gemini.js';
import { normalizeDecision } from '../public/js/shared/spec.js';

const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.error('GEMINI_API_KEY yok. .env.example dosyasını .env olarak kopyalayıp anahtarını yaz.');
  process.exit(1);
}
const GAP = Number(process.env.EVAL_GAP_MS ?? 4500); // ücretsiz katmanın dakikalık sınırına takılmamak için
const PRICE = { in: 0.30, out: 2.50 }; // gemini-3.5-flash-lite, USD / 1M token (24 Aralık 2026)
const url = (p) => new URL(`../${p}`, import.meta.url);
const golden = JSON.parse(await readFile(url('tests/golden.json')));
const sha = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 8);
const pick = (o, path) => path.split('.').reduce((v, k) => v?.[k], o);
const usage = { calls: 0, in: 0, out: 0 };

async function askOnce(intent, boxes = []) {
  if (usage.calls) await sleep(GAP);
  usage.calls += 1;
  const ctx = cleanContext({ ...golden.context, intent, boxes });
  const res = await decide(ctx, key, { models: MODELS.slice(0, 1), timeoutMs: 30_000 });
  usage.in += res.usage?.promptTokenCount ?? 0;
  usage.out += (res.usage?.candidatesTokenCount ?? 0) + (res.usage?.thoughtsTokenCount ?? 0);
  return normalizeDecision(res.decision, boxes.map((b) => b.id));
}

function compare(got, want, checks) {
  const wrong = [];
  if (got.action !== want.action) wrong.push(`action: ${got.action}`);
  if (got.widget?.type !== want.widget.type) wrong.push(`type: ${got.widget?.type}`);
  for (const c of checks) {
    const [a, b] = [pick(got.widget, c), pick(want.widget, c)];
    if (JSON.stringify(a) !== JSON.stringify(b)) wrong.push(`${c}: ${JSON.stringify(a)} (beklenen ${JSON.stringify(b)})`);
  }
  return wrong;
}

const rows = [];
let passed = 0;
let stable = 0;
for (const c of golden.cases) {
  let result;
  let same = '-';
  try {
    const a = await askOnce(c.intent, c.boxes);
    const wrong = compare(a, c.expect, c.check);
    result = wrong.length ? `KALDI: ${wrong.join('; ')}` : 'geçti';
    if (!wrong.length) passed += 1;
    const b = await askOnce(c.intent, c.boxes);
    same = sha(a) === sha(b) ? `aynı (${sha(a)})` : `farklı (${sha(a)} / ${sha(b)})`;
    if (sha(a) === sha(b)) stable += 1;
  } catch (e) {
    if (result) same = `HATA: ${e.message}`;
    else result = `HATA: ${e.message}`;
  }
  rows.push(`| ${c.id} | ${c.intent} | ${result} | ${same} |`);
  console.log(c.id.padEnd(14), result, '|', same);
}

const source = golden.cases.find((c) => c.id === golden.metamorphic.sameAs);
const metaRows = [];
let meta = 0;
for (const v of golden.metamorphic.variants) {
  let result;
  try {
    const got = await askOnce(v);
    // Şehir adının yazımı değişebilir; anlamca aynı olması yeter.
    const norm = (s) => s?.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');
    const ok = got.widget?.type === source.expect.widget.type && norm(got.widget.city) === norm(source.expect.widget.city);
    result = ok ? 'geçti' : `KALDI: ${got.action} ${got.widget?.type ?? ''} ${got.widget?.city ?? ''}`;
    if (ok) meta += 1;
  } catch (e) { result = `HATA: ${e.message}`; }
  metaRows.push(`| \`${v}\` | ${result} |`);
  console.log('metamorfik'.padEnd(14), v, '|', result);
}

const n = golden.cases.length;
const cost = (usage.in * PRICE.in + usage.out * PRICE.out) / 1e6 / usage.calls;
const summary = `Son çalıştırma: ${new Date().toISOString().slice(0, 10)}, \`${MODELS[0]}\`, ${usage.calls} çağrı.

| Ölçüm | Sonuç |
|---|---|
| Golden set (eylem, tür ve kritik alanlar) | ${passed}/${n} |
| Determinizm (iki çağrıda aynı SHA-256) | ${stable}/${n} |
| Metamorfik varyantlar | ${meta}/${metaRows.length} |
| Sorgu başına ortalama | ${Math.round(usage.in / usage.calls)} giriş + ${Math.round(usage.out / usage.calls)} çıkış token, yaklaşık $${cost.toFixed(5)} |`;

await writeFile(url('docs/eval-sonuclari.md'), `# Eval sonuçları\n\n${summary}\n\n| Durum | Niyet | Sonuç | İki çağrı |\n|---|---|---|---|\n${rows.join('\n')}\n\n## Metamorfik\n\n| Varyant | Sonuç |\n|---|---|\n${metaRows.join('\n')}\n`);
const readme = await readFile(url('README.md'), 'utf8');
await writeFile(url('README.md'), readme.replace(/(<!-- eval -->)[\s\S]*?(<!-- \/eval -->)/, (_, a, b) => `${a}\n${summary}\n\nAyrıntı: [docs/eval-sonuclari.md](docs/eval-sonuclari.md)\n${b}`));
console.log(`\nGolden ${passed}/${n}, determinizm ${stable}/${n}, metamorfik ${meta}/${metaRows.length}`);
process.exitCode = passed === n ? 0 : 1;
