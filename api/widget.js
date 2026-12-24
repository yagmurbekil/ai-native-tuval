// Vercel fonksiyonu: Gemini anahtarı yalnızca burada, ortam değişkeninde durur.
import { AiError, LIMITS, cleanContext, decide } from '../public/js/shared/gemini.js';

const STATUS = { no_key: 503, bad_key: 502, quota: 429, timeout: 504, network: 502, upstream: 502, bad_output: 502, bad_request: 400 };

// Aynı fonksiyon örneği içinde IP başına dakikada 15 istek. Örnekler arasında
// paylaşılmaz; asıl sınır Gemini kotasıdır, bu yalnızca tek kaynaktan gelen seli keser.
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  if (hits.size > 1000) hits.clear();
  hits.set(ip, recent);
  return recent.length > 15;
}

const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request) {
  try {
    const origin = request.headers.get('origin');
    if (origin && new URL(origin).host !== request.headers.get('host')) {
      return json(403, { error: 'bad_request' });
    }
    if (limited(request.headers.get('x-forwarded-for')?.split(',')[0] ?? 'yerel')) {
      return json(429, { error: 'quota' });
    }
    const raw = await request.text();
    if (raw.length > LIMITS.bytes * 2) throw new AiError('bad_request');
    let body;
    try { body = JSON.parse(raw); } catch { throw new AiError('bad_request'); }
    const { decision, model } = await decide(cleanContext(body), process.env.GEMINI_API_KEY);
    return json(200, { decision, model });
  } catch (e) {
    const code = e instanceof AiError ? e.code : 'upstream';
    console.error('widget', code, e.message);
    return json(STATUS[code] ?? 500, { error: code });
  }
}
