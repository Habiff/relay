# Rume one-line installer for Windows.
#
#   powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/Habiff/rume/main/install.ps1 | iex"
#
# Options (when the script is saved and run directly):
#   -TarballUrl <path-or-url>  Install from another habiff-rume.tgz (default: latest GitHub Release)
#   -NoSetup                   Install the command only; do not start Rume or add agent configs
param(
  [string]$TarballUrl = "https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz",
  [switch]$NoSetup
)

$ErrorActionPreference = "Stop"
$RumeVersion = "0.4.0"

if ($env:HABIFF_RUME_TARBALL_URL) {
  $TarballUrl = $env:HABIFF_RUME_TARBALL_URL
}
if ($env:HABIFF_RUME_NO_SETUP -eq "1") {
  $NoSetup = $true
}

function Test-NodeOk {
  try {
    $version = (& node -v 2>$null)
    if (-not $version) { return $false }
    $match = [regex]::Match($version.Trim(), '^v(\d+)\.(\d+)')
    if (-not $match.Success) { return $false }
    $major = [int]$match.Groups[1].Value
    $minor = [int]$match.Groups[2].Value
    return ($major -gt 22) -or ($major -eq 22 -and $minor -ge 20)
  } catch {
    return $false
  }
}

if (-not (Test-NodeOk)) {
  Write-Host "Node.js 22.20 or newer is required. Installing Node.js LTS..."
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if ($winget) {
    & winget install --id OpenJS.NodeJS.LTS --exact --accept-package-agreements --accept-source-agreements
    $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machinePath;$userPath"
  }
  if (-not (Test-NodeOk)) {
    Write-Host "Could not install Node.js automatically. Install Node.js 22.20 or newer from https://nodejs.org/en/download and run this script again."
    exit 1
  }
}

Write-Host "Using Node.js $(& node -v)"

$rumeHome = if ($env:HABIFF_RUME_HOME) { $env:HABIFF_RUME_HOME } else { Join-Path $env:USERPROFILE ".habiff-rume" }
$prefix = if ($env:HABIFF_RUME_NPM_PREFIX) { $env:HABIFF_RUME_NPM_PREFIX } else { Join-Path $rumeHome "npm" }
New-Item -ItemType Directory -Force -Path $prefix | Out-Null

function Get-RumeCommand([string]$prefixPath) {
  $candidate = Join-Path $prefixPath "habiff-rume.cmd"
  if (Test-Path $candidate) { return $candidate }
  $nested = Join-Path (Join-Path $prefixPath "bin") "habiff-rume.cmd"
  if (Test-Path $nested) { return $nested }
  return $null
}

# Stop only the running process before replacing package files. Rume data,
# config and wake.json remain in HABIFF_RUME_HOME.
$oldCmd = Get-RumeCommand $prefix
if (-not $oldCmd) { $oldCmd = Get-RumeCommand (Join-Path $rumeHome "npm") }
if ($oldCmd) {
  Write-Host "Stopping the running Rume server before replacing it..."
  try { & $oldCmd stop | Out-Null } catch { Write-Host "The previous Rume server was not running." }
}

Write-Host "Installing Rume from $TarballUrl ..."
& npm install -g --prefix "$prefix" --no-audit --no-fund "$TarballUrl"
if ($LASTEXITCODE -ne 0) {
  Write-Host "npm install failed. Check the network connection and try again."
  exit $LASTEXITCODE
}

$cmd = Get-RumeCommand $prefix
if (-not $cmd) {
  Write-Host "npm install finished, but habiff-rume.cmd was not found in $prefix."
  exit 1
}
$binDir = Split-Path -Parent $cmd

# npm -g --prefix puts global packages under <prefix>\node_modules on Windows
# and <prefix>\lib\node_modules on Unix-like layouts.
$packageJson = Join-Path $prefix "node_modules\habiff-rume\package.json"
if (-not (Test-Path $packageJson)) {
  $packageJson = Join-Path $prefix "lib\node_modules\habiff-rume\package.json"
}
try {
  $actualVersion = (& node -e 'const fs=require("fs");const p=process.argv[1];try{process.stdout.write(String(JSON.parse(fs.readFileSync(p,"utf8")).version||""))}catch(e){process.exit(2)}' "$packageJson")
  if ($LASTEXITCODE -ne 0) { throw "version reader exited $LASTEXITCODE" }
} catch {
  Write-Host "Could not read the installed Rume version from $packageJson."
  exit 1
}
if ($actualVersion -ne $RumeVersion) {
  Write-Host "Installed Rume v$actualVersion, but this installer expects v$RumeVersion."
  Write-Host "Use the installer that matches the package, or pass -TarballUrl for Rume v$RumeVersion."
  exit 1
}
Write-Host "Verified Rume v$actualVersion."

$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
$parts = @()
if ($userPath) { $parts = $userPath -split ';' | Where-Object { $_ } }
if (-not ($parts | Where-Object { $_ -ieq $binDir })) {
  $newPath = (($parts + $binDir) -join ';')
  [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
  Write-Host "Added $binDir to your user PATH."
}
$env:Path = "$binDir;$env:Path"

if (-not $NoSetup) {
  Write-Host "Setting up Rume..."
  & $cmd setup --connect-agents
  Write-Host ""
  Write-Host "Next: double-click the Rume desktop shortcut, or run: habiff-rume open"
} else {
  Write-Host "Installed Rume. Run: `"$cmd`" setup --connect-agents"
}
