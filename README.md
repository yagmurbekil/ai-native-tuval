# Tuval: AI-native web sayfası

Bomboş başlayan, sen ne istediğini söyledikçe şekillenen kişisel bir sayfa. "Final sınavıma geri sayım koy" dersin, yapay zekâ bir kutu önerir, "Saklayayım mı?" diye sorar, onaylarsan kutu tuvale yerleşir.

YZM301 bonus ödevi, 2. kısım.

- **Canlı link:** https://ai-native-tuval-project.vercel.app/
- **Demo videosu:** https://youtu.be/bmKBte1culU

| Boş tuval | Dolu tuval |
|---|---|
| ![Boş tuval](docs/bos-tuval.png) | ![Dolu tuval](docs/dolu-tuval.png) |

## Neler yapabiliyor?

| # | Özellik | Nasıl? |
|---|---|---|
| Z1 | Giriş | Kayıt ve giriş ekranı, kullanıcı adı ve parola ile yerel oturum. Parola PBKDF2 ile özetlenir. Her kullanıcı kendi tuvalini görür. |
| Z2 | Boş tuval | İlk girişte hiçbir hazır kutu yoktur. |
| Z3 | Niyetten kutu | Yazarak ya da "Konuş" düğmesiyle (Web Speech API). |
| Z4 | Onay | Kutu tuvalde kesikli çerçeveyle önizlenir. Düğmeyle ya da "evet" / "hayır" yazarak karar verilir. |
| Z5 | Pin, taşı, boyutlandır | Başlıktan sürükle, köşeden boyutlandır. Klavyede ok tuşları taşır, Shift + ok boyutlandırır. |
| Z6 | Düzenle ve sil | "İyileştir" ile ya da doğrudan söyleyerek ("listeme süt ekle"). Sil düğmesinin geri alması vardır. |
| Z7 | Kalıcılık | localStorage: konum, boyut, içerik ve kutunun iç durumu. |
| Z8 | Canlı yayın | Vercel |
| Z9 | Hata yönetimi | Kota, zaman aşımı, ağ, geçersiz anahtar ve bozuk çıktı ayrı mesajlarla gösterilir. Yazılan istek kaybolmaz. |

Önizleme sırasında yeni bir istek yazarsan ("mavi olsun") aynı taslak iyileştirilir. "Hayır" dersen her şey ilk hâline döner.

Kutu türleri: not, yapılacaklar, geri sayım, saat, hava durumu, grafik, bağlantılar, sayaç, zamanlayıcı.

## Mimari

```mermaid
flowchart LR
  K[Kullanıcı niyeti] --> A[ai.js: niyet + tuvaldeki kutular + şimdiki zaman]
  A --> P["/api/widget (Vercel, anahtar burada)"]
  A -. kullanıcının kendi anahtarı .-> G
  P --> G[Gemini 3.5 Flash-Lite, JSON şeması]
  G --> D{Doğrulayıcı: spec.js}
  D -- uymuyor --> H[Hata mesajı]
  D -- uyuyor --> O[Önizleme: Saklayayım mı?]
  O -- evet --> S[(localStorage)]
  O -- hayır --> X[Eski hâline dön]
```

**Karar ver, üretme.** LLM hiçbir zaman HTML ya da kod üretmez. `create`, `update`, `delete` ya da `reject` kararını verir ve katalogdaki bir kutunun alanlarını doldurur:

```json
{ "action": "create", "widget": { "type": "countdown", "title": "Final sınavı", "target": "2027-01-15T09:00", "w": 4, "h": 3, "color": "mercan" } }
```

Bu karar `public/js/shared/spec.js` içinde yeniden doğrulanır. Şemaya uymayan çıktı çizilmez. LLM metni yalnızca `textContent` ile yazılır, bağlantılarda yalnızca http(s) kabul edilir ve sayfada CSP vardır.

| Dosya | Görevi |
|---|---|
| `public/js/shared/spec.js` | Kutu kataloğu, JSON şeması, doğrulayıcı |
| `public/js/shared/gemini.js` | İstem, Gemini çağrısı, yedek model |
| `public/js/widgets.js` | Kutuları çizen hazır bileşenler |
| `public/js/app.js` | Tuval, önizleme ve onay akışı |
| `api/widget.js` | Anahtarı gizleyen proxy, IP başına istek sınırı |

**Teknolojiler:** derleme adımı olmayan JavaScript, gridstack.js, Gemini API, Open-Meteo (anahtarsız hava durumu), Vercel Functions, Node test runner, Playwright.

## Kurulum

Node.js 22 veya üstü gerekir.

```bash
npm install
cp .env.example .env    # içine GEMINI_API_KEY yaz (aistudio.google.com/apikey)
npm run dev             # http://localhost:5173
```

Vercel'de yayınlamak için depoyu içe aktar ve `GEMINI_API_KEY` ortam değişkenini ekle. Başka ayar gerekmez.

## Test

Dersteki kural: ucuz test sık, pahalı test seyrek.

| Katman | Komut | Ne kontrol eder? |
|---|---|---|
| Birim ve golden dosya | `npm test` | 10 niyetlik `tests/golden.json` şemaya uyuyor mu, normalleştirme aynı SHA-256'yı veriyor mu, 15 bilinen kötü tanım reddediliyor mu |
| Tarayıcı ve ekran görüntüsü | `npm run test:e2e` | Z1–Z7 ve Z9 akışları, HTML enjeksiyonu, dar ekran, boş ve dolu tuvalin onaylı görüntüsü |
| Gerçek LLM (eval) | `npm run eval` | Golden set, iki çağrının aynı hash'i verip vermediği, 5 metamorfik varyant |

**Yerel sonuç (24 Aralık 2026, Windows, Chrome):** `npm test` 19/19, `npm run test:e2e` 11/11. Bu iki katman LLM'i çağırmaz; yanıtlar golden dosyadan gelir. Onaylı görüntüler Windows'ta alındı, başka işletim sisteminde yeniden onaylanmaları gerekir.

### Gerçek LLM sonucu

<!-- eval -->
Son çalıştırma: 2026-12-24, `gemini-3.5-flash-lite`, 23 çağrı.

| Ölçüm | Sonuç |
|---|---|
| Golden set (eylem, tür ve kritik alanlar) | 7/10 |
| Determinizm (iki çağrıda aynı SHA-256) | 8/10 |
| Metamorfik varyantlar | 5/5 |
| Sorgu başına ortalama | 698 giriş + 96 çıkış token, yaklaşık $0.00045 |

Ayrıntı: [docs/eval-sonuclari.md](docs/eval-sonuclari.md)
<!-- /eval -->

### Determinizm

- `temperature: 0`, `seed: 42`, sabit model adı, sabit istem ve şema.
- Google'ın API tanımına göre `temperature`, Gemini 3.6 Flash ve sonrasında yok sayılıyor. 3.5 Flash-Lite bu yüzden seçildi.
- Şimdiki zaman isteğe parametre olarak verilir, testlerde sabitlenir.
- Fontlar depodadır, böylece başka fonta düşme olmaz.
- Kota dolarsa `gemini-3.1-flash-lite` devreye girer. O durumda çıktı farklı olabilir.

## Maliyet

Gemini 3.5 Flash-Lite ücretsiz katmanda kullanılabilir. Ücretli katmanda fiyatı 1M giriş token için $0.30, çıkış için $2.50. Sorgu başına tahmin yaklaşık $0.001 (2.000 giriş ve 150 çıkış token varsayımıyla). Eval çalıştırıldığında ölçülen değer yukarıdaki tabloya yazılır.

## Bilinen sınırlar

- Hesaplar ve kutular yalnızca kullanılan tarayıcıda durur, cihazlar arasında eşitlenmez. Yerel oturum kullanıcıları ayırır ama bilgisayara erişimi olan birine karşı güvenlik sağlamaz.
- Yazılan istek ve tuvaldeki kutuların içeriği Gemini'ye gönderilir.
- Sesli giriş tarayıcı desteğine bağlıdır; Firefox'ta düğme görünmez.

## Yapay zekâ kullanımı

Bu proje Claude Code ile birlikte geliştirildi.
