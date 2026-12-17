param([ValidatePattern('^[0-9a-f]{40}$')][string] $ExpectedRevision)
$ErrorActionPreference = 'Stop'
$agentsRoot = $PSScriptRoot
. (Join-Path $agentsRoot 'scripts/Common.ps1')
Enable-BpcGit
function Invoke-TeamGit {
    $result = & git -C $agentsRoot @args
    if ($LASTEXITCODE -ne 0) { throw 'Git update failed. No force checkout or reset was attempted.' }
    return $result
}
$lock = Open-AgentsRuntimeLock -Exclusive
try {
    if (!(Test-Path -LiteralPath "$agentsRoot\.git") -or (Invoke-TeamGit branch --show-current) -ne 'main') {
        throw 'Run BPC.cmd once to initialize a ZIP installation, or switch the application checkout to main.'
    }
    $repo = 'https://github.com/andreipivavarchykcreator/bpc-agents.git'
    if ((Invoke-TeamGit remote get-url origin) -notin @($repo, $repo.Substring(0,$repo.Length - 4))) { throw 'Unexpected origin. See README.md.' }
    if (Invoke-TeamGit status --porcelain) { throw 'Local changes in the app checkout. Save them before updating.' }
    Invoke-TeamGit fetch --no-tags origin refs/heads/main
    $target = Invoke-TeamGit rev-parse --verify FETCH_HEAD
    if ($ExpectedRevision -and $target -ne $ExpectedRevision) { throw 'The offered release changed. Check for updates again.' }
    Invoke-TeamGit merge-base --is-ancestor HEAD $target
    Invoke-TeamGit merge --ff-only --no-overwrite-ignore $target
} finally {
    $lock.Dispose()
}
# Load the installer from the newly fetched tree, even when retrying after an installation error.
& (Join-Path $agentsRoot 'Setup-Agents.ps1')
