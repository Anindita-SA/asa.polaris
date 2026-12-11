param(
    [switch]$ForceAudit,
    [switch]$SkipAudit
)

$ErrorActionPreference = "Continue"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# 0. Check if already ran today
$DateFile = "$ScriptDir\.last_run_date"
$Today = (Get-Date).ToString("yyyy-MM-dd")
if (Test-Path $DateFile) {
    $LastRun = (Get-Content $DateFile | Out-String).Trim()
    if ($LastRun -eq $Today) {
        Write-Host "Triage already ran today ($Today). Skipping."
        exit
    }
}

Write-Host "First run of the day! Proceeding with triage and daily audit..."
Set-Content -Path $DateFile -Value $Today

$OllamaProcessName = "ollama"
$OllamaPath = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"

# 1. Check if Ollama is running
$OllamaRunning = Get-Process -Name $OllamaProcessName -ErrorAction SilentlyContinue
$StartedByUs = $false

if (-not $OllamaRunning) {
    Write-Host "Ollama is not running. Starting headless server (BelowNormal priority)..."
    $OllamaProcess = Start-Process "$OllamaPath" -ArgumentList "serve" -WindowStyle Hidden -PassThru
    $StartedByUs = $true
    if ($OllamaProcess) {
        try {
            $OllamaProcess.PriorityClass = 'BelowNormal'
        } catch {
            Write-Host "Note: Could not set Ollama process priority: $_"
        }
    }
    Write-Host "Waiting 5 seconds for Ollama API to boot..."
    Start-Sleep -Seconds 5
} else {
    Write-Host "Ollama is already running. We will leave it open after execution."
}

# 2. Weekly Audit & Milestone Intake (Mondays only, or with -ForceAudit)
$IsMonday = ((Get-Date).DayOfWeek -eq 'Monday')

if ($IsMonday -or $ForceAudit) {
    Write-Host "Executing Weekly Audit Task Insertion (Monday cadence)..."
    node "$ScriptDir\weekly_audit.js"
} else {
    Write-Host "Skipping weekly audit (runs on Mondays). Today is $((Get-Date).DayOfWeek)."
}

# 3. Run the Node triage script
Write-Host "Executing Node triage script..."
node "$ScriptDir\task_triage.js"

# 4. Run the Daily Audit automation pipeline (unless -SkipAudit is passed)
if (-not $SkipAudit) {
    Write-Host "Executing Daily Audit pipeline..."
    node "$ScriptDir\run_daily_audit.js"
} else {
    Write-Host "Skipping Daily Audit pipeline (-SkipAudit passed)."
}

# 4b. Compute and sync 14-day Workload & Rhythm Snapshot
Write-Host "Executing Workload & Rhythm snapshot..."
node "$ScriptDir\rate_workload.js"

# 5. Run Cloud Scouts
Write-Host "Executing Cloud Scouts..."
node "$ScriptDir\run_cloud_scouts.js"

# 6. Cleanup if we started Ollama
if ($StartedByUs) {
    Write-Host "Cleaning up: Shutting down the headless Ollama server."
    Stop-Process -Name $OllamaProcessName -Force -ErrorAction SilentlyContinue
    Stop-Process -Name "llama-server" -Force -ErrorAction SilentlyContinue
}
Write-Host "Done."
