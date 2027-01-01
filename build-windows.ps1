$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "Creating Python 3.12 virtual environment with uv..."
uv venv --python 3.12 .venv

Write-Host "Installing runtime and build dependencies..."
uv pip install --python .venv\Scripts\python.exe -r requirements-build.txt

Write-Host "Building BulletR2Accessible.exe with PyInstaller..."
.venv\Scripts\pyinstaller.exe `
  --noconfirm `
  --clean `
  --onefile `
  --windowed `
  --name BulletR2Accessible `
  --add-data "web;web" `
  --hidden-import libusb_package `
  --collect-all libusb_package `
  desktop_app.py

$exePath = Join-Path $PSScriptRoot "dist\BulletR2Accessible.exe"
$shortcutPath = Join-Path ([Environment]::GetFolderPath("Desktop")) "Bullet R2 Accessible.lnk"

$wsh = New-Object -ComObject WScript.Shell
$shortcut = $wsh.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $exePath
$shortcut.WorkingDirectory = Join-Path $PSScriptRoot "dist"
$shortcut.Description = "Aillio Bullet R1 / R2 Accessible Controller"
$shortcut.Save()

Write-Host "Built executable: $exePath"
Write-Host "Created Desktop shortcut: $shortcutPath"
