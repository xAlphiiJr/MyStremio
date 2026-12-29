# Build MyStremio and package the Windows installer (self-contained, no portable zip).
param(
    [string]$Target = "x86_64-pc-windows-msvc",
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
$ProjectRoot = $PSScriptRoot
$RepoRoot = (Resolve-Path (Join-Path $ProjectRoot "..\..")).Path
$ReleaseDir = Join-Path $ProjectRoot "target\$Target\release"
$OutputDir = Join-Path $RepoRoot "release"
$CargoToml = Join-Path $ProjectRoot "Cargo.toml"
$ExeName = "mystremio-shell.exe"

function Get-AppVersion {
    $line = Select-String -Path $CargoToml -Pattern '^version\s*=' | Select-Object -First 1
    if (-not $line) { throw "Could not read version from Cargo.toml" }
    return ($line.Line -replace '.*=\s*"([^"]+)".*', '$1').Trim()
}

function Find-InnoSetup {
    $paths = @(
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
        "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
    )
    foreach ($path in $paths) {
        if (Test-Path $path) { return $path }
    }

    $uninstallRoots = @(
        "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*",
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
    )
    foreach ($root in $uninstallRoots) {
        $entry = Get-ItemProperty $root -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -like "Inno Setup*" } |
            Select-Object -First 1
        if ($entry -and $entry.InstallLocation) {
            $candidate = Join-Path $entry.InstallLocation.TrimEnd('\') "ISCC.exe"
            if (Test-Path $candidate) { return $candidate }
        }
    }

    return $null
}

$Version = Get-AppVersion
$SetupName = "MyStremioSetup-v${Version}_x64.exe"
if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}
$SetupPath = Join-Path $OutputDir $SetupName

# The updater installs only installers signed with this key. Check before the long build.
$SignKey = $env:MYSTREMIO_MINISIGN_KEY
if (-not $SignKey) { $SignKey = Join-Path $env:USERPROFILE ".mystremio\minisign.key" }
$SignScript = Join-Path $ProjectRoot "scripts\sign-release.mjs"
if (-not (Test-Path $SignKey)) {
    throw @"
Release signing key not found: $SignKey
Restore it from your backup, or set MYSTREMIO_MINISIGN_KEY to its path.
Only if the key is lost for good: create a new one with
  node "$SignScript" keygen "$SignKey"
and put the printed public key into RELEASE_PUBLIC_KEY in src\stremio_app\updater.rs.
Installed apps then can't auto-update to builds signed with the new key; users must install it once by hand.
"@
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js is needed to sign the installer (scripts\sign-release.mjs)."
}

function Sync-ReleaseArtifacts {
    param([string]$ReleaseDirectory)

    if (-not $env:MYSTREMIO_ASSET_SOURCE_ROOT) {
        $env:MYSTREMIO_ASSET_SOURCE_ROOT = Join-Path $RepoRoot "assets-bundle"
    }

    Write-Host "Refreshing release artifacts before packaging..."
    & (Join-Path $ProjectRoot "scripts\sync-custom-assets.ps1") `
        -ReleaseDir $ReleaseDirectory `
        -SourceRoot $env:MYSTREMIO_ASSET_SOURCE_ROOT

    # Always rebuild/copy web UI so -SkipBuild and full builds package the same fresh bundle.
    & (Join-Path $ProjectRoot "scripts\build-webui.ps1")

    $WebUiDir = Join-Path $ProjectRoot "webui"
    $WebUiOut = Join-Path $ReleaseDirectory "webui"
    if (-not (Test-Path $WebUiDir)) {
        throw "Web UI missing. Expected build output at $WebUiDir"
    }
    if (Test-Path $WebUiOut) {
        Remove-Item $WebUiOut -Recurse -Force
    }
    New-Item -ItemType Directory -Path $WebUiOut -Force | Out-Null
    Copy-Item -Path (Join-Path $WebUiDir "*") -Destination $WebUiOut -Recurse -Force
    Write-Host "Synced web UI to $WebUiOut"
}

if (-not $SkipBuild) {
    & (Join-Path $ProjectRoot "build-custom.ps1") -Target $Target -SkipShortcut
}

$ExePath = Join-Path $ReleaseDir $ExeName
if (-not (Test-Path $ExePath)) {
    throw "Release build missing: $ExePath"
}

if (-not (Test-Path (Join-Path $ReleaseDir "plugins"))) {
    throw "Release folder missing plugins/. Run build-custom.ps1 first."
}

Sync-ReleaseArtifacts -ReleaseDirectory $ReleaseDir

# The installer is packed and cannot be searched afterwards: check exactly the files that go into it.
$Shipped = @(Select-String -Path (Join-Path $ProjectRoot "setup\MyStremio.iss") -Pattern '^Source: "\{#ReleaseDir\}([^"*]+?)\\?\*?"' |
    ForEach-Object { Join-Path $ReleaseDir $_.Matches[0].Groups[1].Value.Replace("{#MyAppExeName}", $ExeName) })
& node (Join-Path $ProjectRoot "scripts\check-personal-data.mjs") $Shipped (Join-Path $RepoRoot "..\LICENSE") (Join-Path $RepoRoot "..\LICENSE-GPL-3.0") (Join-Path $RepoRoot "..\THIRD_PARTY_NOTICES.md")
if ($LASTEXITCODE -ne 0) { throw "Personal data in the files for the installer" }

$Inno = Find-InnoSetup
if ($Inno) {
    $Iss = Join-Path $ProjectRoot "setup\MyStremio.iss"
    Write-Host "Building installer with Inno Setup..."
    & $Inno $Iss
    # An older installer of this version may still be there and must not be signed instead.
    if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed with exit code $LASTEXITCODE" }
    if (-not (Test-Path $SetupPath)) {
        throw "Installer build failed: $SetupPath"
    }
    Write-Host "Installer: $SetupPath"
} else {
    throw @"
Inno Setup 6 not found. Install it from https://jrsoftware.org/isinfo.php
(or: winget install JRSoftware.InnoSetup), then rerun package-release.ps1.
"@
}

& node $SignScript sign $SignKey $SetupPath
if ($LASTEXITCODE -ne 0) { throw "Signing $SetupName failed" }

Get-ChildItem $OutputDir -File | Where-Object {
    ($_.Name -like 'MyStremioSetup-v*_x64.exe' -and $_.Name -ne $SetupName) -or
    ($_.Name -like 'MyStremioSetup-v*_x64.exe.minisig' -and $_.Name -ne "$SetupName.minisig") -or
    ($_.Name -eq 'SHA256SUMS.txt') -or
    ($_.Name -like 'StremioCustomSetup-v*_x64.exe') -or
    ($_.Name -like 'StremioCustom-v*-win64.zip') -or
    ($_.Name -like 'MyStremio-v*-win64.zip')
} | ForEach-Object {
    Remove-Item $_.FullName -Force
    Write-Host "Removed old release: $($_.Name)"
}

Write-Host ""
Write-Host "Release artifacts in $OutputDir"
Get-ChildItem $OutputDir -File | ForEach-Object {
    Write-Host "  $($_.Name) ($([math]::Round($_.Length / 1MB, 2)) MB)"
}
Write-Host ""
Write-Host "Install path: $env:LOCALAPPDATA\Programs\MyStremio"
Write-Host "User data:    $env:APPDATA\MyStremio"
Write-Host ""
Write-Host "Upload $SetupName and $SetupName.minisig to the GitHub release."
Write-Host "Without the .minisig the in-app updater refuses the update."
