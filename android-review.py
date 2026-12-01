import re
import shlex
import subprocess
import tempfile
import time
from pathlib import Path
from xml.etree import ElementTree as XML
from PIL import Image, ImageChops, ImageOps, ImageStat

PACKAGE='app.penlia.mobile.liquidglass.penlili'
out=Path('evidence')
out.mkdir(exist_ok=True)
log=(out/'results.txt').open('w')

def adb(*args):
    return subprocess.check_output(['adb',*map(str,args)], timeout=65)

def shell(*args):
    return adb('shell',shlex.join(map(str,args))).decode(errors='replace')

def say(text):
    print(text,flush=True)
    print(text,file=log,flush=True)

def shot(name):
    p=out/(name+'.png')
    p.write_bytes(adb('exec-out','screencap','-p'))
    return p

def find(label, tries=5):
    for _ in range(tries):
        shell('uiautomator','dump','/sdcard/qa.xml')
        nodes=list(XML.fromstring(adb('exec-out','cat','/sdcard/qa.xml')).iter('node'))
        for node in nodes:
            if label in (node.get('text',''),node.get('content-desc','')) or node.get('content-desc','').startswith(label+'，'):
                a,b,c,d=map(int,re.findall(r'\d+',node.get('bounds','')))
                if c-a>4 and d-b>4:
                    return (a+c)//2,(b+d)//2
        time.sleep(.35)
    raise AssertionError((label,[n.get('text','') or n.get('content-desc','') for n in nodes][:60]))

def tap(label):
    shell('input','tap',*find(label))
    time.sleep(.35)

def start():
    result=shell('am','start','-W','-n',PACKAGE+'/.MainActivity')
    assert 'Status: ok' in result,result
    return re.search(r'TotalTime:\s*(\d+)',result)

def cold():
    shell('am','force-stop',PACKAGE)
    result=start()
    find('搜索会话')
    return int(result[1]) if result else None

def launcher(name):
    shell('am','force-stop',PACKAGE)
    intent=('-a','android.intent.action.MAIN','-c','android.intent.category.HOME')
    home=shell('cmd','package','resolve-activity','--brief',*intent).strip().splitlines()[-1].split('/')[0]
    shell('am','force-stop',home)
    shell('am','start','-W',*intent)
    time.sleep(1)
    for y in (1104,1020,975):
        shell('input','swipe',270,y,270,300,450)
        time.sleep(.7)
        try:
            x,y=find('原聊',tries=1)
            return shot(name),(x,y)
        except AssertionError:
            continue
    raise AssertionError('Could not open the launcher drawer')

def artwork(snapshot, xy):
    x,y=xy
    with Image.open(snapshot) as source:
        region=source.convert('RGB').crop((x-44,max(0,y-105),x+44,min(source.height,y+34)))
        pixels=[(i%region.width,i//region.width) for i,p in enumerate(region.getdata()) if max(p)-min(p)>32]
    assert len(pixels)>100, (snapshot,xy,len(pixels))
    l,t,r,b=min(x for x,y in pixels),min(y for x,y in pixels),max(x for x,y in pixels),max(y for x,y in pixels)
    return r-l+1,b-t+1

def capture_startup():
    shell('am','force-stop',PACKAGE)
    remote='/sdcard/unia-launch.mp4'
    recorder=subprocess.Popen(['adb','shell','screenrecord','--bit-rate','4000000','--time-limit','8',remote])
    time.sleep(.45)
    result=start()
    find('搜索会话')
    recorder.wait(timeout=15)
    video=out/'03-offline-cold-start.mp4'
    adb('pull',remote,video)
    with tempfile.TemporaryDirectory() as directory:
        frames=Path(directory)
        subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-i',str(video),'-vf','fps=20',str(frames/'frame-%03d.png')],timeout=35,check=True)
        original=Image.open('reference.jpg').convert('RGB')
        pixels=[(i%original.width,i//original.width) for i,p in enumerate(original.getdata()) if max(p)-min(p)>28]
        boxes=[]
        for lo,hi in ((0,original.height*2//3),(original.height*2//3,original.height)):
            band=[(x,y) for x,y in pixels if lo<=y<hi]
            boxes.append((min(x for x,y in band),min(y for x,y in band),max(x for x,y in band)+1,max(y for x,y in band)+1))
        samples=[]
        width,height=180,400
        for scale in (0.94,0.97,1,1.02):
            reference=ImageOps.contain(original,(round(width*scale),round(height*scale)),Image.Resampling.LANCZOS)
            for dy in range(-12,13,2):
                fields=[]
                x0=(width-reference.width)//2
                y0=(height-reference.height)//2+dy
                for box in boxes:
                    box=tuple(round(value*(reference.width/original.width if i%2==0 else reference.height/original.height)) for i,value in enumerate(box))
                    expected=reference.crop(box)
                    target=(box[0]+x0,box[1]+y0,box[2]+x0,box[3]+y0)
                    contrast=sum(ImageStat.Stat(ImageChops.difference(expected,Image.new('RGB',expected.size,'white'))).mean)
                    fields.append((expected,target,contrast))
                samples.append(fields)
        best=(float('inf'),None)
        for path in sorted(frames.glob('frame-*.png')):
            with Image.open(path) as frame:
                img=frame.convert('RGB').resize((width,height),Image.Resampling.LANCZOS)
                for fields in samples:
                    score=max(sum(ImageStat.Stat(ImageChops.difference(img.crop(box),ref)).mean)/contrast for ref,box,contrast in fields)
                    if score<best[0]: best=(score,path)
        assert best[1] and best[0]<.73,best
        (out/'04-offline-unia-launch.png').write_bytes(best[1].read_bytes())
        say(f'PASS original Unia logo and wordmark both match an offline Android startup frame (normalized error {best[0]:.3f})')
    return int(result[1]) if result else None

try:
    shell('settings','put','global','hide_error_dialogs','1')
    shell('wm','size','540x1200')
    shell('wm','density','240')
    shell('cmd','uimode','night','no')
    shell('cmd','connectivity','airplane-mode','enable')
    shell('svc','wifi','disable')
    assert shell('settings','get','global','airplane_mode_on').strip()=='1'
    assert 'Success' in adb('install','-g','before.apk').decode()
    cold()
    tap('阿竹')
    tap('消息')
    shell('input','text','UniaOfflineQA33')
    tap('发送')
    find('UniaOfflineQA33')
    shell('input','keyevent','KEYCODE_BACK')
    previous=[cold() for _ in range(3)]
    older,xy=launcher('01-v32-launcher')
    measure_old=artwork(older,xy)

    assert 'Success' in adb('install','-r','after.apk').decode()
    current=[cold() for _ in range(3)]
    say(f'Android -W TotalTime in ms, v32 {previous}, v33 {current}')
    tap('阿竹')
    find('UniaOfflineQA33')
    shot('05-chat-preserved-after-upgrade')
    say('PASS Android cover install retained the pre-upgrade local chat')
    capture_startup()
    newer,xy=launcher('02-v33-launcher')
    measure_new=artwork(newer,xy)
    assert all(b>a for a,b in zip(measure_old,measure_new)),(measure_old,measure_new)
    say(f'PASS launcher colored bounds {measure_old} -> {measure_new} px on Android')
except Exception:
    try: shot('failure')
    except Exception: pass
    raise
