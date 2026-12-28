@echo off
setlocal

title VSCode Web Serverless

pushd %~dp0\..\..

:: Sync built-in extensions
call bun run download-builtin-extensions

:: Launch Server
call bun src\web\build\dev.mts %*

popd

endlocal
