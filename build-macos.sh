#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements-build.txt

pyinstaller \
  --noconfirm \
  --clean \
  --windowed \
  --name BulletR2Accessible \
  --add-data "web:web" \
  --hidden-import libusb_package \
  --collect-all libusb_package \
  desktop_app.py

mkdir -p dist
ditto -c -k --sequesterRsrc --keepParent "dist/BulletR2Accessible.app" "dist/BulletR2Accessible-macOS.zip"
echo "Built dist/BulletR2Accessible-macOS.zip"
