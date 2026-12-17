[CmdletBinding()]
param(
    [ValidateRange(1, 65535)][int] $Port = 3108,
    [switch] $NoOpen,
    [switch] $Check,
    [switch] $Info
)

$ErrorActionPreference = 'Stop'
$agentsRoot = $PSScriptRoot
function Get-AgentsPortOwner([int] $Port) {
    try {
        $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop | Select-Object -First 1
        if ($listener) { return [int] $listener.OwningProcess }
    } catch { }
    $line = netstat -ano | Select-String -Pattern ":$Port\s+.*LISTENING" | Select-Object -First 1
    if ($line) {
        $parts = ($line.Line.Trim() -split '\s+')
        return [int] $parts[-1]
    }
    return $null
}


. (Join-Path $agentsRoot 'scripts/Common.ps1')
$node = Get-AgentsNode
$manager = Join-Path $agentsRoot 'scripts/releases.mjs'
$lock = Open-AgentsRuntimeLock
$oldPath = $env:PATH
$oldHome = $env:DSH_HOME
$oldWorkspace = $env:AGENTS3_WORKSPACES
Push-Location -LiteralPath $agentsRoot
try {
    if ($Check) {
        & $node $manager check
        if ($LASTEXITCODE -ne 0) { throw 'Проверка сборки не пройдена.' }
        return
    }
    $release = Get-AgentsRelease
    if ($Info) {
        $release
        return
    }
    $agentsCli = $release.cli
    $agentsDeployment = $release.deployment
    $env:DSH_HOME = $release.home
    $env:AGENTS3_WORKSPACES = $release.workspaces
    $env:PATH = (Split-Path $node) + ";" + (Join-Path $agentsRoot ".runtime/tools/pnpm-10.32.1") + ";" + $oldPath
    $owner = Get-AgentsPortOwner $Port
    if ($owner) {
        Write-Host "Порт $Port уже занят процессом PID $owner."
        Write-Host "Откройте уже запущенный Agents 3.0 в браузере или укажите другой порт: .\Start-Agents.cmd -Port 3109"
        exit 1
    }

    $restartExitCode = 75
    do {
        $launch = @('--profile', 'web', '--patch', $agentsDeployment, '--host', '127.0.0.1', '--port', "$Port")
        if ($NoOpen) { $launch += '--no-open' }
        & $node $agentsCli @launch
        $code = $LASTEXITCODE
        if ($code -eq $restartExitCode) {
            $deadline = [DateTime]::UtcNow.AddSeconds(15)
            while ([DateTime]::UtcNow -lt $deadline -and (Get-AgentsPortOwner $Port)) {
                Start-Sleep -Milliseconds 250
            }
            if (Get-AgentsPortOwner $Port) {
                throw "Порт $Port не освободился после перезапуска."
            }
        }
    } while ($code -eq $restartExitCode)
    if ($code -ne 0) {
        throw "DeepSeek Harness завершился с кодом $code."
    }
} finally {
    $env:PATH = $oldPath
    $env:DSH_HOME = $oldHome
    $env:AGENTS3_WORKSPACES = $oldWorkspace
    $lock.Dispose()
    Pop-Location
}
