# PPL Katalog Pazarı / PPL Catalog Market

Photon Pulse Launcher (v4.1.0 ve sonrası) için topluluk paket kataloğu. Bu depo **yalnızca JSON** tutar: hiçbir `.jar`,
`.exe`, `.dll` ya da `.so` dosyası burada barınmaz. Modlar her zaman doğrudan `cdn.modrinth.com` adresinden iner.

## Türkçe

### Nasıl çalışır

| Dosya | Ne işe yarar |
| --- | --- |
| `catalog-index.json` | Launcher'daki Katalog Pazarı kartları. Bot üretir, elle düzenlenmez. Her manifestin SHA-256'sını taşır. |
| `packs/<id>.pplpack.json` | Kurulum manifesti: ayarlar (RAM, HUD, kısa komutlar) ve mod başına Modrinth adresi, boyut, SHA-1, SHA-512, SHA-256. |
| `scripts/validate.mjs` | Doğrulayıcı (Node 20, bağımlılıksız). Launcher ile aynı kuralları uygular. |

Launcher bir pakette **Kur**'a basınca yalnızca o paketin manifestini indirir, SHA-256'sını listedeki değerle
karşılaştırır, sonra her jar'ı Modrinth CDN'den indirip boyut + SHA-1 + SHA-512 + SHA-256 ile doğrular.

### Paket gönderme

1. Launcher'da kategori çubuğunda bir kategoriye sağ tıkla, **Katalog için Paketle**'yi seç.
2. Sihirbaz Modrinth'te bulunamayan jar'ları güvenlik gereği dışarıda bırakır ve sana gösterir.
3. **GitHub'a Gönder** bu deponun paket formunu açar, kod hazır gelir. Giriş yapıp Submit demen yeterli.
4. Bot kodu Modrinth'te çözer, her jar'ı indirip doğrular ve bir PR açar. Depo sahibi onaylayınca paket katalogda görünür.

Kurallar: en çok 150 mod, manifest en çok 96 KB, RAM 1024-16384 MB, en çok 9 kısa komut, etiketler `pvp`, `survival`,
`smp`, `lowend`, `mobile`. Bir paketi yalnızca onu gönderen GitHub kullanıcısı güncelleyebilir.

### Topluluk FPS ölçümleri (v7.7)

Launcher'da kurulu bir katalog paketiyle oyunda F9 ile ölçüm alınınca, pakete ait kartta **Ölçümünü paylaş** çıkar. Düğme
`fps` etiketli bir Issue açar (yalnızca paket, ekran kartı adı, Minecraft sürümü, ortalama ve %1 düşük FPS). Bot ölçümü
`fps/<paket>.json` dosyasına ekler; `catalog-index.json` her pakete ekran kartı başına medyan özet yazar. Launcher bu
özetten "senin GPU'nda kaç FPS" tahminini gösterir: aynı kart ölçülmüşse doğrudan o medyan, ölçülmemişse ortak
paketlerdeki ölçümlerden oranla hesaplanan tahmin. Bir hesap her ekran kartı için tek ölçüm tutar, yazılımsal çizici
(llvmpipe) ölçümleri ve medyanın 3 katından uzak değerler sayılmaz.


- `intake.yml`: `paket` etiketli Issue açılınca ya da düzenlenince doğrular ve PR açar.
- `validate.yml`: her PR'da testler, ikili dosya yasağı, sahiplik ve tüm manifestlerin çevrimiçi doğrulaması.
- `fps.yml`: `fps` etiketli Issue açılınca ölçümü ekler, listeyi üretir, doğrudan main'e yazar ve Issue'yu kapatır.
- `index.yml`: main'e her birleşmede ve her pazartesi `catalog-index.json`'ı üretir, silinmiş sürümleri `broken` işaretler.

### Depo ayarları (bir kez)

- Depo herkese açık olmalı (launcher listeyi `raw.githubusercontent.com` ve `cdn.jsdelivr.net` üzerinden okur).
- Settings > Actions > General: "Read and write permissions" ve "Allow GitHub Actions to create and approve pull requests".
- Issues > Labels: `paket` ve `fps` etiketleri oluşturulmalı (formlar bu etiketleri otomatik ekler).

## English

This repository holds **only JSON**: `catalog-index.json` (the cards shown in the launcher's Catalog Market) and one
`packs/<id>.pplpack.json` install manifest per pack. No binaries are ever stored here. Each mod entry points to
`cdn.modrinth.com` and carries size, SHA-1, SHA-512 and SHA-256; the launcher verifies all of them after download.

To submit a pack, right-click a category in the launcher and choose **Pack for Catalog**. Jars that cannot be found on
Modrinth are left out for safety. **Send to GitHub** opens this repository's issue form with a short pack code; a bot
resolves it on Modrinth, downloads and hashes every jar itself, and opens a pull request for review.

Run the validator tests with `npm test` (Node 20+).
