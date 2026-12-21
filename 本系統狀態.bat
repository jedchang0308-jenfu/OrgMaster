@echo off
setlocal
pushd "%~dp0" || exit /b 1
call npm.cmd run dev:local solo -- --status
set "launchResult=%errorlevel%"
popd
exit /b %launchResult%
