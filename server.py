"""HTTP server for the accessible Aillio Bullet R1 / R2 controller (USB + Simulator)."""

from __future__ import annotations

import argparse
import datetime
import json
import mimetypes
import os
import socket
import subprocess
import sys
import threading
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from aillio_usb import AillioUSBDriver, probe_usb_devices
from simulator import BulletR2Simulator

IS_FROZEN = bool(getattr(sys, "frozen", False))
BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
BASE_DIR = Path(sys.executable).resolve().parent if IS_FROZEN else Path(__file__).resolve().parent
WEB_DIR = BUNDLE_DIR / "web"
LOGS_DIR = (
    Path.home() / "Documents" / "BulletR2Accessible" / "logs"
    if IS_FROZEN
    else BASE_DIR / "logs"
)


def get_lan_ips() -> list[str]:
    """Return local IPv4 addresses for opening the app on a phone over Wi-Fi."""
    ips: list[str] = []
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127.") and ip not in ips:
                ips.append(ip)
    except OSError:
        pass
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            ip = sock.getsockname()[0]
            if not ip.startswith("127.") and ip not in ips:
                ips.append(ip)
    except OSError:
        pass
    return ips


class ControllerManager:
    """Manages switching between live USB roaster control and the built-in simulator."""

    def __init__(self, initial_mode: str = "auto") -> None:
        self._lock = threading.Lock()
        self._simulator = BulletR2Simulator()
        self._usb: AillioUSBDriver | None = None
        self.last_usb_error: str | None = None

        if initial_mode in ("auto", "usb"):
            try:
                self._usb = AillioUSBDriver()
                self.last_usb_error = None
            except Exception as exc:
                self.last_usb_error = str(exc)
                if initial_mode == "usb":
                    raise

    @property
    def active(self) -> Any:
        with self._lock:
            return self._usb if self._usb is not None else self._simulator

    def status(self) -> dict[str, Any]:
        with self._lock:
            is_usb = self._usb is not None
            model = self._usb.model_name if self._usb is not None else None
        probe = probe_usb_devices()
        return {
            "active_mode": "usb" if is_usb else "simulator",
            "connected_model": model,
            "last_error": self.last_usb_error,
            "probe": probe,
        }

    def connect_usb(self) -> tuple[bool, str, dict[str, Any]]:
        with self._lock:
            if self._usb is not None:
                return True, f"Already connected to {self._usb.model_name} over USB.", self._usb.get_state()
            try:
                driver = AillioUSBDriver()
                self._usb = driver
                self.last_usb_error = None
                return True, f"Connected to {driver.model_name} over USB.", driver.get_state()
            except Exception as exc:
                self.last_usb_error = str(exc)
                return False, str(exc), self._simulator.get_state()

    def use_simulator(self) -> tuple[str, dict[str, Any]]:
        with self._lock:
            if self._usb is not None:
                self._usb.close()
                self._usb = None
            return "Switched to Simulator Mode.", self._simulator.get_state()

    def close(self) -> None:
        with self._lock:
            if self._usb is not None:
                self._usb.close()
                self._usb = None


class BulletRequestHandler(BaseHTTPRequestHandler):
    """Serves the accessible UI and handles roaster control/telemetry API calls."""

    manager: ControllerManager
    server_port: int

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_text(
        self,
        status: int,
        text: str,
        content_type: str = "text/plain; charset=utf-8",
        download_filename: str | None = None,
    ) -> None:
        body = text.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if download_filename:
            self.send_header(
                "Content-Disposition", f'attachment; filename="{download_filename}"'
            )
        self.end_headers()
        self.wfile.write(body)

    def _serve_static(self, rel_path: str) -> None:
        clean = rel_path.lstrip("/") or "index.html"
        target = (WEB_DIR / clean).resolve()
        if not str(target).startswith(str(WEB_DIR.resolve())) or not target.is_file():
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "File not found."})
            return
        mime_type, _ = mimetypes.guess_type(str(target))
        if target.suffix == ".json":
            mime_type = "application/manifest+json"
        data = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", f"{mime_type or 'application/octet-stream'}; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/state":
            self._send_json(HTTPStatus.OK, self.manager.active.get_state())
            return

        if path == "/api/usb/status":
            self._send_json(HTTPStatus.OK, self.manager.status())
            return

        if path == "/api/info":
            ips = get_lan_ips()
            urls = [f"http://{ip}:{self.server_port}" for ip in ips]
            self._send_json(
                HTTPStatus.OK,
                {
                    "port": self.server_port,
                    "local_url": f"http://localhost:{self.server_port}",
                    "lan_urls": urls,
                },
            )
            return

        if path == "/api/export":
            params = parse_qs(parsed.query)
            fmt = (params.get("format", ["txt"])[0] or "txt").lower()
            LOGS_DIR.mkdir(parents=True, exist_ok=True)
            stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
            backend = self.manager.active
            if fmt == "csv":
                content = backend.export_csv()
                filename = f"bullet-r2-roast-{stamp}.csv"
                (LOGS_DIR / filename).write_text(content, encoding="utf-8")
                self._send_text(
                    HTTPStatus.OK,
                    content,
                    content_type="text/csv; charset=utf-8",
                    download_filename=filename,
                )
            else:
                content = backend.export_text()
                filename = f"bullet-r2-roast-{stamp}.txt"
                (LOGS_DIR / filename).write_text(content, encoding="utf-8")
                self._send_text(
                    HTTPStatus.OK,
                    content,
                    content_type="text/plain; charset=utf-8",
                    download_filename=filename,
                )
            return

        self._serve_static(path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)

        if parsed.path == "/api/usb/connect":
            ok, msg, st = self.manager.connect_usb()
            status_code = HTTPStatus.OK if ok else HTTPStatus.CONFLICT
            self._send_json(status_code, {"ok": ok, "message": msg, "state": st})
            return

        if parsed.path == "/api/usb/simulator":
            msg, st = self.manager.use_simulator()
            self._send_json(HTTPStatus.OK, {"ok": True, "message": msg, "state": st})
            return

        if parsed.path != "/api/control":
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid Content-Length."})
            return

        raw_body = self.rfile.read(length) if length > 0 else b"{}"
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except json.JSONDecodeError:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body."})
            return

        action = str(payload.get("action", "")).strip()
        value = payload.get("value")
        backend = self.manager.active

        if action == "prs":
            state, msg = backend.prs()
        elif action == "set_power":
            if value is None:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing power value."})
                return
            state, msg = backend.set_power(int(value))
        elif action == "set_fan":
            if value is None:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing fan value."})
                return
            state, msg = backend.set_fan(int(value))
        elif action == "set_drum":
            if value is None:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing drum value."})
                return
            state, msg = backend.set_drum(int(value))
        elif action == "set_preheat":
            if value is None:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing preheat target."})
                return
            state, msg = backend.set_preheat(float(value))
        elif action == "mark_event":
            state, msg = backend.mark_event(str(value or "Milestone"))
        elif action == "emergency_cool":
            state, msg = backend.emergency_cool()
        elif action == "reset":
            state, msg = backend.reset()
        else:
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": f"Unknown action: {action}"},
            )
            return

        self._send_json(HTTPStatus.OK, {"message": msg, "state": state})


def start_background_server(
    host: str = "0.0.0.0",
    port: int = 8765,
    mode: str = "auto",
) -> tuple[ThreadingHTTPServer, ControllerManager, threading.Thread, int]:
    """Start the HTTP server on a background thread (used by desktop_app.py)."""
    ctrl_manager = ControllerManager(initial_mode=mode)
    try:
        httpd = ThreadingHTTPServer((host, port), BulletRequestHandler)
    except OSError:
        httpd = ThreadingHTTPServer((host, 0), BulletRequestHandler)

    actual_port = int(httpd.server_address[1])

    class BoundHandler(BulletRequestHandler):
        manager = ctrl_manager
        server_port = actual_port

    httpd.RequestHandlerClass = BoundHandler  # type: ignore[assignment]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, ctrl_manager, thread, actual_port


def run_server(
    host: str = "0.0.0.0",
    port: int = 8765,
    mode: str = "auto",
    open_browser: bool = False,
) -> None:
    """Start the HTTP server and print connection URLs."""
    ctrl_manager = ControllerManager(initial_mode=mode)

    class Handler(BulletRequestHandler):
        manager = ctrl_manager
        server_port = port

    httpd = ThreadingHTTPServer((host, port), Handler)
    local_url = f"http://localhost:{port}"
    status_info = ctrl_manager.status()
    if status_info["active_mode"] == "usb":
        print(f"Connected to {status_info['connected_model']} over USB.", flush=True)
    else:
        print("Running in Simulator Mode (no USB roaster claimed).", flush=True)
        if status_info["last_error"]:
            print(f"USB status: {status_info['last_error']}", flush=True)

    print(f"Aillio Bullet R2 Accessible running at {local_url}", flush=True)
    for ip in get_lan_ips():
        print(f"Open on iPhone / Android (same Wi-Fi): http://{ip}:{port}", flush=True)

    if open_browser:
        if os.name == "nt":
            subprocess.Popen(["cmd", "/c", "start", "", "chrome", local_url])
        else:
            webbrowser.open(local_url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server.")
    finally:
        ctrl_manager.close()
        httpd.server_close()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run the Aillio Bullet R1 / R2 Accessible web controller (USB + Simulator)."
    )
    parser.add_argument("--host", default="0.0.0.0", help="Host interface to bind (default: 0.0.0.0)")
    parser.add_argument("--port", type=int, default=8765, help="Port to listen on (default: 8765)")
    parser.add_argument(
        "--mode",
        choices=("auto", "usb", "simulator"),
        default="auto",
        help="Connection mode: auto (try USB then simulator), usb (require hardware), or simulator.",
    )
    parser.add_argument("--open", action="store_true", help="Open the controller in Chrome after binding")
    args = parser.parse_args()
    run_server(host=args.host, port=args.port, mode=args.mode, open_browser=args.open)


if __name__ == "__main__":
    main()
