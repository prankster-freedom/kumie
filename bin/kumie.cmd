@echo off
rem Kumie CLI launcher (ASCII only: cmd.exe reads batch files in the OEM code page).
rem The VS Code extension adds this folder to PATH in the integrated terminal and sets KUMIE_NODE
rem to the editor executable, which runs as Node.js with ELECTRON_RUN_AS_NODE=1.
rem Outside the extension (CLI zip), node on PATH is used.
setlocal
if defined KUMIE_NODE (
  set "ELECTRON_RUN_AS_NODE=1"
  "%KUMIE_NODE%" "%~dp0..\dist\kumie.cjs" %*
) else (
  node "%~dp0..\dist\kumie.cjs" %*
)
exit /b %ERRORLEVEL%
