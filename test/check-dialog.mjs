// Manual Windows desktop regression test: show each actual form from a hidden
// console. No credential fields are enabled, nothing is sent to the broker.
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

using dir = mkdtempDisposableSync(join(tmpdir(), 'agents3-dialog-'))
const script = join(dir.path, 'dialog.ps1')
const source = readFileSync(new URL('../plugins/bpc-credentials/dialog.ps1', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const boundary = source.indexOf('try {\n    $choice = $form.ShowDialog()')
assert.ok(boundary > 0, 'Review the test boundary before displaying any form')
writeFileSync(script, source.slice(0, boundary) + `
$form.Text = 'Проверка видимости • Не вводите данные'
foreach ($field in $fields.Values) { $field.Enabled = $false }
$ok.Enabled = $false
if ($Mode -in 'edit-jira','edit-confluence') {
    $target = if ($Mode -eq 'edit-jira') { 'BPC_JIRA' } else { 'BPC_CONFLUENCE' }
    if ($fields.Count -ne 2 -or !$fields.ContainsKey('password') -or !$fields.ContainsKey($target)) { exit 1 }
}
$timer = [Windows.Forms.Timer]::new()
$timer.Interval = 500
$timer.Add_Tick({
    $timer.Stop()
    $onscreen = [Windows.Forms.Screen]::FromControl($form).WorkingArea.IntersectsWith($form.Bounds)
    if ($onscreen -and [BrokerWindow]::IsWindowVisible($form.Handle) -and $form.TopMost) {
        [Console]::Out.Write('visible')
    }
    $form.Close()
})
$timer.Start()
$null = $form.ShowDialog()
$form.Dispose()
`)
for (const mode of ['create', 'edit', 'edit-jira', 'edit-confluence', 'serve', 'write', 'approve']) {
  const result = spawnSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script, mode],
    { input: 'Test only', encoding: 'utf8', windowsHide: true, timeout: 12000 })
  assert.equal(result.status, 0, mode + ' dialog failed')
  assert.equal(result.stdout, 'visible', mode + ' dialog not visible')
  console.log(mode, result.stdout)
}
