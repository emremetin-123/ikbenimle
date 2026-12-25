#!/bin/sh
# Harici zamanlayıcı kullanmayan kurulumlarda günlük yedeği başlatır.
set -eu

BACKUP_TIME="${BACKUP_TIME:-02:30}"
STATUS_FILE="${BACKUP_STATUS_FILE:-/status/status.json}"
if ! printf '%s' "$BACKUP_TIME" | grep -Eq '^([01][0-9]|2[0-3]):[0-5][0-9]$'; then
    echo "BACKUP_TIME must use HH:MM format." >&2
    exit 1
fi

run_backup() {
    /usr/local/bin/backup.sh || echo "Scheduled backup failed; it will be retried." >&2
}

last_success_age() {
    finished="$(jq -r 'select(.status == "success") | .finished_epoch' "$STATUS_FILE" 2>/dev/null || true)"
    case "$finished" in
        ''|*[!0-9]*) echo 999999999 ;;
        *) echo $(( $(date +%s) - finished )) ;;
    esac
}

echo "Daily backup is scheduled for $BACKUP_TIME (${TZ:-UTC})."
while :; do
    # Sunucu kapalıyken kaçırılan veya başarısız olan yedek saat beklenmeden alınır.
    if [ "$(last_success_age)" -gt 93600 ]; then
        run_backup
        if [ "$(last_success_age)" -gt 93600 ]; then
            sleep 900 & wait $!
            continue
        fi
    fi
    now="$(date +%s)"
    next="$(date -d "today $BACKUP_TIME" +%s)"
    [ "$next" -gt "$now" ] || next="$(date -d "tomorrow $BACKUP_TIME" +%s)"
    sleep "$((next - now))" & wait $!
    run_backup
done
