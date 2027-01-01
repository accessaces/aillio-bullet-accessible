"""Thread-safe Aillio Bullet R2 / R2 Pro thermal and control simulator."""

from __future__ import annotations

import csv
import io
import threading
import time
from dataclasses import dataclass, field
from typing import Any


STAGES = ("OFF", "PREHEATING", "CHARGE_READY", "ROASTING", "COOLING")

STAGE_LABELS = {
    "OFF": "Off (Idle)",
    "PREHEATING": "Preheating",
    "CHARGE_READY": "Ready to Charge Beans",
    "ROASTING": "Roasting",
    "COOLING": "Cooling",
}


def c_to_f(temp_c: float) -> float:
    """Convert Celsius to Fahrenheit."""
    return (temp_c * 9.0 / 5.0) + 32.0


def c_per_min_to_f_per_min(ror_c: float) -> float:
    """Convert a rate of rise from C/min to F/min."""
    return ror_c * 9.0 / 5.0


@dataclass
class RoastMilestone:
    """A timestamped roast milestone or user-marked event."""

    name: str
    elapsed_seconds: float
    bean_temp_c: float
    drum_temp_c: float
    stage: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "elapsed_seconds": round(self.elapsed_seconds, 1),
            "bean_temp_c": round(self.bean_temp_c, 1),
            "bean_temp_f": round(c_to_f(self.bean_temp_c), 1),
            "drum_temp_c": round(self.drum_temp_c, 1),
            "drum_temp_f": round(c_to_f(self.drum_temp_c), 1),
            "stage": self.stage,
        }


@dataclass
class TelemetrySample:
    """A single recorded telemetry point for roast logs and RoR calculation."""

    elapsed_seconds: float
    stage: str
    bean_temp_c: float
    drum_temp_c: float
    ror_c_per_min: float
    power: int
    fan: int
    drum: int


class BulletR2Simulator:
    """Models Aillio Bullet R2 / R2 Pro stages, controls, and thermal physics."""

    AMBIENT_C = 23.0

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._reset_unlocked()

    def _reset_unlocked(self) -> None:
        now = time.monotonic()
        self.stage: str = "OFF"
        self.power: int = 0
        self.fan: int = 1
        self.drum: int = 5
        self.preheat_target_c: float = 200.0
        self.bean_temp_c: float = self.AMBIENT_C
        self.drum_temp_c: float = self.AMBIENT_C
        self.ror_c_per_min: float = 0.0
        self.roast_start_time: float | None = None
        self.stage_start_time: float = now
        self.last_tick_time: float = now
        self.last_sample_time: float = 0.0
        self.milestones: list[RoastMilestone] = []
        self.history: list[TelemetrySample] = []
        self._temp_window: list[tuple[float, float]] = []

    def _elapsed_seconds_unlocked(self, now: float) -> float:
        if self.roast_start_time is None:
            return 0.0
        return max(0.0, now - self.roast_start_time)

    def _tick_unlocked(self) -> None:
        now = time.monotonic()
        dt = now - self.last_tick_time
        if dt <= 0.0:
            return
        # Cap large jumps if system slept
        dt = min(dt, 5.0)
        self.last_tick_time = now

        if self.stage == "OFF":
            # Gently drift toward ambient temperature
            self.drum_temp_c += (self.AMBIENT_C - self.drum_temp_c) * min(1.0, dt * 0.03)
            self.bean_temp_c += (self.AMBIENT_C - self.bean_temp_c) * min(1.0, dt * 0.03)
            self.ror_c_per_min = 0.0

        elif self.stage == "PREHEATING":
            # Drum heats up toward preheat target
            heat_rate = 0.45 + (self.power * 0.08)
            diff = self.preheat_target_c - self.drum_temp_c
            if diff > 0:
                self.drum_temp_c += min(diff, heat_rate * dt)
            else:
                self.drum_temp_c += max(diff, -0.35 * dt)
            # Empty probe lags behind drum slightly
            self.bean_temp_c += (self.drum_temp_c - 8.0 - self.bean_temp_c) * min(1.0, dt * 0.15)
            self.ror_c_per_min = 0.0

            if self.drum_temp_c >= self.preheat_target_c - 0.5:
                self.drum_temp_c = self.preheat_target_c
                self.stage = "CHARGE_READY"
                self.stage_start_time = now

        elif self.stage == "CHARGE_READY":
            # Hold near preheat target
            self.drum_temp_c += (self.preheat_target_c - self.drum_temp_c) * min(1.0, dt * 0.25)
            self.bean_temp_c += (self.preheat_target_c - 6.0 - self.bean_temp_c) * min(1.0, dt * 0.2)
            self.ror_c_per_min = 0.0

        elif self.stage == "ROASTING":
            roast_elapsed = now - self.stage_start_time
            # Model realistic charge drop & turning point around ~75s, then power vs. fan rise
            if roast_elapsed < 75.0:
                # Rapid initial drop from bean charge, slowing into turning point
                drop_factor = max(0.0, 1.0 - (roast_elapsed / 75.0))
                target_tp = 82.0 + (self.power * 1.1)
                self.bean_temp_c += (target_tp - self.bean_temp_c) * min(1.0, dt * (0.09 * drop_factor + 0.015))
                self.drum_temp_c += ((self.preheat_target_c - 22.0) - self.drum_temp_c) * min(1.0, dt * 0.04)
            else:
                # Steady roast rise driven by P0-P14 and cooled by F1-F12
                heat_drive = (self.power / 14.0) * 0.34
                fan_drag = (self.fan / 12.0) * 0.13
                temp_ceiling_drag = max(0.0, (self.bean_temp_c - 150.0) / 140.0) * 0.08
                bean_rate_per_sec = max(-0.15, heat_drive - fan_drag - temp_ceiling_drag)
                # Slightly slow around First Crack zone (~196C-204C) for realism
                if 195.0 <= self.bean_temp_c <= 204.0:
                    bean_rate_per_sec *= 0.82
                self.bean_temp_c = min(255.0, self.bean_temp_c + bean_rate_per_sec * dt)

                drum_target = max(self.bean_temp_c + 12.0, 180.0 + self.power * 5.2 - self.fan * 1.8)
                self.drum_temp_c += (drum_target - self.drum_temp_c) * min(1.0, dt * 0.05)

            self._update_ror_unlocked(now)
            self._record_sample_unlocked(now)

        elif self.stage == "COOLING":
            # Fast cooling driven by high fan
            cool_rate = 0.35 + (self.fan / 12.0) * 1.25
            self.bean_temp_c = max(self.AMBIENT_C, self.bean_temp_c - cool_rate * dt)
            self.drum_temp_c = max(self.AMBIENT_C, self.drum_temp_c - (cool_rate * 0.65) * dt)
            self._update_ror_unlocked(now)
            self._record_sample_unlocked(now)

    def _update_ror_unlocked(self, now: float) -> None:
        self._temp_window.append((now, self.bean_temp_c))
        cutoff = now - 30.0
        while len(self._temp_window) > 2 and self._temp_window[0][0] < cutoff:
            self._temp_window.pop(0)
        if len(self._temp_window) >= 2:
            t0, temp0 = self._temp_window[0]
            t1, temp1 = self._temp_window[-1]
            span = t1 - t0
            if span >= 2.0:
                self.ror_c_per_min = ((temp1 - temp0) / span) * 60.0
                return
        self.ror_c_per_min = 0.0

    def _record_sample_unlocked(self, now: float) -> None:
        if now - self.last_sample_time < 1.0:
            return
        self.last_sample_time = now
        self.history.append(
            TelemetrySample(
                elapsed_seconds=self._elapsed_seconds_unlocked(now),
                stage=self.stage,
                bean_temp_c=self.bean_temp_c,
                drum_temp_c=self.drum_temp_c,
                ror_c_per_min=self.ror_c_per_min,
                power=self.power,
                fan=self.fan,
                drum=self.drum,
            )
        )

    def get_state(self) -> dict[str, Any]:
        with self._lock:
            self._tick_unlocked()
            return self._state_dict_unlocked()

    def _state_dict_unlocked(self) -> dict[str, Any]:
        now = time.monotonic()
        elapsed = self._elapsed_seconds_unlocked(now)
        return {
            "mode": "simulator",
            "stage": self.stage,
            "stage_label": STAGE_LABELS[self.stage],
            "elapsed_seconds": round(elapsed, 1),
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

    def prs(self) -> tuple[dict[str, Any], str]:
        """Advance roast stage like pressing the Bullet's PRS button."""
        with self._lock:
            self._tick_unlocked()
            now = time.monotonic()
            if self.stage == "OFF":
                self.stage = "PREHEATING"
                self.stage_start_time = now
                if self.power == 0:
                    self.power = 9
                self.fan = max(1, self.fan)
                self.drum = max(5, self.drum)
                msg = f"Preheating started toward {round(c_to_f(self.preheat_target_c))} degrees Fahrenheit ({round(self.preheat_target_c)} Celsius)."
            elif self.stage in ("PREHEATING", "CHARGE_READY"):
                self.stage = "ROASTING"
                self.stage_start_time = now
                self.roast_start_time = now
                self._temp_window.clear()
                self.history.clear()
                self.milestones.clear()
                if self.power == 0:
                    self.power = 10
                self.fan = max(2, self.fan)
                self.milestones.append(
                    RoastMilestone(
                        name="Charge (Roast Started)",
                        elapsed_seconds=0.0,
                        bean_temp_c=self.bean_temp_c,
                        drum_temp_c=self.drum_temp_c,
                        stage=self.stage,
                    )
                )
                msg = f"Roasting started. Power {self.power}, Fan {self.fan}, Drum {self.drum}."
            elif self.stage == "ROASTING":
                self.stage = "COOLING"
                self.stage_start_time = now
                self.power = 0
                self.fan = 12
                self.drum = 9
                elapsed = self._elapsed_seconds_unlocked(now)
                self.milestones.append(
                    RoastMilestone(
                        name="Drop / Cooling Started",
                        elapsed_seconds=elapsed,
                        bean_temp_c=self.bean_temp_c,
                        drum_temp_c=self.drum_temp_c,
                        stage=self.stage,
                    )
                )
                msg = "Beans dropped. Cooling started with Power 0, Fan 12, Drum 9."
            else:
                self.stage = "OFF"
                self.stage_start_time = now
                self.power = 0
                self.fan = 1
                msg = "Cooling stopped. Roaster is now Off."
            return self._state_dict_unlocked(), msg

    def set_power(self, value: int) -> tuple[dict[str, Any], str]:
        with self._lock:
            self._tick_unlocked()
            clamped = max(0, min(14, int(value)))
            self.power = clamped
            return self._state_dict_unlocked(), f"Power set to P{clamped}."

    def set_fan(self, value: int) -> tuple[dict[str, Any], str]:
        with self._lock:
            self._tick_unlocked()
            clamped = max(1, min(12, int(value)))
            self.fan = clamped
            return self._state_dict_unlocked(), f"Fan set to F{clamped}."

    def set_drum(self, value: int) -> tuple[dict[str, Any], str]:
        with self._lock:
            self._tick_unlocked()
            clamped = max(1, min(9, int(value)))
            self.drum = clamped
            return self._state_dict_unlocked(), f"Drum speed set to D{clamped}."

    def set_preheat(self, target_c: float) -> tuple[dict[str, Any], str]:
        with self._lock:
            self._tick_unlocked()
            clamped = max(150.0, min(250.0, float(target_c)))
            self.preheat_target_c = round(clamped, 1)
            return (
                self._state_dict_unlocked(),
                f"Preheat target set to {round(c_to_f(self.preheat_target_c))} degrees Fahrenheit ({self.preheat_target_c} Celsius).",
            )

    def mark_event(self, name: str) -> tuple[dict[str, Any], str]:
        with self._lock:
            self._tick_unlocked()
            now = time.monotonic()
            clean_name = (name or "Milestone").strip()[:60]
            elapsed = self._elapsed_seconds_unlocked(now)
            self.milestones.append(
                RoastMilestone(
                    name=clean_name,
                    elapsed_seconds=elapsed,
                    bean_temp_c=self.bean_temp_c,
                    drum_temp_c=self.drum_temp_c,
                    stage=self.stage,
                )
            )
            mins = int(elapsed // 60)
            secs = int(elapsed % 60)
            return (
                self._state_dict_unlocked(),
                f"Marked {clean_name} at {mins} minutes {secs} seconds, Bean Temp {round(c_to_f(self.bean_temp_c))} degrees Fahrenheit.",
            )

    def emergency_cool(self) -> tuple[dict[str, Any], str]:
        with self._lock:
            self._tick_unlocked()
            now = time.monotonic()
            elapsed = self._elapsed_seconds_unlocked(now)
            self.stage = "COOLING"
            self.stage_start_time = now
            self.power = 0
            self.fan = 12
            self.drum = 9
            self.milestones.append(
                RoastMilestone(
                    name="Emergency Cool",
                    elapsed_seconds=elapsed,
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
            self._reset_unlocked()
            return self._state_dict_unlocked(), "Simulator reset. Roaster is back to Idle."

    def export_text(self) -> str:
        with self._lock:
            self._tick_unlocked()
            lines = [
                "Aillio Bullet R2 Accessible — Roast Log Summary",
                f"Mode: Simulator",
                f"Current Stage: {STAGE_LABELS[self.stage]}",
                f"Current Bean Temp: {round(c_to_f(self.bean_temp_c), 1)} F ({round(self.bean_temp_c, 1)} C)",
                f"Current Drum Temp: {round(c_to_f(self.drum_temp_c), 1)} F ({round(self.drum_temp_c, 1)} C)",
                f"Preheat Target: {round(c_to_f(self.preheat_target_c), 1)} F ({round(self.preheat_target_c, 1)} C)",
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
                        f"  - {mins:02d}:{secs:02d} | {m.name} | Bean {round(c_to_f(m.bean_temp_c), 1)} F ({round(m.bean_temp_c, 1)} C)"
                    )
            lines.append("")
            lines.append(f"Recorded telemetry samples: {len(self.history)}")
            return "\n".join(lines) + "\n"

    def export_csv(self) -> str:
        with self._lock:
            self._tick_unlocked()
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
