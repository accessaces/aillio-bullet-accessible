# Aillio Bullet R1 / R2 Accessible Controller

A screen-reader-first standalone desktop and mobile-ready controller for the **Aillio Bullet R1** and **Bullet R2 / R2 Pro** coffee roasters, built for **VoiceOver** (macOS / iOS), **NVDA / JAWS** (Windows), and **TalkBack** (Android).

It connects directly to a real Bullet over **USB-C** (using the open-source Artisan USB protocol) and automatically falls back to a built-in **Simulator Mode** when no roaster is attached so anyone can test it safely.

---

## Download an Installer (Releases)

Grab the latest pre-built app from the **[Releases page](https://github.com/accessaces/aillio-bullet-accessible/releases)**:

- **Windows:** `BulletR2Accessible-Windows.exe` — double-click to open the standalone window (supports live USB + Simulator).
- **macOS:** `BulletR2Accessible-macOS.zip` — unzip and open `BulletR2Accessible.app` (on first launch, right-click > Open if macOS Gatekeeper asks).
- **Android:** `BulletR2Accessible-Android.apk` — install directly on Android for TalkBack testing.
- **iOS (iPhone & iPad):** `BulletR2Accessible-iOS-Xcode.zip` — open in Xcode on a Mac to install onto your iPhone/iPad (Apple requires Xcode or TestFlight signing for iOS installs), or open `bullet-r2-accessible-prototype.html` in Safari and tap **Share > Add to Home Screen**.
- **Offline Simulator Only (any browser, zero install):** `bullet-r2-accessible-prototype.html` — open directly in Safari, Chrome, or Edge.

---

## Accessibility Highlights

- **Standalone Desktop Window (`desktop_app.py`):** Runs in a native OS window (`pywebview` using Edge WebView2 on Windows and Safari WKWebView on macOS) with full screen reader support—no browser tabs or address bar in the way—while still serving over your local Wi-Fi on port `8765` so you can also open it on an iPhone or iPad.
- **Celsius (°C) by Default + Real `role="switch"` Toggles:** Switch cleanly between Celsius and Fahrenheit, App Built-In Voice (Off by default so it never talks over your screen reader), and Audio Chimes.
- **Spinbutton Steppers (`Up -> Edit Box -> Down`):** Every numeric control (`Preheat Target`, `Power`, `Fan`, `Drum Speed`, `Auto-Announce Interval`) uses `role="spinbutton"` with real values instead of percentages.
- **Adjustable Auto-Announce Interval:** Set automatic state announcements anywhere from every **10 seconds** up to every **2 minutes** (120 seconds), or `0` for manual only.
- **Section & Subsection Headings:** Structured `<h2>` / `<h3>` headings for quick rotor/heading navigation.

---

## Keyboard Shortcuts

- `N`: Next Stage (PRS — Preheat, Charge, Roast, Cool)
- `Space` (when not on a button): Next Stage
- `C`: Announce Current Status
- `B`: Announce Bean Temp
- `O`: Announce Outer / Drum Temp (IBTS)
- `Q`: Power Up (P0–P14 on R2, P0–P9 on R1)
- `A`: Power Down
- `W`: Fan Up (F1–F12)
- `S`: Fan Down
- `E`: Drum Speed Up (D1–D9)
- `D`: Drum Speed Down
- `1`: Mark Yellowing
- `2`: Mark First Crack
- `3`: Mark Second Crack
- `Shift + X`: Stop / Emergency Cool (Power 0, Fan 12, Drum 9)

---

## Dependencies & Project Files

### Runtime Dependencies (`requirements.txt`)
- `pyusb>=1.2.1` — USB communication with Aillio Bullet (`0x0483:0xa4cd` R2, `0x0483:0xa27e` / `0x0483:0x5741` R1)
- `libusb-package>=1.0.26.1` — Bundled `libusb-1.0` shared library for Windows/macOS/Linux
- `pywebview>=5.0` — Native standalone desktop window

### Build Dependencies (`requirements-build.txt`)
- `pyinstaller>=6.10` — Packages `BulletR2Accessible.exe` (Windows) and `BulletR2Accessible.app` (macOS)

### Project File Map
- `desktop_app.py` — Standalone desktop app entry point (embeds the server and opens the native window)
- `server.py` — HTTP API + static server (`--mode auto|usb|simulator`, `--port 8765`, `--open`)
- `aillio_usb.py` — Live `pyusb` driver for Aillio Bullet R1 and R2 / R2 Pro
- `simulator.py` — Thread-safe thermal & stage simulator
- `usb_doctor.py` — CLI USB readiness checker and 5-second packet capture (`--capture`)
- `ble_inspector.py` — Optional Bluetooth LE GATT scanner (`pip install bleak`)
- `web/index.html`, `web/styles.css`, `web/app.js`, `web/manifest.json` — Accessible UI
- `share/bullet-r2-accessible-prototype.html` — Single-file offline simulator for quick browser sharing
- `USB_SETUP_GUIDE.md` — Step-by-step USB driver setup (Windows Zadig, macOS, Linux/Raspberry Pi)
- `build-windows.ps1` / `build-macos.sh` — Local desktop build scripts
- `mobile/` — Capacitor wrapper for Android (`.apk`) and iOS (`Xcode` project)
- `.github/workflows/release.yml` — Automated Windows, macOS, Android, and iOS release builder

---

## Running from Source & USB Setup

See [USB_SETUP_GUIDE.md](USB_SETUP_GUIDE.md) for full USB driver instructions (including closing **RoasTime** first and Windows **Zadig** WinUSB setup).

```bash
# 1. Create a Python 3.12 virtual environment and install dependencies
pip install -r requirements.txt

# 2. Check USB readiness
python usb_doctor.py

# 3. Launch the standalone desktop app
python desktop_app.py
```
