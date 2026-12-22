@echo off
setlocal
set "HABIFF_RUME_LAUNCHER=%~dp0rume.exe"
if exist "%HABIFF_RUME_LAUNCHER%" (
  "%HABIFF_RUME_LAUNCHER%" %*
) else (
  call "%~dp0bin\habiff-rume.cmd" %*
)
exit /b %ERRORLEVEL%