<#
.SYNOPSIS
  After-event wipe of the booth database (every booth guest and what they own).

.DESCRIPTION
  Points the wipe at the booth Postgres (the same URL start-booth.ps1 uses), runs
  "python -m app.booth.wipe" from backend/ with the venv python and exits with its
  exit code. The wipe itself prints only the database host:port/name, never a
  user or password, and refuses a non-local host.

  The booth Postgres container must be running (start-booth.ps1 starts it).
  This script never opens, reads or prints backend/.env.

.PARAMETER DryRun
  Count what would be deleted and change nothing (passed on as --dry-run).
#>
param(
    [switch]$DryRun
)

$ErrorActionPreference = 'Continue'

. (Join-Path $PSScriptRoot 'booth-env.ps1')

$Root       = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Backend    = Join-Path $Root 'backend'
$VenvPython = Join-Path $Backend '.venv\Scripts\python.exe'
if (-not (Test-Path $VenvPython)) {
    Write-Host "ERROR: Python venv not found at $VenvPython" -ForegroundColor Red
    exit 1
}

$wipeArgs = @('-m', 'app.booth.wipe')
if ($DryRun) { $wipeArgs += '--dry-run' }

$previousUrl = [Environment]::GetEnvironmentVariable('DATABASE_URL', 'Process')
$env:DATABASE_URL = $BoothDbUrl
Push-Location $Backend
try {
    & $VenvPython @wipeArgs
    $code = $LASTEXITCODE
} finally {
    Pop-Location
    [Environment]::SetEnvironmentVariable('DATABASE_URL', $previousUrl, 'Process')
}
exit $code
