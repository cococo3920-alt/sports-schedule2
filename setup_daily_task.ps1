param(
    [string]$TaskName = "SportsScheduleDailyCollect",
    [string]$Time = "07:00",
    [string]$ProjectDir = "",
    [string]$PythonExe = "",
    [string]$SpreadsheetId = "1L571Q-z14Qm1VBOqCzGQIJfb7CApkmsbEdBmhodH6u0",
    [string]$Worksheet = "sports_schedule",
    [string]$ServiceAccount = ""
)

$ErrorActionPreference = "Stop"

if (-not $ProjectDir) {
    $ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}

if (-not $PythonExe) {
    $Command = Get-Command python -ErrorAction SilentlyContinue
    if ($Command) {
        $PythonExe = $Command.Source
    } else {
        $BundledPython = Join-Path $env:USERPROFILE ".cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
        if (Test-Path $BundledPython) {
            $PythonExe = $BundledPython
        }
    }
}

if (-not $PythonExe) {
    throw "Python 실행 파일을 찾지 못했습니다. -PythonExe 인자로 python.exe 전체 경로를 넘겨주세요."
}

$ScriptPath = Join-Path $ProjectDir "collect_schedules.py"
if (-not $ServiceAccount) {
    $ServiceAccount = Join-Path $ProjectDir "service-account.json"
}

if (-not (Test-Path $ScriptPath)) {
    throw "collect_schedules.py를 찾지 못했습니다: $ScriptPath"
}

$TaskArgs = "`"$ScriptPath`" --days 1 --spreadsheet-id `"$SpreadsheetId`" --worksheet `"$Worksheet`" --service-account `"$ServiceAccount`""
$Action = New-ScheduledTaskAction -Execute $PythonExe -Argument $TaskArgs -WorkingDirectory $ProjectDir
$Trigger = New-ScheduledTaskTrigger -Daily -At $Time
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -Description "KBS N 스포츠와 MBC 스포츠플러스 편성표를 매일 CSV로 수집합니다." `
    -Force | Out-Null

Write-Host "등록 완료: $TaskName"
Write-Host "실행 시간: 매일 $Time"
Write-Host "Spreadsheet ID: $SpreadsheetId"
Write-Host "Worksheet: $Worksheet"
