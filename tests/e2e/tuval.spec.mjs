import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Tarayıcı testleri LLM'i çağırmaz: yanıt golden.json'dan gelir, böylece yalnızca bizim kodumuz sınanır.
const golden = JSON.parse(readFileSync(new URL('../golden.json', import.meta.url)));
const byId = Object.fromEntries(golden.cases.map((c) => [c.id, c]));
const cards = (page) => page.locator('.grid-stack-item');

async function setup(page) {
  const ai = { next: null, calls: [] };
  await page.route('**/api/widget', async (route) => {
    const body = route.request().postDataJSON();
    ai.calls.push(body);
    const next = ai.next ?? byId[golden.cases.find((c) => c.intent === body.intent)?.id]?.expect;
    if (typeof next === 'function') return next(route);
    let decision = structuredClone(next);
    if (decision?.targetId) decision.targetId = body.focusId || body.boxes[0]?.id;
    return route.fulfill({ json: { decision: { message: '', ...decision }, model: 'test' } });
  });
  await page.route('https://geocoding-api.open-meteo.com/**', (r) => r.fulfill({ json: { results: [{ name: 'İstanbul', latitude: 41, longitude: 29 }] } }));
  await page.route('https://api.open-meteo.com/**', (r) => r.fulfill({ json: {
    current: { temperature_2m: 9.4, weather_code: 61 },
    daily: { time: ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'], weather_code: [61, 3, 0, 0, 0], temperature_2m_max: [11, 12, 13, 14, 15], temperature_2m_min: [6, 7, 8, 9, 9] },
  } }));
  return ai;
}

async function enter(page, name = 'deneme', isNew = true) {
  if (isNew) await page.getByRole('button', { name: 'Yeni hesap oluştur' }).click();
  await page.getByLabel('Kullanıcı adı').fill(name);
  await page.getByLabel('Parola', { exact: true }).fill('sinama-1234');
  if (isNew) await page.getByLabel('Parola (tekrar)').fill('sinama-1234');
  await page.getByRole('button', { name: isNew ? 'Hesabı oluştur' : 'Giriş yap' }).click();
  await expect(page.locator('#app')).toBeVisible();
}

async function say(page, intent) {
  await page.locator('#intent').fill(intent);
  await page.locator('#send').click();
}

async function add(page, id) {
  await say(page, byId[id].intent);
  await page.getByRole('button', { name: 'Evet, sakla' }).click();
}

test('Z1 Z2: giriş, boş tuval ve kullanıcıların ayrı tuvali', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await enter(page, 'ayşe');
  await expect(cards(page)).toHaveCount(0);
  await add(page, 'not');
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Çıkış yap' }).click();
  await enter(page, 'mehmet');
  await expect(cards(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Çıkış yap' }).click();
  await enter(page, 'ayşe', false);
  await expect(cards(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Çıkış yap' }).click();
  await page.getByLabel('Kullanıcı adı').fill('ayşe');
  await page.getByLabel('Parola', { exact: true }).fill('yanlış-parola');
  await page.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(page.locator('#login-error')).toContainText('yanlış');
});

test('Z1: kayıt ekranı parolaları karşılaştırır, alınmış adı reddeder ve hesabı bildirir', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Yeni hesap oluştur' }).click();
  await expect(page.getByRole('heading', { name: 'Hesap oluştur' })).toBeVisible();
  await page.getByLabel('Kullanıcı adı').fill('zeynep');
  await page.getByLabel('Parola', { exact: true }).fill('sinama-1234');
  await page.getByLabel('Parola (tekrar)').fill('baska-1234');
  await page.getByRole('button', { name: 'Hesabı oluştur' }).click();
  await expect(page.locator('#login-error')).toHaveText('Parolalar aynı değil.');
  await page.getByLabel('Parola (tekrar)').fill('sinama-1234');
  await page.getByRole('button', { name: 'Hesabı oluştur' }).click();
  await expect(page.locator('#status-text')).toContainText('Hesabın oluşturuldu, hoş geldin zeynep');
  await page.getByRole('button', { name: 'Çıkış yap' }).click();
  await page.getByRole('button', { name: 'Yeni hesap oluştur' }).click();
  await page.getByLabel('Kullanıcı adı').fill('zeynep');
  await page.getByLabel('Parola', { exact: true }).fill('sinama-1234');
  await page.getByLabel('Parola (tekrar)').fill('sinama-1234');
  await page.getByRole('button', { name: 'Hesabı oluştur' }).click();
  await expect(page.locator('#login-error')).toContainText('alınmış');
  await page.getByRole('button', { name: 'Zaten hesabım var' }).click();
  await expect(page.getByLabel('Parola (tekrar)')).toBeHidden();
});

test('Z3 Z4: niyet önizleme olur; hayır denirse kaybolur, evet denirse kalır', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await enter(page);
  await say(page, byId.saat.intent);
  await expect(page.locator('.pending')).toHaveCount(1);
  await expect(page.locator('#status-text')).toContainText('Saklayayım mı?');
  await page.getByRole('button', { name: 'Hayır' }).click();
  await expect(cards(page)).toHaveCount(0);
  // Karar verilmeden yenilenirse de kayda girmemiş olmalı.
  await say(page, byId.saat.intent);
  await expect(page.locator('.pending')).toHaveCount(1);
  await page.reload();
  await expect(cards(page)).toHaveCount(0);
  // Onay yazıyla da verilebilir.
  await say(page, byId.saat.intent);
  await expect(page.locator('.pending')).toHaveCount(1);
  await say(page, 'evet');
  await expect(page.locator('.pending')).toHaveCount(0);
  await expect(cards(page)).toHaveCount(1);
});

test('Z5 Z7: taşınan ve boyutlandırılan kutu yenilemede yerinde kalır', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await enter(page);
  await add(page, 'geri-sayim');
  await add(page, 'yapilacaklar');
  const card = cards(page).first();
  const before = await card.boundingBox();
  await page.mouse.move(before.x + 40, before.y + 20);
  await page.mouse.down();
  await page.mouse.move(before.x + 300, before.y + 320, { steps: 12 });
  await page.mouse.up();
  await card.hover();
  const b = await card.boundingBox();
  await page.mouse.move(b.x + b.width - 9, b.y + b.height - 9);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width + 210, b.y + b.height + 80, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const after = await card.boundingBox();
  expect(after.y).toBeGreaterThan(before.y + 150);
  expect(after.width).toBeGreaterThan(before.width + 100);
  await page.reload();
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem('tuval:board:deneme'))[0].id);
  const again = await page.locator(`[gs-id="${id}"]`).boundingBox();
  for (const k of ['x', 'y', 'width', 'height']) expect(Math.abs(again[k] - after[k])).toBeLessThan(2);
});

test('Z6: iyileştirme geri alınabilir ve onaylanabilir; silme geri alınabilir', async ({ page }) => {
  const ai = await setup(page);
  await page.goto('/');
  await enter(page);
  await add(page, 'geri-sayim');
  await say(page, byId.iyilestir.intent);
  await expect(page.locator('.bar')).toHaveCount(1);
  await page.getByRole('button', { name: 'Hayır' }).click();
  await expect(page.locator('.bar')).toHaveCount(0);
  await page.getByRole('button', { name: 'İyileştir' }).click();
  await say(page, byId.iyilestir.intent);
  expect(ai.calls.at(-1).focusId).toBeTruthy();
  await page.getByRole('button', { name: 'Evet, sakla' }).click();
  await page.reload();
  await expect(page.locator('.bar')).toHaveCount(1);
  await page.getByRole('button', { name: 'Sil', exact: true }).click();
  await expect(cards(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Geri al' }).click();
  await expect(cards(page)).toHaveCount(1);
  ai.next = { action: 'delete', targetId: 'x', message: 'Geri sayımı kaldırıyorum.' };
  await say(page, 'geri sayımı sil');
  await page.getByRole('button', { name: 'Evet, sil' }).click();
  await expect(cards(page)).toHaveCount(0);
  await page.reload();
  await expect(cards(page)).toHaveCount(0);
});

test('önizleme sürerken iyileştirme aynı kutuya uygulanır', async ({ page }) => {
  const ai = await setup(page);
  await page.goto('/');
  await enter(page);
  await say(page, byId.not.intent);
  await expect(page.locator('.pending')).toHaveCount(1);
  ai.next = { action: 'update', targetId: 'x', widget: { ...byId.not.expect.widget, color: 'mavi' } };
  await say(page, 'mavi olsun');
  await expect(page.locator('.pending .card')).toHaveAttribute('data-color', 'mavi');
  await page.getByRole('button', { name: 'Hayır' }).click();
  await expect(cards(page)).toHaveCount(0);
});

test('Z9: API hatası, kopan ağ, bozuk çıktı ve eksik anahtar sayfayı çökertmez', async ({ page }) => {
  const crashes = [];
  page.on('pageerror', (e) => crashes.push(e.message));
  const ai = await setup(page);
  await page.goto('/');
  await enter(page);
  await add(page, 'not');
  const cases = [
    [(r) => r.fulfill({ status: 429, json: { error: 'quota' } }), 'kotası doldu'],
    [(r) => r.fulfill({ status: 504, json: { error: 'timeout' } }), 'zamanında yanıt vermedi'],
    [(r) => r.fulfill({ status: 500, body: '<h1>hata</h1>' }), 'yanıt veremiyor'],
    [(r) => r.abort(), 'Bağlantı kurulamadı'],
    [(r) => r.fulfill({ body: 'JSON değil' }), 'geçerli bir kutu'],
    [(r) => r.fulfill({ json: { decision: { action: 'create', message: '', widget: { type: 'html', title: '<script>' } } } }), 'geçerli bir kutu'],
    [(r) => r.fulfill({ status: 404, body: 'yok' }), 'anahtarı yok'],
  ];
  for (const [next, text] of cases) {
    ai.next = next;
    await say(page, 'bir şey yap');
    await expect(page.locator('#status-text')).toContainText(text);
    await expect(page.locator('#intent')).toHaveValue('bir şey yap');
    await expect(cards(page)).toHaveCount(1);
  }
  ai.next = null;
  await add(page, 'saat');
  await expect(cards(page)).toHaveCount(2);
  expect(crashes).toEqual([]);
});

test('LLM metnindeki HTML çalıştırılmaz, düz metin görünür', async ({ page }) => {
  const ai = await setup(page);
  await page.goto('/');
  await enter(page);
  const text = '<img src=x onerror="window.kirildi=1">';
  ai.next = { action: 'create', widget: { type: 'note', title: '<b>t</b>', color: 'gri', w: 3, h: 3, text } };
  await say(page, 'x');
  await expect(page.locator('.w-note')).toHaveText(text);
  expect(await page.evaluate(() => window.kirildi)).toBeUndefined();
});

test('kutuların içi çalışır ve kaydedilir: liste, sayaç, zamanlayıcı', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-24T10:00:00+03:00') });
  await setup(page);
  await page.goto('/');
  await enter(page);
  for (const id of ['yapilacaklar', 'sayac', 'pomodoro']) await add(page, id);
  await page.getByLabel('Spor yap').check();
  await page.getByPlaceholder('Madde ekle').fill('Kitap oku');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Artır' }).click();
  await page.getByRole('button', { name: 'Başlat' }).click();
  await page.reload();
  await expect(page.getByLabel('Spor yap')).toBeChecked();
  await expect(page.getByText('Kitap oku')).toBeVisible();
  await expect(page.locator('.w-counter .big')).toContainText('1/ 8 bardak');
  await page.clock.fastForward(25 * 60 * 1000 + 2000);
  await expect(page.locator('.w-timer')).toContainText('Mola');
  await expect(page.locator('.w-timer .big')).toHaveText('05:00');
});

test('dar ekranda eklenen kutu masaüstü düzenini bozmaz', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await enter(page);
  await add(page, 'geri-sayim');
  await add(page, 'grafik');
  const wide = await cards(page).evaluateAll((els) => els.map((e) => [e.getAttribute('gs-x'), e.getAttribute('gs-w')]));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.reload();
  await add(page, 'saat');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  const again = await cards(page).evaluateAll((els) => els.map((e) => [e.getAttribute('gs-x'), e.getAttribute('gs-w')]));
  for (const w of wide) expect(again).toContainEqual(w);
  expect(again).toHaveLength(3);
  expect(Number(again.find((a) => !wide.some((w) => String(w) === String(a)))?.[1])).toBeGreaterThan(1);
});

test('ekran görüntüsü: boş ve dolu tuval onaylı görüntüyle aynı', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-24T10:00:00+03:00'));
  await setup(page);
  await page.goto('/');
  await enter(page, 'defne');
  await page.reload(); // karşılama mesajı görüntüye girmesin
  await expect(page.locator('#app')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot('bos-tuval.png');
  for (const id of ['geri-sayim', 'yapilacaklar', 'hava', 'grafik', 'sayac', 'pomodoro', 'saat']) await add(page, id);
  await page.locator('#intent').blur();
  await page.mouse.move(2, 400);
  await expect(page.locator('.w-weather .big')).toHaveText('9°');
  await expect(page).toHaveScreenshot('dolu-tuval.png');
});
