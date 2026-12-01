from copy import copy
from pathlib import Path
from zipfile import ZipFile

x86=Path('old/Penlili-x86_64.apk')
for edition, arm in [('before','previous.apk'),('after','unia-arm64.apk')]:
    with ZipFile(arm) as portable, ZipFile(x86) as native, ZipFile(edition+'-unsigned.apk','w') as review:
        def package_resource(name):
            return name.startswith('res/') or name in (
                'AndroidManifest.xml','resources.arsc','assets/index.android.bundle','assets/app.config','assets/pelili/LICENSE.txt')
        for entry in native.infolist():
            name=entry.filename
            if package_resource(name) or name.startswith('META-INF/') and name.endswith(('.SF','.RSA','.DSA','.EC','MANIFEST.MF')):
                continue
            review.writestr(copy(entry),native.read(entry))
        for entry in portable.infolist():
            if package_resource(entry.filename):
                review.writestr(copy(entry),portable.read(entry))
        if edition=='after':
            Path('reference.jpg').write_bytes(portable.read('res/YP.jpg'))
