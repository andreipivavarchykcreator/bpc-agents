param([Parameter(Mandatory)][ValidateSet('create','edit','edit-jira','edit-confluence','serve','write','approve')][string] $Mode)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
# The hidden PowerShell launch sets SW_HIDE for the first native ShowWindow.
# WinForms can report Visible=True even though the OS never displayed the form.
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class BrokerWindow {
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr handle, int command);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr handle);
}
"@

$form = [Windows.Forms.Form]::new()
$form.Text = 'БПЦ   •   Jira и Confluence'
$form.Font = [Drawing.Font]::new('Segoe UI', 10)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.TopMost = $true
$form.BackColor = [Drawing.Color]::White
$form.AutoScaleMode = 'Dpi'
$form.AutoScaleDimensions = [Drawing.SizeF]::new(96,96)
$form.ClientSize = [Drawing.Size]::new(520,600)
$fields = @{}

function Add-DialogLabel([string]$Text, [int]$Y, [int]$Height) {
    $label = [Windows.Forms.Label]::new()
    $label.SetBounds(24, $Y, 472, $Height)
    $label.Text = $Text
    $label.UseMnemonic = $false
    $form.Controls.Add($label)
    return $label
}
function Add-SecretInput([string]$Id, [string]$Caption, [int]$Y) {
    $null = Add-DialogLabel $Caption $Y 26
    $box = [Windows.Forms.TextBox]::new()
    $box.UseSystemPasswordChar = $true
    $box.ShortcutsEnabled = $true
    $box.SetBounds(24, ($Y + 27), 472, 30)
    $form.Controls.Add($box)
    $fields[$Id] = $box
}

$title = @{
    create='Настроить ключи БПЦ'
    edit='Изменить ключи БПЦ'
    'edit-jira'='Ключ Jira · DEMO'
    'edit-confluence'='Ключ Confluence · Sandbox'
    serve='Открыть только для чтения'
    write='Открыть с подтверждением записи'
    approve='Разрешить это изменение?'
}
$hints = @{
    create='Придумайте мастер-пароль длиной от 12 символов. Добавьте хотя бы один личный токен доступа (PAT).'
    edit='Введите текущий мастер-пароль. Оставьте поле токена пустым, чтобы сохранить его прежнее значение.'
    'edit-jira'='Введите мастер-пароль и новый токен Jira. Ключ Confluence останется без изменений.'
    'edit-confluence'='Введите мастер-пароль и новый токен Confluence. Ключ Jira останется без изменений.'
    serve='Помощник будет обрабатывать запросы на чтение до блокировки хранилища или выхода из приложения.'
    write='Помощник будет запрашивать отдельное подтверждение каждой записи. Отклоняйте незнакомые операции.'
    approve='Проверьте адрес и точное содержимое запроса. Без подтверждения в течение 45 секунд запись отменится.'
}
$heading = Add-DialogLabel $title[$Mode] 18 42
$heading.Font = [Drawing.Font]::new('Segoe UI', 15, [Drawing.FontStyle]::Bold)
$null = Add-DialogLabel $hints[$Mode] 66 64
$y = 132
if ($Mode -eq 'approve') {
    $details = [Windows.Forms.TextBox]::new()
    $details.SetBounds(24,$y,472,320)
    $details.Multiline = $true
    $details.ReadOnly = $true
    $details.ScrollBars = 'Both'
    $details.MaxLength = 0
    $details.Text = [Console]::In.ReadToEnd()
    $form.Controls.Add($details)
    $y = 464
} else {
    Add-SecretInput 'password' 'Мастер-пароль' $y
    $y += 70
    if ($Mode -eq 'create') {
        Add-SecretInput 'repeat' 'Повторите мастер-пароль' $y
        $y += 70
    }
    if ($Mode -eq 'edit-jira') {
        Add-SecretInput 'BPC_JIRA' 'Личный токен Jira (PAT)' $y
        $y += 70
    } elseif ($Mode -eq 'edit-confluence') {
        Add-SecretInput 'BPC_CONFLUENCE' 'Личный токен Confluence (PAT)' $y
        $y += 70
    } elseif ($Mode -in 'create','edit') {
        Add-SecretInput 'BPC_JIRA' 'Jira · DEMO' $y
        Add-SecretInput 'BPC_CONFLUENCE' 'Confluence · Sandbox' ($y + 70)
        $y += 140
    }
}
$warning = Add-DialogLabel '' $y 36
$warning.ForeColor = [Drawing.Color]::Firebrick
$y += 39
$cancel = [Windows.Forms.Button]::new()
$cancel.SetBounds(205,$y,125,38)
$cancel.Text = 'Отмена'
$cancel.DialogResult = 'Cancel'
$form.Controls.Add($cancel)
$form.CancelButton = $cancel
$ok = [Windows.Forms.Button]::new()
$ok.SetBounds(340,$y,156,38)
$ok.Text = if ($Mode -eq 'approve') {'Разрешить'} elseif ($Mode -in 'create','edit','edit-jira','edit-confluence') {'Сохранить'} else {'Открыть'}
$ok.BackColor = [Drawing.Color]::FromArgb(20,88,124)
$ok.ForeColor = [Drawing.Color]::White
$ok.FlatStyle = 'Flat'
$form.Controls.Add($ok)
if ($Mode -ne 'approve') { $form.AcceptButton = $ok }
$ok.Add_Click({
    if ($Mode -ne 'approve' -and $fields.password.Text.Length -lt 12) {
        $warning.Text = 'Мастер-пароль должен содержать не менее 12 символов.'
        return
    }
    if ($Mode -eq 'create' -and $fields.password.Text -cne $fields.repeat.Text) {
        $warning.Text = 'Пароли не совпадают.'
        return
    }
    if (($Mode -eq 'edit-jira' -and -not $fields.BPC_JIRA.Text.Trim()) -or
        ($Mode -eq 'edit-confluence' -and -not $fields.BPC_CONFLUENCE.Text.Trim())) {
        $warning.Text = 'Введите личный токен выбранного сервиса.'
        return
    }
    if ($Mode -in 'create','edit' -and -not ($fields.BPC_JIRA.Text.Trim() -or $fields.BPC_CONFLUENCE.Text.Trim())) {
        $warning.Text = 'Введите хотя бы один токен.'
        return
    }
    $form.DialogResult = 'OK'
})
$form.ClientSize = [Drawing.Size]::new(520,($y + 62))
$form.Add_Shown({
    $null = [BrokerWindow]::ShowWindow($form.Handle, 5)
    if (-not [BrokerWindow]::IsWindowVisible($form.Handle)) {
        $form.DialogResult = 'Abort'
        return
    }
    $null = [BrokerWindow]::SetForegroundWindow($form.Handle)
    $form.Activate()
    if ($Mode -eq 'approve') { $null = $cancel.Focus() }
    else { $null = $fields.password.Focus() }
})
try {
    $choice = $form.ShowDialog()
    if ($choice -eq 'Abort') { exit 1 }
    if ($choice -eq 'OK') {
        $result = @{}
        if ($Mode -eq 'approve') { $result.approved = $true }
        foreach ($id in $fields.Keys) {
            if ($id -ne 'repeat') { $result[$id] = $fields[$id].Text }
        }
        [Console]::Out.Write(($result | ConvertTo-Json -Compress))
    }
} finally {
    foreach ($box in $fields.Values) { $box.Clear() }
    $form.Dispose()
}
