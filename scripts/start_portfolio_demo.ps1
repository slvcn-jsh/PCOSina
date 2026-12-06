[CmdletBinding()]
param(
    [ValidateRange(1024, 65535)][int]$BackendPort = 8001,
    [ValidateRange(1024, 65535)][int]$WebPort = 5173,
    [string]$Python = "python",
    [ValidateSet("All", "Backend", "Web")][string]$Component = "All"
)

$ErrorActionPreference = "Stop"
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$runtimeDir = Join-Path $repoRoot "output/portfolio-demo"
New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
$backendUrl = "http://127.0.0.1:$BackendPort"
$webUrl = "http://127.0.0.1:$WebPort"

if ($Component -eq "Backend") {
    # This disposable development service binds only to loopback. Production
    # settings, secrets, databases, queues, and telemetry are never inherited.
    foreach ($name in @("DATABASE_URL", "FIREBASE_SERVICE_ACCOUNT_JSON", "GOOGLE_APPLICATION_CREDENTIALS", "SENTRY_DSN", "PCOSINA_REDIS_URL", "RENDER")) {
        [Environment]::SetEnvironmentVariable($name, $null, "Process")
    }
    $env:PCOSINA_ENV = "development"
    $env:FIREBASE_AUTH_DISABLED = "true"
    $env:FIREBASE_CREDENTIALS_PATH = Join-Path $runtimeDir "unused-local-credentials.json"
    $env:PCOSINA_ENFORCE_APP_CHECK = "false"
    $env:PCOSINA_DB_NAME = Join-Path $runtimeDir "planner.sqlite3"
    $env:PCOSINA_BOOTSTRAP_ON_STARTUP = "true"
    $env:PCOSINA_QUEUE_BACKEND = "db"
    $env:PCOSINA_RATE_LIMIT_BACKEND = "memory"
    $env:PCOSINA_ALLOWED_HOSTS = "127.0.0.1,localhost"
    $env:PCOSINA_CORS_ORIGINS = "$webUrl,http://localhost:$WebPort"
    Set-Location (Join-Path $repoRoot "backend")
    & $Python -m uvicorn main:app --host 127.0.0.1 --port $BackendPort
    exit $LASTEXITCODE
}

if ($Component -eq "Web") {
    $env:VITE_PCOSINA_DEMO_LOCAL_API = $backendUrl
    Set-Location (Join-Path $repoRoot "web")
    & npm.cmd run dev -- --host 127.0.0.1 --port $WebPort --strictPort
    exit $LASTEXITCODE
}

if ($BackendPort -eq $WebPort) { throw "BackendPort and WebPort must be different." }
foreach ($port in @($BackendPort, $WebPort)) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
    try { $listener.Start() }
    catch { throw "Port $port is in use. Stop its server or select different -BackendPort and -WebPort values. No existing process was stopped." }
    finally { $listener.Stop() }
}
& $Python -c "import fastapi, uvicorn, ortools, firebase_admin, sentry_sdk, redis, pydantic; from ortools.sat.python import cp_model" 2>$null
if ($LASTEXITCODE -ne 0) { throw "Backend dependencies are missing from '$Python'. Install backend/requirements.txt into your project virtual environment, then supply -Python <path-to-python.exe>." }
if (-not (Test-Path (Join-Path $repoRoot "web/node_modules/vite"))) {
    throw "Web dependencies are missing. Run 'npm ci' in web first."
}
Get-Command npm.cmd -ErrorAction Stop | Out-Null
$shellPath = (Get-Process -Id $PID).Path
$children = @()
try {
    foreach ($part in @("Backend", "Web")) {
        $child = Start-Process -FilePath $shellPath -ArgumentList @(
            "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ('"' + $PSCommandPath + '"'),
            "-Component", $part, "-BackendPort", $BackendPort, "-WebPort", $WebPort, "-Python", ('"' + $Python + '"')
        ) -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimeDir "$($part.ToLower()).log") -RedirectStandardError (Join-Path $runtimeDir "$($part.ToLower()).error.log")
        $children += @{ pid = $child.Id; startedUtc = $child.StartTime.ToUniversalTime().ToString("o"); startedUtcTicks = $child.StartTime.ToUniversalTime().Ticks; component = $part }
    }
    $state = @{ repository = $repoRoot; backendUrl = $backendUrl; webUrl = $webUrl; processes = $children }
    $state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $runtimeDir "processes.json") -Encoding UTF8
    $deadline = [DateTime]::UtcNow.AddSeconds(100)
    $ready = $false
    do {
        foreach ($child in $children) {
            if (-not (Get-Process -Id $child.pid -ErrorAction SilentlyContinue)) { throw "$($child.component) stopped during startup. See output/portfolio-demo/$($child.component.ToLower()).error.log." }
        }
        try {
            $health = Invoke-RestMethod -Uri "$backendUrl/health" -TimeoutSec 2
            $page = Invoke-WebRequest -Uri "$webUrl/?demo=1" -UseBasicParsing -TimeoutSec 2
            $ready = $page.StatusCode -eq 200 -and $null -ne $health
        } catch { Start-Sleep -Milliseconds 750 }
    } until ($ready -or [DateTime]::UtcNow -ge $deadline)
    if (-not $ready) { throw "Startup timed out. Check output/portfolio-demo/*.log." }
    Write-Host "PCOSina demo: $webUrl/?demo=1"
    Write-Host "Planner: $backendUrl (loopback only; isolated development database)"
    Write-Host "Stop with: .\scripts\stop_portfolio_demo.ps1"
} catch {
    foreach ($child in $children) {
        $process = Get-Process -Id $child.pid -ErrorAction SilentlyContinue
        if ($process -and $process.StartTime.ToUniversalTime().Ticks -eq [long]$child.startedUtcTicks) {
            & taskkill.exe /PID $process.Id /T /F 2>$null | Out-Null
        }
    }
    throw
}
