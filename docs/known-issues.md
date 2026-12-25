# Bilinen sorunlar

Bu dosya kodda doğrulanan ve henüz düzeltilmemiş hataları içerir.
Son kontrol: 25 Aralık 2026.

## Cloudinary'de kalmış eski belge ve geri bildirim ekleri

Yeni belge ve geri bildirim ekleri Cloudinary yapılandırılmış olsa da korumalı
yerel depolamaya yazılır (`backend/services/uploadStorageService.js`). Bu
değişiklikten önce Cloudinary'ye gönderilmiş dosyalar taşınmaz: kayıtları eski
CDN adresini göstermeye devam eder ve bu erişim `/uploads` sahiplik denetiminden
geçmez. Cloudinary hiç kullanılmadıysa bu madde geçerli değildir.

Kapanış koşulu: `documents`, `document_requests` ve `feedback` tablolarında
`http` ile başlayan dosya adresi kalmamalı; dosyalar yerel depolamaya taşınıp
Cloudinary kopyaları silinmeli.

## Yük testi düzeltmelerinin staging doğrulaması

Yük testi araçlarındaki iki kod uyumsuzluğu giderildi: workflow PostgreSQL
ayarlarını kullanır; k6 duygu isteği API şemasına uyar ve günlük durum kontrolü
ile çerezleri korur. Yerel regresyon kapsamı [Test ve kalite](testing.md)
belgesindedir. Ortam doğrulaması olarak `seed_data=true` ile gerçek staging
workflow koşusu hâlâ gereklidir; yerel testler staging bağlantısı, TLS ve
performans eşiklerinin sağlandığını göstermez.

Özellik eksikleri ve teknik sınırlar [Geliştirme konuları](improvements.md) içindedir.
Üretim ortamı kontrolleri [Veri koruma kontrolü](data-protection-checklist.md) içinde izlenir.
