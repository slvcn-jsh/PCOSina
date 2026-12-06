[CmdletBinding()]
param()
$ErrorActionPreference = "Stop"
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$statePath = Join-Path $repoRoot "output/portfolio-demo/processes.json"
if (-not (Test-Path -LiteralPath $statePath)) { Write-Host "No demo processes are recorded for this workspace."; return }
$state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
if ($state.repository -ne $repoRoot) { throw "The process record belongs to a different workspace. No process was stopped." }
$remaining = @()
$stoppedCount = 0
foreach ($record in $state.processes) {
    $process = Get-Process -Id $record.pid -ErrorAction SilentlyContinue
    if (-not $process) { continue }
    # PowerShell 7 can deserialize ISO strings as DateTime automatically. Compare
    # the instant rather than formatted strings (whose formatting then differs).
    $recordedTicks = if ($record.startedUtcTicks) { [long]$record.startedUtcTicks } else { ([DateTime]$record.startedUtc).ToUniversalTime().Ticks }
    if ($process.StartTime.ToUniversalTime().Ticks -ne $recordedTicks) {
        Write-Warning "Process $($record.pid) was reused. It was left running."
        $remaining += $record
        continue
    }
    # The recorded shell owns its Python/npm descendants; stop only this tree.
    & taskkill.exe /PID $process.Id /T /F 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0 -or (Get-Process -Id $process.Id -ErrorAction SilentlyContinue)) {
        Write-Warning "Could not stop recorded $($record.component) process $($record.pid); its record was retained."
        $remaining += $record
    } else { $stoppedCount += 1 }
}
if ($remaining.Count) {
    $state.processes = @($remaining)
    $state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding UTF8
    throw "Stopped $stoppedCount demo process tree(s); $($remaining.Count) could not be safely stopped. Remaining records were kept."
}
Remove-Item -LiteralPath $statePath
Write-Host "Stopped $stoppedCount recorded portfolio demo process tree(s)."
