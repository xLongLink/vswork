#!/bin/sh
exec bun "$(dirname "$0")/../../../build/docker/sanity.ts" "$@"
