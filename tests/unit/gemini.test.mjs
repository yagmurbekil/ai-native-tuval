import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, buildRequest, cleanContext, decide } from '../../public/js/shared/gemini.js';
import { POST } from '../../api/widget.js';

const ctx = cleanContext({ intent: ' saat ', now: '2026-12-24T10:00', weekday: 'Perşembe', timezone: 'Europe/Istanbul' });
const reply = (status, body) => new Response(JSON.stringify(body), { status });
const good = { candidates: [{ content: { parts: [{ text: '{"action":"reject","message":"x"}' }] } }] };
const run = (fetchFn, opts) => decide(ctx, 'k', { fetchFn, ...opts });

test('istek deterministiktir: aynı bağlam aynı baytlar, temperature 0, sabit seed', () => {
  assert.equal(JSON.stringify(buildRequest(ctx)), JSON.stringify(buildRequest({ ...ctx })));
  const g = buildRequest(ctx).generationConfig;
  assert.deepEqual([g.temperature, g.seed, g.responseMimeType], [0, 42, 'application/json']);
  assert.equal(ctx.intent, 'saat');
});

test('kota dolunca sıradaki modele geçer', async () => {
  const urls = [];
  const out = await run(async (url) => {
    urls.push(url);
    return urls.length === 1 ? reply(429, {}) : reply(200, good);
  });
  assert.equal(out.model, MODELS[1]);
  assert.equal(urls.length, 2);
});

test('hatalar kodlara ayrılır', async () => {
  const cases = [
    [async () => reply(429, {}), 'quota'],
    [async () => reply(400, { error: { message: 'API key not valid.' } }), 'bad_key'],
    [async () => reply(500, {}), 'upstream'],
    [async () => reply(200, { candidates: [{ content: { parts: [{ text: '{"action":' }] } }] }), 'bad_output'],
    [async () => reply(200, {}), 'bad_output'],
    [async () => { throw new TypeError('fetch failed'); }, 'network'],
    [(_, { signal }) => new Promise((_, no) => { signal.addEventListener('abort', () => no(signal.reason)); }), 'timeout'],
  ];
  for (const [fetchFn, code] of cases) {
    // Bekleyen soket olmadığı için olay döngüsünü test boyunca açık tut.
    const alive = setInterval(() => {}, 50);
    await assert.rejects(run(fetchFn, { timeoutMs: 20 }), { code });
    clearInterval(alive);
  }
  await assert.rejects(decide(ctx, ''), { code: 'no_key' });
});

test('proxy: yabancı kaynağı, bozuk gövdeyi ve anahtarsız çalışmayı ayırt eder', async () => {
  delete process.env.GEMINI_API_KEY;
  const call = (body, headers = {}) => POST(new Request('http://a.test/api/widget', { method: 'POST', body, headers: { host: 'a.test', ...headers } }));
  assert.equal((await call('{}', { origin: 'https://kotu.test' })).status, 403);
  assert.equal((await call('{bozuk')).status, 400);
  assert.equal((await call('{}')).status, 400);
  const res = await call(JSON.stringify(ctx), { origin: 'http://a.test' });
  assert.deepEqual([res.status, await res.json()], [503, { error: 'no_key' }]);
});
