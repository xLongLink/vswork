#!/usr/bin/env bash

if [[ "$OSTYPE" == "darwin"* ]]; then
	realpath() { [[ $1 = /* ]] && echo "$1" || echo "$PWD/${1#./}"; }
	ROOT=$(dirname "$(dirname $(dirname $(realpath "$0")))")
else
	ROOT=$(dirname "$(dirname $(dirname $(readlink -f $0)))")
fi

function code() {
	pushd $ROOT

	# Get electron, compile, built-in extensions
	if [[ -z "${VSCODE_SKIP_PRELAUNCH}" ]]; then
		bun build/lib/preLaunch.ts
	fi

	popd

	NODE_ENV=development \
	VSCODE_DEV=1 \
	bun "$ROOT/build/scripts/code-server.mts" "$@"
}

code "$@"
