// Niyet -> karar. Anahtar kullanıcıdaysa doğrudan Gemini, değilse /api/widget proxy'si.
import { AiError, cleanContext, decide } from './shared/gemini.js';
import { normalizeDecision, SpecError } from './shared/spec.js';

export const ERROR_TEXT = {
  no_key: 'Sitede tanımlı bir Gemini anahtarı yok. Kendi ücretsiz anahtarını ekleyebilirsin.',
  bad_key: 'Gemini anahtarı kabul edilmedi. Anahtarı kontrol et.',
  quota: 'Yapay zekâ kotası doldu. Bir dakika sonra tekrar dene.',
  timeout: 'Yapay zekâ zamanında yanıt vermedi. Tekrar dene.',
  network: 'Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.',
  upstream: 'Yapay zekâ servisi şu anda yanıt veremiyor. Tekrar dene.',
  bad_output: 'Yapay zekâ geçerli bir kutu tarif edemedi. İsteğini biraz daha açık yazıp tekrar dene.',
  bad_request: 'Bu istek gönderilemedi. Daha kısa yazmayı dene.',
};

async function viaProxy(ctx) {
  let res;
  let data;
  try {
    res = await fetch('api/widget', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ctx),
      signal: AbortSignal.timeout(28_000),
    });
    data = await res.json().catch((e) => {
      if (e.name === 'TimeoutError' || e.name === 'AbortError') throw e;
      return null;
    });
  } catch (e) {
    throw new AiError(e.name === 'TimeoutError' ? 'timeout' : 'network');
  }
  // GitHub Pages gibi statik yayında proxy yoktur: 404 ya da 405 döner.
  if (res.status === 404 || res.status === 405) throw new AiError('no_key');
  if (!res.ok) throw new AiError(Object.hasOwn(ERROR_TEXT, data?.error) ? data.error : 'upstream');
  if (!data) throw new AiError('bad_output');
  return data;
}

export async function ask(rawCtx, key) {
  const ctx = cleanContext(rawCtx);
  const { decision } = key ? await decide(ctx, key) : await viaProxy(ctx);
  try {
    return normalizeDecision(decision, ctx.boxes.map((b) => b.id));
  } catch (e) {
    if (e instanceof SpecError) throw new AiError('bad_output', e.message);
    throw e;
  }
}
