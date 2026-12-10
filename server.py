"""Serveur MarketSup — aucune dépendance externe (bibliothèque standard Python).

Lancer :  python3 server.py   puis ouvrir http://localhost:8000
"""
from __future__ import annotations

import json
import math
import mimetypes
import os
import urllib.parse
import urllib.request
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import planner
from data import CHAINS

ROOT = Path(__file__).parent
STATIC = ROOT / "static"
UA = "MarketSup/1.0 (application locale de liste de courses)"
OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
META = planner.meta()

# Les motifs les plus longs d'abord (« carrefour market » avant « carrefour »)
_MATCHERS = sorted(((m, cid) for cid, c in CHAINS.items() for m in c["match"]), key=lambda x: -len(x[0]))


def match_chain(tags: dict) -> str | None:
    # La marque prime sur le nom, qui prime sur l'exploitant (ex. Monop' exploité par Casino)
    for key in ("brand", "name", "operator"):
        text = str(tags.get(key, "")).lower()
        for pattern, cid in _MATCHERS:
            if pattern in text:
                return cid
    return None


def haversine(lat1, lon1, lat2, lon2) -> float:
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def http_json(url: str, data: bytes | None = None, timeout: int = 20):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def nearby(lat: float, lon: float, radius: int) -> list:
    q = (f"[out:json][timeout:20];("
         f'nwr["shop"="supermarket"](around:{radius},{lat},{lon});'
         f'nwr["shop"="convenience"]["brand"](around:{radius},{lat},{lon});'
         f");out center tags 150;")
    body = urllib.parse.urlencode({"data": q}).encode()
    # Les miroirs publics Overpass sont parfois saturés : on les interroge en parallèle
    pool = ThreadPoolExecutor(max_workers=len(OVERPASS))
    pending = {pool.submit(http_json, url, body, 22) for url in OVERPASS}
    res, last_err = None, None
    while pending and res is None:
        done, pending = wait(pending, timeout=25, return_when=FIRST_COMPLETED)
        if not done:
            break
        for fut in done:
            try:
                res = fut.result()
                break
            except Exception as e:  # noqa: BLE001
                last_err = e
    pool.shutdown(wait=False, cancel_futures=True)
    if res is None:
        raise RuntimeError(f"Service de cartographie indisponible ({last_err or 'délai dépassé'})")
    stores = []
    for el in res.get("elements", []):
        tags = el.get("tags", {})
        cid = match_chain(tags)
        if not cid:
            continue
        la = el.get("lat") or (el.get("center") or {}).get("lat")
        lo = el.get("lon") or (el.get("center") or {}).get("lon")
        if la is None or lo is None:
            continue
        addr = " ".join(x for x in [tags.get("addr:housenumber", ""), tags.get("addr:street", "")] if x).strip()
        city = tags.get("addr:city", "")
        stores.append({
            "id": f"{el['type']}/{el['id']}", "chain": cid, "chain_name": CHAINS[cid]["name"],
            "name": tags.get("name") or CHAINS[cid]["name"],
            "address": ", ".join(x for x in [addr, city] if x),
            "lat": la, "lon": lo, "distance": round(haversine(lat, lon, la, lo)),
            "opening_hours": tags.get("opening_hours"),
            "index": CHAINS[cid]["index"],
        })
    stores.sort(key=lambda s: s["distance"])
    return stores[:40]


def geocode(q: str) -> list:
    url = "https://api-adresse.data.gouv.fr/search/?" + urllib.parse.urlencode({"q": q, "limit": 5})
    try:
        res = http_json(url, timeout=10)
        return [{"label": f["properties"]["label"], "lat": f["geometry"]["coordinates"][1],
                 "lon": f["geometry"]["coordinates"][0]} for f in res.get("features", [])]
    except Exception:  # noqa: BLE001
        url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
            {"q": q, "format": "json", "limit": 5, "countrycodes": "fr"})
        res = http_json(url, timeout=10)
        return [{"label": r["display_name"], "lat": float(r["lat"]), "lon": float(r["lon"])} for r in res]


class Handler(BaseHTTPRequestHandler):
    server_version = "MarketSup/1.0"

    def log_message(self, fmt, *args):  # journal compact
        print("  %s %s" % (self.command, self.path.split("?")[0]))

    # -------- réponses
    def _send(self, code: int, body: bytes, ctype: str):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, code: int = 200):
        self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    # -------- routes
    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(url.query)
        try:
            if url.path == "/api/meta":
                return self._json(META)
            if url.path == "/api/nearby":
                lat, lon = float(qs["lat"][0]), float(qs["lon"][0])
                radius = min(15000, max(500, int(qs.get("radius", ["4000"])[0])))
                return self._json({"stores": nearby(lat, lon, radius)})
            if url.path == "/api/geocode":
                return self._json({"results": geocode(qs.get("q", [""])[0])})
        except Exception as e:  # noqa: BLE001
            return self._json({"error": str(e)}, 502)
        return self._static(url.path)

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        try:
            body = self._body()
            if path == "/api/plan":
                return self._json(planner.evaluate(body.get("settings", {})))
            if path == "/api/evaluate":
                return self._json(planner.evaluate(body.get("settings", {}), body.get("assignment")))
            if path == "/api/alternatives":
                return self._json({"alternatives": planner.alternatives(
                    body.get("settings", {}), body.get("assignment", []), int(body.get("group", -1)))})
        except Exception as e:  # noqa: BLE001
            return self._json({"error": str(e)}, 400)
        self._json({"error": "route inconnue"}, 404)

    def _static(self, path: str):
        if path in ("", "/"):
            path = "/index.html"
        target = (STATIC / path.lstrip("/")).resolve()
        if STATIC.resolve() not in target.parents or not target.is_file():
            target = STATIC / "index.html"
        ctype = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript",):
            ctype += "; charset=utf-8"
        self._send(200, target.read_bytes(), ctype)


def main():
    port = int(os.environ.get("PORT", "8000"))
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"🛒 MarketSup lancé sur http://localhost:{port}  (Ctrl+C pour arrêter)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nAu revoir !")


if __name__ == "__main__":
    main()
