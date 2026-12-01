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
    return subprocess.check_output(['adb', *map(str,args)], timeout=65)

def shell(*args):
    return adb('shell', shlex.join(map(str,args))).decode(errors='replace')

def note(message):
    print(message, flush=True)
    with (out/'results.txt').open('a') as handle:
        print(message, file=handle)

def shot(name):
    (out/(name+'.png')).write_bytes(adb('exec-out','screencap','-p'))

def nodes():
    for attempt in range(3):
        try:
            subprocess.run(['adb', 'shell', 'uiautomator', 'dump', '--compressed', '/sdcard/qa.xml'],
                check=True, timeout=12, capture_output=True)
            return list(XML.fromstring(adb('exec-out', 'cat', '/sdcard/qa.xml')).iter('node'))
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, XML.ParseError):
            if attempt == 2:
                raise
            subprocess.run(['adb', 'shell', 'pkill', '-f', 'uiautomator dump'], capture_output=True, timeout=5)
            time.sleep(.5)

def labels(current=None):
    return [n.get('text','') or n.get('content-desc','') for n in current if n.get('text') or n.get('content-desc')] if current is not None else labels(nodes())

def matches(node,label):
    return any(value == label or value.startswith(label+'，') for value in (node.get('text',''), node.get('content-desc','')))

def find(label, tries=5, bounds=False):
    for _ in range(tries):
        current = nodes()
        for node in current:
            if matches(node,label):
                a,b,c,d = map(int,re.findall(r'\d+', node.get('bounds','')))
                if c-a>4 and d-b>4:
                    return (a,b,c,d) if bounds else ((a+c)//2,(b+d)//2)
        time.sleep(.22)
    raise AssertionError((label, labels(current)))

def swipe(down):
    a,b=(865,370) if down else (370,860)
    shell('input','swipe','270',a,'270',b,'415')

def scroll_to(label, direction=True, attempts=10):
    for _ in range(attempts):
        try:
            return find(label,1)
        except AssertionError:
            swipe(direction)
    return find(label,1)

def tap(label, scroll=False):
    shell('input','tap',*(scroll_to(label) if scroll else find(label)))
    time.sleep(.4)

def absent(*expected):
    current=nodes()
    assert not any(matches(item,label) for label in expected for item in current), (expected,labels(current))

def cold():
    shell('am','force-stop',PACKAGE)
    result=shell('am','start','-W','-n',PACKAGE+'/.MainActivity')
    assert 'Status: ok' in result,result
    find('搜索会话')

def back():
    shell('input','keyevent','KEYCODE_BACK')
    time.sleep(.4)

def ensure_votes():
    current=labels()
    assert any(re.fullmatch(r'\d{4}/\d{2}/\d{2} \d{2}:\d{2}', label) for label in current),current

try:
    shell('wm','density','240')
    shell('settings','put','system','font_scale','1.0')
    shell('cmd','connectivity','airplane-mode','enable')
    shell('svc','wifi','disable')
    assert shell('settings','get','global','airplane_mode_on').strip()=='1'
    assert 'Success' in adb('install','-g','before.apk').decode()
    cold()
    tap('阿竹')
    tap('消息')
    shell('input','text','UniaGatheringQA35')
    tap('发送')
    find('UniaGatheringQA35')
    assert 'Success' in adb('install','-r','after.apk').decode()
    cold()
    tap('阿竹')
    find('UniaGatheringQA35')
    back()
    tap('玩乐')
    together = find('一起',bounds=True)
    gathering = find('一键约局',bounds=True)
    assert abs((together[2]-together[0])-(gathering[2]-gathering[0])) <= 2,(together,gathering)
    ratio=(gathering[3]-gathering[1])/(together[3]-together[1])
    assert 0.57 <= ratio <= 0.76,(together,gathering,ratio)
    shot('01-play-gathering-entrance')
    note(f'PASS matching entry widths and Android height ratio {ratio:.3f}')
    tap('一键约局')
    find('心愿共振')
    find('邀请与消息')
    shot('03-gathering-hub')
    tap('发起约局')
    find('活动名称')
    absent('吃饭')
    shot('04-create-gathering')
    scroll_to('集合地点')
    tap('添加候选时间',scroll=True)
    scroll_to('预计时长（分钟，可稍后确定）')
    absent('见面地点')
    shot('05-create-candidate')
    tap('返回')
    tap('周末到河边喝杯咖啡',scroll=True)
    scroll_to('该时间方便（候选）')
    absent('有兴趣','还没决定','这次不方便','确认选择')
    ensure_votes()
    shot('06-anonymous-ballot')
    tap('该时间方便（候选）',scroll=True)
    tap('该时间不方便',scroll=True)
    tap('提交意向',scroll=True)
    scroll_to('结束投票')
    absent('提交意向','该时间方便（候选）')
    scroll_to('方便 0 票，不方便 1 票',False)
    shot('07-totals')
    tap('结束投票',scroll=True)
    confirm=scroll_to('确认选择',False,4)
    shot('08-ended-voting')
    shell('input','tap',*confirm)
    scroll_to('最终时间',False,4)
    absent('确认选择')
    shot('09-finalized-gathering')
    scroll_to('共享日历')
    shot('10-shared-calendar')
    tap('返回')
    tap('邀请与消息',scroll=True)
    find('约局时间已确定')
    shot('11-result-notification')
    cold()
    tap('玩乐')
    tap('一起')
    scroll_to('日常生活')
    tap('小游戏',scroll=True)
    find('小游戏')
    shot('02-games')
    note('PASS API 35 x86_64 Android, offline v33 → v35 update retains preexisting chat')
    note('PASS play and games navigation, gallery form, two-way ballot selector, single submission, tally, host finalization, calendar and notification')
except Exception as error:
    print('::error title=Android test step failed::'+repr(error).replace('%','%25').replace(chr(13),'%0D').replace(chr(10),'%0A')[:3200], flush=True)
    try:
        shot('failure')
        note(repr(error) + '\n' + str(labels()))
    except Exception:
        pass
    raise
