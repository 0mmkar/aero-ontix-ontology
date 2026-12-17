Write-Host "Starting AERO-ONTIX Backend (port 8008) & Frontend (port 5178)..." -ForegroundColor Cyan
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path $python)) { $python = (Get-Command python.exe).Source }
Start-Process -FilePath $python -ArgumentList '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8008' -WorkingDirectory (Join-Path $root 'backend') -WindowStyle Hidden -RedirectStandardOutput (Join-Path $root 'backend.out.log') -RedirectStandardError (Join-Path $root 'backend.err.log')
Start-Process -FilePath (Get-Command npm.cmd).Source -ArgumentList 'run', 'dev', '--', '--host', '127.0.0.1', '--strictPort' -WorkingDirectory (Join-Path $root 'frontend') -WindowStyle Hidden -RedirectStandardOutput (Join-Path $root 'frontend.out.log') -RedirectStandardError (Join-Path $root 'frontend.err.log')
