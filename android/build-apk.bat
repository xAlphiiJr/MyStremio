@echo off
rem Builds the signed release APKs to hand out and puts them into the folder "release", named without "-release".
rem Needs keystore.properties next to this file (see README / never commit it).
cd /d "%~dp0"
if not defined JAVA_HOME if exist "%ProgramFiles%\Android\Android Studio\jbr" set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
if not exist keystore.properties (
  echo keystore.properties is missing - release APKs would be unsigned.
  pause
  exit /b 1
)
call gradlew.bat assembleRelease
if errorlevel 1 (
  echo.
  echo BUILD FAILED - nothing was copied.
  pause
  exit /b 1
)
if not exist release mkdir release
del /q release\*.apk 2>nul
for %%f in (app\build\outputs\apk\release\*-release.apk) do call :copy "%%f"
explorer release
exit /b 0

:copy
set "name=%~n1"
copy /y %1 "release\%name:-release=%.apk" >nul
exit /b 0
