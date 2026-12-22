@echo off
setlocal
set "RUME_ROOT=%~dp0.."
set "HABIFF_RUME_NATIVE=%RUME_ROOT%\bin\habiff-rume.exe"
set "HABIFF_RUME_LAUNCHER=%RUME_ROOT%\bin\habiff-rume.exe"
if exist "%HABIFF_RUME_NATIVE%" (
  "%HABIFF_RUME_NATIVE%" %*
  exit /b %ERRORLEVEL%
)
set "HABIFF_RUME_BUNDLED_NODE=%RUME_ROOT%\runtime\node.exe"
if not exist "%HABIFF_RUME_BUNDLED_NODE%" (
  echo Rume's bundled Node.js runtime is missing: %HABIFF_RUME_BUNDLED_NODE% 1>&2
  exit /b 1
)
if "%~1"=="" (
  "%HABIFF_RUME_BUNDLED_NODE%" "%RUME_ROOT%\app\bin\habiff-rume.mjs" open
) else (
  "%HABIFF_RUME_BUNDLED_NODE%" "%RUME_ROOT%\app\bin\habiff-rume.mjs" %*
)
exit /b %ERRORLEVEL%