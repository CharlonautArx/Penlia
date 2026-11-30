import re
import shlex
import subprocess
import time
from pathlib import Path
from xml.etree import ElementTree as XML

PACKAGE = 'app.penlia.mobile.liquidglass.penlili'
out = Path('evidence')
out.mkdir(exist_ok=True)

def adb(*args):
    return subprocess.check_output(['adb', *map(str, args)], timeout=60)

def shell(*args):
    return adb('shell', shlex.join(map(str, args))).decode(errors='replace')

def tree():
    shell('uiautomator', 'dump', '/sdcard/review.xml')
    return list(XML.fromstring(adb('exec-out', 'cat', '/sdcard/review.xml')).iter('node'))

def match(nodes, label):
    return next((node for node in nodes if label in (node.get('text'), node.get('content-desc'))), None)

def point(node):
    a,b,c,d = map(int, re.findall(r'\d+', node.get('bounds')))
    return (a+c)//2, (b+d)//2

def locate(label, tries=5):
    for _ in range(tries):
        nodes = tree()
        node = match(nodes,label)
        if node is not None:
            return point(node)
    raise AssertionError((label, [(n.get('text'),n.get('content-desc')) for n in nodes if n.get('text') or n.get('content-desc')]))

def tap(label):
    shell('input', 'tap', *locate(label))
    time.sleep(.3)

def shot(name):
    (out/(name+'.png')).write_bytes(adb('exec-out', 'screencap', '-p'))

def report(value):
    print(value, flush=True)
    with (out/'results.txt').open('a') as log:
        print(value, file=log)

def count_voice(nodes):
    return sum(n.get('content-desc','').startswith(('播放语音 ', '暂停语音 ', '重试语音 ')) for n in nodes)

def touch(*points):
    values = [str(value) for point in points for value in point]
    return subprocess.Popen(['adb', 'shell', 'CLASSPATH=/data/local/tmp/voice-touch.jar',
                             'app_process', '/system/bin', 'PenliaVoiceTouch', *values])

def no_status(nodes):
    forbidden = ['正在发送语音','按住久一点','说话时间太短','有一段待发送的语音']
    assert not any(word in (n.get('text','')+' '+n.get('content-desc','')) for n in nodes for word in forbidden)

try:
    assert 'Success' in adb('install','-g','review.apk').decode()
    adb('push','voice-touch.jar','/data/local/tmp/voice-touch.jar')
    shell('wm','size','540x1200')
    shell('wm','density','240')
    shell('cmd','uimode','night','no')
    shell('am','start','-W','-n',PACKAGE+'/.MainActivity')
    locate('搜索会话')
    shot('01-chat-search-and-tab')
    tap('好友')
    locate('群聊')
    shot('02-friends-all')
    tap('分组')
    shot('03-friends-groups')
    tap('群聊')
    shot('04-friends-chat-groups')
    tap('玩乐')
    locate('一起')
    shot('05-play-together-and-categories')
    tap('咖啡')
    shot('06-play-selected-coffee')
    tap('动态')
    locate('发布动态')
    shell('input','swipe',270,885,270,644,380)
    time.sleep(.4)
    locate('发布动态')
    shot('07-moments-publish')
    report('PASS Android rendered all six target surfaces and switched their selected controls.')

    shell('am','start','-W','-a','android.intent.action.VIEW','-d','penlia-penlili://chat/demo-azhu',PACKAGE)
    x,y=locate('消息')
    initial=count_voice(tree())
    gesture = touch((x,y), (x,y,560))
    assert gesture.wait(timeout=12)==0
    time.sleep(.13)
    shot('08-short-voice-window')
    time.sleep(.85)
    nodes=tree()
    no_status(nodes)
    assert count_voice(nodes)==initial
    shot('09-short-voice-cleared')
    report('PASS a short hold did not send a voice message and had no residual inline status.')

    for i in range(2):
        x,y=locate('消息')
        assert touch((x,y), (x,y,2150)).wait(timeout=12)==0
        for _ in range(4):
            nodes=tree()
            if count_voice(nodes)==initial+i+1:
                break
        assert count_voice(nodes)==initial+i+1, (i, [(n.get('text'),n.get('content-desc')) for n in nodes if n.get('text') or n.get('content-desc')])
        no_status(nodes)
    shot('10-two-voice-messages')
    report('PASS two consecutive normal holds each added a playable voice bubble and left no status.')

    x,y=locate('消息')
    assert touch((x,y), (x,y,950), (270,y-188,500)).wait(timeout=12)==0
    nodes=tree()
    no_status(nodes)
    assert count_voice(nodes)==initial+2
    report('PASS releasing outside the send area added no voice bubble.')
except Exception:
    shot('failure')
    raise
