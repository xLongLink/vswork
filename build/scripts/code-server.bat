@echo off
setlocal

title VSCode Server

set ROOT_DIR=%~dp0..\..

pushd %ROOT_DIR%

:: Configuration
set NODE_ENV=development
set VSCODE_DEV=1

:: Get electron, compile, built-in extensions
if "%VSCODE_SKIP_PRELAUNCH%"=="" (
	bun build/lib/preLaunch.ts
)

:: Node executable
FOR /F "tokens=*" %%g IN ('bun build/lib/node.ts') do (SET NODE=%%g)

if not exist "%NODE%" (
	:: Download nodejs executable for remote
	call bun run task node
)

popd

:: Launch Server
call "%NODE%" %ROOT_DIR%\build\scripts\code-server.mts %*


endlocal & exit /b %errorlevel%
