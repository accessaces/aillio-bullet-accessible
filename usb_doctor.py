"""USB diagnostic and packet-capture tool for Aillio Bullet R1 / R2 / R2 Pro."""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from aillio_usb import AillioUSBDriver, probe_usb_devices

BASE_DIR = Path(__file__).resolve().parent


def print_report() -> dict:
    report = probe_usb_devices()
    print("=== Aillio Bullet USB Doctor ===")
    print(f"Python: {sys.version.split()[0]}")
    print(f"pyusb installed: {'Yes' if report['pyusb_installed'] else 'No'}")
    print(f"libusb-package installed: {'Yes' if report['libusb_package_installed'] else 'No'}")
    print(f"USB backend ready: {'Yes' if report['backend_ready'] else 'No'}")

    if report["devices_found"]:
        print("\nDetected Aillio Devices:")
        for d in report["devices_found"]:
            print(f"  - {d['model']} (VID {d['vendor_id']}, PID {d['product_id']}, Max Power P{d['max_power']})")
    else:
        print("\nDetected Aillio Devices: None")

    if report["error"]:
        print(f"\nIssue: {report['error']}")

    if report["guidance"]:
        print("\nNext Steps:")
        for step in report["guidance"]:
            print(f"  - {step}")
    return report


def run_capture(seconds: float = 5.0) -> int:
    print(f"\nAttempting live USB connection and {seconds:.0f}s capture...")
    try:
        driver = AillioUSBDriver()
    except Exception as exc:
        print(f"Could not connect: {exc}")
        return 1

    samples = []
    try:
        end_at = time.monotonic() + seconds
        while time.monotonic() < end_at:
            samples.append(driver.get_state())
            time.sleep(0.5)
    finally:
        driver.close()

    out_path = BASE_DIR / "usb_capture.json"
    out_path.write_text(json.dumps(samples, indent=2), encoding="utf-8")
    print(f"Captured {len(samples)} telemetry snapshots to: {out_path}")
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Check USB readiness and test connecting to an Aillio Bullet R1 or R2."
    )
    parser.add_argument(
        "--capture",
        action="store_true",
        help="Attempt to connect to the Bullet over USB and save 5 seconds of telemetry to usb_capture.json.",
    )
    args = parser.parse_args()

    report = print_report()
    if args.capture:
        if not report["devices_found"]:
            print("\nSkipping --capture because no Aillio Bullet USB device was detected.")
            sys.exit(1)
        sys.exit(run_capture())


if __name__ == "__main__":
    main()
