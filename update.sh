#!/usr/bin/env bash
# Yedek alır, yeni sürüme geçer; servisler hazır olmazsa önceki sürüme döner.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=ops/lib.sh
. ops/lib.sh

usage() {
    cat <<'TEXT'
Kullanım: ./update.sh [--build] [SÜRÜM]

SÜRÜM verilmezse en son yayınlanan sürüme (vX.Y.Z), henüz sürüm yoksa ana dalın
son haline geçer. --build hazır imaj aramadan kaynaktan derler.
TEXT
}

# Dosya, checkout sırasında değişebildiği için bütün akış tek işlevde okunur.
main() {
    local target="" force_build=false previous_ref previous_branch previous_tag
    while [ $# -gt 0 ]; do
        case "$1" in
            -h|--help) usage; exit 0 ;;
            --build) force_build=true ;;
            -*) usage >&2; die "Bilinmeyen seçenek: $1" ;;
            *) target="$1" ;;
        esac
        shift
    done

    require_docker
    [ -f .env ] && [ -f backend/.env ] || die "Kurulum bulunamadı. Önce ./install.sh çalıştırın."
    git diff --quiet HEAD -- || die "Depo dosyaları değiştirilmiş; güncelleme bu değişiklikleri
      ezebilir. 'git status' ile inceleyin."

    previous_ref="$(git rev-parse HEAD)"
    previous_branch="$(git symbolic-ref --quiet --short HEAD || true)"
    previous_tag="$(read_setting IMAGE_TAG .env)"

    info "Sürümler denetleniyor"
    git fetch --quiet --tags origin
    if [ -z "$target" ]; then
        target="$(git tag --list 'v[0-9]*' --sort=-v:refname | grep -v -- - | head -1 || true)"
        if [ -z "$target" ]; then
            git fetch --quiet origin main
            target=origin/main
        fi
    fi
    git rev-parse --verify --quiet "$target^{commit}" >/dev/null || die "Sürüm bulunamadı: $target"
    if [ "$(git rev-parse "$target^{commit}")" = "$previous_ref" ] && [ "$force_build" = false ]; then
        info "Zaten güncel: $target"
        return
    fi

    info "Güncelleme öncesi yedek alınıyor"
    docker compose --profile backup run --rm -T backup \
        || die "Yedek alınamadı; güncelleme yapılmadı."

    info "$target sürümüne geçiliyor"
    git -c advice.detachedHead=false checkout --quiet --detach "$target"
    if (prepare_images "$force_build") && start_services; then
        info "Güncelleme tamamlandı: $target"
        return
    fi

    docker compose logs --tail 60 migration backend || true
    warn "Yeni sürüm hazır olmadı; önceki sürüme dönülüyor."
    git checkout --quiet "${previous_branch:-$previous_ref}"
    write_setting IMAGE_TAG "$previous_tag" .env
    start_services || die "Önceki sürüm de başlatılamadı. 'docker compose logs' çıktısını inceleyin."
    die "Güncelleme geri alındı; önceki sürüm çalışıyor. Veritabanı şeması geri alınmaz."
}

main "$@"
