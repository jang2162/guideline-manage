#!/bin/sh
# Checks, before a deploy, that the new version will start. The running server is not touched and nothing is saved.
# `docker compose up` stops the old server before anything in it can fail, so run this first:
#
#   sh scripts/preflight.sh && docker compose up -d --build
#
# Arguments go to docker compose, for example: sh scripts/preflight.sh -p guideline -f compose.yaml -f compose.override.yaml
# It also builds the image and starts PostgreSQL, which makes the deploy itself shorter.
set -eu
cd "$(dirname "$0")/.."
# The merged configuration has secrets. It only goes through this pipe.
config="$(docker compose "$@" config --format json)"
printf '%s' "$config" | docker compose "$@" run --rm --build -T check
