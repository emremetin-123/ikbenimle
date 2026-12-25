#!/bin/sh
# PostgreSQL container'ına yalnız kendi değişkenlerini verir; oturum, AI ve
# bildirim anahtarları backend/.env içinde kalır.
set -eu

umask 077
mkdir -p secrets
grep -E '^POSTGRES_(USER|PASSWORD|DB)=' backend/.env > secrets/postgres.env.tmp || {
    rm -f secrets/postgres.env.tmp
    echo "POSTGRES_USER, POSTGRES_PASSWORD and POSTGRES_DB are missing from backend/.env" >&2
    exit 1
}
mv secrets/postgres.env.tmp secrets/postgres.env
