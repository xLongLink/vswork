@echo off
chcp 65001 >nul
bun "%~dp0..\..\test\integration\browser\src\suites.ts" %*
