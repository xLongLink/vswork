$scriptPath = Join-Path $PSScriptRoot "xterm-update.mts"
node $scriptPath (Get-Location)
