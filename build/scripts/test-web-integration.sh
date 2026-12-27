#!/usr/bin/env bash
exec bun "$(dirname "$0")/../../test/integration/browser/src/suites.ts" "$@"
