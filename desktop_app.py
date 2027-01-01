"""Standalone desktop window entry point for Aillio Bullet R1 / R2 Accessible."""

from __future__ import annotations

import argparse
import os
import sys
import urllib.request
import webbrowser

from server import start_background_server


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Aillio Bullet R1 / R2 Accessible standalone desktop app."
    )
    parser.add_argument("--host", default="0.0.0.0", help="Host interface to bind (default: 0.0.0.0)")
    parser.add_argument("--port", type=int, default=8765, help="Preferred port (default: 8765)")
    parser.add_argument(
        "--mode",
        choices=("auto", "usb", "simulator"),
        default="auto",
        help="Connection mode: auto, usb, or simulator.",
    )
    parser.add_argument(
        "--smoke-test",
        action="store_true",
        help="Start the embedded server, verify /api/state returns HTTP 200, and exit.",
    )
    args = parser.parse_args()

    httpd, manager, _thread, actual_port = start_background_server(
        host=args.host, port=args.port, mode=args.mode
    )
    local_url = f"http://127.0.0.1:{actual_port}"

    if args.smoke_test:
        try:
            with urllib.request.urlopen(f"{local_url}/api/state", timeout=5) as resp:
                ok = resp.status == 200
            return 0 if ok else 1
        finally:
            manager.close()
            httpd.shutdown()
            httpd.server_close()

    try:
        import webview  # type: ignore[import-not-found]
    except ImportError:
        webbrowser.open(local_url)
        try:
            input("pywebview not installed; opened in browser. Press Enter to quit...\n")
        except EOFError:
            pass
        manager.close()
        httpd.shutdown()
        httpd.server_close()
        return 0

    try:
        webview.create_window(
            "Bullet R2 Accessible",
            local_url,
            width=980,
            height=820,
            min_size=(480, 640),
        )
        webview.start()
    finally:
        manager.close()
        httpd.shutdown()
        httpd.server_close()
        os._exit(0)
    return 0


if __name__ == "__main__":
    sys.exit(main())
