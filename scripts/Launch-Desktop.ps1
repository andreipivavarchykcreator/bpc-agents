# Double-click entry. The web UI owns shutdown and restart.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
try {
    & (Join-Path $root 'Start-Agents.ps1')
    if ($LASTEXITCODE -eq 0) { return }
} catch {
    # Never display raw server output, login URLs or credentials in an error dialog.
}
Add-Type -AssemblyName System.Windows.Forms
[void][Windows.Forms.MessageBox]::Show(
    'Check whether the app is already running. If needed, run Setup-Agents.cmd and try again.',
    'Agents 3.0', 'OK', 'Warning')
