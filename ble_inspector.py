"""Bluetooth Low Energy (BLE) scanner and GATT inspector for Aillio Bullet R2 / R2 Pro."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path
from typing import Any

try:
    from bleak import BleakClient, BleakScanner
except ImportError:
    BleakClient = None  # type: ignore[assignment]
    BleakScanner = None  # type: ignore[assignment]

BASE_DIR = Path(__file__).resolve().parent


def _ensure_bleak() -> bool:
    if BleakScanner is None or BleakClient is None:
        print("The 'bleak' package is required for Bluetooth scanning.")
        print("Install it with:  pip install bleak")
        return False
    return True


async def scan_devices(timeout: float = 10.0) -> None:
    """Scan nearby Bluetooth LE devices and highlight any Aillio / Bullet matches."""
    print(f"Scanning for Bluetooth LE devices for {int(timeout)} seconds...")
    devices = await BleakScanner.discover(timeout=timeout, return_adv=True)
    if not devices:
        print("No Bluetooth LE devices found. Make sure Bluetooth is on and the roaster is powered on.")
        return

    matches: list[tuple[str, str, int, list[str]]] = []
    others: list[tuple[str, str, int]] = []

    for addr, (dev, adv) in devices.items():
        name = dev.name or adv.local_name or "(Unnamed)"
        rssi = adv.rssi if adv.rssi is not None else -999
        uuids = list(adv.service_uuids or [])
        lower = name.lower()
        if any(k in lower for k in ("aillio", "bullet", "r2", "roast")):
            matches.append((addr, name, rssi, uuids))
        else:
            others.append((addr, name, rssi))

    print("\n=== Likely Aillio / Bullet Devices ===")
    if not matches:
        print("None matched by name. Check the full list below or unplug the roaster's USB cable.")
    else:
        for addr, name, rssi, uuids in matches:
            print(f"  Name: {name}")
            print(f"  Address: {addr}")
            print(f"  Signal (RSSI): {rssi} dBm")
            if uuids:
                print(f"  Advertised Services: {', '.join(uuids)}")
            print(f"  Inspect command: python ble_inspector.py --inspect {addr}\n")

    print("=== Other Nearby BLE Devices ===")
    for addr, name, rssi in sorted(others, key=lambda item: item[2], reverse=True):
        print(f"  {name} | {addr} | RSSI {rssi} dBm")


async def inspect_device(address: str) -> None:
    """Connect to a BLE device and save all GATT services and characteristics."""
    print(f"Connecting to {address}...")
    report: dict[str, Any] = {"address": address, "services": []}
    lines: list[str] = [f"BLE GATT Report for {address}", ""]

    async with BleakClient(address, timeout=15.0) as client:
        print("Connected. Reading GATT services and characteristics...")
        for service in client.services:
            svc_entry: dict[str, Any] = {
                "uuid": str(service.uuid),
                "description": service.description,
                "characteristics": [],
            }
            lines.append(f"Service: {service.uuid} ({service.description})")
            for char in service.characteristics:
                props = list(char.properties)
                char_entry: dict[str, Any] = {
                    "uuid": str(char.uuid),
                    "description": char.description,
                    "properties": props,
                }
                if "read" in props:
                    try:
                        raw = await client.read_gatt_char(char.uuid)
                        char_entry["sample_hex"] = raw.hex()
                    except Exception as exc:
                        char_entry["read_error"] = str(exc)
                svc_entry["characteristics"].append(char_entry)
                lines.append(
                    f"  - Characteristic: {char.uuid} | Props: {', '.join(props)} | {char.description}"
                )
            lines.append("")
            report["services"].append(svc_entry)

    json_path = BASE_DIR / "ble_report.json"
    txt_path = BASE_DIR / "ble_report.txt"
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    txt_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Saved JSON report to: {json_path}")
    print(f"Saved text report to: {txt_path}")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Scan and inspect Aillio Bullet R2 Bluetooth LE services."
    )
    parser.add_argument(
        "--scan",
        action="store_true",
        help="Scan for nearby Bluetooth LE devices (default).",
    )
    parser.add_argument(
        "--inspect",
        metavar="ADDRESS",
        help="Connect to a specific Bluetooth address and save its GATT report.",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=10.0,
        help="Scan duration in seconds (default: 10).",
    )
    args = parser.parse_args()

    if not _ensure_bleak():
        sys.exit(1)

    if args.inspect:
        asyncio.run(inspect_device(args.inspect))
    else:
        asyncio.run(scan_devices(timeout=args.timeout))


if __name__ == "__main__":
    main()
