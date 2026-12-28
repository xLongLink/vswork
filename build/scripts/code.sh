#!/usr/bin/env bash
exec bun "$(dirname "$0")/../../src/desktop/build/dev.ts" "$@"
