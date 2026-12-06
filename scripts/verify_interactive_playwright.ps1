# scripts/verify_interactive_playwright.ps1
# Interactive verification launcher for Windows PowerShell

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
$PythonExe = Join-Path (Split-Path -Parent $RepoRoot) "venv\Scripts\python.exe"

if (-not (Test-Path $PythonExe)) {
    Write-Error "Python executable not found at: $PythonExe"
    exit 1
}

Write-Host "Starting interactive Playwright verification..." -ForegroundColor Cyan
& $PythonExe (Join-Path $ScriptDir "verify_interactive_playwright.py")

