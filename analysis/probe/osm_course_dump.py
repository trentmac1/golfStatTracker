"""Save one course's raw OpenStreetMap data (every golf=* feature plus woods
and trees: nodes, ways and relations, with tags and geometry) for building
test fixtures. Run by the "OSM course dump" workflow, which pushes the result
to the osm-dump branch. Usage: python osm_course_dump.py "Keperra" [south,west,north,east]"""
import json, sys, time, urllib.request, urllib.parse

SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
UA = {"User-Agent": "golfStatTracker (github.com/trentmac1/golfStatTracker)"}

def overpass(q):
    for attempt in range(4):
        for srv in SERVERS:
            try:
                req = urllib.request.Request(srv, data=urllib.parse.urlencode({"data": q}).encode(), headers=UA)
                with urllib.request.urlopen(req, timeout=180) as r:
                    return json.loads(r.read().decode())
            except Exception as ex:
                print("overpass", srv, "failed:", ex, flush=True)
        time.sleep(30)
    raise SystemExit("All Overpass servers failed")

name = sys.argv[1] if len(sys.argv) > 1 else "Keperra"
search = sys.argv[2] if len(sys.argv) > 2 else "-27.60,152.80,-27.20,153.20"
c = overpass(f'[out:json][timeout:60];(way["leisure"="golf_course"]["name"~"{name}",i]({search});relation["leisure"="golf_course"]["name"~"{name}",i]({search}););out tags bb;')
print("courses:", [(e["type"], e["id"], e["tags"].get("name"), e.get("bounds")) for e in c["elements"]], flush=True)
if not c["elements"]:
    raise SystemExit("No course found")
b = c["elements"][0]["bounds"]
pad = 0.0015
bbox = f'{b["minlat"]-pad},{b["minlon"]-pad},{b["maxlat"]+pad},{b["maxlon"]+pad}'
print("bbox", bbox, flush=True)
q = (f'[out:json][timeout:120];('
     f'nwr["golf"]({bbox});'
     f'nwr["natural"~"^(wood|tree_row|tree|scrub)$"]({bbox});'
     f'nwr["landuse"="forest"]({bbox});'
     f'nwr["leisure"="golf_course"]({bbox});'
     f');out tags geom;')
d = overpass(q)
d["query"] = q
d["course"] = c["elements"]
slug = name.lower().replace(" ", "-")
with open(f"osm-{slug}.json", "w") as f:
    json.dump(d, f, indent=0)
from collections import Counter
cnt = Counter((e["type"], e.get("tags", {}).get("golf") or e.get("tags", {}).get("natural") or e.get("tags", {}).get("landuse") or e.get("tags", {}).get("leisure")) for e in d["elements"])
for k, v in sorted(cnt.items(), key=str):
    print(k, v)
for e in d["elements"]:
    t = e.get("tags", {})
    if t.get("golf") == "hole":
        g = e.get("geometry") or []
        print("hole", e["type"], e["id"], {k: t[k] for k in t if k in ("ref", "par", "name", "handicap")}, "pts", len(g),
              "start", g[0] if g else None, "end", g[-1] if g else None)
