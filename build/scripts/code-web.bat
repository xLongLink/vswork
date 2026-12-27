@echo off
setlocal

title VSCode Web Serverless

pushd %~dp0\..\..

:: Sync built-in extensions
call bun run download-builtin-extensions

:: Node executable
FOR /F "tokens=*" %%g IN ('node build/lib/node.ts') do (SET NODE=%%g)

if not exist "%NODE%" (
	:: Download nodejs executable for remote
	call bun run task node
)

:: Launch Server
call "%NODE%" build\scripts\code-web.mts %*

popd

endlocal
