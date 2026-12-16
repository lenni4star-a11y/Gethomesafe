#!/usr/bin/env python3
"""
Kriminalitätsatlas Berlin (Polizei Berlin, CC BY-SA) → data-raw/berlin-krimi.json

Nur Delikte, die auf dem Heimweg zählen: Straßenraub/Handtaschenraub und gefährliche/schwere
Körperverletzung, als Fallzahlen des letzten Jahres je Bezirksregion (LOR-Schlüssel).
Die Dichte (Fälle pro km²) rechnet build-data.mjs mit den Grenzen der Bezirksregionen aus.
Läuft im Ablauf „Kartendaten aktualisieren“ vor npm run data (braucht openpyxl).
Ergebnis wird zusätzlich in config/berlin-krimi.json gespeichert (wird mit hochgeladen). Lehnt berlin.de
den Download ab (z. B. HTTP 403), nimmt das Skript diese letzte Kopie, damit Berlin nicht ohne Abzug bleibt.
"""
import json, os, re, shutil, sys, time, urllib.request

URL = 'https://www.berlin.de/polizei/_assets/dienststellen/lka/fallzahlen_hz-2016-2025.xlsx'
OUT = os.path.join(os.path.dirname(__file__), '..', 'data-raw', 'berlin-krimi.json')
CACHE = os.path.join(os.path.dirname(__file__), '..', 'config', 'berlin-krimi.json')
os.makedirs(os.path.dirname(OUT), exist_ok=True)
path = os.path.join(os.path.dirname(OUT), 'berlin-krimi.xlsx')

def download():
    # berlin.de lehnt Anfragen mit dem Standard-Kennzeichen von Python teils ab → wie ein Browser fragen
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Goodway-Datenbau (github.com/lenni4star-a11y/Gethomesafe)', 'Accept': '*/*'})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r, open(path, 'wb') as f:
                shutil.copyfileobj(r, f)
            return True
        except Exception as e:
            print(f'Download fehlgeschlagen ({e}), Versuch {attempt + 1}/3')
            time.sleep(10)
    return False

if not download():
    if os.path.exists(CACHE):
        shutil.copyfile(CACHE, OUT)
        print(f'::warning::Kriminalitätsatlas Berlin nicht erreichbar – nehme die letzte Kopie aus config/berlin-krimi.json')
        sys.exit(0)
    sys.exit('Kriminalitätsatlas Berlin nicht erreichbar und keine Kopie in config/berlin-krimi.json')

import openpyxl
wb = openpyxl.load_workbook(path, read_only=True)
sheet = sorted(n for n in wb.sheetnames if n.startswith('Fallzahlen_'))[-1]
ws = wb[sheet]
header = None
out = {}
for row in ws.iter_rows(values_only=True):
    if header is None:
        if row[0] and str(row[0]).startswith('LOR-Schl'):
            header = [re.sub(r'\s+', ' ', str(c or '')).replace('-', '') for c in row]
        continue
    code = str(row[0] or '').strip()
    if not re.fullmatch(r'\d{6}', code) or code.endswith('0000'):
        continue  # nur Bezirksregionen, keine Bezirkssummen
    get = lambda pat: next((row[i] for i, h in enumerate(header) if re.search(pat, h, re.I)), 0) or 0
    out[code] = {'name': row[1], 'raub': int(get(r'Straßenraub')), 'kv': int(get(r'Gefährl'))}
data = {'jahr': sheet.split('_')[-1], 'quelle': 'Polizei Berlin, Kriminalitätsatlas (CC BY-SA)', 'regionen': out}
for target in (OUT, CACHE):
    with open(target, 'w', encoding='utf8') as f:
        json.dump(data, f, ensure_ascii=False)
print(f'{sheet}: {len(out)} Bezirksregionen → {OUT}')
