import math
import os
import struct
import threading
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

def inject_test_microphone(active, stopped, errors):
    # Google EmulatorController/AudioPacket protobuf fields. Only synthetic PCM is sent.
    import grpc

    def varint(value):
        data = bytearray()
        while value > 127:
            data.append((value & 127) | 128)
            value >>= 7
        data.append(value)
        return bytes(data)

    samples = 882
    silence = bytes(samples * 2)
    tone = struct.pack('<882h', *(int(14000 * math.sin(2 * math.pi * 500 * i / 44100)) for i in range(samples)))
    # 44.1 kHz, mono, signed 16-bit, real-time mode.
    fmt = b'\x08' + varint(44100) + b'\x18\x01\x20\x01'

    def packets():
        while not stopped.is_set():
            data = tone if active.is_set() else silence
            yield b'\x0a' + varint(len(fmt)) + fmt + b'\x10' + varint(time.time_ns() // 1000) + b'\x1a' + varint(len(data)) + data
            stopped.wait(.02)

    try:
        path = Path(os.environ.get('ANDROID_AVD_HOME', Path.home() / '.android' / 'avd')).parent
        candidates = list((Path.home() / '.android' / 'avd' / 'running').glob('pid_*.ini'))
        if os.environ.get('XDG_RUNTIME_DIR'):
            candidates += list((Path(os.environ['XDG_RUNTIME_DIR']) / 'avd' / 'running').glob('pid_*.ini'))
        candidates += list((path / 'avd' / 'running').glob('pid_*.ini'))
        token = None
        for candidate in candidates:
            config = dict(line.split('=', 1) for line in candidate.read_text().splitlines() if '=' in line)
            if config.get('grpc.port') == '8554' and config.get('grpc.token'):
                token = config['grpc.token']
        if not token:
            raise RuntimeError('Emulator microphone credential unavailable')
        with grpc.secure_channel('127.0.0.1:8554', grpc.local_channel_credentials()) as channel:
            grpc.channel_ready_future(channel).result(timeout=5)
            method = channel.stream_unary('/android.emulation.control.EmulatorController/injectAudio')
            method(packets(), metadata=(('authorization', 'Bearer ' + token),), timeout=100)
    except grpc.RpcError as error:
        errors.append(error.code().name)
    except Exception as error:
        errors.append(type(error).__name__)


try:
    assert 'Success' in adb('install','-g','review.apk').decode()
    adb('push','voice-touch.jar','/data/local/tmp/voice-touch.jar')
    shell('wm','size','540x1200')
    shell('wm','density','240')
    shell('cmd','uimode','night','no')
    shell('am','start','-W','-n',PACKAGE+'/.MainActivity')
    locate('搜索会话')
    tap('阿竹')
    x,y=locate('消息')
    mic_active, mic_stop, mic_errors = threading.Event(), threading.Event(), []
    mic_active.set()
    mic = threading.Thread(target=inject_test_microphone, args=(mic_active,mic_stop,mic_errors), daemon=True)
    mic.start()
    initial=count_voice(tree())
    shot('01-before-recording')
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
    report('PASS moving from the editor to the cancel target added no voice bubble.')

    for milliseconds in (455, 490, 520):
        before = count_voice(tree())
        x,y=locate('消息')
        assert touch((x,y), (x,y,milliseconds)).wait(timeout=12)==0
        for sample in range(4):
            shot(f'short-{milliseconds}-{sample}')
            time.sleep(.09)
        time.sleep(.8)
        nodes=tree()
        no_status(nodes)
        report(f'SHORT {milliseconds} ms scheduled hold: visible voice count {before} -> {count_voice(nodes)}; no lingering notice.')
    shot('11-short-voice-cleared')
    mic_stop.set()
    mic.join(3)
    assert not mic_errors, mic_errors
except Exception:
    shot('failure')
    raise
