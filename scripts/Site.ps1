function Initialize-BpcSite {
    $file = Join-Path $agentsRoot '.runtime/site.json'
    if (Test-Path -LiteralPath $file) { return }
    Write-Host 'First setup. Use trusted team settings only. Do not enter tokens here.'
    $config = [ordered]@{
        jira = (Read-Host 'Jira HTTPS origin (https://jira.example.org)').Trim().TrimEnd('/').ToLowerInvariant()
        confluence = (Read-Host 'Confluence HTTPS origin (https://wiki.example.org)').Trim().TrimEnd('/').ToLowerInvariant()
        project = (Read-Host 'Jira project key').Trim().ToUpperInvariant()
        space = (Read-Host 'Confluence space key').Trim()
        bank = (Read-Host 'Customer short name for ticket titles').Trim()
        design = (Read-Host 'Design team name').Trim()
    }
    $json = $config | ConvertTo-Json
    $json | & $node --input-type=module -e "import {validateSite} from './scripts/site.mjs';import {readFileSync} from 'node:fs';validateSite(JSON.parse(readFileSync(0,'utf8').replace(/^\uFEFF/,'')))"
    if ($LASTEXITCODE -ne 0) { throw 'Invalid team settings. Please repeat setup.' }
    [IO.File]::WriteAllText($file, $json, [Text.UTF8Encoding]::new($false))
}
