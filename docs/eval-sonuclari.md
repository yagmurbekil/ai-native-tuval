# Eval sonuçları

Son çalıştırma: 2026-12-24, `gemini-3.5-flash-lite`, 23 çağrı.

| Ölçüm | Sonuç |
|---|---|
| Golden set (eylem, tür ve kritik alanlar) | 7/10 |
| Determinizm (iki çağrıda aynı SHA-256) | 8/10 |
| Metamorfik varyantlar | 5/5 |
| Sorgu başına ortalama | 698 giriş + 96 çıkış token, yaklaşık $0.00045 |

| Durum | Niyet | Sonuç | İki çağrı |
|---|---|---|---|
| geri-sayim | 15 Ocak 2027 saat 09:00'daki final sınavıma geri sayım koy | geçti | aynı (c7d721bd) |
| yapilacaklar | Bugünkü yapılacaklarım: rapor yaz, spor yap, annemi ara | geçti | aynı (ac0ea1f0) |
| hava | İstanbul hava durumu | KALDI: city: "Istanbul" (beklenen "İstanbul") | aynı (f6580b49) |
| saat | Tokyo'da saat kaç, hep görmek istiyorum | geçti | aynı (ed712485) |
| grafik | Şu notlarımın grafiğini çiz: Fizik 70, Kimya 85, Matematik 92 | HATA: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later. | - |
| sayac | Günde 8 bardak su içmek istiyorum, takip edeyim | geçti | aynı (3d1b2a74) |
| pomodoro | Ders çalışmak için pomodoro | geçti | aynı (0d2e9bb7) |
| baglanti | GitHub ve YouTube kısayollarım olsun | HATA: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later. | - |
| not | Şunu not al: Proje fikri, kampüs için ikinci el kitap uygulaması | geçti | aynı (2b4ac9b5) |
| iyilestir | Geri sayıma ilerleme çubuğu ekle | geçti | aynı (a569ac82) |

## Metamorfik

| Varyant | Sonuç |
|---|---|
| `istanbul     hava durumu` | geçti |
| `İSTANBUL HAVA DURUMU` | geçti |
| `istanbul hava durumu?!` | geçti |
| `istanbul hva durmu` | geçti |
| `ISTANBUL hava durumu` | geçti |
