# Aillio Bullet R1 / R2 USB Setup Guide

This app can talk directly to a real **Aillio Bullet R1** or **Bullet R2 / R2 Pro** over **USB-C** (and automatically falls back to **Simulator Mode** when no roaster is plugged in).

---

## 1. Install the USB Python Packages (One Time)

Open a terminal in this folder (`C:\Users\lucy\.gemini\antigravity\scratch\bullet-r2-accessible`) and run:

```powershell
pip install -r requirements.txt
```

This installs `pyusb` and `libusb-package`.

---

## 2. Important: Close RoasTime First

Only **one** program can talk to the Bullet over USB at a time. Make sure Aillio **RoasTime** is completely closed before connecting.

---

## 3. One-Time OS Driver Step

### Windows
If `usb_doctor.py` detects the roaster (`0483:A4CD` for Bullet R2, or `0483:A27E` / `0483:5741` for Bullet R1) but says it cannot claim Interface 1:
1. Download and open **Zadig** (`https://zadig.akeo.ie/`).
2. Click **Options > List All Devices**.
3. Select the Aillio Bullet (`Interface 1`).
4. Set the target driver to **WinUSB** and click **Replace Driver**.

### macOS
Plug in the USB-C cable directly. `libusb-package` usually works with no extra driver install.

### Linux / Raspberry Pi
Create a `udev` rule so your user account can access the Bullet without `sudo`:

```bash
echo 'SUBSYSTEM=="usb", ATTR{idVendor}=="0483", MODE="0666"' | sudo tee /etc/udev/rules.d/99-aillio-bullet.rules
sudo udevadm control --reload-rules && sudo udevadm trigger
```

---

## 4. Test Your USB Connection

Run the built-in diagnostic tool:

```powershell
python usb_doctor.py
```

When your Bullet is plugged in and powered on, you can also capture 5 seconds of live packets to verify telemetry:

```powershell
python usb_doctor.py --capture
```

---

## 5. Run the App

- **Windows:** Run `start-app.ps1` (or `python server.py --mode auto --open`)
- **Require live USB only:** `python server.py --mode usb --open`
- **Simulator only:** `python server.py --mode simulator --open`
