#!/usr/bin/env bash
# Temiz bir Docker sunucusunda kurulum, yedek, geri yükleme ve güncellemeyi dener.
# Volume'ları kaldırdığı için yalnız CI veya geçici sunucuda çalıştırılır.
set -euo pipefail

[ "${ALLOW_INSTALL_SMOKE:-}" = true ] || {
    echo "Bu test kurulum verilerini siler; ALLOW_INSTALL_SMOKE=true gerekir." >&2
    exit 1
}
REPOSITORY="$(cd "$(dirname "$0")/../.." && pwd)"
if docker volume inspect ikbenimle_postgres_data >/dev/null 2>&1; then
    echo "Sunucuda mevcut bir kurulum var; test çalıştırılmadı." >&2
    exit 1
fi

WORK="$(mktemp -d)"
DOMAIN=portal.test.local
# --profile, .env içindeki COMPOSE_PROFILES değerini yok sayar; hepsi yazılır.
remove_everything() {
    docker compose --profile '*' down -v --remove-orphans
}
cleanup() {
    result=$?
    cd "$WORK/site" 2>/dev/null || exit "$result"
    if [ "$result" -ne 0 ]; then docker compose logs --tail 80 || true; fi
    remove_everything >/dev/null 2>&1 || true
    exit "$result"
}
trap cleanup EXIT

step() { printf '\n### %s\n' "$*"; }
query() {
    docker compose exec -T postgres psql -U ikbenimle -d ikbenimle -v ON_ERROR_STOP=1 -tAc "$1"
}
login_status() {
    curl --silent --insecure --noproxy '*' --resolve "$DOMAIN:443:127.0.0.1" \
        --output /dev/null --write-out '%{http_code}' -H 'Content-Type: application/json' \
        --data "{\"employee_id\":\"1000\",\"password\":\"$1\"}" "https://$DOMAIN/api/login"
}
publish() {
    git -C "$WORK/source" -c user.name=smoke -c user.email=smoke@example.invalid \
        -c commit.gpgsign=false commit --quiet --allow-empty -am "$1"
    git -C "$WORK/source" tag "$2"
    git -C "$WORK/source" push --quiet "$WORK/origin.git" HEAD:main "$2"
}

step "Kurulum"
git clone --quiet "$REPOSITORY" "$WORK/source"
git clone --quiet --bare "$WORK/source" "$WORK/origin.git"
git -C "$WORK/origin.git" tag -l | xargs -r git -C "$WORK/origin.git" tag -d >/dev/null
git -C "$WORK/source" push --quiet "$WORK/origin.git" HEAD:refs/heads/main
git clone --quiet --branch main "$WORK/origin.git" "$WORK/site"
cd "$WORK/site"
./install.sh --domain "$DOMAIN" --tls internal --admin-id 1000 \
    --admin-name "Kurulum Testi" | tee "$WORK/install.log"
password="$(sed -n 's/.*Geçici parola *: *//p' "$WORK/install.log")"
test "$(login_status "$password")" = 200
test "$(login_status wrong-password)" = 401
test "$(docker compose exec -T postgres printenv | grep -c -E 'VAPID|CORS' || true)" = 0

step "Yalnız sahibinin okuyabildiği dosyayla yedek"
docker compose exec -T backend sh -c \
    'mkdir -p uploads/documents && umask 077 && echo smoke > uploads/documents/smoke.txt'
query "CREATE TABLE smoke_marker(value TEXT); INSERT INTO smoke_marker VALUES ('kept')" >/dev/null
docker compose --profile backup run --rm -T backup
docker compose exec -T frontend wget -q -O /dev/null http://127.0.0.1:8080/health/backup

step "Geri yükleme"
query "UPDATE smoke_marker SET value = 'broken'" >/dev/null
docker compose exec -T backend rm uploads/documents/smoke.txt
if ops/restore.sh --yes 00000000; then echo "Olmayan yedek kabul edildi." >&2; exit 1; fi
test "$(query 'SELECT value FROM smoke_marker')" = broken
ops/restore.sh --yes
test "$(query 'SELECT value FROM smoke_marker')" = kept
test "$(docker compose exec -T backend cat uploads/documents/smoke.txt)" = smoke
test "$(docker compose exec -T backend stat -c %U uploads/documents/smoke.txt)" = node
test "$(login_status "$password")" = 200

step "Güncelleme"
publish "Sonraki sürüm" v0.0.1
./update.sh
test "$(git describe --tags)" = v0.0.1
test "$(login_status "$password")" = 200
./update.sh | grep -q "Zaten güncel"

step "Bozuk sürümden geri dönüş"
good_image="$(docker inspect --format '{{.Config.Image}}' ikbenimle-backend)"
printf 'process.exit(1);\n' > "$WORK/source/backend/index.js"
publish "Bozuk sürüm" v0.0.2
if ./update.sh; then echo "Bozuk sürüm kabul edildi." >&2; exit 1; fi
test "$(git describe --tags)" = v0.0.1
test "$(docker inspect --format '{{.Config.Image}}' ikbenimle-backend)" = "$good_image"
test "$(login_status "$password")" = 200

step "Kaybolan sunucuyu yedekten kurma"
snapshot="$(docker compose --profile restore run --rm -T --no-deps --entrypoint restic restore \
    snapshots --json | jq -r 'sort_by(.time) | last | .id')"
mkdir "$WORK/offsite"
cp -a backups "$WORK/offsite/backups"
cp -a secrets/restic_password "$WORK/offsite/"
remove_everything
test -z "$(docker volume ls -q --filter name=^ikbenimle_)"
git clean --quiet -xdff
mkdir secrets
cp -a "$WORK/offsite/restic_password" secrets/
./install.sh --domain "$DOMAIN" --tls internal --admin-id 1000 \
    --admin-name "Yeni Sunucu" --backup-dir "$WORK/offsite/backups"
test "$(login_status "$password")" = 401
ops/restore.sh --yes "$snapshot"
test "$(query 'SELECT value FROM smoke_marker')" = kept
test "$(docker compose exec -T backend cat uploads/documents/smoke.txt)" = smoke
test "$(login_status "$password")" = 200

step "Tüm kurulum denemeleri başarılı"
