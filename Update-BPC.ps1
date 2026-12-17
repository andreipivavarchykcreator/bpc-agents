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
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'never'
$lock = $null
for ($n = 0; $n -lt 8; $n++) {
    try { $lock = Open-AgentsRuntimeLock -Exclusive; break }
    catch {
        if ($n -eq 7) { Write-Warning $_.Exception.Message; exit 11 }
        Start-Sleep -Seconds 1
    }
}
try {
    if (!(Test-Path -LiteralPath "$agentsRoot\.git") -or (Invoke-TeamGit branch --show-current) -ne 'main') {
        throw 'Run BPC.cmd once to initialize a ZIP installation, or switch the application checkout to main.'
    }
    $repo = 'https://github.com/andreipivavarchykcreator/bpc-agents.git'
    if ((Invoke-TeamGit remote get-url origin) -notin @($repo, $repo.Substring(0,$repo.Length - 4))) { throw 'Unexpected origin. See README.md.' }
    if (Invoke-TeamGit status --porcelain) { throw 'Local changes in the app checkout. Save them before updating.' }
    try { Invoke-TeamGit fetch --no-tags origin refs/heads/main }
    catch {
        Write-Host 'GitHub fetch failed. Retrying once...'
        Start-Sleep -Seconds 2
        Invoke-TeamGit fetch --no-tags origin refs/heads/main
    }
    $target = Invoke-TeamGit rev-parse --verify FETCH_HEAD
    if ($ExpectedRevision -and $target -ne $ExpectedRevision) { throw 'The offered release changed. Check for updates again.' }
    Invoke-TeamGit merge-base --is-ancestor HEAD $target
    if ((Invoke-TeamGit rev-parse HEAD) -ne $target) {
        Invoke-TeamGit merge --ff-only --no-overwrite-ignore $target
    }
    Write-Host ('Git source ready. Building and verifying BPC ' + $target.Substring(0,7) + '...')
} finally {
    $lock.Dispose()
}
# Load the installer from the newly fetched tree, even when retrying after an installation error.
$env:BPC_EXPECTED_REVISION = $target
try {
    & (Join-Path $agentsRoot 'Setup-Agents.ps1')
} catch {
    Write-Warning $_.Exception.Message
    exit 12
} finally {
    $env:BPC_EXPECTED_REVISION = $null
}
$node = Get-AgentsNode
$manager = Join-Path $agentsRoot 'scripts/releases.mjs'
$release = Get-AgentsRelease
if ($release.revision -ne $target) {
    Write-Warning 'Activation check failed. The running release does not match Git.'
    exit 13
}
Write-Host ('BPC activated and verified: ' + $target.Substring(0,7))
