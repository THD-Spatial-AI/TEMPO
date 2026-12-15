"""Generate src/data/oeoTerms.json from an Open Energy Ontology release (oeo-full.owl).

The OEP scenario-bundle editor builds its pick lists from the same roots
(oeplatform factsheet/views.py populate_factsheets_elements_view and factsheet/helper.py).
Regenerate, don't hand-edit:

    python scripts/make_oeo_terms.py --version v2.15.0
"""
import argparse
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

from rdflib import OWL, RDF, RDFS, Graph, Literal, Namespace, URIRef

OEO = Namespace("https://openenergyplatform.org/ontology/oeo/")
ROOTS = {
    "scenarioTypes": OEO.OEO_00000364,
    "technologies": OEO.OEO_00000407,
    "energyCarriers": OEO.OEO_00020039,
}
SECTOR_DIVISION = OEO.OEO_00000368
SECTOR_ROOT = OEO.OEO_00000367
OEKG_ANNOTATION = OEO.OEO_00020425
KNOWN_SHA256 = {
    "v2.15.0": "3d251a953a2a51001bfd2354227a6d679cd16a63f6c19dba9d9626d8adbcf152",
}
HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "src" / "data" / "oeoTerms.json"
CACHE = HERE / ".cache"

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
    path = CACHE / f"oeo-full-{version}.owl"
    if not path.exists():
        url = f"https://github.com/OpenEnergyPlatform/ontology/releases/download/{version}/oeo-full.owl"
        print(f"downloading {url}")
        part = path.with_suffix(".part")
        urllib.request.urlretrieve(url, part)
        check(part, version)
        part.replace(path)
    else:
        check(path, version)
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


def subclasses(g, root):
    """Named transitive subclasses of root (root excluded) with their direct parent."""
    out, seen, todo = [], {root}, [root]
    while todo:
        parent = todo.pop()
        for child in g.subjects(RDFS.subClassOf, parent):
            if isinstance(child, URIRef) and child not in seen:
                seen.add(child)
                out.append((child, parent))
                todo.append(child)
    return out


def term(g, node, parent=None):
    t = {"iri": str(node), "label": label(g, node)}
    if parent is not None:
        t["parent"] = str(parent)
    return t


def clean(terms):
    """Drop unlabelled duplicates, sort by label."""
    by_iri = {t["iri"]: t for t in terms if t["label"]}
    return sorted(by_iri.values(), key=lambda t: t["label"].lower())


def tree(g, root):
    return clean(term(g, c, p) for c, p in subclasses(g, root) if not deprecated(g, c))


def sector_divisions(g):
    classes = [c for c, _ in subclasses(g, SECTOR_DIVISION)]
    closure = set(classes) | {SECTOR_DIVISION}
    individuals = {
        i for c in closure for i in g.subjects(RDF.type, c)
        if isinstance(i, URIRef) and (i, RDF.type, OWL.NamedIndividual) in g
    }
    divisions = []
    for d in set(classes) | individuals:
        if deprecated(g, d):
            continue
        rows = g.query(SECTOR_QUERY, initBindings={"division": d})
        sectors = sorted({str(r.sector) for r in rows if isinstance(r.sector, URIRef) and label(g, r.sector)})
        if sectors:
            divisions.append({**term(g, d), "sectors": sectors})
    return clean(divisions)


def sectors(g, divisions):
    members = {iri for d in divisions for iri in d["sectors"]}
    listed = [term(g, URIRef(iri)) for iri in members if not deprecated(g, URIRef(iri))]
    return clean(listed + tree(g, SECTOR_ROOT))


def study_descriptors(g):
    hits = [
        term(g, s) for s, v in g.subject_objects(OEKG_ANNOTATION)
        if isinstance(s, URIRef) and str(v).strip().startswith("study descriptor") and not deprecated(g, s)
    ]
    return clean(hits)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default="v2.15.0")
    args = ap.parse_args()

    g = Graph()
    g.parse(fetch(args.version))

    divisions = sector_divisions(g)
    out = {
        "_comment": "Generated by scripts/make_oeo_terms.py from oeo-full.owl. Regenerate, don't hand-edit.",
        "oeoVersion": args.version.lstrip("v"),
        "source": f"https://github.com/OpenEnergyPlatform/ontology/releases/download/{args.version}/oeo-full.owl",
        "sectorDivisions": divisions,
        "sectors": sectors(g, divisions),
        "technologies": tree(g, ROOTS["technologies"]),
        "energyCarriers": tree(g, ROOTS["energyCarriers"]),
        "scenarioTypes": tree(g, ROOTS["scenarioTypes"]),
        "studyDescriptors": study_descriptors(g),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for k, v in out.items():
        if isinstance(v, list):
            print(f"{k}: {len(v)}")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
