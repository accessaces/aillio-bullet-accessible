"""USB driver and diagnostic probe for Aillio Bullet R1 and Bullet R2 / R2 Pro."""

from __future__ import annotations

import csv
import io
import struct
import threading
import time
from typing import Any

from simulator import RoastMilestone, STAGE_LABELS, TelemetrySample, c_per_min_to_f_per_min, c_to_f

try:
    import usb.core
    import usb.util

    PYUSB_AVAILABLE = True
except ImportError:
    usb = None  # type: ignore[assignment]
    PYUSB_AVAILABLE = False

try:
    import libusb_package

    LIBUSB_PACKAGE_AVAILABLE = True
except ImportError:
    libusb_package = None  # type: ignore[assignment]
    LIBUSB_PACKAGE_AVAILABLE = False


AILLIO_VID = 0x0483
AILLIO_PIDS: dict[int, tuple[str, int]] = {
    0xA4CD: ("Bullet R2 / R2 Pro", 14),
    0xA27E: ("Bullet R1 (Rev3)", 9),
    0x5741: ("Bullet R1 (V1/V2)", 9),
}

AILLIO_CONFIGURATION = 0x1
AILLIO_INTERFACE = 0x1
AILLIO_ENDPOINT_WR = 0x03
AILLIO_ENDPOINT_RD = 0x81

AILLIO_CMD_STATUS1 = bytes([0x30, 0x01])
AILLIO_CMD_INFO1 = bytes([0x30, 0x02])
AILLIO_CMD_STATUS2 = bytes([0x30, 0x03])
AILLIO_CMD_PRS = bytes([0x30, 0x01, 0x00, 0x00])
AILLIO_CMD_HEATER_INCR = bytes([0x34, 0x01, 0xAA, 0xAA])
AILLIO_CMD_HEATER_DECR = bytes([0x34, 0x02, 0xAA, 0xAA])
AILLIO_CMD_FAN_INCR = bytes([0x31, 0x01, 0xAA, 0xAA])
AILLIO_CMD_FAN_DECR = bytes([0x31, 0x02, 0xAA, 0xAA])

STATE_MAP: dict[int, str] = {
    0x00: "OFF",
    0x02: "PREHEATING",
    0x04: "CHARGE_READY",
    0x06: "ROASTING",
    0x08: "COOLING",
    0x09: "COOLING",
}


def _get_usb_backend() -> Any:
    if LIBUSB_PACKAGE_AVAILABLE:
        try:
            return libusb_package.get_libusb1_backend()
        except Exception:
            return None
    return None


def probe_usb_devices() -> dict[str, Any]:
    """Return a structured diagnostic report of USB readiness and detected Aillio roasters."""
    report: dict[str, Any] = {
        "pyusb_installed": PYUSB_AVAILABLE,
        "libusb_package_installed": LIBUSB_PACKAGE_AVAILABLE,
        "backend_ready": False,
        "devices_found": [],
        "error": None,
        "guidance": [],
    }
    if not PYUSB_AVAILABLE:
        report["error"] = "Python package 'pyusb' is not installed."
        report["guidance"] = [
            "Run: pip install -r requirements.txt",
            "Then plug in the Bullet R2 over USB-C and close RoasTime before connecting.",
        ]
        return report

    backend = _get_usb_backend()
    if backend is None:
        try:
            # Let PyUSB try default system libusb
            usb.core.find(find_all=True)
            report["backend_ready"] = True
        except Exception as exc:
            report["error"] = f"No libusb backend found: {exc}"
            report["guidance"] = [
                "Run: pip install libusb-package",
                "On Windows, bind WinUSB to the Bullet interface 1 using Zadig if needed.",
            ]
            return report
    else:
        report["backend_ready"] = True

    try:
        matches = list(usb.core.find(find_all=True, idVendor=AILLIO_VID, backend=backend) or [])
    except Exception as exc:
        report["error"] = f"USB scan failed: {exc}"
        report["guidance"] = [
            "Close RoasTime completely if it is open.",
            "On Windows, check Zadig WinUSB driver binding for device 0483:A4CD (Interface 1).",
        ]
        return report

    for dev in matches:
        pid = int(getattr(dev, "idProduct", 0))
        model_name, max_power = AILLIO_PIDS.get(pid, (f"Aillio USB Device (PID 0x{pid:04x})", 14))
        report["devices_found"].append(
            {
                "vendor_id": f"0x{AILLIO_VID:04x}",
                "product_id": f"0x{pid:04x}",
                "model": model_name,
                "max_power": max_power,
            }
        )

    if not report["devices_found"]:
        report["guidance"] = [
            "No Aillio Bullet roaster detected on USB.",
            "Make sure the roaster is powered on, plugged in via USB-C, and RoasTime is closed.",
        ]
    else:
        report["guidance"] = [
            f"Detected {report['devices_found'][0]['model']} over USB.",
            "Click 'Connect USB Roaster' or run server.py --mode usb.",
        ]
    return report


def parse_status1_packet(data: bytes) -> dict[str, Any] | None:
    """Unpack a 64-byte STATUS1 packet from the Aillio Bullet."""
    if len(data) < 48:
        return None
    bt = round(struct.unpack("<f", data[0:4])[0], 1)
    bt_ror = round(struct.unpack("<f", data[4:8])[0], 1)
    dt = round(struct.unpack("<f", data[8:12])[0], 1)
    exitt = round(struct.unpack("<f", data[16:20])[0], 1)
    minutes = int(data[24])
    seconds = int(data[25])
    fan = int(data[26])
    heater = int(data[27])
    drum = int(data[28])
    raw_state = int(data[29])
    irt = round(struct.unpack("<f", data[32:36])[0], 1)
    pcbt = round(struct.unpack("<f", data[36:40])[0], 1)
    fan_rpm = int(struct.unpack("<h", data[44:46])[0])
    return {
        "bt": bt,
        "bt_ror": bt_ror,
        "dt": dt,
        "exitt": exitt,
        "irt": irt,
        "pcbt": pcbt,
        "minutes": minutes,
        "seconds": seconds,
        "fan": fan,
        "heater": heater,
        "drum": drum,
        "raw_state": raw_state,
        "stage": STATE_MAP.get(raw_state, "OFF"),
        "fan_rpm": fan_rpm,
    }


class AillioUSBDriver:
    """Live USB controller for Aillio Bullet R1 and R2 / R2 Pro."""

    def __init__(self) -> None:
        if not PYUSB_AVAILABLE:
            raise RuntimeError("pyusb is not installed. Run: pip install -r requirements.txt")

        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._dev: Any = None
        self._backend = _get_usb_backend()
        self.model_name = "Aillio Bullet"
        self.max_power = 14

        self.stage = "OFF"
        self.power = 0
        self.fan = 1
        self.drum = 5
        self.preheat_target_c = 200.0
        self.bean_temp_c = 23.0
        self.drum_temp_c = 23.0
        self.ror_c_per_min = 0.0
        self.elapsed_seconds = 0.0
        self.milestones: list[RoastMilestone] = []
        self.history: list[TelemetrySample] = []
        self._last_sample_time = 0.0

        self._connect()
        self._poll_thread = threading.Thread(target=self._poll_loop, daemon=True)
        self._poll_thread.start()

    def _connect(self) -> None:
        dev = None
        for pid, (name, max_p) in AILLIO_PIDS.items():
            dev = usb.core.find(idVendor=AILLIO_VID, idProduct=pid, backend=self._backend)
            if dev is not None:
                self.model_name = name
                self.max_power = max_p
                break

        if dev is None:
            raise RuntimeError(
                "No Aillio Bullet R1 or R2 found on USB. "
                "Ensure it is powered on, plugged in via USB-C, and RoasTime is closed."
            )

        try:
            if hasattr(dev, "is_kernel_driver_active") and dev.is_kernel_driver_active(AILLIO_INTERFACE):
                dev.detach_kernel_driver(AILLIO_INTERFACE)
        except Exception:
            pass

        try:
            dev.set_configuration(AILLIO_CONFIGURATION)
            usb.util.claim_interface(dev, AILLIO_INTERFACE)
        except Exception as exc:
            raise RuntimeError(
                f"Found {self.model_name} but could not claim USB interface {AILLIO_INTERFACE}: {exc}. "
                "Close RoasTime, or on Windows bind WinUSB to Interface 1 with Zadig."
            ) from exc

        self._dev = dev
        self._write(AILLIO_CMD_INFO1)
        self._poll_once()

    def _write(self, cmd: bytes) -> None:
        if self._dev is None:
            raise RuntimeError("USB device is not connected.")
        self._dev.write(AILLIO_ENDPOINT_WR, cmd, timeout=1000)

    def _read(self, length: int = 64) -> bytes:
        if self._dev is None:
            raise RuntimeError("USB device is not connected.")
        raw = self._dev.read(AILLIO_ENDPOINT_RD, length, timeout=1000)
        return bytes(raw)

    def _poll_once(self) -> None:
        self._write(AILLIO_CMD_STATUS1)
        data = self._read(64)
        parsed = parse_status1_packet(data)
        if not parsed:
            return
        now = time.monotonic()
        with self._lock:
            self.stage = parsed["stage"]
            self.bean_temp_c = parsed["bt"]
            # Prefer IBTS IR temp for outer/drum temp when valid (> 0), else dt
            self.drum_temp_c = parsed["irt"] if parsed["irt"] > 0 else parsed["dt"]
            self.ror_c_per_min = parsed["bt_ror"]
            self.power = parsed["heater"]
            self.fan = max(1, parsed["fan"])
            self.drum = max(1, parsed["drum"])
            self.elapsed_seconds = float(parsed["minutes"] * 60 + parsed["seconds"])
            if self.stage in ("ROASTING", "COOLING") and (now - self._last_sample_time) >= 1.0:
                self._last_sample_time = now
                self.history.append(
                    TelemetrySample(
                        elapsed_seconds=self.elapsed_seconds,
                        stage=self.stage,
                        bean_temp_c=self.bean_temp_c,
                        drum_temp_c=self.drum_temp_c,
                        ror_c_per_min=self.ror_c_per_min,
                        power=self.power,
                        fan=self.fan,
                        drum=self.drum,
                    )
                )

    def _poll_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                self._poll_once()
            except Exception:
                pass
            self._stop_event.wait(0.1)

    def close(self) -> None:
        self._stop_event.set()
        if self._dev is not None:
            try:
                usb.util.release_interface(self._dev, AILLIO_INTERFACE)
            except Exception:
                pass
            try:
                usb.util.dispose_resources(self._dev)
            except Exception:
                pass
            self._dev = None

    def _state_dict_unlocked(self) -> dict[str, Any]:
        return {
            "mode": "usb",
            "model": self.model_name,
            "max_power": self.max_power,
            "stage": self.stage,
            "stage_label": STAGE_LABELS.get(self.stage, self.stage),
            "elapsed_seconds": round(self.elapsed_seconds, 1),
            "bean_temp_c": round(self.bean_temp_c, 1),
            "bean_temp_f": round(c_to_f(self.bean_temp_c), 1),
            "drum_temp_c": round(self.drum_temp_c, 1),
            "drum_temp_f": round(c_to_f(self.drum_temp_c), 1),
            "ror_c_per_min": round(self.ror_c_per_min, 1),
            "ror_f_per_min": round(c_per_min_to_f_per_min(self.ror_c_per_min), 1),
            "preheat_target_c": round(self.preheat_target_c, 1),
            "preheat_target_f": round(c_to_f(self.preheat_target_c), 1),
            "power": self.power,
            "fan": self.fan,
            "drum": self.drum,
            "milestones": [m.to_dict() for m in self.milestones],
            "sample_count": len(self.history),
        }

    def get_state(self) -> dict[str, Any]:
        with self._lock:
            return self._state_dict_unlocked()

    def prs(self) -> tuple[dict[str, Any], str]:
        with self._lock:
            self._write(AILLIO_CMD_PRS)
            return self._state_dict_unlocked(), "Sent PRS / Next Stage command to Bullet."

    def set_power(self, value: int) -> tuple[dict[str, Any], str]:
        with self._lock:
            target = max(0, min(self.max_power, int(value)))
            diff = target - self.power
            cmd = AILLIO_CMD_HEATER_INCR if diff > 0 else AILLIO_CMD_HEATER_DECR
            for _ in range(abs(diff)):
                self._write(cmd)
            self.power = target
            return self._state_dict_unlocked(), f"Power set to P{target}."

    def set_fan(self, value: int) -> tuple[dict[str, Any], str]:
        with self._lock:
            target = max(1, min(12, int(value)))
            diff = target - self.fan
            cmd = AILLIO_CMD_FAN_INCR if diff > 0 else AILLIO_CMD_FAN_DECR
            for _ in range(abs(diff)):
                self._write(cmd)
            self.fan = target
            return self._state_dict_unlocked(), f"Fan set to F{target}."

    def set_drum(self, value: int) -> tuple[dict[str, Any], str]:
        with self._lock:
            target = max(1, min(9, int(value)))
            self._write(bytes([0x32, 0x01, target, 0x00]))
            self.drum = target
            return self._state_dict_unlocked(), f"Drum speed set to D{target}."

    def set_preheat(self, target_c: float) -> tuple[dict[str, Any], str]:
        with self._lock:
            clamped = max(150.0, min(250.0, float(target_c)))
            self.preheat_target_c = round(clamped, 1)
            return (
                self._state_dict_unlocked(),
                f"Reference preheat target set to {self.preheat_target_c} degrees Celsius.",
            )

    def mark_event(self, name: str) -> tuple[dict[str, Any], str]:
        with self._lock:
            clean_name = (name or "Milestone").strip()[:60]
            self.milestones.append(
                RoastMilestone(
                    name=clean_name,
                    elapsed_seconds=self.elapsed_seconds,
                    bean_temp_c=self.bean_temp_c,
                    drum_temp_c=self.drum_temp_c,
                    stage=self.stage,
                )
            )
            mins = int(self.elapsed_seconds // 60)
            secs = int(self.elapsed_seconds % 60)
            return (
                self._state_dict_unlocked(),
                f"Marked {clean_name} at {mins} minutes {secs} seconds, Bean Temp {round(self.bean_temp_c, 1)} degrees Celsius.",
            )

    def emergency_cool(self) -> tuple[dict[str, Any], str]:
        self.set_power(0)
        self.set_fan(12)
        self.set_drum(9)
        with self._lock:
            if self.stage == "ROASTING":
                self._write(AILLIO_CMD_PRS)
            self.milestones.append(
                RoastMilestone(
                    name="Emergency Cool",
                    elapsed_seconds=self.elapsed_seconds,
                    bean_temp_c=self.bean_temp_c,
                    drum_temp_c=self.drum_temp_c,
                    stage=self.stage,
                )
            )
            return (
                self._state_dict_unlocked(),
                "Emergency cool activated. Power set to 0, Fan set to 12, Drum set to 9.",
            )

    def reset(self) -> tuple[dict[str, Any], str]:
        with self._lock:
            self.milestones.clear()
            self.history.clear()
            return self._state_dict_unlocked(), "Cleared local roast log."

    def export_text(self) -> str:
        with self._lock:
            lines = [
                f"Aillio Bullet Accessible — Roast Log Summary ({self.model_name})",
                "Mode: USB Live Roaster",
                f"Current Stage: {STAGE_LABELS.get(self.stage, self.stage)}",
                f"Current Bean Temp: {round(self.bean_temp_c, 1)} C ({round(c_to_f(self.bean_temp_c), 1)} F)",
                f"Current Drum Temp: {round(self.drum_temp_c, 1)} C ({round(c_to_f(self.drum_temp_c), 1)} F)",
                "",
                "Milestones:",
            ]
            if not self.milestones:
                lines.append("  (No milestones recorded yet)")
            else:
                for m in self.milestones:
                    mins = int(m.elapsed_seconds // 60)
                    secs = int(m.elapsed_seconds % 60)
                    lines.append(
                        f"  - {mins:02d}:{secs:02d} | {m.name} | Bean {round(m.bean_temp_c, 1)} C ({round(c_to_f(m.bean_temp_c), 1)} F)"
                    )
            lines.append("")
            lines.append(f"Recorded telemetry samples: {len(self.history)}")
            return "\n".join(lines) + "\n"

    def export_csv(self) -> str:
        with self._lock:
            output = io.StringIO()
            writer = csv.writer(output)
            writer.writerow(
                [
                    "elapsed_seconds",
                    "stage",
                    "bean_temp_c",
                    "bean_temp_f",
                    "drum_temp_c",
                    "drum_temp_f",
                    "ror_c_per_min",
                    "ror_f_per_min",
                    "power",
                    "fan",
                    "drum",
                ]
            )
            for s in self.history:
                writer.writerow(
                    [
                        round(s.elapsed_seconds, 1),
                        s.stage,
                        round(s.bean_temp_c, 1),
                        round(c_to_f(s.bean_temp_c), 1),
                        round(s.drum_temp_c, 1),
                        round(c_to_f(s.drum_temp_c), 1),
                        round(s.ror_c_per_min, 1),
                        round(c_per_min_to_f_per_min(s.ror_c_per_min), 1),
                        s.power,
                        s.fan,
                        s.drum,
                    ]
                )
            return output.getvalue()
