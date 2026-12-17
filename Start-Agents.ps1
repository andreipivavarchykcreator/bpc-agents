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
Enable-BpcGit
$toolPath = $env:PATH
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
    $env:PATH = (Split-Path $node) + ";" + (Join-Path $agentsRoot ".runtime/tools/pnpm-10.32.1") + ";" + $toolPath
    $owner = Get-AgentsPortOwner $Port
    if ($owner) {
        Write-Host "Порт $Port уже занят процессом PID $owner."
        Write-Host "Откройте уже запущенный Agents 3.0 в браузере или укажите другой порт: .\Start-Agents.cmd -Port 3109"
        exit 1
    }

    $restartExitCode = 75
    $updateExitCode = 76
    $env:BPC_INSTALL_ROOT = $agentsRoot
    $env:BPC_UPDATE_RESULT = $null
    $env:BPC_UPDATE_ERROR = $null
    do {
        $env:BPC_REVISION = $release.revision
        $env:BPC_UPDATE_TICKET = Join-Path $agentsRoot ('.runtime\update-' + [guid]::NewGuid().ToString('N'))
        $launch = @('--profile', 'web', '--patch', $agentsDeployment, '--host', '127.0.0.1', '--port', "$Port")
        if ($NoOpen) { $launch += '--no-open' }
        & $node $agentsCli @launch
        $code = $LASTEXITCODE
        if ($code -in @($restartExitCode, $updateExitCode)) {
            $deadline = [DateTime]::UtcNow.AddSeconds(15)
            while ([DateTime]::UtcNow -lt $deadline -and (Get-AgentsPortOwner $Port)) {
                Start-Sleep -Milliseconds 250
            }
            if (Get-AgentsPortOwner $Port) {
                throw "Порт $Port не освободился после перезапуска."
            }
        }
        $env:BPC_UPDATE_RESULT = $null
        $env:BPC_UPDATE_ERROR = $null
        if ($code -eq $updateExitCode) {
            # Only the launcher may update. The server and its helpers have exited.
            $lock.Dispose()
            $env:DSH_HOME = $oldHome
            $env:AGENTS3_WORKSPACES = $oldWorkspace
            $env:PATH = $toolPath
            $env:BPC_UPDATE_RESULT = 'failed'
            try {
                $target = [IO.File]::ReadAllText($env:BPC_UPDATE_TICKET)
                if ($target -cnotmatch '^[a-f0-9]{40}$') { throw 'Invalid update request' }
                Remove-Item -LiteralPath $env:BPC_UPDATE_TICKET
                $env:BPC_UPDATE_TICKET = $null
                & "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File (Join-Path $agentsRoot 'Update-BPC.ps1') -ExpectedRevision $target
                if ($LASTEXITCODE -ne 0) {
                    $env:BPC_UPDATE_ERROR = switch ($LASTEXITCODE) {
                        11 { 'locked' }
                        12 { 'setup' }
                        13 { 'activation' }
                        default { 'source' }
                    }
                    throw 'BPC update stopped. See the messages above.'
                }
                $env:BPC_UPDATE_RESULT = 'installed'
            } catch {
                Write-Warning $_.Exception.Message
            }
            . (Join-Path $agentsRoot 'scripts/Common.ps1')
            $lock = Open-AgentsRuntimeLock
            $node = Get-AgentsNode
            $release = Get-AgentsRelease
            if ($env:BPC_UPDATE_RESULT -eq 'installed' -and $release.revision -ne $target) {
                $env:BPC_UPDATE_RESULT = 'failed'
                $env:BPC_UPDATE_ERROR = 'activation'
            }
            $agentsCli = $release.cli
            $agentsDeployment = $release.deployment
            $env:DSH_HOME = $release.home
            $env:AGENTS3_WORKSPACES = $release.workspaces
            $env:PATH = (Split-Path $node) + ";" + (Join-Path $agentsRoot ".runtime/tools/pnpm-10.32.1") + ";" + $toolPath
            $NoOpen = $true
        }
    } while ($code -in @($restartExitCode, $updateExitCode))
    if ($code -ne 0) {
        throw "DeepSeek Harness завершился с кодом $code."
    }
} finally {
    $env:BPC_INSTALL_ROOT = $null
    $env:BPC_UPDATE_TICKET = $null
    $env:BPC_REVISION = $null
    $env:BPC_UPDATE_RESULT = $null
    $env:PATH = $oldPath
    $env:DSH_HOME = $oldHome
    $env:AGENTS3_WORKSPACES = $oldWorkspace
    $lock.Dispose()
    Pop-Location
}
