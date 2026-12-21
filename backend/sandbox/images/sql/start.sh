#!/bin/sh
# Create a fresh cluster in the tmpfs PGDATA, then run the server as PID 1.
set -eu
initdb -D "$PGDATA" -U postgres -E UTF8 --locale=C --auth-local=peer --auth-host=reject >/dev/null
cp /opt/hirdup/pg_hba.conf "$PGDATA/pg_hba.conf"
echo "include '/opt/hirdup/hirdup.conf'" >> "$PGDATA/postgresql.conf"
exec postgres -D "$PGDATA"
