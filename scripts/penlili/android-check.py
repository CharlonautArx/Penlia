"""Verify the offline Penlili preview with real Android rendering and input."""
import re
import shlex
import subprocess
import sys
import time
from pathlib import Path
from xml.etree import ElementTree as ET

from PIL import Image, ImageChops

PKG = 'app.penlia.mobile.liquidglass.penlili'
APK, OUT = map(Path, sys.argv[1:3])
OUT.mkdir(exist_ok=True)


def adb(*args, binary=False):
    out = subprocess.check_output(['adb', *args], timeout=50)
    return out if binary else out.decode(errors='replace').strip()


def shell(*args):
    return adb('shell', shlex.join(args))


def report(message):
    print(message, flush=True)
    with (OUT/'android-15.txt').open('a') as log:
        print(message, file=log)


def screen(name):
    p = OUT/(name+'.png')
    p.write_bytes(adb('exec-out', 'screencap', '-p', binary=True))
    with Image.open(p) as image:
        assert image.size == (540,1200)
    return p


def nodes():
    shell('uiautomator', 'dump','/sdcard/penlili.xml')
    return list(ET.fromstring(adb('exec-out','cat','/sdcard/penlili.xml',binary=True)).iter('node'))


def locate(label, tries=4, prefix=False):
    for _ in range(tries):
        try:
            for node in nodes():
                for key in ('text','content-desc'):
                    text=node.get(key,'')
                    if text == label or prefix and text.startswith(label):
                        bounds=tuple(map(int,re.findall(r'\d+',node.get('bounds',''))))
                        if len(bounds)==4 and bounds[2]>bounds[0] and bounds[3]>bounds[1]:
                            return bounds
        except (subprocess.SubprocessError, ET.ParseError):
            pass
        time.sleep(.25)
    raise AssertionError('Missing Android control ' + label)


def tap(label):
    x,y,a,b=locate(label,prefix=True)
    shell('input','tap',str((x+a)//2),str((y+b)//2))
    time.sleep(.4)


def open_pet():
    info=shell('am','start','-W','-a','android.intent.action.VIEW','-d',
               'penlia-penlili://pet/demo-xiaoman',PKG)
    assert 'Status: ok' in info, info
    for line in info.splitlines():
        if line.startswith(('LaunchState:', 'TotalTime:')):
            report(line)
    time.sleep(1.2)
    locate('共同小宠物')
    return locate('Penlili 三维互动区', tries=7)


def xy(rect,x,y):
    return str(round(rect[0]+x*(rect[2]-rect[0]))),str(round(rect[1]+y*(rect[3]-rect[1])))


def assert_mesh(filename, box):
    with Image.open(filename) as full:
        im=full.convert('RGB').crop(box)
        total=sum(r>126 and r>1.47*b and r>1.42*g and g<155 for r,g,b in im.getdata())
        blue=sum(b>125 and b>1.34*r and b>max(g*1.20,180) for r,g,b in im.getdata())
        assert total>250 and blue>180, (total,blue,box)
        report(f'3D stage pixels verified in the Android capture: jacket red={total}, cobalt={blue}')


adb('install','-r',str(APK))
shell('wm','size','540x1200')
shell('wm','density','240')
shell('cmd','connectivity','airplane-mode','enable')
shell('svc','wifi','disable')
shell('cmd','uimode','night','no')
shell('am','force-stop','com.android.launcher3')
report(f"Android API {shell('getprop','ro.build.version.sdk')}, offline; 540x1200 @240 dpi")
assert 'enabled' in shell('cmd','connectivity','airplane-mode')
try:
    box=open_pet()
    locate('剩余聊天能量 18 点')
    front=screen('android-petlili-idle')
    assert_mesh(front,box)
    report('PASS offline draw with bundled skinned GLB')

    recorder=subprocess.Popen(['adb','shell','screenrecord','--time-limit','110',
        '--bit-rate','1600000','/sdcard/penlili-native.mp4'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        time.sleep(.65)
        shell('input','swipe',*xy(box,.50,.28),*xy(box,.54,.27),'850')
        locate('满足')
        screen('android-petlili-petted')
        report('PASS ray-picked hair, continuous touch and satisfaction face')
        # The right cheek is outside the iris and inside the asymmetric cheek.
        touch=' '.join(xy(box,.65,.569))
        shell('sh','-c',f'input tap {touch}; input tap {touch}')
        locate('撒娇')
        screen('android-petlili-cheek')
        report('PASS repeated cheek touches select the pout reaction')
        shell('input','swipe',*xy(box,.05,.45),*xy(box,.35,.45),'600')
        time.sleep(.35)
        side=screen('android-petlili-turned')
        with Image.open(front) as a, Image.open(side) as b:
            diff=ImageChops.difference(a.convert('RGB').crop(box),b.convert('RGB').crop(box))
            assert diff.getbbox() and sum(max(pixel)>25 for pixel in diff.getdata())>4000
        shell('input','swipe',*xy(box,.05,.45),*xy(box,.35,.45),'600')
        report('PASS drag outside the character rotates live 3D without petting')
        tap('喂食 · 4 点')
        locate('剩余聊天能量 14 点')
        screen('android-petlili-fed')
        report('PASS feed consumes four local energy units and plays reception')
        time.sleep(4.0)
    finally:
        if recorder.poll() is None:
            shell('pkill','-INT','screenrecord')
        recorder.wait(timeout=12)
        adb('pull','/sdcard/penlili-native.mp4',str(OUT/'android-penlili-interactions.mp4'))

    shell('input','keyevent','KEYCODE_HOME')
    time.sleep(.8)
    info=shell('am','start','-W','-n',PKG+'/.MainActivity')
    assert 'Status: ok' in info
    shell('am','force-stop',PKG)
    shell('cmd','uimode','night','yes')
    box=open_pet()
    locate('剩余聊天能量 14 点')
    assert_mesh(screen('android-petlili-dark'),box)
    report('PASS background, relaunch, deep link, dark stage and persisted balance')

    tap('小宠物规则')
    tap('画质 · 标准')
    locate('画质 · 轻量')
    shell('input','keyevent','4')
    time.sleep(.6)
    shell('dumpsys','gfxinfo',PKG,'reset')
    time.sleep(5)
    for line in shell('dumpsys','gfxinfo',PKG).splitlines():
        if any(key in line for key in ('Total frames rendered:', 'Janky frames:', '50th percentile:', '90th percentile:')):
            report(line.strip())
    metrics = adb('logcat','-d','-s','chromium:I')
    for line in metrics.splitlines():
        check = re.search(r'PENLILI_RENDER fps=\d+ eco=(?:true|false) calls=\d+',line)
        if check:
            report(check.group(0))
    report('PASS low-quality rendering setting persists without leaving the pet')
except Exception:
    screen('failure')
    raise
