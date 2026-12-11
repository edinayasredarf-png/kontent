# Juicer on Timeweb

Production: 94.198.217.44. Docker containers `juicer-web-blue/green` use the isolated
`juicer-runtime` network, 2 GiB RAM and 1 CPU each. Builds run on GitHub Actions.
Only the active release stays running after a successful switch.

`/opt/juicer/runtime.env` contains production credentials (root, mode 600).
Preserve AUTH_SECRET and CHANNEL_SECRET: existing sessions and encrypted channel tokens depend on them.
Never commit runtime credentials. Only NEXT_PUBLIC_* browser configuration is passed to image builds.

GitHub secrets: TIMEWEB_DEPLOY_KEY (restricted forced command), TIMEWEB_KNOWN_HOSTS,
TIMEWEB_PUBLIC_ENV. Variables: TIMEWEB_HOST, TIMEWEB_DEPLOY_ENABLED.
The main branch deploys automatically when enabled. Pull requests only build and check.

The forced command `/usr/local/sbin/juicer-deploy` accepts `deploy <SHA>` plus a
gzipped Docker image, or `rollback <SHA>` for a retained image. It checks app/DB
readiness, switches only the Juicer upstream, and restores routing on failure.
State is under `/opt/juicer`; other projects and Docker images are not pruned.

The production worker must have exactly one scheduler. Its advisory DB lock
prevents overlapping runs. Avoid running a trial worker against production:
it generates billable content and can publish posts.

## Release schema and maintenance

The candidate runs migrations 043 and 044 transactionally before starting the HTTP server.
An advisory lock prevents parallel application; lock/statement timeouts fail the candidate,
leaving the old release active. The migration is additive and compatible with rollback.
Other migrations remain explicit. Regression tests run before Docker builds in Actions.

Install root-owned `maintenance.sh`, `backup.py` under `/opt/juicer`, and the matching
service/timer files under `/etc/systemd/system`. `maintenance.sh` runs publication and
operations endpoints independently of generation. Their DB claims/locks also protect
against overlapping main ticks. It must be the only additional maintenance scheduler.

Before enabling backup: install `age`, write the public Timeweb CA to
`/opt/juicer/timeweb-ca.crt`, and the actual server PostgreSQL major (14–18) to
`/opt/juicer/backup-pg-major`. Pull `postgres:<major>-bookworm`. Run `backup.py` once;
only enable the daily timer after a successful encrypted backup and full isolated restore.
Backups contain ONLY public.kz_* tables and assets, never other projects in the shared DB.
Plaintext temporary files have mode 600 and are removed. Keep `/opt/juicer/backup.agekey`
in a separate secure location; losing it makes encrypted backups unrecoverable.
An optional `/opt/juicer/backup-s3-uri` and root AWS credentials enable daily offsite copies.
Without those settings the admin operations page explicitly warns that offsite is absent.
Do not report the backup as installed until a restore has actually succeeded.
