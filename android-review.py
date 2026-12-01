import re
import shlex
import subprocess
import time
from pathlib import Path
from xml.etree import ElementTree as XML

PACKAGE='app.penlia.mobile.liquidglass.penlili'
out=Path('evidence')
out.mkdir(exist_ok=True)

def adb(*args):
    return subprocess.check_output(['adb',*map(str,args)], timeout=45)

def shell(*args):
    return adb('shell',shlex.join(map(str,args))).decode(errors='replace')

def shot(name):
    (out/(name+'.png')).write_bytes(adb('exec-out','screencap','-p'))

def find(label, tries=5, scroll=False):
    for _ in range(tries):
        shell('uiautomator','dump','/sdcard/review.xml')
        nodes=list(XML.fromstring(adb('exec-out','cat','/sdcard/review.xml')).iter('node'))
        for node in nodes:
            if label in (node.get('text',''),node.get('content-desc','')) or node.get('content-desc','').startswith(label+'，'):
                a,b,c,d=map(int,re.findall(r'\d+',node.get('bounds','')))
                if c-a>4 and d-b>4:
                    return ((a+c)//2,(b+d)//2)
        if scroll:
            shell('input','swipe',270,960,270,530,300)
        else:
            time.sleep(.4)
    raise AssertionError((label, [n.get('text','') or n.get('content-desc','') for n in nodes][:65]))

def tap(label, scroll=False):
    shell('input','tap',*find(label,scroll=scroll))
    time.sleep(.4)

def start():
    last=None
    for _ in range(3):
        assert 'Status: ok' in shell('am','start','-W','-n',PACKAGE+'/.MainActivity')
        try:
            find('搜索会话',tries=4)
            return
        except AssertionError as error:
            last=error
            shell('am','force-stop',PACKAGE)
    raise last

def pet():
    tap('小满')
    tap('共同小宠物')
    find('共同小宠物')

try:
    shell('settings','put','global','hide_error_dialogs','1')
    shell('wm','size','540x1200')
    shell('wm','density','240')
    shell('cmd','uimode','night','no')
    assert 'Success' in adb('install','-g','old.apk').decode()
    start()
    pet()
    find('pelili 三维互动区')
    tap('喂食 · 4 点',scroll=True)
    find('剩余聊天能量 14 点')
    shot('01-previous-pet-name-and-balance')
    shell('am','force-stop',PACKAGE)

    assert 'Success' in adb('install','-r','new.apk').decode()
    start()
    tap('好友')
    find('搜索好友')
    shot('03-unia-friend-search')
    tap('我的')
    shot('04-unia-account')
    tap('聊天')
    pet()
    find('Ulu 三维互动区')
    find('小澄')
    find('剩余聊天能量 14 点',scroll=True)
    shot('05-pet-data-preserved')
    print('PASS Android cover install, launcher label, renamed views and preserved pet data',flush=True)

    shell('am','force-stop',PACKAGE)
    assert 'Success' in shell('pm','clear',PACKAGE)
    start()
    pet()
    find('Ulu 三维互动区')
    find('Ulu')
    shot('06-ulu-default')
    print('PASS clean Android install and Ulu default',flush=True)
    shell('am','force-stop',PACKAGE)
    home=('-a','android.intent.action.MAIN','-c','android.intent.category.HOME')
    launcher=shell('cmd','package','resolve-activity','--brief',*home).strip().splitlines()[-1].split('/')[0]
    shell('am','force-stop',launcher)
    shell('am','start','-W',*home)
    time.sleep(1)
    for y in (1104,1020,975):
        shell('input','swipe',270,y,270,300,450)
        time.sleep(.9)
        try:
            find('原聊',tries=1)
            shot('02-unia-launcher')
            print('PASS Unia launcher icon and app name',flush=True)
            break
        except AssertionError:
            continue
    else:
        shell('input','keyevent','KEYCODE_ALL_APPS')
        try:
            find('原聊',tries=2)
            shot('02-unia-launcher')
            print('PASS Unia launcher icon and app name',flush=True)
        except AssertionError:
            shell('am','start','-W','-a','android.settings.APPLICATION_DETAILS_SETTINGS','-d','package:'+PACKAGE)
            find('原聊')
            shot('02-unia-android-app-info')
            print('PASS OS app-information icon and label; launcher screenshot unavailable',flush=True)

except Exception:
    shot('failure')
    raise
