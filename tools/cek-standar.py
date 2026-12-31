#!/usr/bin/env python3
"""Penjaga STANDAR-TAMPILAN.md (update-85). Dijalankan otomatis oleh tools/build-www.sh sebelum aplikasi dibangun.
Ukuran huruf hanya boleh memakai --t-*, sudut hanya nilai standar, dan nilai dasarnya tidak boleh berubah tanpa sengaja."""
import glob, os, re, sys
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
TOKEN = {'--t-big': 'calc(28px*var(--fs))', '--t-title': 'calc(22px*var(--fs))', '--t-num': 'calc(17px*var(--fs))', '--t-head': 'calc(14px*var(--fs))',
         '--t-text': 'calc(13px*var(--fs))', '--t-sub': 'calc(12px*var(--fs))', '--t-small': 'calc(11px*var(--fs))', '--t-tag': 'calc(10.5px*var(--fs))', '--t-mini': 'calc(9px*var(--fs))',
         '--pad': '14px', '--ctl': '44px', '--ctl-s': '36px'}
RADIUS = {'0', '3px', '4px', '6px', '8px', '12px', '14px', '18px', '22px', '50%', '999px', 'inherit', 'var(--r)'}
# judul di atas gambar kartu layanan dan slogan di halaman masuk mengikuti lebar layar
CLAMP = {'clamp(17px,3.6vw,24px)', 'clamp(34px,7.4vw,52px)', 'clamp(30px,6.5vw,46px)', 'clamp(26px,6.6vw,32px)'}
bad = []
def check(name, text):
    for no, line in enumerate(text.split('\n'), 1):
        for v in re.findall(r'font-size:\s*([^;}"\'<]+)', line):
            v = v.replace('!important', '').strip()
            if not (re.fullmatch(r'var\((--t-[a-z]+)\)', v) and v[4:-1] in TOKEN) and v not in ('0', 'inherit') and v not in CLAMP:
                bad.append(f'{name}:{no}  ukuran huruf "{v}" — pakai var(--t-...)')
        for v in re.findall(r'(?<![-\w])font:\s*([^;}"\'<]+)', line):
            if re.search(r'\d(px|em|rem|pt)', v): bad.append(f'{name}:{no}  "font: {v}" — pakai var(--t-...)')
        if re.search(r'\.fontSize\s*=|fontSize:', line): bad.append(f'{name}:{no}  fontSize di JavaScript — pakai kelas')
        for v in re.findall(r'(?<!-)border-radius:\s*([^;}"\'<]+)', line):
            for x in v.replace('!important', '').split():
                if x not in RADIUS: bad.append(f'{name}:{no}  sudut "{x}" — pilihan: {", ".join(sorted(RADIUS))}')
css = open('www/css/app.css', encoding='utf-8').read()
for k, v in TOKEN.items():
    d = re.findall(re.escape(k) + r':([^;}/\n]+)', css)
    if [x.strip() for x in d] != [v]: bad.append(f'app.css  {k} harus tepat satu kali bernilai {v}, ditemukan {d}')
check('app.css', css)
for f in sorted(glob.glob('www/js/*.js')) + ['www/index.html']: check(os.path.basename(f), open(f, encoding='utf-8').read())
if [x.strip() for x in re.findall(r'--gap:([^;}/\n]+)', css)] != ['8px', '6px']: bad.append('app.css  --gap harus 8px (laptop) dan 6px (HP)')
# disengaja: katalog Beranda & Layanan hampir menyentuh tepi layar HP
if '.svc-sec{margin-left:-6px;margin-right:-6px;padding:10px 5px}' not in css: bad.append('app.css  .svc-sec: katalog sengaja dibuat mepet tepi layar di HP, jangan diubah')
if bad:
    print('TAMPILAN DI LUAR STANDAR (lihat STANDAR-TAMPILAN.md):'); print('\n'.join('  ' + b for b in bad)); sys.exit(1)
print('Standar tampilan: sesuai')
