#!/bin/sh
set -eu
node /app/scripts/release-migrate.mjs
exec node /app/server.js
