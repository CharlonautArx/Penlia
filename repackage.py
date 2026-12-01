from io import BytesIO
import json
from pathlib import Path
import re
from struct import unpack_from, pack_into
import subprocess
import sys
from zipfile import ZipFile
from PIL import Image, ImageOps

base, output, arm = sys.argv[1:4]
assets = Path('client/assets/branding')
with Image.open(assets/'penlia_android_icon.png') as image:
    icon = image.convert('RGB')
with Image.open(assets/'penlia_new_icon_adaptive.png') as image:
    adaptive = image.convert('RGB')
round_icon = ImageOps.expand(icon, border=81, fill='white')

def bump(manifest):
    data = bytearray(manifest)
    pos, ids, offsets = 8, (), []
    while pos < len(data):
        kind, header, size = unpack_from('<HHI', data, pos)
        assert size >= header >= 8 and pos+size <= len(data)
        if kind == 0x0180:
            ids = unpack_from('<'+'I'*((size-header)//4), data, pos+header)
        if kind == 0x0102:
            ext = pos+header
            _, _, start, stride, count = unpack_from('<IIHHH', data, ext)
            for i in range(count):
                attr = ext+start+stride*i
                name = unpack_from('<I',data,attr+4)[0]
                if name < len(ids) and ids[name] == 0x0101021b:
                    offsets.append(attr+16)
        pos += size
    assert len(offsets)==1
    assert unpack_from('<I',data,offsets[0])[0] in (29,31)
    pack_into('<I',data,offsets[0],32)
    return data

aapt = '/tmp/penlia-android/sdk/build-tools/36.0.0/aapt' if arm=='arm' else str(Path(__import__('os').environ['ANDROID_HOME'])/'build-tools/36.0.0/aapt')
table = subprocess.check_output([aapt,'dump','--values','resources',base],text=True)
mipmaps = {}
for role, entry in re.findall(r'resource 0x[0-9a-f]+ [^:]+:mipmap/(ic_launcher(?:_round|_foreground)?):[^\n]+\n\s+\(string8\) "(res/[^"]+\.webp)"',table):
    mipmaps[entry] = {'ic_launcher':icon,'ic_launcher_round':round_icon,'ic_launcher_foreground':adaptive}[role]
assert len(mipmaps)==15, len(mipmaps)

def replace_name(table):
    found = re.search(r'string/app_name: [^\n]+\n\s+\(string8\) "([^"]+)"',globals()['table'])
    assert found and found[1] in ('朋聊','朋聊 · Penlili'), found
    previous, updated = found[1], '原聊'
    def pool(value):
        raw=value.encode('utf-8')
        return bytes([len(value),len(raw)])+raw+b'\0'
    needle, replacement = pool(previous), pool(updated)
    assert table.count(needle)==1
    return table.replace(needle,replacement.ljust(len(needle),b'\0'),1)

with ZipFile(base) as before, ZipFile(output,'w') as after:
    scenes=[e.filename for e in before.infolist() if e.filename.startswith('res/') and e.filename.endswith('.html')]
    assert len(scenes)==1
    for entry in before.infolist():
        name=entry.filename
        if name.startswith('META-INF/') and name.endswith(('.SF','.RSA','.DSA','.EC','MANIFEST.MF')):
            continue
        data=before.read(entry)
        if name in mipmaps:
            with Image.open(BytesIO(data)) as src:
                size=src.size
            bitmap=BytesIO()
            mipmaps[name].resize(size,Image.Resampling.LANCZOS).save(bitmap,format='WEBP',lossless=True)
            data=bitmap.getvalue()
        elif name=='resources.arsc':
            data=replace_name(data)
        elif name=='AndroidManifest.xml':
            data=bump(data)
        elif name=='assets/index.android.bundle':
            new=Path('index.android.bundle').read_bytes()
            assert new[:12] == data[:12]
            data=new
        elif name==scenes[0]:
            data=Path('client/assets/penlili/mobile.html').read_bytes()
        elif name=='assets/app.config':
            config=json.loads(data)
            config['name']='原聊'
            config['android']['versionCode']=32
            data=json.dumps(config,ensure_ascii=False,separators=(',',':')).encode()
        after.writestr(entry,data)
