"""Build dashboard datasets from Motus public dashboard data (project 354) + field visit workbooks."""
import json, datetime, collections, re

EPOCH = datetime.date(1970, 1, 1)
def day(b): return (EPOCH + datetime.timedelta(days=int(b))).isoformat()

def table(path):
    lines = open(path).read().strip('\n').split('\n')
    hdr = lines[0].split('|')
    return [dict(zip(hdr, l.split('|'))) for l in lines[1:]]

st_raw = table('motus_stations_raw.txt')
deps_raw = table('motus_deps_raw.txt')
ants_raw = table('motus_ants_raw.txt')
tags_raw = table('motus_station_tags_raw.txt')
field_st = json.load(open('motus_stations.json'))   # from workbooks (built earlier)
field_vi = json.load(open('motus_visits.json'))

# ---------- tags per station ----------
tags = []
for t in tags_raw:
    test = t['test'] == '1'
    sp = t['species']
    if sp == 'species 0':
        sp = 'Test tag' if test else 'Unknown species'
    tags.append({
        'station_id': t['station'], 'tag': t['tag'], 'species': sp,
        'tag_project': t['tag_project'], 'test_tag': 'Yes' if test else 'No',
        'visits': int(t['visits']), 'hours_detected': round(int(t['duration_s']) / 3600, 2),
        'first_detected': t['first'], 'last_detected': t['last'],
    })
per_st = collections.defaultdict(lambda: {'animals': set(), 'species': set(), 'last': ''})
for t in tags:
    if t['test_tag'] == 'Yes': continue
    p = per_st[t['station_id']]
    p['animals'].add(t['tag'])
    if t['species'] not in ('Unknown species',): p['species'].add(t['species'])
    p['last'] = max(p['last'], t['last_detected'])

# ---------- antenna activity runs ----------
ant_rows = []
for line in open('motus_antenna_raw.txt').read().strip().split('\n'):
    sid, rest = line.split('\t', 1) if '\t' in line else (line, '')
    if not rest: continue
    for part in rest.split(';'):
        ant, runs = part.split('=', 1)
        if not runs: continue
        parsed = []
        for r in runs.split(','):
            rng, pulses = r.split(':'); a, b = rng.split('-')
            parsed.append([int(a), int(b), int(pulses) if pulses not in ('null','NaN','undefined','') else 0])
        # merge runs separated by gaps of <= 2 days to keep the timeline readable
        merged = []
        for a, b, p in parsed:
            if merged and a - merged[-1][1] <= 3:
                merged[-1][1] = b; merged[-1][2] += p; merged[-1][3] += (b - a + 1)
            else:
                merged.append([a, b, p, b - a + 1])
        label = 'Receiver' if ant == '0' else f'Port {ant}'
        for a, b, p, active in merged:
            ant_rows.append({'station_id': sid, 'antenna': label, 'start': day(a), 'end': day(b),
                             'active_days': active, 'pulses': p})

ant_last = collections.defaultdict(str)
for r in ant_rows:
    ant_last[r['station_id']] = max(ant_last[r['station_id']], r['end'])

# ---------- antenna hardware ----------
dep_station = {d['dep']: d['id'] for d in deps_raw}
active_dep = {}
for d in deps_raw:
    if d['status'] == 'active': active_dep[d['id']] = d['dep']
hw = []
for a in ants_raw:
    sid = dep_station.get(a['dep'])
    if sid and active_dep.get(sid) == a['dep']:
        hw.append({'station_id': sid, 'port': a['port'], 'antenna_type': a['type'],
                   'bearing': a['bearing'] or None, 'height_m': a['height'] or None, 'freq': a['freq']})

# ---------- match field workbook records to Motus stations ----------
def norm(s): return re.sub(r'[^a-z0-9]', '', (s or '').lower())
by_id = {s['id']: s for s in st_raw if s['id']}
by_name = {norm(s['name']): s for s in st_raw}
alias = {'sandbluff': 'sandbluff', 'reinertsrest': 'reinertsrest', 'lakepetitewi': 'lakepetite',
         'universityofillinoisfeedmill': 'universityofillinoisaturbanachampaign',
         'bannermarsh': 'bannermarshstatefishwildllifeareawest', 'sanmateoyetlacatrin': 'sanmateoyetla', 'phillipstractse': 'phillipstracteast'}
field_match = {}
for f in field_st:
    n = norm(f['station']); s = by_name.get(alias.get(n, n))
    if s is None and f.get('motus_id') and f['motus_id'] in by_id: s = by_id[f['motus_id']]
    if s is None:
        # match by current receiver serial
        for c in st_raw:
            if f.get('receiver_id') and c['serno'] and c['serno'] in f['receiver_id']: s = c
    field_match[f['station']] = s['id'] if s else None

unmatched = [k for k, v in field_match.items() if not v]
field_by_motus = {}
for f in field_st:
    m = field_match[f['station']]
    if m: field_by_motus[m] = f

# ---------- station table ----------
NETWORK = {'354': 'Illinois (354)', '934': 'Northern Wisconsin (934)', '520': 'Yucatán Peninsula (520)', '1215': 'Oaxaca, Mexico (1215)'}
today = datetime.date(2026, 12, 2)
stations = []
# A pending (unregistered) entry sitting on top of a registered station is the same tower under a
# provisional name (e.g. "Mechanicsburg" = Buffalo, 15453): leave it out.
def _near(a, b):
    try: return abs(float(a['lat']) - float(b['lat'])) < 0.005 and abs(float(a['lon']) - float(b['lon'])) < 0.005
    except (TypeError, ValueError): return False
_registered = [x for x in st_raw if x['id']]
for s in st_raw:
    if not s['id'] and any(_near(s, r) for r in _registered):
        continue
    sid = s['id'] or 'pending-' + norm(s['name'])
    f = field_by_motus.get(s['id'], {})
    last = s['recent'][:10] if s['recent'] else None
    p = per_st.get(s['id'])
    stations.append({
        'station_id': sid, 'station': s['name'].strip().rstrip(','), 'network': NETWORK.get(s.get('project'), s.get('project')), 'motus_project': s.get('project'), 'lat': float(s['lat']), 'lon': float(s['lon']),
        'status': s['status'].capitalize(), 'deployed': s['start'] or None, 'ended': s['end'] or None,
        'receiver_type': {'SENSORGNOME': 'SensorGnome', 'SEI': 'Sigma Eight', 'SENSORSTATION': 'CTT SensorStation'}.get(s['rtype'], s['rtype'] or None),
        'receiver_serial': s['serno'] or None, 'antennas': int(s['nAnt']) if s['nAnt'] else None,
        'frequency': s['freq'] or None, 'state': (s['state'] or '') or None,
        'last_data': last,
        'days_since_data': (today - datetime.date.fromisoformat(last)).days if last else None,
        'animals_detected': len(p['animals']) if p else 0,
        'species_detected': len(p['species']) if p else 0,
        'last_tag_detection': (p['last'][:10] if p and p['last'] else None),
        'region': {'934': 'Northern Wisconsin', '520': ('Quintana Roo' if s['state']=='MX-QR' else 'Yucatán'), '1215': 'Oaxaca'}.get(s.get('project')) or f.get('region'), 'field_site': f.get('station'),
        'last_visit': f.get('last_visit'), 'visits_logged': f.get('n_visits'),
        'last_checker': f.get('last_checker'), 'power': f.get('power'),
        'antenna_model': f.get('antenna_type'), 'test_tx': f.get('test_tx'),
        'solar': f.get('solar'), 'height_ft': f.get('height_ft'),
        'field_notes': f.get('notes'), 'optimization': f.get('optimization'),
    })

# field-only stations (in workbook but not in Motus project 354)
field_only = [f['station'] for f in field_st if not field_match[f['station']]]

deployments = [{'station_id': d['id'], 'deployment_id': d['dep'], 'start': d['start'] or None,
                'end': d['end'] or None, 'status': d['status'].capitalize(),
                'receiver_type': {'SENSORGNOME': 'SensorGnome', 'SEI': 'Sigma Eight', 'SENSORSTATION': 'CTT SensorStation'}.get(d['rtype'], d['rtype']),
                'receiver_serial': d['serno'], 'antennas': int(d['nAnt']) if d['nAnt'] else None}
               for d in deps_raw]

# visits keyed to Motus station id
visits = []
for v in field_vi:
    m = field_match.get(v['station'])
    vv = dict(v); vv['station_id'] = m
    visits.append(vv)

for name, data in [('ds_stations.json', stations), ('ds_tags.json', tags), ('ds_antenna.json', ant_rows),
                   ('ds_deployments.json', deployments), ('ds_antenna_hw.json', hw), ('ds_visits.json', visits)]:
    json.dump(data, open(name, 'w'), separators=(',', ':'))
    print(f'{name}: {len(data)} rows, {len(json.dumps(data, separators=(",", ":")))//1024} KB')
print('field records not in Motus 354:', field_only)
print('check Kennekuk 1:', [(s['species_detected'], s['animals_detected']) for s in stations if s['station_id'] == '12894'])
print('check Allerton:', [(s['species_detected'], s['animals_detected']) for s in stations if s['station_id'] == '13498'])
print('matched field records:', sum(1 for v in field_match.values() if v), '/', len(field_match))
