#Requires -Version 5.1
<#
.SYNOPSIS
  Build MyStremio-patched @stremio/stremio-core-web 0.67.3 WASM into patches/stremio-core-web.

.DESCRIPTION
  Clones stremio-core tag stremio-core-web-v0.67.3, applies every patches/stremio-core-web/*.patch
  (board-pages: merge all catalog pages, no 10-item cap; profiles: AuthenticateProfile auth request
  for switching user profiles; spotlight-default: the board Spotlight is on by default; stream-state: find the previous episode's tracks under the requested
  meta id, not the id a TMDB-style metadata addon answers with), builds with Rust 1.95 + wasm-bindgen 0.2.121 and
  stores stremio_core_web_bg.wasm in the repo. build-webui.ps1 swaps it into the stock package;
  the wasm-bindgen ABI matches the stock 0.67.3 JS glue except for the hashed closure shim names,
  which closure-invokes.json maps for build-webui.ps1.
#>
$ErrorActionPreference = "Stop"

$ScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptRoot
$RepoRoot = Split-Path -Parent $ProjectRoot
$CoreRoot = Join-Path $RepoRoot ".tmp\stremio-core"
$Patches = @(Get-ChildItem (Join-Path $ProjectRoot "patches\stremio-core-web") -Filter *.patch | Sort-Object Name)
$Tag = "stremio-core-web-v0.67.3"
$RustChannel = "1.95"

$env:Path = "$env:USERPROFILE\.cargo\bin;" + $env:Path

if (-not (Get-Command rustc -ErrorAction SilentlyContinue)) {
    throw "rustc not found. Install Rust from https://rustup.rs"
}
rustup install $RustChannel | Out-Null
rustup target add wasm32-unknown-unknown --toolchain $RustChannel | Out-Null
if (-not (Get-Command wasm-bindgen -ErrorAction SilentlyContinue) -or
    ((wasm-bindgen --version) -notmatch "0\.2\.121")) {
    Write-Host "Installing wasm-bindgen-cli 0.2.121..."
    cargo +$RustChannel install wasm-bindgen-cli --version 0.2.121 --locked --force
}
if (-not (Get-Command wasm-pack -ErrorAction SilentlyContinue)) {
    Write-Host "Installing wasm-pack..."
    cargo install wasm-pack --locked
}

if ($Patches.Count -eq 0) {
    throw "No patch files in patches\stremio-core-web"
}

if (-not (Test-Path (Join-Path $CoreRoot ".git"))) {
    Write-Host "Cloning stremio-core $Tag..."
    New-Item -ItemType Directory -Force -Path (Split-Path $CoreRoot) | Out-Null
    git clone --depth 1 --branch $Tag https://github.com/Stremio/stremio-core.git $CoreRoot
} else {
    Write-Host "Updating stremio-core checkout to $Tag..."
    git -C $CoreRoot fetch --depth 1 origin tag $Tag
    git -C $CoreRoot checkout --force $Tag
    git -C $CoreRoot checkout -- stremio-core-web/Cargo.toml
}

rustup override set $RustChannel --path $CoreRoot | Out-Null
rustup override set $RustChannel --path (Join-Path $CoreRoot "stremio-core-web") | Out-Null

foreach ($Patch in $Patches) {
    git -C $CoreRoot apply --ignore-whitespace $Patch.FullName
    if ($LASTEXITCODE -ne 0) {
        throw "Patch does not apply to ${Tag}: $($Patch.Name)"
    }
    Write-Host "Applied MyStremio core patch $($Patch.Name)"
}

$webDir = Join-Path $CoreRoot "stremio-core-web"
Push-Location $webDir
try {
    Remove-Item -Recurse -Force "wasm_build" -ErrorAction SilentlyContinue
    Write-Host "Building stremio-core-web wasm (release, $RustChannel)..."
    # Panic messages embed source paths; hide the user profile (cargo registry) so no user name ships.
    $env:CARGO_ENCODED_RUSTFLAGS = "--remap-path-prefix=$env:USERPROFILE=~"
    wasm-pack build --no-typescript --no-pack --out-dir wasm_build --release --target web --mode no-install
    if ($LASTEXITCODE -ne 0) {
        throw "wasm-pack build failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

$builtWasm = Join-Path $webDir "wasm_build\stremio_core_web_bg.wasm"
$builtJs = Join-Path $webDir "wasm_build\stremio_core_web.js"
if (-not (Test-Path $builtWasm) -or -not (Test-Path $builtJs)) {
    throw "Built wasm/js missing under $webDir\wasm_build"
}

$destWasm = Join-Path $ProjectRoot "patches\stremio-core-web\stremio_core_web_bg.wasm"
New-Item -ItemType Directory -Force -Path (Split-Path $destWasm) | Out-Null
Copy-Item -Force $builtWasm $destWasm
Write-Host "Wrote $destWasm (rebuild the web UI with build-webui.ps1 to ship it)"

# The closure shims are exported under a hashed name that changes with the core source.
# build-webui.ps1 renames them in the stock JS glue; each has its own argument count.
$invokes = [ordered]@{}
foreach ($m in [regex]::Matches((Get-Content $builtJs -Raw), 'function (wasm_bindgen__convert__closures_____invoke__h[0-9a-f]{16})\(([^)]*)\)')) {
    $arity = [string]$m.Groups[2].Value.Split(',').Count
    if ($invokes.Contains($arity)) { throw "Two closure shims take $arity arguments, cannot map them by arity" }
    $invokes[$arity] = $m.Groups[1].Value
}
$invokes | ConvertTo-Json | Set-Content -Encoding ascii (Join-Path $ProjectRoot "patches\stremio-core-web\closure-invokes.json")

Write-Host "Done."
