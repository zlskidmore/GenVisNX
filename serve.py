#!/usr/bin/env python3
"""
═══════════════════════════════════════════════════════════════════
 serve.py · Start the web app
═══════════════════════════════════════════════════════════════════

     python3 serve.py            then open http://localhost:8800
     python3 serve.py 9000       ...or on another port

 WHY NOT  python3 -m http.server ?
   1. The browser may keep OLD copies of the pages and data, and show
      them after you rebuild. This server tells it not to keep any.
   2. It answers only this computer (127.0.0.1), so nobody else on the
      network can open your data.
═══════════════════════════════════════════════════════════════════
"""

import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPO = Path(__file__).resolve().parent
WEB = REPO / "web"
DEFAULT_PORT = 8800


class FreshFiles(SimpleHTTPRequestHandler):
    """Python's ordinary file server, plus "don't keep a copy" on every file."""

    def send_head(self):
        # some browsers ask for this whatever the page says its icon is
        if self.path == "/favicon.ico":
            self.path = "/favicon.svg"
        return super().send_head()

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_request(self, *args) -> None:
        pass                                   # no line per file; errors still show

    def log_error(self, template, *args) -> None:
        """Say WHICH file went wrong: "code 404, message File not found: /sv.vcf"

        A page that only LOOKS for a file (it may or may not be built, e.g.
        a study's sv.json) says so with the header "X-Optional: 1". Its
        404 is an answer, not a mistake, so it isn't printed.
        """
        headers = getattr(self, "headers", None)
        if headers is not None and headers.get("X-Optional") == "1":
            return
        self.log_message("%s: %s", template % args, getattr(self, "path", "?"))


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PORT
    handler = partial(FreshFiles, directory=str(WEB))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    except OSError as error:
        raise SystemExit(f"Can't use port {port} ({error.strerror}). Try: python3 serve.py {port + 1}")

    # ── Say what the pages will show (see web/shared/study.js) ───
    has_study = (WEB / "data" / "study" / "cohort.json").is_file()
    print(f"Open http://localhost:{port}   ({'your study' if has_study else 'the demo: a made-up cohort'})")
    if has_study:
        print(f"  the demo:  http://localhost:{port}/?study=demo")
    print("Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
