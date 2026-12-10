import openpyxl, json, datetime, sys

IL = sys.argv[1]
MX = sys.argv[2]
OUT = sys.argv[3]

FIELDS = {
    'Site': 'site', 'Date': 'date', 'Check': 'checker', 'Height': 'height_ft',
    'Line of Sight': 'line_of_sight', 'SNR': 'snr', 'Signal 2 Noise': 'snr2',
    'Obstruction/Vegetation': 'obstruction', 'ID #': 'motus_id', 'Reciever': 'receiver',
    'SG ID': 'receiver_id', 'SG Software Version': 'software', 'Power': 'power',
    'Antennas': 'antennas', '# of antennas': 'n_antennas', 'Wifi connected': 'wifi',
    '434 mHz added': 'mhz434', 'bandpass filter': 'bandpass', 'dongle': 'dongle',
    'Test Transmitter Freq': 'test_tx', 'Location': 'region', 'WOTH priority sites': 'woth',
    'Solar Panels / Batteries': 'solar', 'Solar (W)': 'solar_w', '# batteries': 'batteries', 'Charge Controller': 'charge_controller',
    'Notes': 'notes', 'Optimization': 'optimization', 'Noise (average per port)': 'noise',
    'SWR1': 'swr1', 'Z1': 'z1', 'SWR2': 'swr2', 'Z2': 'z2', 'SWR3': 'swr3', 'Z3': 'z3',
    'SWR4': 'swr4', 'Z4': 'z4',
}

def clean(v):
    if v is None: return None
    if isinstance(v, datetime.datetime): return v.date().isoformat()
    if isinstance(v, str):
        v = v.strip()
        return v or None
    if isinstance(v, float) and v.is_integer(): return int(v)
    return v

def sheet_rows(ws):
    rows = [r for r in ws.iter_rows(values_only=True) if any(c is not None for c in r)]
    if not rows: return [], []
    hdr = list(rows[0])
    return hdr, rows[1:]

def parse_sheet(ws, network, country):
    hdr, rows = sheet_rows(ws)
    visits = []
    for r in rows:
        rec = {}
        for i, c in enumerate(r):
            if i < len(hdr) and hdr[i] in FIELDS:
                k = FIELDS[hdr[i]]
                if k not in rec or rec[k] is None:
                    rec[k] = clean(c)
        raw_date = r[hdr.index('Date')] if 'Date' in hdr else None
        has_site = rec.get('site') is not None
        is_date = isinstance(raw_date, datetime.datetime)
        if not has_site and not is_date:
            # continuation row (e.g. an added receiver) or an SWR/Z note row
            if rec.get('receiver_id') and visits:
                visits[-1]['receiver_id'] = f"{visits[-1].get('receiver_id')} + {rec['receiver_id']}"
            continue
        if not is_date:
            rec['date'] = None
        if rec.get('site') is None and visits:
            rec['site'] = visits[-1]['site']
        rec = {k: v for k, v in rec.items() if v is not None}
        visits.append(rec)
    return visits

stations = []
SKIP = {'SUMMARY', 'Merge Log', 'Key'}
wb = openpyxl.load_workbook(IL, read_only=True, data_only=True)
for ws in wb.worksheets:
    if ws.title in SKIP: continue
    stations.append({'sheet': ws.title, 'network': 'Illinois', 'visits': parse_sheet(ws, 'Illinois', 'USA')})
wb2 = openpyxl.load_workbook(MX, read_only=True, data_only=True)
for ws in wb2.worksheets:
    if ws.title in SKIP: continue
    stations.append({'sheet': ws.title, 'network': 'Outside Illinois', 'visits': parse_sheet(ws, 'Outside Illinois', '')})

# station rollup: most recent dated visit first, then fill blanks from older visits
for s in stations:
    v = sorted(s['visits'], key=lambda x: x.get('date') or '0000')
    s['visits'] = v
    latest = {}
    for rec in v:  # older -> newer, newer overwrite
        for k, val in rec.items():
            latest[k] = val
    s['current'] = latest
    dated = [x['date'] for x in v if x.get('date')]
    s['first_visit'] = dated[0] if dated else None
    s['last_visit'] = dated[-1] if dated else None
    s['n_visits'] = len(dated)
    s['name'] = latest.get('site') or s['sheet']
    ids = []
    for x in v:
        rid = x.get('receiver_id')
        if rid:
            for part in str(rid).split(' + '):
                if part not in ids: ids.append(part)
    s['receiver_history'] = ids

json.dump(stations, open(OUT, 'w'), indent=1, default=str)
print(len(stations), 'stations;', sum(len(s['visits']) for s in stations), 'visit rows;',
      sum(s['n_visits'] for s in stations), 'dated visits')
for s in stations:
    print(f"{s['sheet']:<24} {s['name']:<36} visits={s['n_visits']:<3} last={s['last_visit']} rx={s['receiver_history']}")
