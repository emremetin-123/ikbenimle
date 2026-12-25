# Değişiklikler

Sürümler `vX.Y.Z` etiketiyle yayınlanır. Elle işlem gerektiren
değişiklikler "Yükseltme notu" altında yazılır.

## Yayımlanmamış

### Eklendi

- `install.sh` ile şirket sunucusuna tek komutla kurulum, `update.sh` ile yedekli
  güncelleme ve `ops/restore.sh` ile canlı geri yükleme
- Yerel disk veya NAS'a günlük şifreli yedek; S3 isteğe bağlı
- Alan adı, sertifika türü ve hava durumu şehri ayarları
- Modülleri şirket genelinde açıp kapatma (Sistem → Modüller)
- Kullanıcının parolasını değiştirmesi; yöneticinin verdiği parolanın ilk girişte
  zorunlu değişimi

### Düzeltildi

- ERP'den gelen bordro PDF'i yedeklemeyi durduruyor ve indirilemiyordu
- PostgreSQL'de hatalı giriş 500 dönüyor ve hesap kilidi çalışmıyordu
- Yeni ERP bağlantısı izin talebini portalda bulunmayan onay adımını bekliyordu;
  artık talep açılınca aktarır
- Geri yükleme yüklenen dosyaları yerine koymuyordu

### Yükseltme notu

- Production Compose artık kök `.env` içinde `SITE_ADDRESS` ve `secrets/postgres.env`
  ister. GitHub dağıtım iş akışı ikisini de oluşturur; Compose'u elle çalıştırıyorsanız
  `ops/prepare-env.sh` çalıştırın ve `SITE_ADDRESS` ekleyin.
- `027_password_change` migration'ı uygulanmalıdır.
- HTTPS olmayan IP adresiyle erişim production'da kapatıldı.
- HSTS başlığı artık alt alan adlarını kapsamaz.
