# Şifreli yedekleme ve geri yükleme

Yedek; PostgreSQL dökümü ile yüklenen dosyaları içerir ve Restic ile şifrelenir.
Son 7 yedek ile 30 günlük, 12 haftalık ve 12 aylık yedek saklanır. Ayarlar
`ops/backup/.env.backup` dosyasındadır; bu dosya ve Restic parolası Git'e eklenmez.

## install.sh ile kurulan sunucu

`backup-scheduler` servisi her gün `BACKUP_TIME` saatinde (varsayılan 02:30, Türkiye)
yedek alır. Kaçırılan veya başarısız olan yedek kendiliğinden yeniden denenir.

```bash
docker compose --profile backup run --rm backup   # elle yedek
docker compose logs --tail 50 backup-scheduler    # son durum
ops/restore.sh --list                             # yedekleri listele
ops/restore.sh YEDEK_KIMLIGI                      # canlıya geri yükle
```

`/health/backup`, son başarılı yedek 36 saatten eskiyse 503 döner; şirketin izleme
aracı bu adresi kontrol edebilir.

### Yedeği başka yere yazma

- **NAS veya ikinci disk:** sunucuya bağlayın, kök `.env` içindeki `BACKUP_DIR`
  değerini bu dizin yapın ve `docker compose up -d` çalıştırın. Bağlantı koparsa
  yedek yerel diske yazılabilir; bağlantıyı ayrıca izleyin.
- **S3 uyumlu depo:** `ops/backup/.env.backup` içinde `RESTIC_REPOSITORY`,
  `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` ve `S3_ENDPOINT` değerlerini
  doldurup `docker compose up -d` çalıştırın.

Depo değiştiğinde yeni depo boş başlar; eski yedekler taşınmaz.

## GitHub Actions ile dağıtılan sunucu

Komutlar `/opt/ikbenimle` altında çalıştırılır.

1. `.env.backup.example` dosyasını aynı dizinde `.env.backup` olarak kopyalayın.
2. `/opt/ikbenimle/secrets/restic_password` dosyasını rastgele uzun parola ve
   `0600` izniyle oluşturun.
3. Depo ve DB değerlerini doldurun. Yedek hesabı DB'yi okuyup dışa aktarabilmelidir.
4. İlgili image etiketinin `.release.env` içinde bulunduğunu doğrulayın.
5. `ops/systemd/` altındaki servis ve timer dosyalarını `/etc/systemd/system/`
   altına kurun ve etkinleştirin:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now ikbenimle-backup.timer
sudo systemctl list-timers ikbenimle-backup.timer
```

Tam dağıtım workflow'u, `REQUIRE_OFFSITE_BACKUP=true` olduğunda timer'ı kurar.
Kapalı olduğunda timer'ı devre dışı bırakır. Aynı sunucuda timer ile
`backup-scheduler` birlikte açılmaz.

## Geri yükleme tatbikatı

Kaynakla aynı adı taşımayan, boş bir hedef PostgreSQL veritabanı önceden
oluşturulmalıdır. Script hedefi kendisi oluşturmaz. Geri yüklemede kullanılan
hesap bu hedefe tablo ve veri yazabilmelidir; yalnız okuma yetkili yedek hesabı
yeterli değildir. Üretim hesabının yetkisini genişletmek yerine tatbikat için
ayrı bağlantı yapılandırması kullanın.

Aşağıdaki komutta `IMAGE_TAG`, doğrulanmış sürüm etiketi olarak ortamda tanımlı
olmalıdır. Compose'un kullandığı yedek bağlantı bilgilerinin tatbikat hedefi
ve yazma yetkili hesap için ayarlandığını kontrol edin.

```bash
docker compose -f docker-compose.prod.yml --profile backup run --rm \
  --entrypoint /usr/local/bin/restore.sh \
  -e RESTORE_DB_NAME=ikbenimle_restore_test backup
```

Script kaynak `DB_NAME` ile aynı hedefi ve dolu PostgreSQL hedefini reddeder.
SQLite tatbikatında kaynakla aynı dosya yolu reddedilir. Geri yükleme upload
hash'lerini doğrular; tablo kayıt sayıları ayrıca karşılaştırılmalıdır.
Tarih, snapshot kimliği, işlemi yapan kişi ve sonuç kaydedilir.

GitHub Actions tatbikatı geçici MinIO ile hem SQLite hem PostgreSQL/Restic
akışını sınar. En az üç ayda bir gerçek üretim yedeğiyle ayrı hedefe tatbikat
yapılmalıdır. `RESTORE_UPLOADS_DIR` verilmedikçe upload dosyaları yalnız
`/work/restore` altında kalır; canlı volume'a `ops/restore.sh` taşır.
