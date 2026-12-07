#!/usr/bin/env bash
# Supervisor sederhana tanpa PM2.
# Pemakaian: bash scripts/run-forever.sh
# Bot akan otomatis dijalankan ulang kalau proses mati / OOM.

set -u

cd "$(dirname "$0")/.." || exit 1
mkdir -p logs

HEAP_MB="${NODE_HEAP_MB:-448}"
child=0

stop() {
    echo "[supervisor] $(date -Is) berhenti, menghentikan bot..."
    if [ "$child" -ne 0 ]; then
        kill -TERM "$child" 2>/dev/null || true
        wait "$child" 2>/dev/null || true
    fi
    exit 0
}
trap stop INT TERM

while true; do
    echo "[supervisor] $(date -Is) menjalankan bot (heap ${HEAP_MB}MB)"
    node --max-old-space-size="$HEAP_MB" src/main.js &
    child=$!
    wait "$child"
    code=$?
    child=0
    echo "[supervisor] $(date -Is) bot berhenti (exit $code), restart 5 detik lagi..."
    sleep 5
done
