#!/usr/bin/env bash
# İKBenimle'yi tek bir Linux sunucusuna kurar. Yarım kalırsa yeniden çalıştırılabilir.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=ops/lib.sh
. ops/lib.sh

usage() {
    cat <<'TEXT'
Kullanım: ./install.sh [seçenekler]

Seçenek verilmezse gerekli bilgiler sorulur.

  --domain ALAN_ADI     Portalın adresi, örneğin portal.firma.com
  --tls auto            Let's Encrypt sertifikası (varsayılan; internetten erişim gerekir)
  --tls internal        Caddy'nin kendi sertifikası (yalnız iç ağ; tarayıcı uyarı verir)
  --tls custom          Kendi sertifikanız: certs/fullchain.pem ve certs/privkey.pem
  --admin-id SICIL      İlk yöneticinin sicil numarası
  --admin-name AD       İlk yöneticinin adı soyadı
  --city SEHIR          Hava durumu şehri (varsayılan: Bursa)
  --backup-dir DIZIN    Yedeklerin yazılacağı dizin (varsayılan: ./backups)
  --build               Hazır imaj aramadan kaynaktan derler
  -h, --help            Bu metin
TEXT
}

DOMAIN="" TLS_MODE="" ADMIN_ID="" ADMIN_NAME="" CITY="" BACKUP_DIR="" FORCE_BUILD=false

parse_arguments() {
    while [ $# -gt 0 ]; do
        case "$1" in
            -h|--help) usage; exit 0 ;;
            --build) FORCE_BUILD=true; shift; continue ;;
            --domain|--tls|--admin-id|--admin-name|--city|--backup-dir) ;;
            *) usage >&2; die "Bilinmeyen seçenek: $1" ;;
        esac
        [ $# -ge 2 ] || die "$1 bir değer ister."
        case "$1" in
            --domain) DOMAIN="$2" ;;
            --tls) TLS_MODE="$2" ;;
            --admin-id) ADMIN_ID="$2" ;;
            --admin-name) ADMIN_NAME="$2" ;;
            --city) CITY="$2" ;;
            --backup-dir) BACKUP_DIR="$2" ;;
        esac
        shift 2
    done
}

# ask DEGISKEN SORU [VARSAYILAN]
ask() {
    local answer=""
    [ -z "${!1}" ] || return 0
    if [ -t 0 ]; then
        read -r -p "$2${3:+ [$3]}: " answer
    fi
    printf -v "$1" '%s' "${answer:-${3:-}}"
    [ -n "${!1}" ] || die "Eksik bilgi: $2"
}

# Değerler tek tırnaklı .env satırlarına yazılır.
reject_unsafe() {
    case "$2" in
        *"'"*|*$'\n'*|*'\'*|*'$'*) die "$1 içinde tırnak, ters bölü veya \$ kullanılamaz." ;;
    esac
}

check_ports() {
    local port
    command -v ss >/dev/null 2>&1 || return 0
    [ -z "$(docker ps -q --filter name=^ikbenimle-caddy$)" ] || return 0
    for port in 80 443; do
        if ss -Hltn "sport = :$port" | grep -q .; then
            die "$port portu başka bir program tarafından kullanılıyor."
        fi
    done
}

create_configuration() {
    local tls_directive database_password
    [ ! -e backend/.env ] \
        || die "backend/.env zaten var. Mevcut kurulumun üzerine yazılmadı."
    if docker volume inspect ikbenimle_postgres_data >/dev/null 2>&1; then
        die "Bu sunucuda önceki bir kurulumun veritabanı duruyor (ikbenimle_postgres_data).
      Verileri korumak için kurulum durduruldu. Yalnız denemeyse ve veriler gereksizse
      'docker compose -f docker-compose.yml down -v' ile silip yeniden deneyin."
    fi

    ask DOMAIN "Portalın alan adı (örnek: portal.firma.com)"
    DOMAIN="$(printf '%s' "$DOMAIN" | tr '[:upper:]' '[:lower:]')"
    printf '%s' "$DOMAIN" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' \
        || die "Geçersiz alan adı: $DOMAIN (https:// veya / eklemeyin)"
    ! printf '%s' "$DOMAIN" | grep -Eq '^[0-9.]+$' || die "IP adresi değil alan adı gerekir."
    ask TLS_MODE "Sertifika türü (auto, internal, custom)" auto
    case "$TLS_MODE" in
        auto) tls_directive="" ;;
        internal) tls_directive="tls internal" ;;
        custom)
            [ -s certs/fullchain.pem ] && [ -s certs/privkey.pem ] \
                || die "certs/fullchain.pem ve certs/privkey.pem dosyalarını koyup yeniden deneyin."
            tls_directive="tls /certs/fullchain.pem /certs/privkey.pem"
            ;;
        *) die "Geçersiz sertifika türü: $TLS_MODE" ;;
    esac
    ask CITY "Hava durumu şehri" Bursa
    ask BACKUP_DIR "Yedek dizini (varsa NAS veya ikinci disk önerilir)" ./backups
    reject_unsafe "Şehir" "$CITY"
    reject_unsafe "Yedek dizini" "$BACKUP_DIR"
    case "$BACKUP_DIR" in
        /*|./*) ;;
        *) BACKUP_DIR="./$BACKUP_DIR" ;;
    esac

    info "Ayarlar ve parolalar oluşturuluyor"
    umask 077
    mkdir -p secrets certs "$BACKUP_DIR"
    [ -s secrets/restic_password ] || random_secret > secrets/restic_password
    database_password="$(random_secret)"

    cat > ops/backup/.env.backup <<TEXT
RESTIC_REPOSITORY=/backups
RESTIC_PASSWORD_FILE=/run/secrets/restic_password
DB_TYPE=postgres
DB_SERVER=postgres
DB_PORT=5432
DB_NAME=ikbenimle
BACKUP_DB_USER=ikbenimle
BACKUP_DB_PASSWORD=$database_password
BACKUP_TIME=02:30
BACKUP_HOST=ikbenimle-production
RESTIC_CHECK_SUBSET=5%
TEXT
    cat > backend/.env <<TEXT
NODE_ENV=production
CORS_ORIGINS=https://$DOMAIN
PUBLIC_APP_URL=https://$DOMAIN
DB_TYPE=postgres
DB_SERVER=postgres
DB_PORT=5432
DB_NAME=ikbenimle
DB_USER=ikbenimle
DB_PASSWORD=$database_password
POSTGRES_DB=ikbenimle
POSTGRES_USER=ikbenimle
POSTGRES_PASSWORD=$database_password
SCHEDULER_ENABLED=true
WEATHER_CITY='$CITY'
LOG_LEVEL=info
TEXT
    # En son yazılır: bu dosyanın varlığı ayarların tamamlandığını gösterir.
    cat > .env.tmp <<TEXT
COMPOSE_FILE='docker-compose.prod.yml'
COMPOSE_PROFILES='scheduled-backup'
SITE_ADDRESS='$DOMAIN'
SITE_TLS='$tls_directive'
BACKUP_DIR='$BACKUP_DIR'
TEXT
    mv .env.tmp .env
}

create_push_keys() {
    [ -z "$(read_setting VAPID_PRIVATE_KEY backend/.env)" ] || return 0
    local keys
    keys="$(docker compose run --rm --no-deps -T backend node -e '
        const k = require("web-push").generateVAPIDKeys();
        console.log(`${k.publicKey} ${k.privateKey}`);')"
    write_setting VAPID_PUBLIC_KEY "${keys% *}" backend/.env
    write_setting VAPID_SUBJECT "https://$DOMAIN" backend/.env
    write_setting VAPID_PRIVATE_KEY "${keys#* }" backend/.env
}

create_admin() {
    local user_count
    user_count="$(docker compose exec -T postgres sh -c \
        'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT COUNT(*) FROM users"')"
    [ "$user_count" = 0 ] || return 0
    # Yarım kalan kurulum sürdürülüyorsa bu bilgiler henüz sorulmamıştır.
    ask ADMIN_ID "İlk yöneticinin sicil numarası"
    ask ADMIN_NAME "İlk yöneticinin adı soyadı"
    INITIAL_ADMIN_PASSWORD="$(random_secret | cut -c1-20)"
    INITIAL_ADMIN_EMPLOYEE_ID="$ADMIN_ID"
    INITIAL_ADMIN_NAME="$ADMIN_NAME"
    export INITIAL_ADMIN_PASSWORD INITIAL_ADMIN_EMPLOYEE_ID INITIAL_ADMIN_NAME
    docker compose run --rm --no-deps -T \
        -e ALLOW_INITIAL_ADMIN_BOOTSTRAP=true \
        -e INITIAL_ADMIN_EMPLOYEE_ID -e INITIAL_ADMIN_NAME -e INITIAL_ADMIN_PASSWORD \
        backend node scripts/bootstrap-initial-admin.js >/dev/null
}

check_public_address() {
    local options=(--fail --silent --max-time 10 --output /dev/null)
    command -v curl >/dev/null 2>&1 || return 0
    [ "$(read_setting SITE_TLS .env)" != "tls internal" ] \
        || options+=(--insecure --noproxy "*" --resolve "$DOMAIN:443:127.0.0.1")
    for _ in $(seq 1 12); do
        ! curl "${options[@]}" "https://$DOMAIN/health/ready" || return 0
        sleep 5
    done
    warn "https://$DOMAIN adresine bu sunucudan ulaşılamadı. Uygulama çalışıyor; alan adının
       DNS kaydının bu sunucuyu gösterdiğini ve 80/443 portlarının açık olduğunu kontrol edin.
       Ayrıntı: docker compose logs caddy"
}

main() {
    parse_arguments "$@"
    require_docker
    check_ports
    if [ -f .env ] && [ -f backend/.env ]; then
        info "Mevcut ayarlar kullanılıyor; kaldığı yerden devam ediliyor"
        DOMAIN="$(read_setting SITE_ADDRESS .env)"
        DOMAIN="${DOMAIN%%,*}"
    else
        [ ! -e .env ] || die "Kök dizinde bu kuruluma ait olmayan bir .env dosyası var."
        ask ADMIN_ID "İlk yöneticinin sicil numarası"
        ask ADMIN_NAME "İlk yöneticinin adı soyadı"
        create_configuration
    fi

    prepare_images "$FORCE_BUILD"
    ops/prepare-env.sh
    create_push_keys
    info "Servisler başlatılıyor"
    if ! start_services; then
        docker compose ps -a
        docker compose logs --tail 60 migration backend
        die "Servisler hazır olmadı. Sorunu giderip ./install.sh komutunu yeniden çalıştırın."
    fi
    create_admin
    check_public_address

    info "Kurulum tamamlandı: https://$DOMAIN"
    if [ -n "${INITIAL_ADMIN_PASSWORD:-}" ]; then
        cat <<TEXT

    Sicil numarası : $ADMIN_ID
    Geçici parola  : $INITIAL_ADMIN_PASSWORD

Bu parola yeniden gösterilmez; ilk girişte değiştirmeniz istenir.
TEXT
    fi
    cat <<TEXT

Yedekler her gece 02:30'da $(read_setting BACKUP_DIR .env) dizinine alınır.
ÖNEMLİ: secrets/restic_password dosyasını sunucu dışında güvenli bir yerde
saklayın; kaybolursa yedekler açılamaz. Yedek dizini aynı diskteyse disk
arızasına karşı ayrıca NAS veya uzak depo kullanın (ops/backup/README.md).

Güncelleme: ./update.sh    Durum: docker compose ps
TEXT
}

main "$@"
