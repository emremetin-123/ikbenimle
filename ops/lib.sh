# install.sh, update.sh ve ops/restore.sh tarafından yüklenir.
# shellcheck shell=bash

IMAGE_PREFIX="ghcr.io/emremetin-123/calisanportal"

info() { printf '\n==> %s\n' "$*"; }
warn() { printf 'UYARI: %s\n' "$*" >&2; }
die() { printf 'HATA: %s\n' "$*" >&2; exit 1; }

require_docker() {
    command -v docker >/dev/null 2>&1 \
        || die "Docker bulunamadı. Kurulum: https://docs.docker.com/engine/install/"
    docker compose version >/dev/null 2>&1 || die "Docker Compose v2 bulunamadı."
    docker info >/dev/null 2>&1 \
        || die "Docker'a erişilemiyor. Servisi başlatın veya komutu sudo ile çalıştırın."
}

random_secret() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }

# read_setting ANAHTAR DOSYA
read_setting() {
    sed -n "s/^$1=//p" "$2" 2>/dev/null | tail -1 | sed "s/^'\(.*\)'\$/\1/"
}

# write_setting ANAHTAR DEGER DOSYA: tek satırı değiştirir, diğer ayarlara dokunmaz.
write_setting() {
    local key="$1" value="$2" file="$3" temporary
    temporary="$(mktemp "$file.XXXXXX")"
    { grep -v "^$key=" "$file" || true; } > "$temporary"
    printf "%s='%s'\n" "$key" "$value" >> "$temporary"
    chmod 0600 "$temporary"
    mv "$temporary" "$file"
}

release_tag_at_head() {
    git tag --points-at HEAD --list 'v[0-9]*' --sort=-v:refname 2>/dev/null | head -1
}

# Sürüm etiketindeyse yayınlanmış imajı indirir; bulunamazsa kaynaktan derler.
prepare_images() {
    local force_build="$1" tag image version
    tag="$(release_tag_at_head)"
    if [ "$force_build" != "true" ] && [ -n "$tag" ]; then
        version="${tag#v}"
        info "Hazır imajlar indiriliyor ($version)"
        if docker pull -q "$IMAGE_PREFIX-backend:$version" >/dev/null 2>&1 \
            && docker pull -q "$IMAGE_PREFIX-frontend:$version" >/dev/null 2>&1 \
            && docker pull -q "$IMAGE_PREFIX-backup:$version" >/dev/null 2>&1; then
            write_setting IMAGE_TAG "$version" .env
            write_setting COMPOSE_FILE docker-compose.prod.yml .env
            return
        fi
        warn "Hazır imaj indirilemedi; kaynak koddan derlenecek."
    fi

    version="local-$(git rev-parse --short=12 HEAD 2>/dev/null || date +%Y%m%d%H%M%S)"
    info "İmajlar kaynaktan derleniyor ($version); bu birkaç dakika sürebilir"
    for image in backend frontend backup; do
        case "$image" in
            backup) docker build -t "$IMAGE_PREFIX-$image:$version" ops/backup ;;
            *) docker build -t "$IMAGE_PREFIX-$image:$version" "$image" ;;
        esac || die "$image imajı derlenemedi."
    done
    write_setting IMAGE_TAG "$version" .env
    write_setting COMPOSE_FILE docker-compose.prod.yml .env
}

wait_until_ready() {
    for _ in $(seq 1 60); do
        if docker compose exec -T frontend \
            wget -q -O /dev/null http://127.0.0.1:8080/health/ready 2>/dev/null; then
            return 0
        fi
        sleep 2
    done
    return 1
}

# Yayındaki servisleri başlatır ve veritabanı erişimini doğrular.
start_services() {
    ops/prepare-env.sh
    docker compose up -d --remove-orphans && wait_until_ready
}
