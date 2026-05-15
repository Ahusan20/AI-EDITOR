$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$desktopDir = Join-Path $repoRoot "desktop"

if (-not (Test-Path $desktopDir)) {
  Write-Host "desktop folder not found: $desktopDir"
  exit 1
}

function Test-CommandExists($name) {
  return [bool](Get-Command $name -ErrorAction SilentlyContinue)
}

if (-not (Test-CommandExists "npm")) {
  Write-Host "npm not found. Install Node.js 18+ (which includes npm), then rerun."
  exit 1
}

Set-Location $desktopDir

if (-not (Test-Path (Join-Path $desktopDir "node_modules"))) {
  Write-Host "Dependencies not installed in desktop/. Running npm install..."
  npm install
}

Write-Host "Starting AI Editor desktop..."
npm run dev
