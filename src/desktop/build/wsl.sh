#!/usr/bin/env bash
set -e
root=$1
shift
host=$(powershell.exe -noprofile -Command "& {(Get-NetIPAddress | Where-Object {\$_.InterfaceAlias -like '*WSL*' -and \$_.AddressFamily -eq 'IPv4'}).IPAddress | Write-Host -NoNewline}")
export DISPLAY="$host:0"
electron="$root/.build/electron/Code - OSS.exe"
if [[ -f "$electron" ]]; then
	export WSLENV=ELECTRON_RUN_AS_NODE/w:VSCODE_DEV/w:$WSLENV
	extension=$(cd "$root" && VSCODE_DEV=1 ELECTRON_RUN_AS_NODE=1 "$electron" .build/out/cli.js --locate-extension ms-vscode-remote.remote-wsl)
	if [[ -n "$extension" ]]; then
		exec "$(wslpath -u "${extension%$'\r'}")/scripts/wslCode-dev.sh" "$root" "$@"
	fi
fi
exec bun "$root/src/desktop/build/dev.ts" "$@"
