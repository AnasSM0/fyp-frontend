<#
.SYNOPSIS
  One-command start for HirdUp booth mode (exhibition laptop).

.DESCRIPTION
  1. Starts or reuses the Postgres container hirdup-booth-postgres (127.0.0.1:55434).
  2. Waits for pg_isready.
  3. Runs alembic upgrade head.
  4. Runs the seeds (demo_accounts, question_bank, search_demo_data).
  5. Checks the database host is local, then starts uvicorn on 127.0.0.1:8000.
  6. Builds the frontend (unless -SkipBuild) and starts it on 127.0.0.1:3000.
  7. Polls /health and /booth/usage.
  8. Prints the URLs to open.

  This script never opens, reads or prints backend/.env. uvicorn is started from
  backend/ so the app loads that file itself (that is where the DeepSeek key lives).
  Only the process environment variables set below are changed.

.PARAMETER SkipBuild
  Skip "next build" and use the existing .next build.

.PARAMETER CodeRunner
  "docker" (default) or "off". Sets CODE_RUNNER_BACKEND.

.PARAMETER OfflineAI
  No DeepSeek at all: grades with the labelled offline stub and picks follow-up
  questions with the built-in heuristic. Use it when the internet is down or for
  rehearsals that must not spend the AI budget. Without it, every written answer
  waits several seconds for an unreachable DeepSeek before moving on.
#>
param(
    [switch]$SkipBuild,
    [switch]$OfflineAI,
    [ValidateSet('docker', 'off')]
    [string]$CodeRunner = 'docker'
)

# Continue: native tools write progress to stderr; failures are checked with $LASTEXITCODE.
$ErrorActionPreference = 'Continue'

$Root         = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Backend      = Join-Path $Root 'backend'
$VenvPython   = Join-Path $Backend '.venv\Scripts\python.exe'
$LogDir       = Join-Path $env:TEMP 'hirdup-booth'
$ContainerName = 'hirdup-booth-postgres'
$VolumeName    = 'hirdup-booth-data'
# $DbPort and $BoothDbUrl: one definition shared with wipe-booth.ps1.
. (Join-Path $PSScriptRoot 'booth-env.ps1')

# Environment variables this script sets. Their previous values are put back when the
# script ends (also on failure), so a later pytest or npm build in the same window is
# not silently in booth mode. The servers started below keep the values they were given.
$BoothEnvNames = @(
    'BOOTH_MODE', 'DATABASE_URL', 'CODE_RUNNER_BACKEND', 'EMBEDDING_PROVIDER',
    'RAG_EMBEDDING_PROVIDER', 'FOLLOW_UP_MODE', 'ENABLE_DEMO_LOGIN', 'CORS_ORIGINS',
    'REDIS_PROVIDER_COOLDOWN_DEFAULT_SECONDS', 'DEFAULT_AI_PROVIDER', 'NEXT_PUBLIC_BOOTH_MODE',
    'NEXT_PUBLIC_DEMO_FALLBACK', 'NEXT_PUBLIC_API_BASE_URL'
)
$SavedEnv = @{}
foreach ($name in $BoothEnvNames) { $SavedEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
function Restore-BoothEnv {
    foreach ($name in $BoothEnvNames) { [Environment]::SetEnvironmentVariable($name, $SavedEnv[$name], 'Process') }
}

function Step($n, $text) { Write-Host ""; Write-Host "[$n/8] $text" -ForegroundColor Cyan }
# PIDs of servers this run started, so a later failure can stop them again.
$script:Started = @()
function Fail($text) {
    Write-Host "ERROR: $text" -ForegroundColor Red
    foreach ($p in $script:Started) {
        taskkill /PID $p /T /F *> $null
        Write-Host "  stopped process $p started by this run"
    }
    Restore-BoothEnv
    exit 1
}

function Test-PortListening([int]$Port) {
    $c = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
    return [bool]$c
}

try {
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
if (-not (Test-Path $VenvPython)) { Fail "Python venv not found at $VenvPython" }

# ---------------------------------------------------------------- 1. Postgres
Step 1 "Postgres container $ContainerName"
# Retry for up to ~60 s to cover a cold start of Docker Desktop.
$dockerUp = $false
for ($i = 0; $i -lt 20; $i++) {
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { $dockerUp = $true; break }
    if ($i -eq 0) { Write-Host "  waiting for Docker..." }
    Start-Sleep -Seconds 3
}
if (-not $dockerUp) { Fail "Docker is not running. Start Docker Desktop and try again." }

# Fail early on port conflicts, before any container, migration or seed work.
if (Test-PortListening 8000) { Fail "Port 8000 is already in use. Run stop-booth.ps1 or free the port." }
if (Test-PortListening 3000) { Fail "Port 3000 is already in use. Run stop-booth.ps1 or free the port." }
Write-Host "  ports 8000 and 3000 are free"

$existing = docker ps -a --filter "name=^/$ContainerName$" --format '{{.Names}}|{{.State}}'
if (-not $existing) {
    docker run -d --name $ContainerName `
        -e POSTGRES_USER=hirdup -e POSTGRES_PASSWORD=booth -e POSTGRES_DB=hirdup_booth `
        -p "127.0.0.1:${DbPort}:5432" `
        -v "${VolumeName}:/var/lib/postgresql/data" `
        pgvector/pgvector:pg16 | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "Could not create the container." }
    Write-Host "  created $ContainerName (volume $VolumeName)"
} elseif ($existing -like '*|running') {
    Write-Host "  reusing running $ContainerName"
} else {
    docker start $ContainerName | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "Could not start the container." }
    Write-Host "  started existing $ContainerName"
}

# ------------------------------------------------------------ 2. pg_isready
Step 2 "Waiting for Postgres to accept connections"
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
    docker exec $ContainerName pg_isready -U hirdup -d hirdup_booth *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $ready) { Fail "Postgres did not become ready in 60 s." }
Write-Host "  pg_isready: ok"

# ------------------------------------------------ Process environment (no .env)
# Process env wins over backend/.env in pydantic-settings, so these are safe.
$env:BOOTH_MODE              = 'true'
$env:DATABASE_URL            = $BoothDbUrl
$env:CODE_RUNNER_BACKEND     = $CodeRunner
$env:EMBEDDING_PROVIDER      = 'local'
$env:RAG_EMBEDDING_PROVIDER  = 'local'
$env:FOLLOW_UP_MODE          = 'auto'
$env:ENABLE_DEMO_LOGIN       = 'false'
# config.py reads CORS_ORIGINS as a comma-separated string.
$env:CORS_ORIGINS            = 'http://localhost:3000,http://127.0.0.1:3000'
# After one DeepSeek failure the app grades with the offline stub until this cooldown ends.
# The default (300 s) would stub-grade several visitors in a row; 30 s recovers quickly.
$env:REDIS_PROVIDER_COOLDOWN_DEFAULT_SECONDS = '30'
if ($OfflineAI) {
    # Every call goes to the labelled offline stub; follow-ups never wait on DeepSeek.
    $env:DEFAULT_AI_PROVIDER = 'stub'
    $env:FOLLOW_UP_MODE      = 'heuristic'
    Write-Host "  -OfflineAI: no DeepSeek calls (offline stub grading, heuristic follow-ups)"
}

# -------------------------------------------------- DB safety check (ruling 2)
# Print ONLY the parsed host, never the URL or any other setting.
# The snippet has NO double quotes: Windows PowerShell 5.1 strips them from native arguments.
$hostCheck = @'
from urllib.parse import urlparse
from app.core.config import get_settings
h = urlparse(get_settings().sqlalchemy_database_url).hostname
print(h if h else '')
'@
Push-Location $Backend
try {
    $hostOut = & $VenvPython -c $hostCheck 2>&1
    $hostExit = $LASTEXITCODE
} finally { Pop-Location }
if ($hostExit -ne 0) {
    # Never echo the snippet's stderr: it can quote a value read from backend/.env.
    # Only the exception class name (the start of the last line, e.g. "ValidationError:") is shown.
    $lastLine = "$($hostOut | Select-Object -Last 1)"
    $errClass = ''
    if ($lastLine -match '^\s*([A-Za-z_][A-Za-z0-9_.]*)\s*:') { $errClass = $Matches[1] }
    if ($errClass) { Write-Host "  host check error: $errClass" }
    Fail "host check could not run. Refusing to continue."
}
$dbHost = "$($hostOut | Select-Object -Last 1)".Trim()
if ($dbHost -ne '127.0.0.1' -and $dbHost -ne 'localhost') {
    Fail "Resolved database host is '$dbHost', not local. Refusing to continue (protects the QA/Neon database)."
}
Write-Host "  database host check: $dbHost (local)"

# ------------------------------------------------------------------ 3. Alembic
Step 3 "alembic upgrade head"
Push-Location $Backend
try {
    & $VenvPython -m alembic upgrade head
    if ($LASTEXITCODE -ne 0) { Fail "alembic upgrade failed." }
} finally { Pop-Location }

# -------------------------------------------------------------------- 4. Seeds
Step 4 "Seeding demo accounts, question bank, search demo data"
Push-Location $Backend
try {
    foreach ($mod in 'app.seed.demo_accounts', 'app.seed.question_bank', 'app.seed.search_demo_data') {
        & $VenvPython -m $mod
        if ($LASTEXITCODE -ne 0) { Fail "Seed $mod failed." }
        Write-Host "  seeded $mod"
    }
} finally { Pop-Location }

# --------------------------------------------------------------- 5. Backend
Step 5 "Starting backend on 127.0.0.1:8000"
$apiOut = Join-Path $LogDir 'backend.out.log'
$apiErr = Join-Path $LogDir 'backend.err.log'
$apiProc = Start-Process -FilePath $VenvPython `
    -ArgumentList '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000' `
    -WorkingDirectory $Backend -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $apiOut -RedirectStandardError $apiErr
$script:Started += $apiProc.Id
Write-Host "  backend started (logs: $LogDir)"

# -------------------------------------------------------------- 6. Frontend
Step 6 "Frontend on 127.0.0.1:3000"
$env:NEXT_PUBLIC_BOOTH_MODE    = 'true'
$env:NEXT_PUBLIC_DEMO_FALLBACK = 'false'
$env:NEXT_PUBLIC_API_BASE_URL  = 'http://127.0.0.1:8000'
$nextBin = Join-Path $Root 'node_modules\next\dist\bin\next'
if (-not (Test-Path $nextBin)) { Fail "node_modules missing. Run npm install in $Root first." }
if ($SkipBuild) {
    Write-Host "  -SkipBuild: using the existing .next build"
} else {
    Write-Host "  building (this takes a few minutes)..."
    Push-Location $Root
    try {
        & node $nextBin build
        if ($LASTEXITCODE -ne 0) { Fail "next build failed." }
    } finally { Pop-Location }
}
# Lets scripts\demo\start-demo.ps1 -SkipBuild refuse a booth build.
if (-not $SkipBuild) { Set-Content -Path (Join-Path $Root '.next\hirdup-build-mode.txt') -Value 'booth' -Encoding ascii }
$webOut = Join-Path $LogDir 'frontend.out.log'
$webErr = Join-Path $LogDir 'frontend.err.log'
$webProc = Start-Process -FilePath 'node' `
    -ArgumentList "`"$nextBin`"", 'start', '-H', '127.0.0.1', '-p', '3000' `
    -WorkingDirectory $Root -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $webOut -RedirectStandardError $webErr
$script:Started += $webProc.Id
Write-Host "  frontend started"

# ------------------------------------------------------------------ 7. Polls
Step 7 "Checking /health and /booth/usage"
$healthy = $false
for ($i = 0; $i -lt 60; $i++) {
    try {
        $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8000/health' -UseBasicParsing -TimeoutSec 3
        if ($r.StatusCode -eq 200) { $healthy = $true; break }
    } catch { }
    Start-Sleep -Seconds 1
}
if (-not $healthy) { Fail "/health did not return 200 in 60 s. See $apiErr" }
Write-Host "  /health: 200"

try {
    $u = Invoke-WebRequest -Uri 'http://127.0.0.1:8000/booth/usage' -UseBasicParsing -TimeoutSec 5
    Write-Host "  /booth/usage: $($u.StatusCode)"
} catch {
    $code = $null
    if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
    if ($code -eq 404) {
        Write-Host "  WARNING: usage endpoint not available yet (/booth/usage returned 404)." -ForegroundColor Yellow
    } else {
        Write-Host "  WARNING: /booth/usage check failed ($code)." -ForegroundColor Yellow
    }
}

$webUp = $false
for ($i = 0; $i -lt 20; $i++) {
    if (Test-PortListening 3000) { $webUp = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $webUp) { Fail "frontend is not listening on 3000. See $webErr" }
Write-Host "  frontend is listening on 3000"

# NEXT_PUBLIC_* values are baked in at build time: a reused non-booth .next build has no /booth page.
$boothPage = $null
try {
    $boothPage = (Invoke-WebRequest -Uri 'http://127.0.0.1:3000/booth' -UseBasicParsing -TimeoutSec 30).StatusCode
} catch {
    if ($_.Exception.Response) { $boothPage = [int]$_.Exception.Response.StatusCode }
}
if ($boothPage -ne 200) {
    Fail "http://127.0.0.1:3000/booth returned $boothPage, not 200. The .next build is probably not a booth build. Run again without -SkipBuild."
}
Write-Host "  /booth page: 200"

# ------------------------------------------------------------------ 8. Done
Step 8 "Ready"
Write-Host "  Visitor screen: http://localhost:3000/booth"
Write-Host "  Big-screen board: http://localhost:3000/booth/board"
Write-Host "  Stop everything with scripts\booth\stop-booth.ps1"
} finally {
    Restore-BoothEnv
}

