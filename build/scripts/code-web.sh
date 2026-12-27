#!/usr/bin/env bash

if [[ "$OSTYPE" == "darwin"* ]]; then
	realpath() { [[ $1 = /* ]] && echo "$1" || echo "$PWD/${1#./}"; }
	ROOT=$(dirname "$(dirname $(dirname $(realpath "$0")))")
else
	ROOT=$(dirname "$(dirname $(dirname $(readlink -f $0)))")
fi

function code() {
	cd "$ROOT" || return 1

	# Sync built-in extensions
	bun run download-builtin-extensions

	bun ./build/scripts/code-web.mts "$@"
}

code "$@"
