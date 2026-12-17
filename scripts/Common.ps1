function Get-AgentsNode {
    $node = Join-Path $agentsRoot '.runtime/tools/node-v24.24.0-win-x64/node.exe'
    if (!(Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Run Setup-Agents.cmd first.' }
    return $node
}


function Enable-BpcGit {
    $portable = Join-Path $agentsRoot '.runtime/tools/mingit-2.56.1.2/cmd'
    if (Test-Path -LiteralPath (Join-Path $portable 'git.exe') -PathType Leaf) {
        $env:PATH = "$portable;" + $env:PATH
    }
}

function Open-AgentsRuntimeLock([switch] $Exclusive) {
    $dir = Join-Path $agentsRoot '.runtime'
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    $path = Join-Path $dir 'release.lock'
    try {
        if ($Exclusive) {
            return [IO.File]::Open($path, 'OpenOrCreate', 'ReadWrite', 'None')
        }
        if (-not (Test-Path -LiteralPath $path)) {
            [IO.File]::Open($path, 'OpenOrCreate', 'ReadWrite', 'ReadWrite').Dispose()
        }
        return [IO.File]::Open($path, 'Open', 'Read', 'Read')
    } catch {
        throw 'Закройте приложение и помощник перед обновлением. Дождитесь окончания текущей установки.'
    }
}

function Get-AgentsRelease {
    $json = & $node $manager info
    if ($LASTEXITCODE -ne 0) { throw 'Сначала выполните .\Setup-Agents.ps1.' }
    return ($json | ConvertFrom-Json)
}
