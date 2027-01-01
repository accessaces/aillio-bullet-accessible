# Aillio Bullet R1 / R2 Accessible Controller

A screen-reader-first standalone desktop and mobile-ready controller for the **Aillio Bullet R1** and **Bullet R2 / R2 Pro** coffee roasters, built for **NVDA / JAWS** (Windows), **VoiceOver** (macOS / iOS), and **TalkBack** (Android).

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

## Key Features & Accessibility Highlights

- **Standalone Desktop Window (`desktop_app.py`):** Runs in a native OS window (`pywebview` using Edge WebView2 on Windows and Safari WKWebView on macOS) with `role="application"` Focus Mode so NVDA/JAWS don't dump the entire page on launch or Tab—while still serving over your local Wi-Fi on port `8765` for iPhone/Android access.
- **Auto-Focused Start Roast at Top:** Opens directly on **`Start Roast / Preheat (N)`** and announces simulator/USB readiness cleanly.
- **Guided Phase-by-Phase Roast Plan Wizard (`Custom Roast Plan`):**
  - **Step 1:** Choose **`Run Plan Automatically`** (On = changes Power/Fan/Drum automatically; Off = chimes and prompts before each step) and review or edit **Preheat Target (`150–250 °C` / `300–480 °F`)**, **Starting Power**, **Starting Fan**, and **Starting Drum Speed**.
  - **Temperature Phases:** Step through each phase (e.g., *Yellowing*, *Mid-Maillard*, *First Crack*)—press **`Space`** on **`Keep & Move to Next Step`** or **`Tab`** to edit. Includes a **Turning-Point Guard** so temperature triggers wait until after the initial charge drop (`60s+` and rising RoR).
  - **Final Step:** Name the plan, add another step, **`Save Plan`** (returns straight to `Start Roast`), or **`Arm Plan (Alt+A)`** (arms the plan, updates Preheat, and returns to `Start Roast`). Press **`Alt + B`** anytime to go Back.
- **Separate `Saved Roast Plans` Dialog:** Quickly preview, arm, edit, or delete saved roast plans.
- **Dedicated `Settings` Dialog:**
  - **`Celsius (°C)` / `Fahrenheit (°F)`** switch (`°C` by default).
  - **`App Built-In Voice: Off / On`** switch (Off by default so it never talks over your screen reader).
  - **`Wizard Help Text: On / Off`** switch (On by default; turn off once you know the workflow).
  - **`Audio Chimes: On / Off`** switch + **`Test Chime`** button.
  - **Auto-Announce Interval (`0` = off, `10–120` sec)** spinbutton (`Up +10s` / Edit / `Down -10s`).
  - **Status Readout Detail** (`Short` or `Detailed`) and **Custom Bean Temp Alert**.
- **Accessible Spinbuttons:** Numeric inputs support **`ArrowUp` / `ArrowDown`**, **`Home` / `End`**, direct typing (auto-selected on focus), and automatic range clamping.

---

## Quick How-To

### 1. Test in Simulator Mode (No Roaster Needed)
1. Launch `BulletR2Accessible` (focus lands on **`Start Roast / Preheat (N)`**).
2. Press **`Space`** or **`N`** to start Preheating—watch/hear it climb to your target and chime when **Ready to Charge Beans**.
3. Press **`N`** again to charge beans and start the roast timer, use **`Q`/`A`** (Power), **`W`/`S`** (Fan), **`E`/`D`** (Drum), **`B`** (Bean Temp), **`O`** (Outer/Drum Temp), **`C`** (Current Status), **`1`/`2`/`3`** (Milestones), and **`Shift + X`** (Emergency Cool).

### 2. Customize & Arm a Roast Plan
1. From **`Start Roast`**, press **`Tab`** once to **`Custom Roast Plan`** and press **`Space`**.
2. Toggle **`Run Plan Automatically`** if desired, **`Tab`** to **`Keep Preheat & Move to Next Step`**, and press **`Space`** through each phase (or **`Tab`** into any field to edit).
3. On the final step, enter a **Plan Name** and press **`Alt + A`** to Arm (or **`Save Plan`**) and return straight to **`Start Roast`**.

### 3. Connect a Real Bullet Over USB-C
See [USB_SETUP_GUIDE.md](USB_SETUP_GUIDE.md) for full instructions (closing **RoasTime** first, running `python usb_doctor.py`, and Windows **Zadig** WinUSB setup if needed).

---

## Keyboard Shortcuts

- `N` (or `Space` when not on a button): Start Roast / Next Stage (PRS)
- `C`: Announce Current Status
- `B`: Announce Bean Temp
- `O`: Announce Outer / Drum Temp (IBTS)
- `Q`: Power Up (`P0–P14` on R2, `P0–P9` on R1)
- `A`: Power Down
- `W`: Fan Up (`F1–F12`)
- `S`: Fan Down
- `E`: Drum Speed Up (`D1–D9`)
- `D`: Drum Speed Down
- `1`: Mark Yellowing
- `2`: Mark First Crack
- `3`: Mark Second Crack
- `Shift + X`: Stop / Emergency Cool (`P0`, `F12`, `D9`)
- `Alt + B` *(inside Roast Plan Wizard)*: Back
- `Alt + A` *(on Final Step of Roast Plan Wizard)*: Arm Plan & Start Using It

---

## Coffee Roasting Best Practices & Resources

Read our plain-English non-visual guide: **[ROASTING_GUIDE.md](ROASTING_GUIDE.md)**

- **Official Aillio Manuals & Docs:** [aillio.com](https://www.aillio.com) | [docs.aillio.com](https://docs.aillio.com)
- **Aillio Roast.World & Community:** [roast.world](https://roast.world) | [community.roast.world](https://community.roast.world)
- **Sweet Maria's Coffee Library (Home Roasting Guides):** [library.sweetmarias.com](https://library.sweetmarias.com)
- **Home-Barista Roasting Forum:** [home-barista.com/roasting](https://www.home-barista.com/roasting/)
- **Reddit Roasting Community:** [reddit.com/r/roasting](https://www.reddit.com/r/roasting/)
- **Artisan Roaster Scope (Open-Source USB Reference):** [artisan-scope.org](https://artisan-scope.org) | [GitHub](https://github.com/artisan-roaster-scope/artisan)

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
- `ROASTING_GUIDE.md` — Non-visual coffee roasting best practices & external resources
- `USB_SETUP_GUIDE.md` — Step-by-step USB driver setup (Windows Zadig, macOS, Linux/Raspberry Pi)
- `build-windows.ps1` / `build-macos.sh` — Local desktop build scripts
- `mobile/` — Capacitor wrapper for Android (`.apk`) and iOS (`Xcode` project)
- `.github/workflows/release.yml` — Automated Windows, macOS, Android, and iOS release builder

---

## Running from Source

```bash
# 1. Create a Python 3.12 virtual environment and install dependencies
pip install -r requirements.txt

# 2. Check USB readiness
python usb_doctor.py

# 3. Launch the standalone desktop app
python desktop_app.py
```
