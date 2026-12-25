#!/usr/bin/env bash
# Seçilen yedeği canlı kuruluma geri yükler. Mevcut veritabanı silinmez, yeniden adlandırılır.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=ops/lib.sh
. ops/lib.sh

usage() {
    cat <<'TEXT'
Kullanım: ops/restore.sh --list
          ops/restore.sh [--yes] [YEDEK_KIMLIGI]

YEDEK_KIMLIGI verilmezse en son yedek kullanılır.
TEXT
}

psql_admin() {
    docker compose exec -T postgres sh -c \
        'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres -qtAc "$1"' sh "$1"
}

main() {
    local snapshot=latest confirmed=false database stamp restored previous answer
    while [ $# -gt 0 ]; do
        case "$1" in
            -h|--help) usage; exit 0 ;;
            --list) docker compose --profile restore run --rm -T --no-deps \
                --entrypoint restic restore snapshots; exit 0 ;;
            --yes) confirmed=true ;;
            -*) usage >&2; die "Bilinmeyen seçenek: $1" ;;
            *) snapshot="$1" ;;
        esac
        shift
    done
    [[ "$snapshot" =~ ^(latest|[0-9a-f]{8,64})$ ]] || die "Geçersiz yedek kimliği: $snapshot"

    require_docker
    [ -f .env ] && [ -f backend/.env ] || die "Kurulum bulunamadı. Önce ./install.sh çalıştırın."
    database="$(read_setting POSTGRES_DB backend/.env)"
    [[ "$database" =~ ^[A-Za-z0-9_-]+$ ]] || die "Veritabanı adı okunamadı."
    stamp="$(date +%Y%m%d%H%M%S)"
    restored="${database}_restore_$stamp"
    previous="${database}_before_$stamp"

    if [ "$confirmed" = false ]; then
        [ -t 0 ] || die "Etkileşimsiz kullanımda --yes gerekir."
        printf 'Yedek (%s) canlı sisteme yüklenecek. Yedekten sonraki kayıtlar portalda\n' "$snapshot"
        printf 'görünmeyecek; portal işlem boyunca kapalı kalacak.\n'
        read -r -p 'Devam etmek için EVET yazın: ' answer
        [ "$answer" = EVET ] || die "Vazgeçildi; hiçbir şey değişmedi."
    fi

    info "Portal durduruluyor"
    docker compose stop frontend worker backend
    docker compose --profile scheduled-backup stop backup-scheduler
    # Başarısızlıkta veya kesintide portal eldeki veritabanıyla yeniden açılır.
    trap 'docker compose up -d || true' EXIT

    info "Yedek ayrı bir veritabanına açılıyor ve doğrulanıyor"
    psql_admin "CREATE DATABASE \"$restored\""
    if ! docker compose --profile restore run --rm -T --no-deps \
        -e RESTORE_DB_NAME="$restored" -e RESTORE_SNAPSHOT="$snapshot" \
        -e RESTORE_UPLOADS_DIR=/restore-uploads restore; then
        psql_admin "DROP DATABASE \"$restored\"" || true
        die "Geri yükleme başarısız; mevcut veritabanı değişmedi."
    fi

    info "Veritabanları yer değiştiriyor"
    psql_admin "SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname IN ('$database', '$restored') AND pid <> pg_backend_pid()" >/dev/null
    psql_admin "ALTER DATABASE \"$database\" RENAME TO \"$previous\""
    if ! psql_admin "ALTER DATABASE \"$restored\" RENAME TO \"$database\""; then
        psql_admin "ALTER DATABASE \"$previous\" RENAME TO \"$database\""
        die "Veritabanı değiştirilemedi; önceki veritabanı geri alındı."
    fi

    trap - EXIT
    info "Portal açılıyor"
    start_services || die "Portal hazır olmadı. 'docker compose logs backend' çıktısını inceleyin."
    info "Geri yükleme tamamlandı"
    cat <<TEXT
Önceki veritabanı '$previous' adıyla duruyor. Verileri kontrol ettikten sonra silmek için:
  docker compose exec postgres sh -c 'dropdb -U "\$POSTGRES_USER" $previous'
TEXT
}

main "$@"
