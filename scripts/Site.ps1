function ConvertTo-BpcSite {
    param([System.Collections.IDictionary] $Values)
    $config = [ordered]@{}
    foreach ($field in @('jira','confluence','project','space','bank','design')) {
        $config[$field] = ([string] $Values[$field]).Trim()
    }
    foreach ($field in @('jira','confluence')) {
        $value = $config[$field].TrimEnd('/').ToLowerInvariant()
        $uri = $null
        if ($value -cnotmatch '^https://[a-z0-9][a-z0-9.-]*[a-z0-9](:[0-9]{1,5})?$' -or
            ![Uri]::TryCreate($value, [UriKind]::Absolute, [ref] $uri) -or $uri.HostNameType -notin @('Dns','IPv4')) {
            throw "Проверьте адрес $field. Нужен адрес сервера c https:// без пути, имени пользователя или пароля."
        }
        $config[$field] = $uri.GetLeftPart([UriPartial]::Authority)
    }
    $config.project = $config.project.ToUpperInvariant()
    if ($config.project -cnotmatch '^[A-Z][A-Z0-9_]{0,40}$') { throw 'Проверьте ключ проекта Jira. Начните с латинской буквы.' }
    if ($config.space -cnotmatch '^[a-zA-Z0-9_]{1,50}$') { throw 'Укажите ключ пространства Confluence. Регистр букв важен.' }
    if ($config.bank -cnotmatch '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,48}$' -or
        $config.design -cnotmatch '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,48}$') {
        throw 'Укажите заказчика и команду дизайна латиницей. Длина каждого названия до 49 символов.'
    }
    return $config
}

function Import-BpcSite {
    param([string] $Path)
    try {
        $file = Get-Item -LiteralPath $Path
        if ($file.Length -gt 8192) { throw 'size' }
        $site = [IO.File]::ReadAllText($file.FullName) | ConvertFrom-Json -ErrorAction Stop
        $values = @{}
        foreach ($prop in $site.PSObject.Properties) {
            if ($prop.Name -cnotin @('jira','confluence','project','space','bank','design') -or $prop.Value -isnot [string]) { throw 'schema' }
            $values[$prop.Name] = $prop.Value
        }
        if ($values.Count -ne 6) { throw 'missing' }
    } catch { throw 'Выберите файл site.json с шестью параметрами команды без ключей доступа.' }
    return ConvertTo-BpcSite $values
}

function New-BpcSiteWindow {
    Add-Type -AssemblyName PresentationFramework
    $markup = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Site.xaml'))
    $window = [Windows.Markup.XamlReader]::Parse($markup)
    $window.MaxHeight = [Windows.SystemParameters]::WorkArea.Height - 24
    $window.FindName('ImportFile').Add_Click({
        $dialog = [Microsoft.Win32.OpenFileDialog]::new()
        $dialog.Filter = 'Настройки команды (*.json)|*.json'
        if (!$dialog.ShowDialog($window)) { return }
        try {
            $settings = Import-BpcSite $dialog.FileName
            foreach ($key in $settings.Keys) { $window.FindName($key).Text = $settings[$key] }
            $notice.Foreground = '#11665F'
            $notice.Text = 'Настройки загружены. Проверьте адреса и ключи проекта перед установкой.'
        } catch {
            $notice.Foreground = '#AB2936'
            $notice.Text = $_.Exception.Message
        }
    })
    $window.FindName('Save').Add_Click({
        try {
            $values = @{}
            foreach ($key in @('jira','confluence','project','space','bank','design')) {
                $values[$key] = $window.FindName($key).Text
            }
            $window.Tag = ConvertTo-BpcSite $values
            $window.DialogResult = $true
        } catch {
            $notice.Foreground = '#AB2936'
            $notice.Text = $_.Exception.Message
        }
    })
    return $window
}

function Initialize-BpcSite {
    $file = Join-Path $agentsRoot '.runtime/site.json'
    if (Test-Path -LiteralPath $file) {
        $null = Import-BpcSite $file
        return $true
    }
    $window = New-BpcSiteWindow
    $notice = $window.FindName('Notice')
    if ($window.ShowDialog() -ne $true) { return $false }
    $json = $window.Tag | ConvertTo-Json
    [IO.File]::WriteAllText($file, $json, [Text.UTF8Encoding]::new($false))
    return $true
}
