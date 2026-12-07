$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$electronDir = Join-Path $projectRoot "node_modules\electron"
$distPath    = Join-Path $electronDir "dist"
$pathFile    = Join-Path $electronDir "path.txt"
$zipPath     = Join-Path $projectRoot "electron.zip"

if (-not (Test-Path $electronDir)) {
    Write-Host "Electron module not found at $electronDir. Skipping setup."
    exit 0
}

$pkgJsonPath = Join-Path $electronDir "package.json"
$version = "28.3.3"
if (Test-Path $pkgJsonPath) {
    try {
        $pkg = Get-Content $pkgJsonPath -Raw | ConvertFrom-Json
        if ($pkg.version) { $version = $pkg.version }
    } catch {}
}

$zipName = "electron-v$version-win32-x64.zip"
$cacheDir = Join-Path $env:LOCALAPPDATA "electron\Cache"
$directCacheZip = Join-Path $cacheDir $zipName

$sourceZip = $null
if (Test-Path $directCacheZip) {
    $sourceZip = $directCacheZip
} elseif (Test-Path $zipPath) {
    $sourceZip = $zipPath
} elseif (Test-Path $cacheDir) {
    $found = Get-ChildItem -Path $cacheDir -Filter $zipName -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $sourceZip = $found.FullName }
}

if (-not (Test-Path (Join-Path $distPath "electron.exe"))) {
    if ($sourceZip) {
        Write-Host "Extracting Electron binary from $sourceZip to $distPath..."
        New-Item -ItemType Directory -Force -Path $distPath | Out-Null
        Expand-Archive -Path $sourceZip -DestinationPath $distPath -Force
        Write-Host "Electron extraction complete."
    } else {
        Write-Host "No cached Electron zip found. Downloading Electron v$version..."
        $installJs = Join-Path $electronDir "install.js"
        if (Test-Path $installJs) {
            node $installJs
            if ($LASTEXITCODE -ne 0) {
                throw "Failed to install Electron binary via install.js"
            }
        } else {
            throw "Electron install.js not found at $installJs"
        }
    }
} else {
    Write-Host "Electron binary already present at $distPath\electron.exe."
}

$exePath = Join-Path $distPath "electron.exe"
$existingPathTxt = if (Test-Path $pathFile) { (Get-Content $pathFile -Raw) } else { "" }
if ((Test-Path $exePath) -and ($existingPathTxt -ne "electron.exe")) {
    [System.IO.File]::WriteAllText($pathFile, "electron.exe", [System.Text.Encoding]::ASCII)
    Write-Host "Created $pathFile -> electron.exe"
}

$genIconScript = Join-Path $PSScriptRoot "generate-icon.ps1"
if (Test-Path $genIconScript) {
    & $genIconScript
}
