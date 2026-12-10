import json, sys
src, out_st, out_vi = sys.argv[1], sys.argv[2], sys.argv[3]
stations = json.load(open(src))

def txt(v):
    return None if v is None else str(v)

REGIONS = ['Northern Fence', 'Central Fence', 'Southern Fence', 'IL River Valley', 'Kennekuk array',
           'Yucatan', 'Wisconsin', 'Oaxaca', 'Texas', 'Costa Rica']
def region_text(s):
    # newest visit whose Location is one of the standard regions (other text there is a beacon location)
    for v in reversed(s['visits']):
        r = str(v.get('region') or '').strip()
        for R in REGIONS:
            if r.lower() == R.lower(): return R
    return None

def solar_text(c):
    w, n = c.get('solar_w'), c.get('batteries')
    if w is None and n is None:
        return txt(c.get('solar'))
    ws = str(w).strip()
    if ws.upper() in ('AC', 'NA'):
        return 'AC (mains)' if ws.upper() == 'AC' else None
    parts = []
    if w is not None: parts.append(f"{int(w) if isinstance(w, (int, float)) else ws} W solar")
    if isinstance(n, (int, float)): parts.append(f"{int(n)} batter{'y' if int(n) == 1 else 'ies'}")
    return '; '.join(parts) or None

st_rows, vi_rows = [], []
for s in stations:
    c = s['current']
    dated = [v for v in s['visits'] if v.get('date')]
    last_checker = dated[-1].get('checker') if dated else None
    st_rows.append({
        'station': s['name'],
        'network': s['network'],
        'region': region_text(s),
        'motus_id': txt(c.get('motus_id')),
        'receiver_type': txt(c.get('receiver')),
        'receiver_id': txt(c.get('receiver_id')),
        'receiver_history': ', '.join(s['receiver_history']) or None,
        'power': txt(c.get('power')),
        'antenna_type': txt(c.get('antennas')),
        'n_antennas': c.get('n_antennas') if isinstance(c.get('n_antennas'), (int, float)) else None,
        'test_tx': txt(c.get('test_tx')),
        'dongle': txt(c.get('dongle')),
        'bandpass': txt(c.get('bandpass')),
        'wifi': txt(c.get('wifi')),
        'mhz434': txt(c.get('mhz434')),
        'solar': solar_text(c),
        'charge_controller': txt(c.get('charge_controller')),
        'height_ft': txt(c.get('height_ft')),
        'line_of_sight': txt(c.get('line_of_sight')),
        'obstruction': txt(c.get('obstruction')),
        'woth_priority': 'Yes' if c.get('woth') else None,
        'notes': txt(c.get('notes')),
        'optimization': txt(c.get('optimization')),
        'first_visit': s['first_visit'],
        'last_visit': s['last_visit'],
        'n_visits': s['n_visits'],
        'last_checker': txt(last_checker),
    })
    for i, v in enumerate(s['visits']):
        vi_rows.append({
            'visit_id': f"{s['sheet']}#{i+1}",
            'station': s['name'],
            'date': v.get('date'),
            'checker': txt(v.get('checker')),
            'receiver_id': txt(v.get('receiver_id')),
            'motus_id': txt(v.get('motus_id')),
            'notes': txt(v.get('notes')),
            'optimization': txt(v.get('optimization')),
            'swr': ' / '.join(str(v[k]) for k in ('swr1','swr2','swr3','swr4') if k in v) or None,
            'impedance': ' / '.join(str(v[k]) for k in ('z1','z2','z3','z4') if k in v) or None,
            'noise': txt(v.get('noise')),
        })

assert len({r['station'] for r in st_rows}) == len(st_rows), 'duplicate station names'
json.dump(st_rows, open(out_st, 'w'), indent=0)
json.dump(vi_rows, open(out_vi, 'w'), indent=0)
print(len(st_rows), 'stations', len(vi_rows), 'visit rows', sum(1 for v in vi_rows if v['date']), 'dated')
print('checkers:', sorted({v['checker'] for v in vi_rows if v['checker']}))
print('regions:', sorted({r['region'] or '-' for r in st_rows}))
print('dates range:', min(v['date'] for v in vi_rows if v['date']), max(v['date'] for v in vi_rows if v['date']))
