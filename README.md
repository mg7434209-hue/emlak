# İlan AI

Yapay zekâ destekli taşınmaz ve araç ilan platformu (www.ilanai.info). İşleten: Gespa Enerji San. Tic. Ltd. Şti.

İlanlar yalnız Ticaret Bakanlığı **EİDS** (Elektronik İlan Doğrulama Sistemi) yetki sorgusu olumlu sonuçlanınca yayına girer.

## Çalıştırma

```bash
npm start        # build (SEO çıktıları) + sunucu; varlık damgası (?v=) sunum anında eklenir → http://localhost:3000
npm test         # smoke + EİDS taşınmaz + kimlik + araç testleri (canlı servislere istek atmaz)
npm run build    # yalnız build
```

Node 18+. Tek bağımlılık `@anthropic-ai/sdk` (yalnız AI İlan Stüdyosu görsel analizi; anahtar yoksa yüklenmez).

## Yapılandırma (yalnız ortam değişkenleri)

| Değişken | Amaç |
|---|---|
| `DATA_DIR` | Kalıcı veri klasörü (Railway Volume). Yoksa her dağıtımda veriler silinir. |
| `ADMIN_PASS`, `ADMIN_EMAIL`, `SESSION_SECRET` | Yönetim paneli ve oturum imzası |
| `LISTINGS_PUBLISH_ENABLED` | İlan yayını ana anahtarı (`true`); EİDS canlı değilse yine kilitli kalır |
| `EIDS_MODE` | `mock` (varsayılan) / `live` |
| `EIDS_FIRMA_KODU`, `EIDS_API_USER`, `EIDS_API_PASS`, `EIDS_GSM_FORMAT` | EİDS canlı bağlantısı |
| `SMS_API_USER`, `SMS_API_PASS`, `SMS_SENDER` | SMS doğrulama sağlayıcısı (sağlayıcı henüz seçilmedi) |
| `ANTHROPIC_API_KEY` | İsteğe bağlı: AI İlan Stüdyosu görsel analizi |

Şifre ve anahtarlar koda, loga ya da repoya yazılmaz.

## Belgeler

Proje kuralları ve mimari: [`CLAUDE.md`](CLAUDE.md) ve [`docs/`](docs/) (EİDS: `docs/eids.md`, ilan verme: `docs/ilan-verme.md`,
üyelik ve yönetim: `docs/uyelik-yonetim.md`, SEO: `docs/seo-aeo.md`, ihale: `docs/ihale.md`).

Yayın: Railway, varsayılan dal `claude/ai-real-estate-platform-89ai1h`.
