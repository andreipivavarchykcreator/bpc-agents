[CmdletBinding()]
param(
    [Parameter(Position = 0)][string] $Mode,
    [string] $DshHome
)

$ErrorActionPreference = 'Stop'
$agentsRoot = $PSScriptRoot

. (Join-Path $agentsRoot 'scripts/Common.ps1')
$node = Get-AgentsNode
$manager = Join-Path $agentsRoot 'scripts/releases.mjs'
$lock = Open-AgentsRuntimeLock
$oldHome = $env:DSH_HOME
try {
    $release = Get-AgentsRelease
    if ($DshHome) {
        $path = if ([IO.Path]::IsPathRooted($DshHome)) { $DshHome } else { Join-Path $agentsRoot $DshHome }
        $env:DSH_HOME = [IO.Path]::GetFullPath($path)
    } else {
        $env:DSH_HOME = $release.home
    }
    $arguments = @($release.broker)
    if ($Mode) { $arguments += $Mode }
    & $node @arguments
    if ($LASTEXITCODE -ne 0) { throw "Помощник завершился с кодом $LASTEXITCODE." }
} finally {
    $lock.Dispose()
    $env:DSH_HOME = $oldHome
}
