#!/usr/bin/env bash

if [[ "$OSTYPE" == "darwin"* ]]; then
	realpath() { [[ $1 = /* ]] && echo "$1" || echo "$PWD/${1#./}"; }
	ROOT=$(dirname "$(dirname $(dirname $(realpath "$0")))")
else
	ROOT=$(dirname "$(dirname $(dirname $(readlink -f $0)))")
fi

function code() {
	cd $ROOT

	# Sync built-in extensions
	bun run download-builtin-extensions

	NODE=$(node build/lib/node.ts)
	if [ ! -e $NODE ];then
		# Load remote node
		bun run task node
	fi

	NODE=$(node build/lib/node.ts)

	$NODE ./build/scripts/code-sessions-web.mts "$@"
}

code "$@"
