param(
    [string]$Date = "",
    [int]$Days = 1,
    [string]$SpreadsheetId = "1L571Q-z14Qm1VBOqCzGQIJfb7CApkmsbEdBmhodH6u0",
    [string]$Worksheet = "sports_schedule",
    [string]$ServiceAccount = "",
    [string]$CsvOutput = "",
    [int]$TimeoutSeconds = 20
)

$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ScriptPath = Join-Path $ProjectDir "collect_schedules.py"

$PythonCandidates = @(
    "python",
    "py",
    (Join-Path $env:USERPROFILE ".cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe")
)

$PythonExe = $null
foreach ($Candidate in $PythonCandidates) {
    if ($Candidate -in @("python", "py")) {
        $Command = Get-Command $Candidate -ErrorAction SilentlyContinue
        if ($Command) {
            $PythonExe = $Command.Source
            break
        }
    } elseif (Test-Path $Candidate) {
        $PythonExe = $Candidate
        break
    }
}

if (-not $PythonExe) {
    throw "Python 실행 파일을 찾지 못했습니다. Python을 설치하거나 collect_schedules.py를 직접 실행할 Python 경로를 지정하세요."
}

if (-not $ServiceAccount) {
    $ServiceAccount = Join-Path $ProjectDir "service-account.json"
}

$Arguments = @(
    $ScriptPath,
    "--days", $Days,
    "--spreadsheet-id", $SpreadsheetId,
    "--worksheet", $Worksheet,
    "--service-account", $ServiceAccount,
    "--timeout", $TimeoutSeconds
)
if ($Date) {
    $Arguments += @("--date", $Date)
}
if ($CsvOutput) {
    $Arguments += @("--csv-output", $CsvOutput)
}

& $PythonExe @Arguments
exit $LASTEXITCODE
