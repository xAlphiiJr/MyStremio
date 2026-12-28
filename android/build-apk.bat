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
rem Two builds: all types, then once more without x86_64 for a smaller universal APK. The x86_64 APK is kept from the first.
set "x86=app\build\outputs\x86_64"
if exist %x86% rmdir /s /q %x86%
mkdir %x86%
call gradlew.bat assembleRelease && move /y app\build\outputs\apk\release\*-x86_64-release.apk %x86% >nul && call gradlew.bat assembleRelease -PwithoutX86
if errorlevel 1 (
  echo.
  echo BUILD FAILED - nothing was copied.
  pause
  exit /b 1
)
move /y %x86%\*.apk app\build\outputs\apk\release >nul
node ..\windows\stremio-shell\stremio-shell-ng-main\scripts\check-personal-data.mjs app\build\outputs\apk\release
if errorlevel 1 (
  echo.
  echo PERSONAL DATA CHECK FAILED - nothing was copied.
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
