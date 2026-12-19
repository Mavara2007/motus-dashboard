"""Builds the Motus dashboard website.

Reads
  inputs/MOTUS Timelines/...   pipeline outputs copied from U: by the daily Windows task
  inputs/photos/..., inputs/photos.csv   tower photos (already shrunk) and their dates
  data/*.json, data/motus_antenna_raw.txt   Motus-side data (stations, tags, deployments, visits ...)
Writes
  _site/   the finished website (index.html, js/, photos/)

Run:  python build/build.py
Needs Python 3.9+ and Pillow (pip install pillow).
"""
import csv, glob, json, os, re, shutil, hashlib, statistics, collections, datetime as dt
from zoneinfo import ZoneInfo
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INP = os.path.join(ROOT, 'inputs')
TL = os.path.join(INP, 'MOTUS Timelines')
DATA = os.path.join(ROOT, 'data')
SITE = os.path.join(ROOT, 'site')
OUT = os.path.join(ROOT, '_site')
TODAY = dt.datetime.now(ZoneInfo('America/Chicago')).date()
csv.field_size_limit(10**8)

def load(name): return json.load(open(os.path.join(DATA, name)))

# ---------------------------------------------------------------- station details + field visits from the workbooks
# The daily task copies the two master metadata workbooks from the shared drive into inputs/metadata.
# When they are there, station details and the visit log are rebuilt from them (and the Motus copies
# in data/motus_raw); otherwise the stored data/ds_stations.json and data/ds_visits.json are used.
META = os.path.join(INP, 'metadata')
WB_IL = os.path.join(META, 'Illinois Motus Master Metadata.xlsx')
WB_OUT = os.path.join(META, 'Outside Illinois Motus Master Metadata.xlsx')
if os.path.exists(WB_IL) and os.path.exists(WB_OUT):
    import subprocess, sys, tempfile
    try:
        import openpyxl  # noqa: F401
    except ImportError:   # needed to read the workbooks; installed on first use
        subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', 'openpyxl'], check=True)
    tmp = tempfile.mkdtemp()
    for f in os.listdir(os.path.join(DATA, 'motus_raw')):
        shutil.copy(os.path.join(DATA, 'motus_raw', f), tmp)
    shutil.copy(os.path.join(DATA, 'motus_antenna_raw.txt'), tmp)
    here = os.path.join(ROOT, 'build', 'metadata')
    run = lambda *a: subprocess.run([sys.executable, os.path.join(here, a[0]), *a[1:]], cwd=tmp, check=True, stdout=subprocess.DEVNULL)
    run('extract.py', WB_IL, WB_OUT, 'stations.json')
    run('build_data.py', 'stations.json', 'motus_stations.json', 'motus_visits.json')
    run('build_motus.py')
    for n in ('ds_stations.json', 'ds_visits.json'):
        shutil.copy(os.path.join(tmp, n), os.path.join(DATA, n))
    print('station details and visits rebuilt from the metadata workbooks')

# ----------------------------------------------------------------------------------------------
# Station names in pipeline file names -> Motus station IDs. Add a line here for a new station.
MAP = [
 (r'Allerton_Beaglebone|Allerton( \(from Desktop\))?\.csv$', '13498'),
 (r'Allerton_?South', '15496'),
 (r'Banner_West', '10576'), (r'Banner_East', '10575'),
 (r'Bayfield(_County)?_South', '15386'),
 (r'Bayfield(_County)?_North', 'BAYN'),
 (r'Bohbrink', '14081'), (r'Buffalo', '15453'), (r'Camp_Dubois', '13988'),
 (r'Chain_O_Lakes', '10486'), (r'Chautauqua', '12004'), (r'Council_Hill', '13579'),
 (r'Dixon_North', '10470'), (r'Dixon_Central', '10573'), (r'Dixon_South', '10574'),
 (r'HartmanLydon', '13539'), (r'Illinois_Beach', '10471'),
 (r'Illinois_Ozarks|Ozarks_SG', '13937'), (r'Illinois_Raptor_Center', '15335'),
 (r'Jubilee_College', '16118'), (r'Jubilee_Farm', '13790'), (r'Kanella_Ranshaw', '14084'),
 (r'Kennekuk_?1', '12894'), (r'Kennekuk_?2', '12896'), (r'Kennekuk_?3', '12895'),
 (r'Kennekuk_?4', '12897'), (r'Kennekuk_?5', '12898'), (r'Kennekuk_?6', '12899'),
 (r'Kickapoo', '15273'), (r'Lake_Bloomington', '15862'), (r'Lake_Petit', '15401'),
 (r'Long_?Mile_?Lookout', '16057'), (r'Monarch_City', '16047'), (r'Mudd', '15497'),
 (r'Paradise_?Lake', '15590'), (r'Peabody_River_King', '14080'),
 (r'Phillips_Tract_SE_tower', '16447'), (r'Phillips_Tract\.csv', '15483'),
 (r"Reinert_s_Rest", '13381'), (r'San_Mateo_Yetla', '13767'), (r'Sand_Bluff', '12911'),
 (r'Siloam_Springs', '15519'), (r'Spunky_Bottom', '15518'), (r'Ten_Mile_Creek', '14083'),
 (r'University_of_Illinois', '11643'), (r'Warren', '13830'), (r'WayneFitzgerrell', '14082'),
 (r'Woodford', '15520'), (r'Prairie_du_Long', '16554'), (r'Rancho_Tabasco', '15994'),
 (r'Celestun', '12847'), (r'Chicxulub', '15362'), (r'Dzilam', '15366'), (r'El_Cuyo', '12851'),
 (r'Hindsboro', '16512'), (r'Holbox', '15368'), (r'Isla_Contoy', '12849'), (r'Rio_Lagartos', '12978'), (r'Sisal', '15344'),
 (r'Clinton_Lake', None), (r'Orr_Center', None), (r'Homer_Glen', None), (r'Forest_Glen', None),
 (r'Chad', '10469'), (r'Pumphouse', '12245'), (r'Swan_Bay', '12309'), (r'Cedar_Grove', None),
]
SKIP = r'Fort_Hood|Fort_Cavazos|Kankakee|Homer_Lake'
STATION_IDS = {s['station_id'] for s in load('ds_stations.json')}

def sid_for(path):
    b = os.path.basename(path)
    if re.search(SKIP, b): return None
    for rx, s in MAP:
        if re.search(rx, b):
            return s if (s is None or s == 'BAYN' or s in STATION_IDS) else None
    return '??'

def write(name, obj):
    D[name] = obj
    print(f'{name}: {len(obj)} rows')

D = {}

# ---------------------------------------------------------------- raw hourly antenna activity
LO, HI = '2020-01-01', (TODAY + dt.timedelta(days=1)).isoformat()
hours = collections.defaultdict(int); src = collections.defaultdict(set); unmatched = []
for f in glob.glob(TL + '/**/hourly_antenna_activity_*.csv', recursive=True):
    s = sid_for(f)
    if s is None: continue
    if s == '??': unmatched.append(os.path.relpath(f, TL)); continue
    with open(f, newline='', encoding='utf-8-sig') as fh:
        for r in csv.DictReader(fh):
            t = (r.get('time_utc') or '')[:13]
            if not (LO <= t[:10] <= HI): continue
            sid = s
            if s == 'BAYN': sid = '15385' if t[:10] < '2025-06-16' else '15591'
            try: n = int(float(r['n']))
            except (ValueError, KeyError, TypeError): continue
            if n <= 0: continue
            k = (sid, r['port'], t)
            if n > hours[k]: hours[k] = n
            src[sid].add(os.path.relpath(f, INP).replace('\\', '/'))
if unmatched: print('NOTE: no station match for', unmatched)
daily = collections.defaultdict(lambda: [0, 0])
for (sid, p, t), n in hours.items():
    d = daily[(sid, p, t[:10])]; d[0] += 1; d[1] += n
raw_daily = [{'station_id': s, 'port': p, 'date': d, 'hours': v[0], 'pulses': v[1]} for (s, p, d), v in daily.items()]
raw_daily.sort(key=lambda r: (r['station_id'], str(r['port']), r['date']))

runs = []; by = collections.defaultdict(list)
for r in raw_daily: by[(r['station_id'], r['port'])].append(r)
for (s, p), lst in by.items():
    cur = None
    for r in lst:
        d = dt.date.fromisoformat(r['date'])
        if cur and (d - cur['_e']).days <= 4:
            cur['_e'] = d; cur['days'] += 1; cur['hours'] += r['hours']; cur['pulses'] += r['pulses']
        else:
            if cur: runs.append(cur)
            cur = {'station_id': s, 'antenna': f'Port {p}', '_s': d, '_e': d, 'days': 1, 'hours': r['hours'], 'pulses': r['pulses']}
    runs.append(cur)
for r in runs: r['start'] = r.pop('_s').isoformat(); r['end'] = r.pop('_e').isoformat()
write('raw_runs', runs)
write('raw_sources', [{'station_id': k, 'file': f} for k, v in sorted(src.items()) for f in sorted(v)])

wk = collections.defaultdict(lambda: [0, 0])
for r in raw_daily:
    d = dt.date.fromisoformat(r['date']); w = (d - dt.timedelta(days=d.weekday())).isoformat()
    a = wk[(r['station_id'], r['port'], w)]; a[0] += r['hours']; a[1] += r['pulses']
write('raw_weekly', [{'station_id': s, 'port': int(p) if str(p).isdigit() else p, 'week': w, 'hours': v[0], 'pulses': v[1]}
                     for (s, p, w), v in sorted(wk.items())])

# ---------------------------------------------------------------- tag summaries from raw files
def num(x):
    try: return float(x)
    except (TypeError, ValueError): return None
tags = {}
for f in sorted(glob.glob(TL + '/**/tag_detection_summary_*.csv', recursive=True), key=os.path.getmtime):
    for r in csv.DictReader(open(f, newline='', encoding='utf-8-sig')):
        if (r.get('beacon') or '').upper() == 'TRUE': continue
        s = sid_for('x_' + (r.get('station') or '').replace('(', '').replace(')', '').replace(' ', '_') + '.csv')
        if s in (None, '??'):
            s = sid_for(f)
            if s in (None, '??'): continue
        if s == 'BAYN': s = '15591'
        k = (s, r['station'], r['tagID'])
        prev = tags.get(k)
        tags[k] = {
            'station_id': s, 'source': r['station'], 'tag_id': r['tagID'], 'tag': r['tag'], 'species': r['species'] or 'Unknown',
            'bursts': int(num(r['bursts']) or 0), 'hours': int(num(r['hours']) or 0),
            'first': r['first_utc'][:10], 'last': r['last_utc'][:10], 'antennas': r['antennas'],
            'median_sig': num(r.get('median_sig')), 'median_snr': num(r.get('median_snr'))}
        if prev:   # same tag in a full-history and a recent-only summary: combine the two
            t = tags[k]
            t['first'] = min(t['first'], prev['first']); t['last'] = max(t['last'], prev['last'])
            t['bursts'] = max(t['bursts'], prev['bursts']); t['hours'] = max(t['hours'], prev['hours'])
write('raw_tags', list(tags.values()))

# ---------------------------------------------------------------- tower noise profiles
NB = os.path.join(TL, 'Tower Noise Profiles')
NSID = {'Kennekuk2': '12896', 'Kennekuk5': '12898', 'Kennekuk6': '12899', 'Kennekuk 1 (deployment 11897)': '12894',
        'Kennekuk_1_deployment_11897': '12894', 'Prairie du Long': '16554', 'Prairie_du_Long': '16554',
        'Kennekuk 1': '12894', 'Kennekuk 2': '12896', 'Kennekuk 5': '12898', 'Kennekuk 6': '12899'}
def noise_sid(name):
    return NSID.get(name) or (lambda s: s if s not in (None, '??', 'BAYN') else None)(sid_for('x_' + name.replace(' ', '_') + '.csv'))
tz = ZoneInfo('America/Chicago')
prof = collections.defaultdict(list)
for f in glob.glob(NB + '/beacon_noise_hourly_*.csv'):
    for r in csv.DictReader(open(f, newline='', encoding='utf-8-sig')):
        s = noise_sid(r.get('station', '')) or noise_sid(os.path.basename(f)[20:-4])
        if not s or r.get('noise_med') in (None, '', 'NA'): continue
        t = dt.datetime.fromisoformat(r['time_utc'].replace('Z', '')).replace(tzinfo=dt.timezone.utc).astimezone(tz)
        prof[(s, int(r['port']), t.hour)].append(float(r['noise_med']))
write('noise_profile', [{'station_id': s, 'port': p, 'hour': h, 'noise': round(statistics.median(v), 2), 'n': len(v)}
                        for (s, p, h), v in sorted(prof.items())])
summ = []
sf = os.path.join(NB, 'tower_noise_summary_all_stations.csv')
if os.path.exists(sf):
    for r in csv.DictReader(open(sf, newline='', encoding='utf-8-sig')):
        s = noise_sid(r['station'])
        if not s: continue
        summ.append({'station_id': s, 'source': r['station'], 'beacon': r['beacon'], 'port': int(r['port']),
          'loudest_hour': int(r['loudest_local_hour']), 'loudest_noise': float(r['loudest_hour_noise']), 'bursts': int(r['bursts']),
          'first': r['first_utc'][:10], 'last': r['last_utc'][:10], 'noise_median': float(r['noise_median']),
          'noise_p05': float(r['noise_p05']), 'noise_p95': float(r['noise_p95']), 'signal_median': float(r['signal_median']),
          'snr_median': float(r['snr_median']), 'rise_db': float(r['rise_db'])})
write('noise_summary', summ)

# ---------------------------------------------------------------- photos
FOLDER = {'Allerton': '13498', 'Allerton South': '15496', 'Banner West': '10576', 'BayfieldNorth': '15591', 'BohbrinkWoods': '14081',
 'Buffalo': '15453', 'Camp Dubois': '13988', 'ChainOLakes': '10486', 'Chautauqua': '12004', 'CouncilHill': '13579', 'Dixon North': '10470',
 'HartmanLydon': '13539', 'Illinois Raptor Center': '15335', 'IllinoisBeach': '10471', 'IllinoisOzarks': '13937', 'Jubilee College': '16118',
 'Jubilee Farm': '13790', 'KanellaRenshaw': '14084', 'Kennekuk/Kennekuk 1': '12894', 'Lake Bloomington': '15862', 'Lake Petit': '15401',
 'Long Mile Lookout': '16057', 'Mudd': '15497', 'Paradise Lake': '15590', 'PeabodyRiverKing': '14080', 'Phillips Tract': '15483',
 "Reinert's Rest": '13381', 'Retired_Towers/Banner East': '10575', 'Retired_Towers/Dixon Central': '10573', 'Retired_Towers/Dixon South': '10574',
 'Retired_Towers/Emiquon/Chad': '10469', 'Retired_Towers/Emiquon/Pumphouse': '12245', 'Retired_Towers/Emiquon/Swan Bay': '12309',
 'SanMateoYetla': '13767', 'SandBluff': '12911', 'Siloam Springs': '15519', 'SpunkyBottom': '15518', 'TenMileCreek': '14083',
 'University of Illinois': '11643', 'Warren': '13830', 'WayneFitzgerrell': '14082', 'Woodford': '15520', 'Yucatan/Rio Lagartos': '12978',
 'Yucatan/Celestun': '12847', 'Yucatan/Chicxulub': '15362', 'Yucatan/Dzilam de Bravo': '15366', 'Yucatan/El Cuyo': '12851',
 'Yucatan/Holbox': '15368', 'Yucatan/Isla Contoy': '12849', 'Yucatan/Sisal': '15344'}
PICS = {'Allerton(new)': '13498', 'Allerton(old)': '13498', 'Avara atop Allerton': '13498', 'Bohbrink Woods': '14081', 'Celestun': '12847',
 'Chicxulub': '15362', 'Dixon North': '10470', 'Dubois Center': '13988', 'Dzilam Bravo': '15366', 'El Cuyo': '12851', 'HartmanLydon': '13539',
 'Holbox': '15368', 'Isla Contoy': '12849', 'JubileeCollege': '16118', 'Kanella Renshaw': '14084', 'Peabody River King': '14080',
 "Reinert's Rest": '13381', 'Rio Lagartos': '12978', 'Siloam Springs': '15519', 'SiloamSprings': '15519', 'Sisal': '15344',
 'Ten Mile Creek': '14083', 'Wayne Fitzgerrell': '14082', 'Woodford': '15520', 'Arlo Raim on antenna tower Yucatan': 'YUC',
 'Mike & Mike': 'NET', 'Setting up tower': 'NET', 'Tower segments': 'NET', 'Tree pruning': 'NET', 'DSC01835 (1)': 'NET', 'Grein Farm': 'NET'}
PLOT = {'AllertonSouth': '15496', 'Banner': '10576', 'BohbrinkWoods': '14081', 'Buffalo': '15453', 'CampDubois': '13988', 'ChainOLakes': '10486',
 'Chautauqua': '12004', 'Dixon': '10470', 'HartmanLydon': '13539', 'IllinoisBeach': '10471', 'IllinoisOzarks': '13937', 'IllinoisRaptorCenter': '15335',
 'JubileeFarm': '13790', 'Kanella Renshaw': '14084', 'Kennekuk1': '12894', 'Kennekuk2': '12896', 'Kennekuk4': '12897', 'Kennekuk5': '12898',
 'Kennekuk6': '12899', 'LakePetite': '15401', 'Mudd': '15497', 'PeabodyRiverKing': '14080', 'Phillips Tract': '15483', "Reinert's Rest": '13381',
 'SanMateoYetla': '13767', 'SandBluff': '12911', 'SiloamSprings': '15519', 'SpunkyBottoms': '15518', 'TenMileCreek': '14083', 'Warren': '13830',
 'WayneFizgerrell': '14082', 'Woodford': '15520'}
# Individual pictures outside the tower folders: file name (without extension) -> (station ID, kind)
EXTRA = {'PhillipsTract_20260922': ('15483', 'Site photo'),
         'phillips_tract_towers': ('15483', 'Site photo'),
         'SG-6EEERPI3D9AB-2025 Illinois Motus, Phillips Tract': ('15483', 'Motus diagnostic plot'),
         'SG-1614BBBK1807-2024 Illinois Motus, Illinois Ozarks': ('13937', 'Motus diagnostic plot'),
         'SG-436FRPI3188D-2024 Illinois Motus, Illinois Ozarks': ('13937', 'Motus diagnostic plot')}
shutil.rmtree(OUT, ignore_errors=True)
os.makedirs(os.path.join(OUT, 'photos')); os.makedirs(os.path.join(OUT, 'js'))
def _n(x): return re.sub(r'[^a-z0-9]', '', (x or '').lower())
_NAMES = []
for _st in load('ds_stations.json'):
    for _nm in (_st.get('station'), _st.get('field_site')):
        if _nm and len(_n(_nm)) >= 4: _NAMES.append((_n(_nm), _st['station_id']))
_NAMES.sort(key=lambda t: -len(t[0]))
def name_to_sid(text):
    t = _n(re.sub(r'(IMG|DSC|PXL)_?\d+', '', text or ''))
    if len(t) < 4: return None
    for nm, sid in _NAMES:            # exact name
        if t == nm: return sid
    for nm, sid in _NAMES:            # name followed by a number or words ("Allerton South 2"); longest first
        if t.startswith(nm): return sid
    hits = {sid for nm, sid in _NAMES if nm.startswith(t)}   # shortened name ("SiloamSpring"), if unambiguous
    return hits.pop() if len(hits) == 1 else None
photos = []; seen = set()
pcsv = os.path.join(INP, 'photos.csv')
prow = list(csv.DictReader(open(pcsv, encoding='utf-8-sig'))) if os.path.exists(pcsv) else []
for r in prow:
    if not r.get('photo'): continue
    p = r['photo'].replace('\\', '/'); parts = p.split('/'); base = os.path.splitext(parts[-1])[0]
    if len(parts) < 3: continue
    path = os.path.join(INP, *parts)
    if not os.path.exists(path) or 'Washington DC' in p: continue
    sid = None
    if base in EXTRA:
        sid, kind = EXTRA[base]
    elif 'Tower Pictures' in p:
        key = re.sub(r'\s*\(\d+\)$|\d+$', '', base).strip()
        sid = PICS.get(base) or PICS.get(key); kind = 'Site photo'
        if not sid:   # otherwise match the file name, or its subfolder, to a station or field-site name
            sub = parts[parts.index('Tower Pictures') + 1:-1] if 'Tower Pictures' in parts else []
            for cand in [key] + sub[::-1]:
                sid = name_to_sid(cand)
                if sid: break
    elif 'Motus Diagnostic Plots' in p:
        sid = PLOT.get(base.rsplit('_', 1)[0]); kind = 'Motus diagnostic plot'
    elif parts[2] == 'Unsorted' or 'Kennekuk 7' in p:
        continue
    else:
        rel = '/'.join(parts[2:-1])
        for f in sorted(FOLDER, key=len, reverse=True):
            if rel == f or rel.startswith(f + '/'): sid = FOLDER[f]; break
        low = p.lower()
        if re.search(r'checklist|datasheet|form ', low) or re.search(r'(Banner-West|Banner-East|Chautauqua)_\d+-\d+-22|LongMile_2026|ParadiseLake_2026|IllinoisBeach_20211023', p): kind = 'Field checklist'
        elif 'flyby' in low: kind = 'Flyby plot'
        elif re.search(r'voltage|/DIAG/|Sand Bluff\.jpg', p): kind = 'Voltage plot'
        elif re.search(r'SG-[0-9A-F]{4}\w+-20\d\d .*Motus|SEI_A_', p): kind = 'Motus diagnostic plot'
        elif base.startswith('20210517'): kind = 'Site photo'
        else: kind = 'Receiver status screen'
    if not sid: continue
    # screenshots of the receiver's web interface are not shown
    # only actual photos are shown (no receiver screenshots, plots or checklists)
    if kind != 'Site photo' or re.search(r'screenshot|screen shot', p, re.I): continue
    try:
        im = Image.open(path); im.thumbnail((1200, 1200)); im = im.convert('RGB')
    except Exception:
        continue
    h = hashlib.md5(im.resize((32, 32)).tobytes()).hexdigest()
    if (sid, h) in seen: continue
    seen.add((sid, h))
    name = f'{len(photos):03d}.jpg'
    im.save(os.path.join(OUT, 'photos', name), quality=78, optimize=True)
    taken = (r.get('taken') or '')[:10]
    m = re.search(r'(20\d\d)(\d\d)(\d\d)', base) or re.search(r'(20\d\d)-(\d\d)-(\d\d)', base)
    if m: taken = f'{m[1]}-{m[2]}-{m[3]}'
    photos.append({'photo_id': 'p' + name[:-4], 'station_id': sid, 'kind': kind, 'caption': base, 'taken': taken or None,
                   'original': r.get('original'), 'width': im.width, 'height': im.height, 'url': 'photos/' + name})
write('photos', photos)

# ---------------------------------------------------------------- diagnostics: Motus vs raw coverage, gaps, port outages
EPOCH = dt.date(1970, 1, 1)
stations = load('ds_stations.json'); deps = load('ds_deployments.json'); visits = load('ds_visits.json')
mot = collections.defaultdict(set); motp = collections.defaultdict(lambda: collections.defaultdict(set))
for line in open(os.path.join(DATA, 'motus_antenna_raw.txt')).read().strip().split('\n'):
    if '\t' not in line: continue
    sid, rest = line.split('\t', 1)
    for part in rest.split(';'):
        if '=' not in part: continue
        ant, rr = part.split('=', 1)
        if not rr: continue
        for x in rr.split(','):
            rng, _ = x.split(':'); a, b = map(int, rng.split('-'))
            for k in range(a, b + 1):
                d = EPOCH + dt.timedelta(days=k); mot[sid].add(d)
                if ant != '0': motp[sid][ant].add(d)
raw = collections.defaultdict(set); rawp = collections.defaultdict(lambda: collections.defaultdict(set))
for r in raw_daily:
    d = dt.date.fromisoformat(r['date']); raw[r['station_id']].add(d); rawp[r['station_id']][str(r['port'])].add(d)
def day_runs(days):
    out = []
    for d in sorted(days):
        if out and (d - out[-1][1]).days == 1: out[-1][1] = d
        else: out.append([d, d])
    return out
cov = []; summ = []; gaps = []; ports = []
for s in stations:
    sid = s['station_id']; R = raw.get(sid, set()); M = mot.get(sid, set()); allD = R | M
    seg = None
    for d in sorted(allD):
        c = 'Raw files and Motus' if (d in R and d in M) else ('Raw files only (not on Motus)' if d in R else 'Motus only (no raw file here)')
        if seg and seg['kind'] == c and (d - dt.date.fromisoformat(seg['end'])).days == 1: seg['end'] = d.isoformat(); seg['days'] += 1
        else:
            if seg: cov.append(seg)
            seg = {'station_id': sid, 'kind': c, 'start': d.isoformat(), 'end': d.isoformat(), 'days': 1}
    if seg: cov.append(seg)
    dl = sorted(allD); g365 = 0; longest = 0
    for a, b in zip(dl, dl[1:]):
        n = (b - a).days - 1
        if n >= 2:
            gs = a + dt.timedelta(days=1); ge = b - dt.timedelta(days=1)
            nxt = [v['date'] for v in visits if v['station_id'] == sid and v['date'] and gs.isoformat() <= v['date'] <= (b + dt.timedelta(days=3)).isoformat()]
            gaps.append({'station_id': sid, 'start': gs.isoformat(), 'end': ge.isoformat(), 'days': n, 'kind': 'Gap in data',
                         'visit_after': min(nxt) if nxt else None, 'resumed': b.isoformat()})
            longest = max(longest, n)
            if ge >= TODAY - dt.timedelta(days=365): g365 += n
    ongoing = None
    if dl and s['status'] == 'Active':
        n = (TODAY - dl[-1]).days - 1
        if n >= 2:
            ongoing = n
            gaps.append({'station_id': sid, 'start': (dl[-1] + dt.timedelta(days=1)).isoformat(), 'end': TODAY.isoformat(), 'days': n,
                         'kind': 'No data since (may not be downloaded yet)', 'visit_after': None, 'resumed': None})
    P = rawp.get(sid) or motp.get(sid) or {}
    srcname = 'raw files' if sid in rawp else 'Motus'
    if len(P) > 1:
        active = set().union(*P.values())
        for port, days in P.items():
            if len(days) < 30: continue
            missing = sorted(d for d in active if d not in days and min(days) <= d)
            for a, b in day_runs(missing):
                n = (b - a).days + 1
                if n >= 3:
                    ports.append({'station_id': sid, 'port': str(port), 'start': a.isoformat(), 'end': b.isoformat(), 'days': n, 'source': srcname})
    vs = [v['date'] for v in visits if v['station_id'] == sid and v['date']]
    summ.append({'station_id': sid, 'last_raw': max(R).isoformat() if R else None, 'last_motus': max(M).isoformat() if M else None,
                 'raw_only_days': sum(1 for d in R if d not in M), 'raw_days_after_motus': sum(1 for d in R if not M or d > max(M)),
                 'gap_days_365': g365, 'longest_gap': longest, 'ongoing_gap': ongoing,
                 'port_outages': sum(1 for p in ports if p['station_id'] == sid), 'last_visit': max(vs) if vs else None, 'visits': len(vs)})
write('coverage', cov); write('station_diag', summ); write('gaps', gaps); write('port_outages', ports)

# ---------------------------------------------------------------- assemble the site
for n in ('stations', 'tags', 'antenna', 'deployments', 'antenna_hw', 'visits', 'basemap'):
    D[n] = load(f'ds_{n}.json')
# "Last data" = the newest day with data from either source (Motus, or raw files on the shared drive),
# so stations whose new data hasn't been uploaded to Motus yet don't look silent.
last_raw = {d['station_id']: d['last_raw'] for d in D['station_diag']}
# Stations that are running but whose current receiver isn't registered on Motus yet, so Motus lists
# them as inactive. Remove a line once the deployment is registered on Motus.
STATUS_OVERRIDE = {
    '10576': 'Active',   # Banner Marsh West: receiver redeployed Mar 2026 after flooding; not yet on Motus
}
for st in D['stations']:
    if st['station_id'] in STATUS_OVERRIDE:
        st['status_motus'] = st['status']; st['status'] = STATUS_OVERRIDE[st['station_id']]
    st['last_data_motus'] = st.get('last_data')
    r = last_raw.get(st['station_id'])
    if r and (not st.get('last_data') or r > st['last_data']):
        st['last_data'] = r
    if st.get('last_data'):
        st['days_since_data'] = (TODAY - dt.date.fromisoformat(st['last_data'])).days
for f in os.listdir(os.path.join(SITE, 'js')):
    shutil.copy(os.path.join(SITE, 'js', f), os.path.join(OUT, 'js', f))
html = open(os.path.join(SITE, 'index.html'), encoding='utf-8').read()
stamp = dt.datetime.now(ZoneInfo('America/Chicago')).strftime('%b %-d, %Y %-I:%M %p')
html = html.replace('</body>', f'<p style="color:var(--color-fg-muted);font-size:12px;margin:24px 0 0">Website rebuilt {stamp} (Central).</p>\n</body>')
open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8').write(html)
with open(os.path.join(OUT, 'js', 'data.js'), 'w') as fh:
    fh.write('window.__DATA = '); json.dump(D, fh, separators=(',', ':')); fh.write(';\n')
open(os.path.join(OUT, '.nojekyll'), 'w').close()
print('site written to', OUT, f'({sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(OUT) for f in fs) // 1024 // 1024} MB)')
