# Şirket sunucusuna kurulum

Bu rehber İKBenimle'yi tek bir Linux sunucusunda canlı kullanıma açar. Yalnız
denemek için [README'deki yerel kurulum](../README.md#ilk-kurulum-docker-ile-çalıştırma)
yeterlidir.

## Gerekenler

- Linux sunucu (Ubuntu/Debian önerilir), en az 2 CPU ve 4 GB bellek, 20 GB boş disk.
  Bunlar başlangıç önerisidir; ölçülmüş kapasite değeri değildir.
- [Docker Engine ve Compose v2](https://docs.docker.com/engine/install/), Git
- Sunucuyu gösteren bir alan adı, örneğin `portal.firma.com`
- Boş 80 ve 443 portları

## Kurulum

```sh
git clone https://github.com/emremetin-123/ikbenimle.git
cd ikbenimle
./install.sh
```

Yayınlanmış bir sürümü kurmak için `./install.sh` öncesinde
`git checkout vX.Y.Z` çalıştırın. Sürüm etiketinde hazır imajlar indirilir;
indirilemezse veya etikette değilseniz imajlar sunucuda derlenir.

Betik alan adını, sertifika türünü, şehri, yedek dizinini ve ilk yöneticinin
bilgilerini sorar. Parolaları kendisi üretir, veritabanını hazırlar, servisleri
başlatır, günlük yedeği açar ve ekrana **yöneticinin geçici parolasını** yazar.
Bu parola bir kez gösterilir ve ilk girişte değiştirilir.

Kurulum yarıda kalırsa nedeni giderip `./install.sh` komutunu yeniden çalıştırın;
mevcut ayarlarla kaldığı yerden devam eder. Soru sormadan kurmak için
`./install.sh --help` seçeneklerine bakın.

### Sertifika türü

| Tür | Ne zaman |
| --- | --- |
| `auto` | Portal internetten erişilebiliyorsa. Let's Encrypt sertifikası alınır ve yenilenir. |
| `custom` | Şirketin kendi sertifikası varsa. Önce `certs/fullchain.pem` ve `certs/privkey.pem` dosyalarını koyun. Yenilenince dosyaları değiştirip `docker compose restart caddy` çalıştırın. |
| `internal` | Yalnız iç ağda deneme. Caddy'nin kök sertifikası cihazlara yüklenmedikçe tarayıcı uyarı verir ve push bildirimi çalışmaz. |

## Kurulumdan hemen sonra

1. `secrets/restic_password` dosyasını **sunucu dışında** güvenli bir yerde
   saklayın. Kaybolursa yedekler açılamaz.
2. Yedekleri başka bir diske veya sunucuya taşıyın. Varsayılan `./backups`
   dizini aynı disktedir ve disk arızasında uygulamayla birlikte kaybolur.
   Seçenekler [Yedekleme](../ops/backup/README.md) belgesindedir.
3. `docker compose ps` ile servisleri kontrol edin. `backup-scheduler` ilk
   yedeği kurulumdan hemen sonra alır.
4. **Sistem → Modüller** ekranından kullanmayacağınız modülleri kapatın. ERP
   bağlantınız yoksa İzin Talebi'ni kapatın;
   portalda izin onay ekranı yoktur.
5. Gerçek kişisel veri girmeden önce
   [Üretim veri koruma kontrolü](data-protection-checklist.md) listesini tamamlayın.

## Güncelleme

```sh
./update.sh
```

En son sürüme geçer (`./update.sh v1.2.3` belirli bir sürümü seçer). Önce yedek
alır, alınamazsa güncellemez. Yeni sürüm hazır olmazsa önceki sürümü geri açar;
uygulanmış veritabanı migration'ları geri alınmaz. Güncelleme sırasında portal
kısa süre kapanabilir. Değişiklikler [CHANGELOG](../CHANGELOG.md) içindedir.

## Yedekten dönme

```sh
ops/restore.sh --list
ops/restore.sh YEDEK_KIMLIGI
```

Yedek önce ayrı bir veritabanına açılıp doğrulanır, sonra canlı veritabanıyla
yer değiştirir. Eski veritabanı silinmez; adı komutun sonunda yazılır.

### Sunucu tamamen kaybolduysa

1. Yeni sunucuda depoyu indirin ve yedek alınan sürüme veya daha yenisine geçin.
2. Sakladığınız parolayı `secrets/restic_password` olarak koyun, `chmod 600` uygulayın.
3. `./install.sh --backup-dir <yedeklerin-dizini>` çalıştırın. Mevcut parola
   dosyası korunur ve aynı yedek deposu kullanılır.
4. `ops/restore.sh --list` ile **eski sunucudan kalan** yedeği seçip kimliğiyle
   geri yükleyin. Yeni kurulum da boş bir yedek aldığı için burada `latest` kullanmayın.

## Ayar değiştirme

Uygulama ayarları `backend/.env`, alan adı ve yedek dizini kök `.env`
dosyasındadır. Değişiklikten sonra `docker compose up -d` çalıştırın. Alan adı
değişirse kök `.env` içindeki `SITE_ADDRESS` ile birlikte `backend/.env` içindeki
`CORS_ORIGINS` ve `PUBLIC_APP_URL` de değiştirilir. Bütün değişkenler
[Ortam Değişkenleri](environment-variables.md) belgesindedir.

Veritabanı parolasını yalnız dosyada değiştirmek yeterli değildir; PostgreSQL
bu değeri yalnız ilk kurulumda okur.

## Kaldırma

`docker compose down` servisleri kaldırır, verileri korur. `docker compose down -v`
veritabanını ve yüklenen dosyaları **kalıcı olarak siler**.

Sorun yaşarsanız [Sorun Giderme](troubleshooting.md) belgesine bakın.
