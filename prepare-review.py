from zipfile import ZipFile
from pathlib import Path

with ZipFile('pelili-arm64.apk') as arm, ZipFile('old/Penlili-x86_64.apk') as x86, ZipFile('review-unsigned.apk','w') as review:
    scene = [e.filename for e in x86.infolist() if e.filename.startswith('res/') and e.filename.endswith('.html')]
    assert len(scene)==1, scene
    bundle = arm.read('assets/index.android.bundle')
    assert bundle[:12]==x86.read('assets/index.android.bundle')[:12]
    for entry in x86.infolist():
        name=entry.filename
        if name.startswith('META-INF/') and name.endswith(('.SF','.RSA','.DSA','.EC','MANIFEST.MF')):
            continue
        replacement = {'assets/index.android.bundle': 'assets/index.android.bundle', scene[0]: 'res/e7.html'}.get(name)
        review.writestr(entry, arm.read(replacement) if replacement else x86.read(entry))
    review.writestr('assets/pelili/LICENSE.txt',arm.read('assets/pelili/LICENSE.txt'))
