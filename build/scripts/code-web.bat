@echo off
setlocal

title VSCode Web Serverless

pushd %~dp0\..\..

:: Sync built-in extensions
call bun run download-builtin-extensions

:: Launch Server
call bun build\scripts\code-web.mts %*

popd

endlocal
