$ErrorActionPreference = "Stop"

$ScriptRoot = $PSScriptRoot
$ProjectRoot = [System.IO.Path]::GetFullPath((Join-Path $ScriptRoot ".."))
$RepoRoot = [System.IO.Path]::GetFullPath((Join-Path $ProjectRoot ".."))
$WebUiRoot = Join-Path $RepoRoot ".tmp\stremio-web"
$WebUiBuild = Join-Path $WebUiRoot "build"
$WebUiOut = Join-Path $ProjectRoot "webui"

# Resolve a real Python interpreter for the web UI patch scripts.
#
# Bare `python` on Windows frequently resolves to the Microsoft Store execution
# alias stub (%LOCALAPPDATA%\Microsoft\WindowsApps\python.exe). When the Store
# package is not actually installed the stub prints "Python was not found ..."
# and returns exit code 9009, which used to abort the whole build. We instead
# probe a list of candidates and pick the first that really runs, explicitly
# skipping the Store stub. Returns the interpreter as an argument array so both
# plain interpreters ("python.exe") and the launcher ("py -3") work uniformly.
function Resolve-PythonCommand {
    $candidates = @()

    # Windows Python launcher is the most reliable when present.
    if (Get-Command py -ErrorAction SilentlyContinue) {
        $candidates += , @('py', '-3')
    }

    # `python`/`python3` on PATH, excluding the Store alias stub.
    foreach ($name in @('python', 'python3')) {
        Get-Command $name -All -ErrorAction SilentlyContinue | ForEach-Object {
            $src = $_.Source
            if ($src -and ($src -notlike '*\Microsoft\WindowsApps\*')) {
                $candidates += , @($src)
            }
        }
    }

    # Actual per-user Store install (real python.exe, not the alias reparse point).
    $storeRoot = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps'
    if (Test-Path $storeRoot) {
        Get-ChildItem $storeRoot -Directory -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -like 'PythonSoftwareFoundation.Python*' } |
            ForEach-Object {
                $exe = Join-Path $_.FullName 'python.exe'
                if (Test-Path $exe) { $candidates += , @($exe) }
            }
    }

    foreach ($candidate in $candidates) {
        try {
            $exe = $candidate[0]
            $args = @()
            if ($candidate.Count -gt 1) { $args = $candidate[1..($candidate.Count - 1)] }
            $version = & $exe @args '--version' 2>&1
            if ($LASTEXITCODE -eq 0 -and "$version" -match 'Python\s+3') {
                return , $candidate
            }
        } catch {
            # Try the next candidate.
        }
    }

    throw @"
No usable Python 3 interpreter found for web UI patching.
The bundled web UI is patched by scripts in $ScriptRoot which require Python 3.
Install Python from https://www.python.org/downloads/ (enable "Add to PATH"),
or disable the Microsoft Store alias under Settings > Apps > App execution aliases,
then rerun the build.
"@
}

$PythonCommand = $null

# Invoke one of the web UI patch scripts with the resolved Python interpreter.
function Invoke-WebUiPython {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)

    if (-not $script:PythonCommand) {
        $script:PythonCommand = Resolve-PythonCommand
        Write-Host "Using Python interpreter: $($script:PythonCommand -join ' ')"
    }

    $exe = $script:PythonCommand[0]
    $prefix = @()
    if ($script:PythonCommand.Count -gt 1) {
        $prefix = $script:PythonCommand[1..($script:PythonCommand.Count - 1)]
    }
    & $exe @prefix @Arguments
}

function Repair-WebUiLanguageEmbeds {
    param([string]$WebUiDirectory)

    $applyScript = Join-Path $ScriptRoot "apply-webui-patches.py"
    if (-not (Test-Path $applyScript)) {
        throw "Missing web UI patch runner: $applyScript"
    }
    Invoke-WebUiPython $applyScript $WebUiDirectory
    if ($LASTEXITCODE -ne 0) {
        throw "Web UI patch apply/verify failed with exit code $LASTEXITCODE"
    }
}

function Resolve-PnpmCommand {
    if (Get-Command pnpm -ErrorAction SilentlyContinue) {
        return "pnpm"
    }
    if (Get-Command corepack -ErrorAction SilentlyContinue) {
        return "corepack pnpm"
    }
    throw "pnpm/corepack not found. Install Node.js with Corepack enabled."
}

# MyStremio source layer: pinned upstream commit + overlay (new files) + patches (edits).
$SourceLayer = Join-Path $ProjectRoot "patches\stremio-web"
$UpstreamRef = (Get-Content (Join-Path $SourceLayer "UPSTREAM_REF") -TotalCount 1).Trim()
if (-not (Test-Path (Join-Path $WebUiRoot ".git"))) {
    git init --quiet $WebUiRoot
    git -C $WebUiRoot remote add origin https://github.com/Stremio/stremio-web.git
}
git -C $WebUiRoot fetch --depth 1 origin $UpstreamRef
if ($LASTEXITCODE -ne 0) { throw "Could not fetch stremio-web $UpstreamRef" }
git -C $WebUiRoot checkout --force $UpstreamRef
if ($LASTEXITCODE -ne 0) { throw "Could not check out stremio-web $UpstreamRef" }
git -C $WebUiRoot clean -fd -- src
Copy-Item -Path (Join-Path $SourceLayer "overlay\*") -Destination $WebUiRoot -Recurse -Force
Get-ChildItem $SourceLayer -Filter *.patch | Sort-Object Name | ForEach-Object {
    git -C $WebUiRoot apply --ignore-whitespace --whitespace=nowarn $_.FullName
    if ($LASTEXITCODE -ne 0) { throw "Patch does not apply: $($_.Name)" }
}

$pnpm = Resolve-PnpmCommand

Write-Host "Building local stremio-web from $WebUiRoot"

# Always install: the pinned upstream ref can change the lockfile, and this is a no-op when up to date.
cmd /c "cd /d `"$WebUiRoot`" && $pnpm install --frozen-lockfile"
if ($LASTEXITCODE -ne 0) {
    throw "stremio-web install failed with exit code $LASTEXITCODE"
}

# MyStremio core: swap in the board-pages-patched wasm (built by build-stremio-core-web.ps1).
# Same wasm-bindgen ABI as the stock 0.67.3 package; only the closure shim names in its glue change.
$CoreWasm = Join-Path $ProjectRoot "patches\stremio-core-web\stremio_core_web_bg.wasm"
$CorePkg = Join-Path $WebUiRoot "node_modules\@stremio\stremio-core-web"
if (-not (Test-Path $CoreWasm)) { throw "Missing patched core wasm: $CoreWasm" }
$CoreVersion = (Get-Content (Join-Path $CorePkg "package.json") -Raw | ConvertFrom-Json).version
if ($CoreVersion -ne "0.67.3") { throw "Patched core wasm is for 0.67.3, installed @stremio/stremio-core-web is $CoreVersion" }
# Remove first: pnpm hard-links package files from its global store, overwriting in place would corrupt it.
Remove-Item (Join-Path $CorePkg "stremio_core_web_bg.wasm") -Force
Copy-Item $CoreWasm (Join-Path $CorePkg "stremio_core_web_bg.wasm")
# The patched wasm exports its closure shims under other hashed names: rename them in the glue.
$Invokes = Get-Content (Join-Path $ProjectRoot "patches\stremio-core-web\closure-invokes.json") -Raw | ConvertFrom-Json
$GluePath = Join-Path $CorePkg "stremio_core_web.js"
$Glue = Get-Content $GluePath -Raw
foreach ($m in [regex]::Matches($Glue, 'function (wasm_bindgen__convert__closures_____invoke__h[0-9a-f]{16})\(([^)]*)\)')) {
    $Wanted = $Invokes.([string]$m.Groups[2].Value.Split(',').Count)
    if (-not $Wanted) { throw "No patched closure shim for $($m.Groups[1].Value)" }
    $Glue = $Glue.Replace($m.Groups[1].Value, $Wanted)
}
Remove-Item $GluePath -Force
[System.IO.File]::WriteAllText($GluePath, $Glue)

# Typeset ASS files hold a line once per layer (border, text). stremio-video drops the layers and would show it twice.
# The TV's copy (webos/vendor/stremio-video.js) has the same change.
$RendererPath = Join-Path $WebUiRoot "node_modules\@stremio\stremio-video\src\withHTMLSubtitles\subtitlesRenderer.js"
$Renderer = Get-Content $RendererPath -Raw
if (-not $Renderer.Contains("other.text === cue.text")) {
    $CueList = "cuesByTime[cuesByTime.times[timeIndex]];"
    if (-not $Renderer.Contains($CueList)) { throw "stremio-video's subtitlesRenderer.js changed: check the duplicate line fix" }
    $Renderer = $Renderer.Replace($CueList, "cuesByTime[cuesByTime.times[timeIndex]].filter(function(cue, i, all) { return all.findIndex(function(other) { return other.text === cue.text; }) === i; });")
    Remove-Item $RendererPath -Force
    [System.IO.File]::WriteAllText($RendererPath, $Renderer)
}

# The shell serves the bundle locally and updates it with the app, so the web UI must not self-update.
$env:SERVICE_WORKER_DISABLED = "true"
cmd /c "cd /d `"$WebUiRoot`" && $pnpm build"
if ($LASTEXITCODE -ne 0) {
    throw "stremio-web build failed with exit code $LASTEXITCODE"
}

if (-not (Test-Path $WebUiBuild)) {
    throw "stremio-web build output missing: $WebUiBuild"
}

if (Test-Path $WebUiOut) {
    Remove-Item $WebUiOut -Recurse -Force
}
New-Item -ItemType Directory -Path $WebUiOut -Force | Out-Null
Copy-Item -Path (Join-Path $WebUiBuild "*") -Destination $WebUiOut -Recurse -Force
# Source maps embed absolute build paths (C:\Users\<name>\...) and are not needed at runtime.
Get-ChildItem $WebUiOut -Recurse -Filter *.map | Remove-Item -Force

Repair-WebUiLanguageEmbeds -WebUiDirectory $WebUiOut

Write-Host "Local web UI copied to $WebUiOut"
