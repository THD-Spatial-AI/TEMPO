"""Generate src/data/oeoTerms.json from an Open Energy Ontology release (oeo-full.owl).

Which IRIs appear in each pick list is decided by the OEP's own validation shape
(oekg_shapes.ttl, pinned by commit): the `sh:in` lists of ex:StudyShape and ex:ScenarioShape.
Labels and parents come from oeo-full.owl. Regenerate, don't hand-edit:

    python scripts/make_oeo_terms.py --version v2.15.0
"""
import argparse
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

from rdflib import OWL, RDF, RDFS, Graph, Literal, Namespace, URIRef
from rdflib.collection import Collection

OEO = Namespace("https://openenergyplatform.org/ontology/oeo/")
SH = Namespace("http://www.w3.org/ns/shacl#")
# list name -> sh:path whose sh:in list is the allowed set
SHAPE_PATHS = {
    "studyDescriptors": OEO.OEO_00390071,
    "sectorDivisions": OEO.OEO_00390079,
    "sectors": OEO.OEO_00020439,
    "technologies": OEO.OEO_00020438,
    "energyCarriers": OEO.OEO_00020432,
    "scenarioTypes": OEO.OEO_00390073,
}
SHAPE_COMMIT = "839c58d543293ab1cc2be1e096e09181380561d1"
SHAPE_URL = f"https://raw.githubusercontent.com/OpenEnergyPlatform/oekg/{SHAPE_COMMIT}/oekg/shapes/oekg_shapes.ttl"
KNOWN_SHA256 = {
    "v2.15.0": "3d251a953a2a51001bfd2354227a6d679cd16a63f6c19dba9d9626d8adbcf152",
    SHAPE_COMMIT: "98d83412a311cf4640e8ca873f9b77882a4666a7a0b5a8a1bfefe49044d0c726",
}
HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "src" / "data" / "oeoTerms.json"
CACHE = HERE / ".cache"

# Same query the OEP uses to list the sectors of one sector division (OEO_00000504 = "is defined by").
# Same query the OEP uses to list the sectors of one sector division (OEO_00000504 = "is defined by").
SECTOR_QUERY = """
PREFIX oeo:  <https://openenergyplatform.org/ontology/oeo/>
PREFIX rdf:  <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX owl:  <http://www.w3.org/2002/07/owl#>
SELECT DISTINCT ?sector WHERE {
  { ?sector oeo:OEO_00000504 ?division . }
  UNION
  { ?sector rdf:type ?restriction .
    ?restriction a owl:Restriction ; owl:onProperty oeo:OEO_00000504 ; owl:someValuesFrom ?division . }
  UNION
  { ?sector rdfs:subClassOf ?restriction2 .
    ?restriction2 a owl:Restriction ; owl:onProperty oeo:OEO_00000504 ; owl:someValuesFrom ?division . }
  FILTER (?sector != ?division)
}
"""


def fetch(version):
    CACHE.mkdir(exist_ok=True)
    url = f"https://github.com/OpenEnergyPlatform/ontology/releases/download/{version}/oeo-full.owl"
    return download(url, CACHE / f"oeo-full-{version}.owl", version)


def fetch_shape():
    return download(SHAPE_URL, CACHE / f"oekg_shapes-{SHAPE_COMMIT[:7]}.ttl", SHAPE_COMMIT)


def download(url, path, key):
    CACHE.mkdir(exist_ok=True)
    if not path.exists():
        print(f"downloading {url}")
        part = path.with_suffix(".part")
        urllib.request.urlretrieve(url, part)
        check(part, key)
        part.replace(path)
    else:
        check(path, key)
    return path


def check(path, version):
    sha = hashlib.sha256(path.read_bytes()).hexdigest()
    if version not in KNOWN_SHA256:
        print(f"warning: no known checksum for {version}; sha256 {sha}")
    elif sha != KNOWN_SHA256[version]:
        if path.suffix == ".part":
            path.unlink()
        sys.exit(f"checksum mismatch for {path}: {sha}")


def label(g, node):
    labels = [l for l in g.objects(node, RDFS.label) if isinstance(l, Literal)]
    for l in labels:
        if l.language in (None, "en"):
            return str(l).strip()
    return str(labels[0]).strip() if labels else None


def deprecated(g, node):
    return any(str(v).lower() == "true" for v in g.objects(node, OWL.deprecated))


def allowed_sets(shape):
    """sh:path -> ordered IRIs of its sh:in list (rdf list, read with Collection)."""
    out = {}
    for ps, path in shape.subject_objects(SH.path):
        lst = shape.value(ps, SH["in"])
        if lst is not None:
            out.setdefault(path, []).extend(i for i in Collection(shape, lst) if isinstance(i, URIRef))
    return out


def parent(g, node):
    for p in g.objects(node, RDFS.subClassOf):
        if isinstance(p, URIRef):
            return p
    return None


def term(g, node, missing):
    lab = label(g, node)
    if not lab:
        lab = str(node).rsplit("/", 1)[-1]
        missing.append(str(node))
    t = {"iri": str(node), "label": lab}
    p = parent(g, node)
    if p is not None:
        t["parent"] = str(p)
    return t


def pick_list(g, iris, missing):
    seen = {}
    for i in iris:
        seen.setdefault(str(i), term(g, i, missing))
    return sorted(seen.values(), key=lambda t: t["label"].lower())


def division_sectors(g, d, allowed_sectors):
    rows = g.query(SECTOR_QUERY, initBindings={"division": d})
    return sorted({str(r.sector) for r in rows if isinstance(r.sector, URIRef) and str(r.sector) in allowed_sectors})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default="v2.15.0")
    args = ap.parse_args()

    g = Graph()
    g.parse(fetch(args.version))
    shape = Graph()
    shape.parse(fetch_shape(), format="turtle")
    allowed = allowed_sets(shape)

    missing = []
    out = {
        "_comment": "Generated by scripts/make_oeo_terms.py from oeo-full.owl and the OEP validation shape. Regenerate, don't hand-edit.",
        "oeoVersion": args.version.lstrip("v"),
        "source": f"https://github.com/OpenEnergyPlatform/ontology/releases/download/{args.version}/oeo-full.owl",
        "shapeCommit": SHAPE_COMMIT,
    }
    for name, path in SHAPE_PATHS.items():
        if path not in allowed:
            sys.exit(f"no sh:in list for {path} in the shape")
        out[name] = pick_list(g, allowed[path], missing)
    sector_iris = {t["iri"] for t in out["sectors"]}
    for d in out["sectorDivisions"]:
        d["sectors"] = division_sectors(g, URIRef(d["iri"]), sector_iris)
    out["allowed"] = {name: sorted(str(i) for i in allowed[path]) for name, path in SHAPE_PATHS.items()}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for k in SHAPE_PATHS:
        print(f"{k}: {len(out[k])}")
    if missing:
        print(f"warning: {len(missing)} allowed IRIs have no label in the OWL (local name used):")
        for m in missing:
            print("  ", m)
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
