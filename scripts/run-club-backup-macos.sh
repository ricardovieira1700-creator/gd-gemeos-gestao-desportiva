#!/bin/sh
# Run from launchd after configuring the named entries in the login keychain.
set -eu
umask 077
if [ "$#" -ne 3 ]; then
  echo "Indica a pasta do projeto, a pasta privada de cópias e o executável Node." >&2
  exit 1
fi
project=$1
destination=$2
node=$3
for name in PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD PGSSLMODE SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY GD_BACKUP_CLUB_ID GD_BACKUP_PASSPHRASE; do
  value=$(/usr/bin/security find-generic-password -s "GD-Gemeos-Backup-$name" -w) || exit 1
  export "$name=$value"
done
export GD_BACKUP_RETENTION_DAYS=30
# Include the PostgreSQL client directory in launchd's PATH when configuring the job.
cd "$project"
exec "$node" scripts/club-backup.mjs backup "$destination"
