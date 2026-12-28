"""Build the offline training catalogue from a supplied CSV and its SVG files."""
import csv
import gzip
import json
import re
import sys
from pathlib import Path

source = Path(sys.argv[1]).resolve()
output = Path(sys.argv[2] if len(sys.argv) > 2 else "public/training-catalog")
output.mkdir(parents=True, exist_ok=True)
with (source / "catalogo_1000_exercicios.csv").open(encoding="utf-8-sig", newline="") as stream:
    rows = list(csv.DictReader(stream, delimiter=";"))
groups = {}
seen = set()
for row in rows:
    code = row["codigo"]
    age = row["escalao"]
    diagram = (source / row["ficheiro"]).resolve()
    if not re.fullmatch(r"EX_\d{4}", code) or not re.fullmatch(r"Sub-(7|9|11|13|15|17|19)", age):
        raise ValueError("Código ou escalão inválido")
    if code in seen or source not in diagram.parents or diagram.suffix != ".svg":
        raise ValueError("Diagrama inválido ou código repetido")
    seen.add(code)
    svg = diagram.read_text(encoding="utf-8")
    if re.search(r"<(?:script|foreignObject|iframe)\b|\bon\w+\s*=|(?:href|src)\s*=", svg, re.I):
        raise ValueError("Diagrama contém conteúdo externo ou ativo")
    groups.setdefault(age, []).append({
        **{key: row[key] for key in ("codigo", "escalao", "idades", "titulo", "tema", "espaco", "jogadores", "duracao", "material", "objetivo", "dinamica", "progressao")},
        "svg": svg,
    })
for age, items in groups.items():
    payload = json.dumps(items, ensure_ascii=False, separators=(",", ":")).encode()
    (output / (age + ".json.bin")).write_bytes(gzip.compress(payload, mtime=0))
print(f"{len(seen)} exercícios em {len(groups)} escalões")
