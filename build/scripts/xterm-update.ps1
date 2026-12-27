$scriptPath = Join-Path $PSScriptRoot "xterm-update.mts"
bun $scriptPath (Get-Location)
exit $LASTEXITCODE
