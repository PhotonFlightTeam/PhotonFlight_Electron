# Downloads the Eclipse Temurin Java 21 runtime into resources\jre so the Windows
# installer can bundle it (PhotonCore needs Java 21). Skips the download if it's already there.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest is very slow with the progress bar

$root = Split-Path $PSScriptRoot -Parent
$dest = Join-Path $root 'resources\jre'
$java = Join-Path $dest 'bin\java.exe'
if (Test-Path $java) { Write-Host "Java runtime already present: $java"; return }

$tmp = Join-Path $env:TEMP 'photonflight-jre'
Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $tmp | Out-Null
$zip = Join-Path $tmp 'jre.zip'

Write-Host 'Downloading Java 21 runtime (Eclipse Temurin)...'
Invoke-WebRequest -Uri 'https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jre/hotspot/normal/eclipse' -OutFile $zip
Expand-Archive $zip -DestinationPath $tmp

$extracted = Get-ChildItem $tmp -Directory | Select-Object -First 1
Remove-Item -Recurse -Force $dest -ErrorAction SilentlyContinue
Move-Item $extracted.FullName $dest
Remove-Item -Recurse -Force $tmp
Write-Host "Java runtime ready: $java"
