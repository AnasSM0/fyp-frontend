# HirdUp SQL runner: one long-lived PostgreSQL 16 server (hirdup-sql-sandbox).
# The cluster is created at start-up in a tmpfs data directory (the root
# filesystem is read-only at run time) and lives only as long as the container.
# Each run gets its own database and login role, dropped afterwards
# (app/services/sandbox/sql_runner.py).
FROM postgres:16-alpine
ENV PGDATA=/var/lib/postgresql/data
COPY images/sql/pg_hba.conf images/sql/hirdup.conf images/sql/start.sh /opt/hirdup/
# The image's own non-root postgres user (uid 70); the official entrypoint is not used.
USER 70:70
ENTRYPOINT ["/bin/sh", "/opt/hirdup/start.sh"]
