# Standalone Windows x64 runtime. No global installation and no administrator rights.
function Install-BpcGit {
    Enable-BpcGit
    if (Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue) { return }
    Write-Host 'Downloading Git for this BPC installation...'
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $base = Join-Path $agentsRoot '.runtime\tools'
    $tmp = Join-Path $base ([guid]::NewGuid().ToString())
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    $uri = 'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/MinGit-2.56.1.2-64-bit.zip'
    Invoke-WebRequest $uri -UseBasicParsing -OutFile "$tmp\git.zip"
    if ((Get-FileHash -LiteralPath "$tmp\git.zip" -Algorithm SHA256).Hash -ne 'e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28') {
        throw 'MinGit archive checksum mismatch'
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory("$tmp\git.zip", "$tmp\git")
    if (!(Test-Path -LiteralPath "$tmp\git\cmd\git.exe")) { throw 'MinGit executable missing' }
    [IO.Directory]::Move("$tmp\git", "$base\mingit-2.56.1.2")
    Remove-Item -LiteralPath "$tmp\git.zip"
    Enable-BpcGit
}

function Install-BpcTools {
    Install-BpcGit
    $base = Join-Path $agentsRoot '.runtime\tools'
    $node = 'node-v24.24.0-win-x64'
    $pnpm = 'pnpm-10.32.1'
    $nodeDir = Join-Path $base $node
    $pnpmDir = Join-Path $base $pnpm
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    if (-not (Test-Path -LiteralPath "$nodeDir\node.exe")) {
        Write-Host "Downloading $node..."
        $tmp = Join-Path $base ([guid]::NewGuid().ToString())
        New-Item -ItemType Directory -Force -Path $tmp | Out-Null
        Invoke-WebRequest "https://nodejs.org/dist/v24.24.0/$node.zip" -UseBasicParsing -OutFile "$tmp\node.zip"
        if ((Get-FileHash "$tmp\node.zip" -Algorithm SHA256).Hash -ne '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc') { throw 'Node archive checksum mismatch' }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory("$tmp\node.zip", $tmp)
        [IO.Directory]::Move("$tmp\$node", $nodeDir)
        Remove-Item -LiteralPath "$tmp\node.zip"
    }
    if (-not (Test-Path -LiteralPath "$pnpmDir\pnpm.cmd")) {
        Write-Host "Downloading $pnpm..."
        $tmp = Join-Path $base ([guid]::NewGuid().ToString())
        New-Item -ItemType Directory -Path $tmp -Force | Out-Null
        Invoke-WebRequest "https://registry.npmjs.org/pnpm/-/$pnpm.tgz" -UseBasicParsing -OutFile "$tmp\pnpm.tgz"
        $sha = [Security.Cryptography.SHA512]::Create()
        try { $actual = [Convert]::ToBase64String($sha.ComputeHash([IO.File]::ReadAllBytes("$tmp\pnpm.tgz"))) } finally { $sha.Dispose() }
        if ($actual -cne 'pwaTjw6JrBRWtlY+q07fHR+vM2jRGR/FxZeQ6W3JGORFarLmfWE94QQ9LoyB+HMD5rQNT/7KnfFe8a1Wc0jyvg==') { throw 'pnpm archive checksum mismatch' }
        tar.exe -xzf "$tmp\pnpm.tgz" -C $tmp
        if ($LASTEXITCODE -ne 0 -or !(Test-Path "$tmp\package\bin\pnpm.cjs")) { throw 'Cannot unpack pnpm' }
        Set-Content -LiteralPath "$tmp\package\pnpm.cmd" -Value '@node.exe "%~dp0bin\pnpm.cjs" %*' -Encoding Ascii
        [IO.Directory]::Move("$tmp\package", $pnpmDir)
        Remove-Item -LiteralPath "$tmp\pnpm.tgz"
    }
    $env:PATH = "$nodeDir;$pnpmDir;" + $env:PATH
    $env:AGENTS3_NPM_CLI = "$nodeDir\node_modules\npm\bin\npm-cli.js"
}
