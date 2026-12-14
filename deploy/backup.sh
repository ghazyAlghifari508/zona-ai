#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
source /opt/deployment/common.sh

run_storage() (
  as_user zonabackup 'R2_ACCOUNT_ID BACKUP_R2_BUCKET BACKUP_R2_ACCESS_KEY_ID BACKUP_R2_SECRET_ACCESS_KEY BACKUP_RETENTION NODE_EXTRA_CA_CERTS' \
    bun --no-env-file "$deploy/storage.js" "$@"
)

with_staging() (
  exec 8>"$staging/backup.lock"
  flock -n 8 || fail 'Backup or restore already running'
  if [[ -z ${2:-} ]]; then fail 'Backup date is required'; fi
  [[ $2 =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || fail 'Invalid backup date'
  [[ $(df -Pk "$staging" | awk 'NR == 2 {print $4}') -ge 2097152 ]] ||
    fail 'Backup staging requires at least 2 GiB of free space'
  find "$staging" -mindepth 1 -maxdepth 1 -type d -name 'job.*' -exec rm -rf -- {} +
  work=$(mktemp -d "$staging/job.XXXXXXXX")
  trap 'rm -rf -- "$work"' EXIT
  trap 'exit 143' TERM INT
  chmod 0711 "$work"
  install -d -m 0700 -o router -g router "$work/router"
  install -d -m 0700 -o zonabackup -g zonabackup "$work/remote"
  ulimit -f 524288

  case "$1" in
    run)
      (as_user postgres '' pg_dump -w -h "$socket" -Fc -Z 3 --lock-wait-timeout=5s zonallm) > "$work/postgres.dump"
      (as_user router '' sqlite3 -batch -bail "$router_data/db/data.sqlite" -cmd '.timeout 5000' ".backup '$work/router/data.sqlite'")
      [[ $(as_user router '' sqlite3 -readonly -batch -bail "$work/router/data.sqlite" 'PRAGMA quick_check;') == ok ]]
      members=(postgres.dump router/data.sqlite)
      if [[ -f $router_data/machine-id && ! -L $router_data/machine-id ]]; then
        cp -- "$router_data/machine-id" "$work/router/machine-id"
        members+=(router/machine-id)
      fi
      tar -C "$work" -cf "$work/remote/snapshot.tar" -- "${members[@]}"
      chown zonabackup:zonabackup "$work/remote/snapshot.tar"
      run_storage upload "$2" "$work/remote/snapshot.tar"
      log "Backup uploaded for $2"
      ;;
    restore)
      run_storage download "$2" "$work/remote/snapshot.tar"
      archive=$work/remote/snapshot.tar
      tar -xOf "$archive" postgres.dump > "$work/postgres.dump"
      tar -xOf "$archive" router/data.sqlite > "$work/router/data.sqlite"
      chown router:router "$work/router/data.sqlite"
      [[ $(as_user router '' sqlite3 -readonly -batch -bail "$work/router/data.sqlite" 'PRAGMA quick_check;') == ok ]]
      (as_user postgres '' pg_restore -w -h "$socket" --exit-on-error --single-transaction -d zonallm) < "$work/postgres.dump"
      install -d -m 0700 -o router -g router "$router_data/db"
      install -m 0600 -o router -g router "$work/router/data.sqlite" "$router_data/db/data.sqlite"
      if tar -tf "$archive" router/machine-id >/dev/null 2>&1; then
        tar -xOf "$archive" router/machine-id > "$work/machine-id"
        install -m 0600 -o router -g router "$work/machine-id" "$router_data/machine-id"
      fi
      log "Recovery data restored from $2"
      ;;
  esac
)

case "${1:-}" in
  run|restore)
    with_staging "$@"
    ;;
  schedule)
    child=
    trap 'if [[ -n $child ]]; then kill -TERM "$child" 2>/dev/null || true; wait "$child" || true; fi; exit 0' INT TERM
    while :; do
      day=$(date -u +%F)
      delay=900
      if [[ ! -f $runtime/backup-last-success || $(<"$runtime/backup-last-success") != "$day" ]]; then
        timeout --foreground --kill-after=10s 420s "$deploy/backup.sh" run "$day" &
        child=$!
        if wait "$child"; then
          printf '%s\n' "$day" > "$runtime/backup-last-success"
        else
          log 'Daily backup failed. Retrying at the next scheduled check.'
        fi
        child=
      fi
      sleep "$delay" &
      child=$!
      wait "$child" || true
      child=
    done
    ;;
  *) fail 'Usage: backup.sh run YYYY-MM-DD | restore YYYY-MM-DD | schedule' ;;
esac
