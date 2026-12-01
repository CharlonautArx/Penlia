from pathlib import Path
from zipfile import ZipFile
from subprocess import check_call

scene = Path('client/assets/penlili/mobile.html')
scene.parent.mkdir(parents=True)
with ZipFile('unia-arm64.apk') as arm:
    Path('index.android.bundle').write_bytes(arm.read('assets/index.android.bundle'))
    scene.write_bytes(arm.read('res/e7.html'))
check_call(['python3','repackage.py','old/Penlili-x86_64.apk','new-unsigned.apk','x86'])

with ZipFile('previous-arm64.apk') as arm, ZipFile('old/Penlili-x86_64.apk') as x86, ZipFile('old-unsigned.apk','w') as old:
    scenes=[e.filename for e in x86.infolist() if e.filename.startswith('res/') and e.filename.endswith('.html')]
    assert len(scenes)==1
    for entry in x86.infolist():
        name=entry.filename
        if name.startswith('META-INF/') and name.endswith(('.SF','.RSA','.DSA','.EC','MANIFEST.MF')):
            continue
        replacement={'assets/index.android.bundle':'assets/index.android.bundle',scenes[0]:'res/e7.html'}.get(name)
        old.writestr(entry,arm.read(replacement) if replacement else x86.read(entry))
