[CmdletBinding()]
param([switch] $Rollback)
$ErrorActionPreference = 'Stop'
$agentsRoot = $PSScriptRoot
. (Join-Path $agentsRoot 'scripts/Common.ps1')
. (Join-Path $agentsRoot 'scripts/Bootstrap.ps1')
. (Join-Path $agentsRoot 'scripts/Site.ps1')
$lock = Open-AgentsRuntimeLock -Exclusive
$oldPath = $env:PATH
$oldNpm = $env:AGENTS3_NPM_CLI
try {
    if (!(Initialize-BpcSite)) { exit 2 }
    Install-BpcTools
    $node = Get-AgentsNode
    if (!(Test-Path -LiteralPath (Join-Path $agentsRoot '.git'))) {
        & $node (Join-Path $agentsRoot 'scripts/archive.mjs')
        if ($LASTEXITCODE -ne 0) { throw 'BPC ZIP setup stopped. See the message above.' }
    }
    $action = if ($Rollback) { 'rollback' } else { 'setup' }
    & $node (Join-Path $agentsRoot 'scripts/releases.mjs') $action
    if ($LASTEXITCODE -ne 0) { throw 'BPC setup failed. The active release was not replaced.' }
} finally {
    $lock.Dispose()
    $env:PATH = $oldPath
    $env:AGENTS3_NPM_CLI = $oldNpm
}
