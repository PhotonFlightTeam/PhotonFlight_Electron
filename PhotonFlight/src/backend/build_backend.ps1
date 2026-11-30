# Builds the FastAPI backend into dist\run\main.exe for `npm run make`.
# Run from anywhere; requires the backend venv (see README).
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$python = '.\venv\Scripts\python.exe'
if (-not (Test-Path $python)) { throw "Backend venv not found at $python. Create it first (see README)." }

& $python -m pip install --quiet "pyinstaller>=6,<7"
if ($LASTEXITCODE -ne 0) { throw "pip install pyinstaller failed" }

# uvicorn and psycopg load parts of themselves by name at runtime, so PyInstaller
# can't find them by reading imports; collect them explicitly.
& $python -m PyInstaller run.py --name main --onedir --noconfirm --clean `
    --distpath build\pyinstaller-dist --workpath build\pyinstaller-work `
    --collect-submodules uvicorn `
    --collect-all psycopg --collect-all psycopg_binary `
    --hidden-import python_multipart
if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed" }

# main.js expects resources\run\main.exe, and forge.config.js copies src\backend\dist\run.
if (Test-Path dist\run) { Remove-Item -Recurse -Force dist\run }
New-Item -ItemType Directory -Force dist | Out-Null
Move-Item build\pyinstaller-dist\main dist\run
Write-Host "Backend built: $(Resolve-Path dist\run\main.exe)"
