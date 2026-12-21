<#
.SYNOPSIS
  One-command start for the HirdUp defense demo (normal app, not booth mode).

.DESCRIPTION
  1. Starts or reuses the local Postgres container hirdup-booth-postgres (127.0.0.1:55434)
     and creates the database hirdup_demo in it if missing. The booth database
     (hirdup_booth) is not touched. Data in hirdup_demo is kept between runs, so
     accounts and reports made in a rehearsal are still there on the day.
  2. Checks the resolved database host is local (protects the QA/Neon database).
  3. Runs alembic upgrade head and the seeds (demo accounts, question bank,
     search demo candidates, second recruiter).
  4. Starts the backend on 127.0.0.1:8000 with demo login on.
  5. Builds the frontend (unless -SkipBuild) and starts it on port 3100.
  6. Polls /health and the login page, then prints the URLs.

  This script never opens, reads or prints backend/.env; uvicorn loads it itself
  (that is where the DeepSeek key lives). Only process environment variables are set.
  Stop with scripts\demo\stop-demo.ps1.

.PARAMETER SkipBuild
  Use the existing .next build. Refused if the last build was not a demo build.

.PARAMETER OfflineAI
  Backup mode: no DeepSeek calls at all. Grades with the labelled offline stub and
  picks follow-up questions with the heuristic. Use if DeepSeek fails or the
  internet is down; say so to the audience.

.PARAMETER ResetDb
  Drop hirdup_demo first and start from fresh seeds. Use after a rehearsal, so the
  demo candidate has no report and no bids on the day (a recruiter can bid on a
  candidate only once). Only hirdup_demo is dropped; hirdup_booth is not touched.

.PARAMETER CodeRunner
  "docker" (default) or "off". Sets CODE_RUNNER_BACKEND.
#>
param(
    [switch]$SkipBuild,
    [switch]$OfflineAI,
    [switch]$ResetDb,
    [ValidateSet('docker', 'off')]
    [string]$CodeRunner = 'docker'
)

$ErrorActionPreference = 'Continue'

$Root          = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Backend       = Join-Path $Root 'backend'
$VenvPython    = Join-Path $Backend '.venv\Scripts\python.exe'
$LogDir        = Join-Path $env:TEMP 'hirdup-demo'
$ContainerName = 'hirdup-booth-postgres'
$VolumeName    = 'hirdup-booth-data'
$DbPort        = 55434
$DemoDb        = 'hirdup_demo'
# Throwaway local credentials for the local container only (bound to 127.0.0.1).
$DemoDbUrl     = "postgresql+psycopg://hirdup:booth@127.0.0.1:$DbPort/$DemoDb"
$WebPort       = 3100
$BuildMarker   = Join-Path $Root '.next\hirdup-build-mode.txt'

$DemoEnvNames = @(
    'BOOTH_MODE', 'DATABASE_URL', 'CODE_RUNNER_BACKEND', 'EMBEDDING_PROVIDER',
    'RAG_EMBEDDING_PROVIDER', 'FOLLOW_UP_MODE', 'ENABLE_DEMO_LOGIN', 'CORS_ORIGINS',
    'DEFAULT_AI_PROVIDER', 'DEEPSEEK_MODEL', 'DEEPSEEK_TIMEOUT_MS', 'REDIS_PROVIDER_COOLDOWN_DEFAULT_SECONDS', 'ALLOW_STUB_EVALUATION',
    'NEXT_PUBLIC_BOOTH_MODE', 'NEXT_PUBLIC_DEMO_FALLBACK', 'NEXT_PUBLIC_API_BASE_URL'
)
$SavedEnv = @{}
foreach ($name in $DemoEnvNames) { $SavedEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
function Restore-DemoEnv {
    foreach ($name in $DemoEnvNames) { [Environment]::SetEnvironmentVariable($name, $SavedEnv[$name], 'Process') }
}

function Step($n, $text) { Write-Host ""; Write-Host "[$n/6] $text" -ForegroundColor Cyan }
$script:Started = @()
function Fail($text) {
    Write-Host "ERROR: $text" -ForegroundColor Red
    foreach ($p in $script:Started) {
        taskkill /PID $p /T /F *> $null
        Write-Host "  stopped process $p started by this run"
    }
    Restore-DemoEnv
    exit 1
}
function Test-PortListening([int]$Port) {
    return [bool](Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
}

try {
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
if (-not (Test-Path $VenvPython)) { Fail "Python venv not found at $VenvPython" }

# ---------------------------------------------------------------- 1. Postgres
Step 1 "Postgres container $ContainerName, database $DemoDb"
$dockerUp = $false
for ($i = 0; $i -lt 20; $i++) {
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { $dockerUp = $true; break }
    if ($i -eq 0) { Write-Host "  waiting for Docker..." }
    Start-Sleep -Seconds 3
}
if (-not $dockerUp) { Fail "Docker is not running. Start Docker Desktop and try again." }
if (Test-PortListening 8000) { Fail "Port 8000 is already in use. Run scripts\demo\stop-demo.ps1 (or stop-booth.ps1) first." }
if (Test-PortListening $WebPort) { Fail "Port $WebPort is already in use. Run scripts\demo\stop-demo.ps1 first." }

$existing = docker ps -a --filter "name=^/$ContainerName$" --format '{{.Names}}|{{.State}}'
if (-not $existing) {
    docker run -d --name $ContainerName `
        -e POSTGRES_USER=hirdup -e POSTGRES_PASSWORD=booth -e POSTGRES_DB=hirdup_booth `
        -p "127.0.0.1:${DbPort}:5432" `
        -v "${VolumeName}:/var/lib/postgresql/data" `
        pgvector/pgvector:pg16 | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "Could not create the container." }
    Write-Host "  created $ContainerName"
} elseif ($existing -notlike '*|running') {
    docker start $ContainerName | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "Could not start the container." }
    Write-Host "  started $ContainerName"
} else { Write-Host "  reusing running $ContainerName" }

$ready = $false
for ($i = 0; $i -lt 60; $i++) {
    docker exec $ContainerName pg_isready -U hirdup -d hirdup_booth *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $ready) { Fail "Postgres did not become ready in 60 s." }

if ($ResetDb) {
    docker exec $ContainerName psql -U hirdup -d hirdup_booth -c "DROP DATABASE IF EXISTS $DemoDb WITH (FORCE)" | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "Could not drop database $DemoDb." }
    Write-Host "  -ResetDb: dropped database $DemoDb (rehearsal data removed)" -ForegroundColor Yellow
}
$hasDb = docker exec $ContainerName psql -U hirdup -d hirdup_booth -tAc "SELECT 1 FROM pg_database WHERE datname='$DemoDb'"
if ("$hasDb".Trim() -ne '1') {
    docker exec $ContainerName psql -U hirdup -d hirdup_booth -c "CREATE DATABASE $DemoDb" | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "Could not create database $DemoDb." }
    Write-Host "  created database $DemoDb"
} else { Write-Host "  reusing database $DemoDb (rehearsal data kept)" }

# ------------------------------------------------ Process environment (no .env)
$env:BOOTH_MODE             = 'false'
$env:DATABASE_URL           = $DemoDbUrl
$env:CODE_RUNNER_BACKEND    = $CodeRunner
$env:EMBEDDING_PROVIDER     = 'local'
$env:RAG_EMBEDDING_PROVIDER = 'local'
$env:FOLLOW_UP_MODE         = 'auto'
$env:ENABLE_DEMO_LOGIN      = 'true'
$env:CORS_ORIGINS           = "http://localhost:$WebPort,http://127.0.0.1:$WebPort"
# Current DeepSeek model name; overrides an old deepseek-chat line in backend/.env.
$env:DEEPSEEK_MODEL         = 'deepseek-flash'
$env:REDIS_PROVIDER_COOLDOWN_DEFAULT_SECONDS = '30'
if ($OfflineAI) {
    $env:DEFAULT_AI_PROVIDER = 'stub'
    $env:FOLLOW_UP_MODE      = 'heuristic'
    # Outside booth mode the backend refuses stub reports unless this is set.
    $env:ALLOW_STUB_EVALUATION = 'true'
    Write-Host "  -OfflineAI: no DeepSeek calls (offline stub grading, heuristic follow-ups)" -ForegroundColor Yellow
} else {
    $env:DEFAULT_AI_PROVIDER = 'deepseek'
    # The one-call report took 13.5 s against the 15 s default in the 2026-12-14 live check.
    # A timeout is not retried and live mode refuses the stub, so give DeepSeek 60 s
    # (the browser waits 120 s for the report and 90 s for onboarding AI).
    $env:DEEPSEEK_TIMEOUT_MS = '60000'
    # Live mode never passes off a stub report as real AI grading.
    $env:ALLOW_STUB_EVALUATION = 'false'
    Write-Host "  live AI: DeepSeek ($($env:DEEPSEEK_MODEL)); key comes from backend/.env"
}

# -------------------------------------------------- 2. DB host safety check
Step 2 "Database host check"
# No double quotes in this snippet: Windows PowerShell 5.1 strips them from native arguments.
$hostCheck = @'
from urllib.parse import urlparse
from app.core.config import get_settings
h = urlparse(get_settings().sqlalchemy_database_url).hostname
print(h if h else '')
'@
Push-Location $Backend
try { $hostOut = & $VenvPython -c $hostCheck 2>&1; $hostExit = $LASTEXITCODE } finally { Pop-Location }
if ($hostExit -ne 0) { Fail "host check could not run. Refusing to continue." }
$dbHost = "$($hostOut | Select-Object -Last 1)".Trim()
if ($dbHost -ne '127.0.0.1' -and $dbHost -ne 'localhost') { Fail "Database host is '$dbHost', not local. Refusing to continue." }
Write-Host "  database host: $dbHost (local)"

# ------------------------------------------------------- 3. Migrations and seeds
Step 3 "alembic upgrade head and seeds"
Push-Location $Backend
try {
    & $VenvPython -m alembic upgrade head
    if ($LASTEXITCODE -ne 0) { Fail "alembic upgrade failed." }
    foreach ($mod in 'app.seed.demo_accounts', 'app.seed.question_bank', 'app.seed.search_demo_data') {
        & $VenvPython -m $mod
        if ($LASTEXITCODE -ne 0) { Fail "Seed $mod failed." }
    }
    & $VenvPython scripts\seed_second_recruiter.py
    if ($LASTEXITCODE -ne 0) { Fail "Second recruiter seed failed." }
} finally { Pop-Location }

# --------------------------------------------------------------- 4. Backend
Step 4 "Backend on 127.0.0.1:8000"
$apiOut = Join-Path $LogDir 'backend.out.log'
$apiErr = Join-Path $LogDir 'backend.err.log'
$apiProc = Start-Process -FilePath $VenvPython `
    -ArgumentList '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000' `
    -WorkingDirectory $Backend -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $apiOut -RedirectStandardError $apiErr
$script:Started += $apiProc.Id

# -------------------------------------------------------------- 5. Frontend
Step 5 "Frontend on port $WebPort"
$env:NEXT_PUBLIC_BOOTH_MODE    = 'false'
$env:NEXT_PUBLIC_DEMO_FALLBACK = 'false'
$env:NEXT_PUBLIC_API_BASE_URL  = 'http://127.0.0.1:8000'
$nextBin = Join-Path $Root 'node_modules\next\dist\bin\next'
if (-not (Test-Path $nextBin)) { Fail "node_modules missing. Run npm install in $Root first." }
if ($SkipBuild) {
    $mode = if (Test-Path $BuildMarker) { (Get-Content $BuildMarker -Raw).Trim() } else { '' }
    if ($mode -ne 'demo') { Fail "The existing .next build is not a demo build (marker '$mode'). Run without -SkipBuild." }
    Write-Host "  -SkipBuild: using the existing demo build"
} else {
    Write-Host "  building (a few minutes)..."
    Push-Location $Root
    try {
        & node $nextBin build
        if ($LASTEXITCODE -ne 0) { Fail "next build failed." }
    } finally { Pop-Location }
    Set-Content -Path $BuildMarker -Value 'demo' -Encoding ascii
}
$webOut = Join-Path $LogDir 'frontend.out.log'
$webErr = Join-Path $LogDir 'frontend.err.log'
$webProc = Start-Process -FilePath 'node' `
    -ArgumentList "`"$nextBin`"", 'start', '-p', "$WebPort" `
    -WorkingDirectory $Root -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $webOut -RedirectStandardError $webErr
$script:Started += $webProc.Id

# ------------------------------------------------------------------ 6. Checks
Step 6 "Checks"
$healthy = $false
for ($i = 0; $i -lt 90; $i++) {
    try {
        if ((Invoke-WebRequest -Uri 'http://127.0.0.1:8000/health' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { $healthy = $true; break }
    } catch { }
    Start-Sleep -Seconds 1
}
if (-not $healthy) { Fail "/health did not return 200 in 90 s. See $apiErr" }
Write-Host "  backend /health: 200"
$webUp = $false
for ($i = 0; $i -lt 30; $i++) {
    try {
        if ((Invoke-WebRequest -Uri "http://localhost:$WebPort/login" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { $webUp = $true; break }
    } catch { }
    Start-Sleep -Seconds 1
}
if (-not $webUp) { Fail "frontend /login did not return 200. See $webErr" }
Write-Host "  frontend /login: 200"

Write-Host ""
Write-Host "Ready: http://localhost:$WebPort/login" -ForegroundColor Green
Write-Host "  Candidate:          candidate@xlr8hire.demo  (or the demo candidate button)"
Write-Host "  Recruiter:          recruiter@xlr8hire.demo  (or the demo recruiter button)"
Write-Host "  Second recruiter:   recruiter2@xlr8hire.demo (same password as the demo accounts)"
Write-Host "  AI: $(if ($OfflineAI) { 'OFFLINE STUB - tell the audience' } else { 'live DeepSeek' })"
Write-Host "  Logs: $LogDir    Stop: scripts\demo\stop-demo.ps1"
} finally {
    Restore-DemoEnv
}
