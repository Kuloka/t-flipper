"""Saves the pictures that stand in for the 3D models while they load.

Run it, open the dev server (npm run dev), choose each board and run in the console:
  // fronts: poster(1800, FRONTS[board].half), with 0.45 as the third argument for the clear T-Embed, from src/device/fronts.ts, sent to /fronts/<board>
  poster(1400).toBlob(b => fetch("http://127.0.0.1:5199/" + localStorage.board, {method: "POST", mode: "no-cors", body: b}), "image/webp", 0.86)
"""
import re
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

OUT = Path(__file__).parent.parent / "public"


class Save(BaseHTTPRequestHandler):
    def do_POST(self):
        folder = "fronts" if self.path.startswith("/fronts/") else "posters"
        name = re.sub(r"[^a-z0-9-]", "", self.path.split("/")[-1])
        data = self.rfile.read(int(self.headers["Content-Length"]))
        (OUT / folder).mkdir(exist_ok=True)
        (OUT / folder / f"{name}.webp").write_bytes(data)
        print(name, len(data), flush=True)
        self.send_response(204)
        self.end_headers()


HTTPServer(("127.0.0.1", 5199), Save).serve_forever()
