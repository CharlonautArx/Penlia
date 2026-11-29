"""Review the isolated Release with real Android UI, screenshot and HWUI evidence."""
import contextlib
import json
import sqlite3
from urllib.parse import unquote
from pathlib import Path
import os
import math
import struct
import threading
import re
import shlex
import subprocess
import sys
import tempfile
import time
from xml.etree import ElementTree
from hashlib import sha256
from PIL import ImageDraw
from PIL import Image, ImageChops, ImageOps, ImageStat

APK, OUT = Path(sys.argv[1]), Path(sys.argv[2])
PKG = 'app.penlia.mobile.liquidglass.targeted'
BASE = 'app.penlia.mobile.liquidglass.depth'
ORIGINAL = 'app.penlia.mobile.preview'
API = int(subprocess.check_output(['adb','shell','getprop','ro.build.version.sdk'],text=True).strip())
OUT.mkdir(exist_ok=True)
errors = []


def adb(*args, binary=False):
    result = subprocess.run(['adb', *args], capture_output=True, check=True, timeout=45)
    return result.stdout if binary else result.stdout.decode(errors='replace').strip()


def shell(*args):
    return adb('shell', shlex.join(args))


def log(value):
    with (OUT / 'checks.txt').open('a') as report:
        print(value, file=report)
    print(value, flush=True)


def screen(name):
    file = OUT / (name + '.png')
    file.write_bytes(adb('exec-out', 'screencap', '-p', binary=True))
    with Image.open(file) as image:
        assert image.size == (540, 1200)


def nodes():
    if 'dumped to' not in shell('uiautomator', 'dump', '/sdcard/glass.xml'):
        raise ValueError('UI tree unavailable')
    tree = list(ElementTree.fromstring(adb('exec-out', 'cat', '/sdcard/glass.xml', binary=True)).iter('node'))
    if any("Quickstep isn't responding" in node.get('text', '') for node in tree):
        log('System launcher Quickstep ANR detected; restarting only com.android.launcher3')
        shell('am', 'force-stop', 'com.android.launcher3')
        raise ValueError('Quickstep system dialog cleared')
    return tree


def find(label=None, kind=None, tries=3, prefix=False, resource_suffix=False):
    for _ in range(tries):
        try:
            for node in nodes():
                if kind and node.get('class') != kind:
                    continue
                values = [node.get('text', ''), node.get('content-desc', ''), node.get('resource-id', '')]
                if label and not any(v == label or v.startswith(label + '，') or (prefix and v.startswith(label)) or (resource_suffix and v.endswith('/' + label)) for v in values):
                    continue
                box = [int(n) for n in re.findall(r'\d+', node.get('bounds', ''))]
                if len(box) == 4 and box[0] < box[2] and box[1] < box[3]:
                    return (box[0]+box[2])//2, (box[1]+box[3])//2
        except (ValueError, subprocess.SubprocessError, ElementTree.ParseError):
            pass
        time.sleep(.35)
    raise AssertionError('Visible control: ' + str(label or kind))


def tap(label=None, **kwargs):
    x, y = find(label, **kwargs)
    shell('input', 'tap', str(x), str(y))
    time.sleep(.4)


def route(path, package=PKG):
    result = shell('am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', ('penlia-liquid-depth://' if package == BASE else 'penlia-liquid-targeted://') + path, package)
    assert 'Status: ok' in result and 'Error:' not in result
    time.sleep(.8)


def back():
    shell('input', 'keyevent', '4')
    time.sleep(.5)


def swipe(y_from, y_to, ms=500):
    shell('input', 'swipe', '260', str(y_from), '260', str(y_to), str(ms))


@contextlib.contextmanager
def record(name):
    path = '/sdcard/' + name + '.mp4'
    p = subprocess.Popen(['adb','shell','screenrecord','--time-limit','150','--bit-rate','1600000',path],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(.8)
    try:
        yield
    finally:
        if p.poll() is None:
            shell('pkill', '-INT', 'screenrecord')
        p.wait(timeout=12)
        adb('pull', path, str(OUT / (name + '.mp4')))


def check(name, test):
    try:
        test()
        log('PASS ' + name)
    except Exception as error:
        errors.append(name)
        log('INCOMPLETE ' + name + ' ' + str(error)[:160])
        screen('incomplete-' + name)


def launch():
    info = shell('am', 'start', '-W', '-n', PKG + '/.MainActivity')
    assert 'Status: ok' in info
    for line in info.splitlines():
        if line.startswith(('LaunchState:', 'TotalTime:')):
            log(line)
    find('搜索会话')
    find('玩乐')
    screen('01-inbox')


def compare(left, right, name):
    with Image.open(OUT / (left + '.png')) as a, Image.open(OUT / (right + '.png')) as b:
        image = Image.new('RGB', (1104,1224), 'white')
        image.paste(a,(0,24))
        image.paste(b,(564,24))
        draw = ImageDraw.Draw(image)
        draw.text((8,4),'Depth baseline',fill='#222222')
        draw.text((572,4),'Targeted preview',fill='#222222')
        image.save(OUT/(name+'.png'))


def separate_installs():
    packages = shell('pm','list','packages','-U')
    uids = set()
    for app in (BASE, PKG, ORIGINAL):
        uid = re.search(r'package:' + re.escape(app) + r' uid:(\d+)', packages)
        assert uid and 'dataDir=/data/user/0/' + app in shell('dumpsys','package',app)
        uids.add(uid[1])
    assert len(uids) == 3


def protection():
    route('chat-settings/demo-xiaoman', BASE)
    x,y = find('消息免打扰', kind='android.widget.Switch')
    screen('baseline-switch')
    route('chat-settings/demo-xiaoman')
    assert find('消息免打扰', kind='android.widget.Switch') == (x,y)
    screen('targeted-switch')
    with Image.open(OUT/'baseline-switch.png') as one, Image.open(OUT/'targeted-switch.png') as two:
        box = (x-33,y-23,x+33,y+23)
        assert not ImageChops.difference(one.crop(box).convert('RGB'),two.crop(box).convert('RGB')).getbbox()
    route('', BASE)
    find('搜索会话')
    screen('baseline-inbox')
    route('')
    find('搜索会话')
    screen('targeted-inbox')
    with Image.open(OUT/'baseline-inbox.png') as one, Image.open(OUT/'targeted-inbox.png') as two:
        box = (0,1089,540,1161)
        diff = ImageChops.difference(one.crop(box).convert('RGB'),two.crop(box).convert('RGB')).getbbox()
        log('Dock crop difference (unread mark recolored) ' + str(diff))
        assert not diff or diff[2] <= 108
    with Image.open(OUT/'targeted-inbox.png') as image:
        assert (255,107,112) in image.convert('RGB').crop((360,110,540,1000)).getdata(), 'unread red not found'
    compare('baseline-inbox','targeted-inbox','inbox-comparison')


def surfaces():
    route('chat/demo-xiaoman', BASE)
    find('表情')
    screen('baseline-peer')
    route('chat/demo-xiaoman')
    find('表情')
    screen('targeted-peer')
    compare('baseline-peer','targeted-peer','peer-comparison')
    tap('表情')
    find('大哭')
    back()
    route('group/preview-weekend', BASE)
    find('表情')
    screen('baseline-group')
    route('group/preview-weekend')
    find('表情')
    tap(kind='android.widget.EditText')
    shell('input', 'text','Hello')
    tap('发送')
    find('Hello')
    screen('targeted-group')
    compare('baseline-group','targeted-group','group-comparison')
    tap('更多群消息选项')
    find('更多群消息选项')
    back()
    route('life/moment/00000000-0000-4000-8000-000000000021')
    find('评论内容', kind='android.widget.EditText')
    swipe(855,420)
    screen('comments-glass')
    tap('评论内容', kind='android.widget.EditText')
    assert re.search(r'mInputShown=true|mIsInputViewShown=true', shell('dumpsys','input_method'))
    screen('comments-keyboard')
    back()
    route('moments', BASE)
    tap('发布动态')
    find('选择发布方式')
    screen('baseline-publish')
    back()
    route('moments')
    tap('发布动态')
    find('选择发布方式')
    screen('targeted-publish')
    compare('baseline-publish','targeted-publish','publish-comparison')
    back()
    route('life/timeline/demo-xiaoman', BASE)
    find('小满')
    screen('baseline-friend-cover')
    route('life/timeline/demo-xiaoman')
    find('小满')
    screen('targeted-friend-cover')
    compare('baseline-friend-cover','targeted-friend-cover','friend-cover-comparison')
    swipe(270,555,380)
    screen('friend-cover-after-pull')


def calls():
    with record('call-history'):
        route('peer-call?peer=demo-xiaoman&kind=voice')
        tap('挂断')
        route('chat/demo-xiaoman')
        find('已取消')
        screen('voice-history')
        route('peer-call?peer=demo-xiaoman&kind=video')
        tap('模拟对方接听')
        find('模拟通话中', prefix=True)
        time.sleep(2)
        tap('挂断')
        route('chat/demo-xiaoman')
        find('通话时长', prefix=True)
        screen('video-history')
        route('peer-call?peer=demo-xiaoman&kind=voice&incoming=1')
        tap('挂断')
        route('chat/demo-xiaoman')
        find('已拒绝')
        shell('am','force-stop',PKG)
        route('chat/demo-xiaoman')
        find('已拒绝')
        find('通话时长', prefix=True)
        assert sum(node.get('text','').startswith('通话时长') for node in nodes()) == 1
        screen('call-history-reopened')


def inbox_controls():
    labels = {'置顶', '标为未读', '标为已读', '取消置顶', '不显示'}
    return labels.intersection({node.get('content-desc') for node in nodes()})


def swipe_thread():
    _, y = find('小满')
    for ms in ('400', '220', '600'):
        shell('input', 'swipe', '465', str(y), '105', str(y), ms)
        try:
            find('不显示', tries=1)
            return
        except AssertionError:
            continue
    raise AssertionError(f'No swipe actions on the 小满 row at y={y}')


def cycle_tabs():
    positions = {label: find(label) for label in ('聊天', '好友', '玩乐', '动态', '我的')}
    for label in ('动态', '聊天', '好友', '玩乐', '动态', '我的', '聊天', '动态', '聊天'):
        x, y = positions[label]
        shell('input', 'tap', str(x), str(y))
        time.sleep(.14)
    find('搜索会话')


def verify_swipe():
    assert not inbox_controls()
    with record('tab-switches'):
        cycle_tabs()
        assert not inbox_controls()
        swipe_thread()
        screen('swipe-open')
        tap('动态')
        tap('聊天')
        assert not inbox_controls()
        screen('swipe-return-closed')
        swipe_thread()
        tap('置顶')
        find('小满，置顶', prefix=True)
        swipe_thread()
        tap('标为未读')
        find('小满，置顶，已标为未读', prefix=True)
        swipe_thread()
        tap('不显示')
        assert not any(n.get('content-desc', '').startswith('小满，') for n in nodes())
        tap('搜索会话')
        shell('input', 'text', 'xiaoman')
        tap('恢复显示')
        find('小满')


def pixels(name, colors):
    screen(name)
    with Image.open(OUT / (name + '.png')) as image:
        counts = dict((rgb, total) for total, rgb in image.convert('RGB').crop((10, 150, 530, 1040)).getcolors(540 * 1200))
    for color, threshold in colors:
        assert counts.get(color, 0) >= threshold, f'{name}: {color} pixel count {counts.get(color, 0)}'


def verify_light_colors():
    route('chat/demo-xiaoman')
    find('表情')
    pixels('fixed-peer-light', [((241, 241, 241), 5000), ((161, 228, 253), 3000), ((255, 255, 255), 3000)])
    route('group/preview-weekend')
    find('周末去河边走走？')
    tap('群消息', kind='android.widget.EditText')
    shell('input', 'text', 'Release')
    tap('发送')
    find('Release')
    shell('input', 'keyevent', '4')
    time.sleep(.5)
    pixels('fixed-group-light', [((241, 241, 241), 5000), ((161, 228, 253), 500), ((255, 255, 255), 1000)])


def set_baseline_wallpaper():
    wallpaper = OUT.parent / 'wallpaper-fixture.jpg'
    Image.new('RGB', (700, 1500), '#C6A45A').save(wallpaper, quality=95)
    location = '/sdcard/Pictures/Wallpaper-test.jpg'
    adb('push', str(wallpaper), location)
    shell('am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', 'file://' + location)
    route('chat-background?peer=demo-azhu&currentOnly=1')
    tap('从手机相册选择')
    for node in nodes():
        if not node.get('resource-id', '').endswith(('/icon_thumbnail', '/thumbnail')):
            continue
        left, top, right, bottom = map(int, re.findall(r'\d+', node.attrib['bounds']))
        if left < right and top < bottom:
            shell('input', 'tap', str((left+right)//2), str((top+bottom)//2))
            break
    else:
        raise AssertionError('Wallpaper test photo is missing from the system picker')
    tap('完成', tries=6)
    tap('应用到当前聊天', tries=6)
    find('已应用到当前聊天。', tries=6)


def verify_wallpaper():
    route('chat/demo-azhu')
    find('表情')
    screen('custom-wallpaper-after-update')
    with Image.open(OUT / 'custom-wallpaper-after-update.png') as image:
        r, g, b = image.convert('RGB').getpixel((20, 650))
        assert abs(r - 198) <= 4 and abs(g - 164) <= 4 and abs(b - 90) <= 4, (r, g, b)


def dark_sample(name):
    shell('cmd', 'uimode', 'night', 'yes')
    shell('am', 'force-stop', PKG)
    route('chat/demo-xiaoman')
    find('表情')
    pixels(name, [((20, 21, 26), 5000), ((110, 207, 249), 3000)])
    shell('cmd', 'uimode', 'night', 'no')
    shell('am', 'force-stop', PKG)


def select_startup_frame(video, directory):
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', str(video),
         str(directory / 'frame-%04d.png')], check=True, timeout=60)
    filenames = sorted(directory.glob('frame-*.png'))
    assert filenames, 'No emulator video frames'
    with Image.open(filenames[0]) as first:
        size = (first.width // 3, first.height // 3)
    reference = ImageOps.contain(Image.open('assets/startup/penlia_new_splash.jpg').convert('RGB'), size, Image.Resampling.LANCZOS)
    left = (size[0] - reference.width) // 2
    top = (size[1] - reference.height) // 2
    regions = [(370, 850, 935, 1335), (500, 2230, 755, 2360)]
    templates = []
    for shift in range(-10, 11, 2):
        boxes = []
        for x1, y1, x2, y2 in regions:
            box = (round(x1 * reference.width / 1256), round(y1 * reference.height / 2760),
                   round(x2 * reference.width / 1256), round(y2 * reference.height / 2760))
            screen_box = (box[0] + left, box[1] + top + shift, box[2] + left, box[3] + top + shift)
            patch = reference.crop(box)
            blank = Image.new('RGB', patch.size, 'white')
            contrast = sum(ImageStat.Stat(ImageChops.difference(patch, blank)).mean)
            boxes.append((screen_box, patch, contrast))
        templates.append(boxes)
    best = (float('inf'), None)
    for filename in filenames:
        with Image.open(filename) as frame:
            thumbnail = frame.convert('RGB').resize(size, Image.Resampling.LANCZOS)
        for boxes in templates:
            scores = [sum(ImageStat.Stat(ImageChops.difference(thumbnail.crop(box), patch)).mean) / contrast
                      for box, patch, contrast in boxes]
            best = min(best, (max(scores), filename), key=lambda match: match[0])
    error, filename = best
    assert error < 0.8, f'Full splash artwork and wordmark did not both match. Error {error:.3f}'
    (OUT / 'android-offline-startup.png').write_bytes(filename.read_bytes())
    log(f'PASS logo and wordmark both visible on real startup frame (normalized error {error:.3f})')

def launcher_snapshot(name):
    home = ('-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.HOME')
    launcher = shell('cmd', 'package', 'resolve-activity', '--brief', *home).splitlines()[-1].split('/')[0]
    shell('am', 'force-stop', launcher)
    shell('am', 'start', '-W', *home)
    time.sleep(1)
    swipe(1104, 300, 450)
    time.sleep(1)
    for _ in range(5):
        try:
            position = find('朋聊', tries=1)
            break
        except AssertionError:
            swipe(972, 444, 420)
            time.sleep(.6)
    else:
        raise AssertionError('The launcher does not show 朋聊')
    screen(name)
    return launcher, position


def verify_branding():
    launcher, _ = launcher_snapshot('android-launcher')
    shell('am', 'force-stop', launcher)
    shell('am', 'force-stop', PKG)
    with record('android-offline-cold-start'):
        launch()
    with tempfile.TemporaryDirectory() as frames:
        select_startup_frame(OUT / 'android-offline-cold-start.mp4', Path(frames))


def launcher_comparison():
    shell('wm', 'size', '540x1200')
    shell('wm', 'density', '240')
    shell('cmd', 'uimode', 'night', 'no')
    shell('cmd', 'connectivity', 'airplane-mode', 'enable')
    shell('svc', 'wifi', 'disable')
    shell('settings', 'put', 'global', 'hide_error_dialogs', '1')
    _, before = capture_installed_launcher('launcher-baseline/Penlia-x86_64.apk', 'launcher-before')
    _, after = capture_installed_launcher(APK, 'launcher-after')
    assert before == after, 'The launcher placed the icons in different grid cells'
    x, y = before
    box = (x - 46, y - 76, x + 46, y + 28)
    with Image.open(OUT / 'launcher-before.png') as original, Image.open(OUT / 'launcher-after.png') as updated:
        bounds = [artwork_bounds(image.convert('RGB').crop(box)) for image in (original, updated)]
        pairs = Image.new('RGB', (original.width * 2, original.height + 28), 'white')
        pairs.paste(original, (0, 28))
        pairs.paste(updated, (original.width, 28))
        draw = ImageDraw.Draw(pairs)
        draw.text((14, 7), '0.1.14 before', fill='#222222')
        draw.text((original.width + 14, 7), 'Artwork +15.8%', fill='#222222')
        pairs.save(OUT / 'launcher-comparison.png')
    widths = [right - left + 1 for left, _, right, _ in bounds]
    heights = [bottom - top + 1 for _, top, _, bottom in bounds]
    log(f'Launcher artwork before {widths[0]}x{heights[0]} px, after {widths[1]}x{heights[1]} px')
    assert all(1.1 <= new / old <= 1.24 for old, new in zip((widths[0], heights[0]), (widths[1], heights[1]))), bounds
    verify_branding()
    log('PASS launcher artwork enlarged on Android API ' + str(API))


def capture_installed_launcher(apk, name):
    adb('install', '-r', str(apk))
    return launcher_snapshot(name)


def artwork_bounds(image):
    # Ignore white, neutral system surfaces and the black app name.
    pixels = image.load()
    points = [(x, y) for y in range(image.height) for x in range(image.width)
              if max(pixels[x, y]) - min(pixels[x, y]) >= 36]
    assert points, 'No colored artwork in the launcher icon'
    xs, ys = zip(*points)
    return min(xs), min(ys), max(xs), max(ys)


def chat_review():
    adb('install', '-r', 'chat-baseline/Penlia-x86_64.apk')
    shell('wm', 'size', '540x1200')
    shell('wm', 'density', '240')
    shell('cmd', 'uimode', 'night', 'no')
    shell('settings', 'put', 'global', 'hide_error_dialogs', '1')
    shell('cmd', 'connectivity', 'airplane-mode', 'enable')
    shell('svc', 'wifi', 'disable')
    shell('am', 'force-stop', 'com.android.launcher3')
    log(f'Android API {API}; airplane mode; 540x1200 / 240dpi')
    log('Artifact SHA-256 ' + sha256(APK.read_bytes()).hexdigest())
    check('baseline-cold-start', launch)
    with record('baseline-tab-switches'):
        check('baseline-tab-cycle', cycle_tabs)
    with record('baseline-swipe'):
        try:
            swipe_thread()
            screen('baseline-swipe-open')
            log('Baseline swipe opens with the same emulator gesture')
        except AssertionError as error:
            log('Baseline swipe not opened: ' + str(error))
    route('chat/demo-xiaoman')
    screen('baseline-peer-light')
    check('baseline-dark-appearance', lambda: dark_sample('baseline-peer-dark'))
    check('set-custom-wallpaper-on-baseline', set_baseline_wallpaper)
    adb('install', '-r', str(APK))
    if Path('assets/startup/penlia_new_splash.jpg').exists():
        check('new-launcher-and-offline-startup-artwork', verify_branding)
    check('fixed-cold-start', launch)
    check('light-peer-and-group-exact-pixels', verify_light_colors)
    check('custom-wallpaper-retained-on-upgrade', verify_wallpaper)
    check('dark-appearance-retained', lambda: dark_sample('fixed-peer-dark'))
    route('')
    check('tab-cycle-swipe-and-three-actions', verify_swipe)
    if errors:
        raise SystemExit('Incomplete: ' + ', '.join(errors))


def voice_touch(points, canceled=False):
    flat = [str(value) for point in points for value in point]
    if canceled:
        flat.append('cancel')
    return subprocess.Popen(['adb', 'shell', 'CLASSPATH=/data/local/tmp/voice-touch.jar',
                             'app_process', '/system/bin', 'PenliaVoiceTouch', *flat])


def voice_action_labels():
    for attempt in range(3):
        try:
            return [node.get('content-desc', '') for node in nodes()
                    if node.get('content-desc', '').startswith(('播放语音 ', '暂停语音 ', '重试语音 '))]
        except (ValueError, subprocess.SubprocessError, ElementTree.ParseError):
            if attempt == 2:
                raise
            time.sleep(.45)


def assert_no_voice():
    assert not voice_action_labels(), 'A canceled recording produced a voice bubble'


def app_audio_playing():
    uid = re.search(r'uid:(\d+)', shell('pm', 'list', 'packages', '-U', PKG)).group(1)
    state = shell('dumpsys', 'audio')
    return any('state:started' in line.lower() and re.search(r'(?:^|\D)' + uid + r'(?:\D|$)', line)
               for line in state.splitlines())


def wait_for_playing(expected):
    for _ in range(8):
        if app_audio_playing() == expected:
            return
        time.sleep(.25)
    raise AssertionError(f'Android audio subsystem expected playing={expected}')


def voice_playback(replay=True, label='播放语音 '):
    x, y = find(label, prefix=label.endswith(' '))
    shell('input', 'tap', str(x), str(y))
    wait_for_playing(True)
    time.sleep(.45)
    screen('playing-voice' if replay else 'playing-voice-reopened')
    if replay:
        shell('input', 'tap', str(x), str(y))
        wait_for_playing(False)
        shell('input', 'tap', str(x), str(y))
        wait_for_playing(True)
        time.sleep(.45)
        screen('voice-replayed')
    log('Android audio subsystem confirmed the voice playback state')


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


def waveform_pixels(name, y):
    with Image.open(OUT / (name + '.png')) as image:
        pixels = image.convert('RGB').crop((173, y - 22, 367, y + 22)).getdata()
        return sum(1 for red, green, blue in pixels if red < 130 and blue - red > 48 and blue - green > 15)


def voice_review():
    adb('install', '-r', str(APK))
    adb('push', str(Path(os.environ['RUNNER_TEMP']) / 'voice-touch.jar'), '/data/local/tmp/voice-touch.jar')
    shell('wm', 'size', '540x1200')
    shell('wm', 'density', '240')
    shell('cmd', 'uimode', 'night', 'no')
    shell('cmd', 'connectivity', 'airplane-mode', 'enable')
    shell('svc', 'wifi', 'disable')
    shell('settings', 'put', 'global', 'hide_error_dialogs', '1')
    shell('am', 'force-stop', 'com.android.launcher3')
    log(f'Android API {API}; offline; 540x1200 / 240dpi')
    log('Artifact SHA-256 ' + sha256(APK.read_bytes()).hexdigest())
    micron = threading.Event()
    mic_done = threading.Event()
    mic_errors = []
    mic_thread = None
    try:
        launch()
        route('chat/demo-azhu')
        editor = find('消息', kind='android.widget.EditText')
        screen('01-voice-idle')
        shell('pm', 'revoke', PKG, 'android.permission.RECORD_AUDIO')
        shell('pm', 'clear-permission-flags', PKG, 'android.permission.RECORD_AUDIO', 'user-set', 'user-fixed')
        launch()
        route('chat/demo-azhu')
        editor = find('消息', kind='android.widget.EditText')
        def permission_denial():
            with record('02-voice-permission'):
                touch = voice_touch([editor, (*editor, 1150)])
                assert touch.wait(timeout=12) == 0
                screen('02-voice-permission')
                find('permission_allow_foreground_only_button', resource_suffix=True)
                tap('permission_deny_button', resource_suffix=True)
                assert_no_voice()
        check('voice-permission-denial', permission_denial)
        shell('pm', 'grant', PKG, 'android.permission.RECORD_AUDIO')
        shell('am', 'force-stop', PKG)
        launch()
        route('chat/demo-azhu')
        editor = find('消息', kind='android.widget.EditText')
        cancel = (270, editor[1] - 188)
        shell('dumpsys', 'gfxinfo', PKG, 'reset')

        def cancel_recording():
            touch = voice_touch([editor, (*editor, 1200), (*cancel, 800)])
            assert touch.wait(timeout=12) == 0
            time.sleep(.6)
            assert_no_voice()
            touch = voice_touch([editor, (*editor, 900), (417, editor[1] - 248, 400)])
            assert touch.wait(timeout=12) == 0
            time.sleep(.6)
            assert_no_voice()
            touch = voice_touch([editor, (*editor, 800)], canceled=True)
            assert touch.wait(timeout=12) == 0
            time.sleep(.6)
            assert_no_voice()

        check('voice-cancel-circle-outside-and-system-touch', cancel_recording)

        def continuous_voice():
            nonlocal mic_thread
            mic_thread = threading.Thread(target=inject_test_microphone, args=(micron, mic_done, mic_errors), daemon=True)
            mic_thread.start()
            with record('03-hold-hover-return-send-replay'):
                time.sleep(.6)
                touch = voice_touch([editor, (*editor, 3400), (*cancel, 3700), (*editor, 5400)])
                time.sleep(1.5)
                screen('03-voice-recording-quiet')
                micron.set()
                time.sleep(2.65)
                screen('04-voice-cancel-hover')
                time.sleep(3.95)
                screen('05-voice-return-and-wave')
                time.sleep(1.8)
                screen('05-voice-test-tone')
                assert touch.wait(timeout=15) == 0
                find('播放语音 ', prefix=True)
                labels = voice_action_labels()
                assert len(labels) == 1 and int(labels[0].rsplit(':', 1)[-1]) >= 11, labels
                screen('06-voice-message')
                if 'mInputShown=true' in shell('dumpsys', 'input_method'):
                    back()
                voice_playback()
        check('voice-continuous-send-and-play', continuous_voice)

        def waveform():
            quiet = waveform_pixels('03-voice-recording-quiet', editor[1])
            loud = max(waveform_pixels(name, editor[1]) for name in
                       ['04-voice-cancel-hover', '05-voice-return-and-wave', '05-voice-test-tone'])
            log(f'Recorded waveform pixels under identical conditions: quiet={quiet}, tone={loud}')
            assert not mic_errors, 'Virtual microphone: ' + ', '.join(mic_errors)
            assert quiet > 32 and loud > quiet + 90, 'The native microphone waveform did not respond to the synthetic tone'
        check('voice-wave-follows-microphone', waveform)

        def persisted():
            shell('am', 'force-stop', PKG)
            launch()
            route('chat/demo-azhu')
            assert len(voice_action_labels()) == 1
            voice_playback(replay=False)
        check('voice-relaunch-and-local-playback', persisted)

        def group_voice():
            route('group/preview-weekend')
            editor = find('群消息', kind='android.widget.EditText')
            shell('input', 'tap', str(editor[0]), str(editor[1]))
            time.sleep(.8)
            shell('input', 'text', 'draft')
            with record('07-group-voice-with-keyboard'):
                editor = find('群消息', kind='android.widget.EditText')
                touch = voice_touch([editor, (*editor, 7400)])
                time.sleep(2.2)
                screen('07-group-voice-recording')
                assert touch.wait(timeout=12) == 0
                find('播放语音 ', prefix=True)
                assert len(voice_action_labels()) == 1
                find('draft', kind='android.widget.EditText')
                screen('08-group-voice-draft-retained')
                voice_playback(replay=False)
        check('voice-group-keyboard-draft-send-and-play', group_voice)
        for line in shell('dumpsys', 'gfxinfo', PKG).splitlines():
            if any(value in line for value in ('Total frames rendered:', 'Janky frames:', '50th percentile:', '90th percentile:')):
                log(line.strip())
    finally:
        mic_done.set()
        if mic_thread:
            mic_thread.join(timeout=5)
    if errors:
        raise SystemExit('Incomplete: ' + ', '.join(errors))



def voice_storage():
    """Read counts and durations from the isolated offline emulator while it is idle."""
    root = '/data/user/0/' + PKG + '/databases/'
    with tempfile.TemporaryDirectory() as path:
        for name, table in [('RKStorage', 'catalystLocalStorage'), ('AsyncStorage', 'Storage')]:
            if shell('sh', '-c', 'if test -f ' + shlex.quote(root + name) + '; then echo ready; fi') != 'ready':
                continue
            local = Path(path) / name
            adb('pull', root + name, str(local))
            for suffix in ('-wal', '-shm'):
                try:
                    adb('pull', root + name + suffix, str(local) + suffix)
                except subprocess.CalledProcessError:
                    pass
            with sqlite3.connect(local) as db:
                names = db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
                for (table_name,) in names:
                    if table_name not in {'catalystLocalStorage', 'Storage', 'storage'}:
                        continue
                    rows = dict(db.execute('SELECT key,value FROM ' + table_name))
                    return {key: json.loads(value) for key, value in rows.items()
                            if key.startswith('penlia.chat-voice.pending.') or key in {'penlia.demo.preview.v1', 'penlia.demo-media.v1'}}
    raise AssertionError('The emulator does not expose the expected offline SQLite fixture')


def file_path(uri):
    value = str(uri)
    assert value.startswith('file:///data/') and (PKG + '/files/') in value
    return unquote(value.removeprefix('file://'))


def collect_voice(room, group=False):
    saved = voice_storage()
    if not group:
        return [(entry['id'], entry['uri'], entry['durationMs']) for entry in saved.get('penlia.demo-media.v1', {}).get(room, [])
                if entry['kind'] == 'voice']
    return [(entry['id'], audio['demoUri'], audio['durationMs'])
            for entry in saved.get('penlia.demo.preview.v1', {}).get('rows', {}).get('groupLines', [])
            if entry.get('groupId') == room and not entry.get('recalled')
            for audio in entry.get('media', []) if audio['mime'] == 'audio/mp4']


def send_hold(label, milliseconds=1650, cancel=False):
    if 'mInputShown=true' in shell('dumpsys', 'input_method'):
        back()
    editor = find(label, kind='android.widget.EditText')
    points = [editor, (*editor, milliseconds)]
    if cancel:
        points.append((270, editor[1] - 188, 400))
    event = voice_touch(points)
    assert event.wait(timeout=milliseconds / 1000 + 10) == 0
    time.sleep(.5)


def legacy_voice_and_launcher():
    shell('wm', 'size', '540x1200')
    shell('wm', 'density', '240')
    shell('cmd', 'uimode', 'night', 'no')
    shell('cmd', 'connectivity', 'airplane-mode', 'enable')
    shell('svc', 'wifi', 'disable')
    shell('settings', 'put', 'global', 'hide_error_dialogs', '1')
    adb('push', str(Path(os.environ['RUNNER_TEMP']) / 'voice-touch.jar'), '/data/local/tmp/voice-touch.jar')
    # Only the offline disposable AOSP emulator is rooted for storage assertions.
    assert 'root' in adb('root').lower()
    adb('wait-for-device')
    _, before = capture_installed_launcher('voice-legacy/Penlia-x86_64.apk', 'launcher-before')
    shell('pm', 'grant', PKG, 'android.permission.RECORD_AUDIO')
    launch()
    route('chat/demo-xiaoman')
    send_hold('消息', 1850)
    find('播放语音 ', prefix=True)
    previous = collect_voice('demo-xiaoman')
    assert len(previous) == 1
    legacy_key = 'penlia.chat-voice.pending.v1.demo-self.peer-demo-xiaoman'
    assert legacy_key in voice_storage() and voice_storage()[legacy_key] is None
    shell('am', 'force-stop', PKG)
    launch()
    route('chat/demo-xiaoman')
    find('暂时无法读取此设备上的记录。')
    screen('legacy-null-blocks-recording')
    log('Reproduced prior Release failure after a successful voice and a cold conversation reopen.')
    _, after = capture_installed_launcher(APK, 'launcher-after')
    assert before == after
    x, y = before
    box = (x - 46, y - 76, x + 46, y + 28)
    with Image.open(OUT / 'launcher-before.png') as old, Image.open(OUT / 'launcher-after.png') as new:
        bounds = [artwork_bounds(image.convert('RGB').crop(box)) for image in (old, new)]
        dimensions = [(r-l+1, b-t+1) for l, t, r, b in bounds]
        offset = bounds[0][1] - bounds[1][1]
        assert 1 <= offset <= 4, bounds
        assert abs(bounds[0][0] - bounds[1][0]) <= 1 and all(abs(a-b) <= 2 for a,b in zip(*dimensions)), bounds
        log(f'Launcher icon shift {offset}px up; color artwork size {dimensions[0]} -> {dimensions[1]}')
        pair = Image.new('RGB', (old.width * 2, old.height), 'white')
        pair.paste(old, (0, 0))
        pair.paste(new, (old.width, 0))
        pair.save(OUT / 'launcher-comparison.png')
    log('PASS voice-launcher-shift')
    verify_branding()
    log('PASS voice-cold-start-artwork')
    launch()
    route('chat/demo-xiaoman')
    assert collect_voice('demo-xiaoman') == previous
    send_hold('消息', 3500)
    assert len(collect_voice('demo-xiaoman')) == 2
    screen('voice-after-legacy-upgrade')
    log('PASS voice-legacy-null-recovery')


def voice_stress(group_only=False):
    def clips(room, group=False):
        return collect_voice(room, group)

    def check_files(items):
        assert len({entry[0] for entry in items}) == len(items)
        assert len({entry[1] for entry in items}) == len(items)
        for _, uri, duration in items:
            assert 350 <= duration <= 60000
            assert shell('sh', '-c', 'if test -s ' + shlex.quote(file_path(uri)) + '; then echo readable; fi') == 'readable'

    def regression_unreadable_file():
        shell('am', 'force-stop', PKG)
        launch()
        route('chat/demo-xiaoman')
        find('小满')
        old = clips('demo-xiaoman')
        path = file_path(old[-1][1])
        held_path = path + '.qa-hidden'
        shell('mv', path, held_path)
        try:
            label = '播放语音 0:' + str(math.ceil(old[-1][2] / 1000)).zfill(2)
            tap(label)
            time.sleep(1)
            assert not app_audio_playing(), 'A missing file unexpectedly played'
            # Moving the real activity to the background is a system interruption.
            # A standalone injected ACTION_CANCEL can be consumed before it reaches the editor.
            editor = find('消息', kind='android.widget.EditText')
            interrupted = voice_touch([editor, (*editor, 3600)], canceled=True)
            time.sleep(1.2)
            shell('input', 'keyevent', 'KEYCODE_HOME')
            interrupted.wait(timeout=12)
            route('chat/demo-xiaoman')
            assert clips('demo-xiaoman') == old, 'Interrupted audio was unexpectedly sent'
            send_hold('消息', 3200)
            find('播放语音 0:03')
            assert len(clips('demo-xiaoman')) == len(old) + 1
            assert clips('demo-xiaoman')[:len(old)] == old
        finally:
            shell('mv', held_path, path)
        check_files(clips('demo-xiaoman'))
    if not group_only:
        check('voice-file-read-error-and-interruption-recovery', regression_unreadable_file)

    def at_limit(label, cancel, existing):
        if 'mInputShown=true' in shell('dumpsys', 'input_method'):
            back()
        editor = find(label, kind='android.widget.EditText')
        targets = [editor, (*editor, 68500)]
        if cancel:
            targets.append((270, editor[1] - 188, 650))
        contact = voice_touch(targets)
        try:
            time.sleep(63)
            assert contact.poll() is None and clips('demo-linlu') == existing, 'The recording was sent without release'
            screen('voice-cap-cancel-held' if cancel else 'voice-cap-send-held')
        finally:
            assert contact.wait(timeout=16) == 0
        if not cancel:
            find('播放语音 1:00')
        time.sleep(1)

    def widths_for_real_clips():
        if 'mInputShown=true' in shell('dumpsys', 'input_method'):
            back()
        widths = {}
        for node in nodes():
            label = node.get('content-desc', '')
            match = re.fullmatch(r'播放语音 (\d+):(\d\d)', label)
            if match:
                seconds = int(match[1]) * 60 + int(match[2])
                box = [int(n) for n in re.findall(r'\d+', node.get('bounds', ''))]
                if len(box) == 4 and box[2] > box[0] and box[3] - box[1] > 30:
                    widths[seconds] = box[2] - box[0]
        log('Voice widths on Android in px (duration second -> width): ' + str(sorted(widths.items())))
        assert all(key in widths for key in (1, 2, 4, 10, 30, 60)), widths
        values = [widths[key] for key in (1, 2, 4, 10, 30, 60)]
        assert values == sorted(set(values)), values
        screen('voice-bubble-widths')

    def direct_stress():
        route('chat/demo-linlu')
        old = clips('demo-linlu')
        assert not old
        for index in range(24):
            send_hold('消息', 3200 if index in {4, 11, 17} else 1650)
            if index in {4, 11, 17}:
                voice_playback(replay=False, label='播放语音 0:03')
                send_hold('消息', cancel=True)
                shell('am', 'force-stop', PKG)
                launch()
                route('chat/demo-linlu')
        count = len(clips('demo-linlu'))
        log(f'Direct chat before the duration tests: {count} saved voices')
        assert count == 24, count
        for seconds in (1, 2, 4, 10, 30):
            send_hold('消息', seconds * 1000 + 200)
        saved = clips('demo-linlu')
        assert len(saved) == 29
        at_limit('消息', False, saved)
        values = clips('demo-linlu')
        assert len(values) == 30, len(values)
        check_files(values)
        capped = values[-1]
        assert 59_000 < capped[2] <= 60_000
        with tempfile.TemporaryDirectory() as path:
            local = Path(path) / 'capped.m4a'
            adb('pull', file_path(capped[1]), str(local))
            duration = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                 '-of', 'default=noprint_wrappers=1:nokey=1', str(local)], text=True).strip())
            assert 59 < duration <= 60, duration
            log(f'Actual AAC/MP4 container duration of capped recording: {duration:.6f}s')
        log('PASS voice-cap-send')
        check('voice-real-bubble-widths', widths_for_real_clips)
        at_limit('消息', True, values)
        assert clips('demo-linlu') == values
        log('PASS voice-cap-cancel')
        log('Direct chat: 30 new unique, readable voice files verified in offline storage.')
    if not group_only:
        check('voice-direct-30-continuous-sends', direct_stress)

    def group_stress():
        shell('am', 'force-stop', PKG)
        launch()
        route('group/preview-weekend')
        find('群消息', kind='android.widget.EditText')
        old = clips('preview-weekend', True)
        for index in range(30):
            send_hold('群消息', 3200 if index in {5, 12, 19, 26} else 1650)
            if index in {5, 12, 19, 26}:
                voice_playback(replay=False, label='播放语音 0:03')
                send_hold('群消息', cancel=True)
            if index in {9, 20}:
                time.sleep(1.4)
                assert len(clips('preview-weekend', True)) == len(old) + index + 1, index
                shell('am', 'force-stop', PKG)
                launch()
                route('group/preview-weekend')
        time.sleep(1.4)
        values = clips('preview-weekend', True)
        assert len(values) == len(old) + 30, f'before={len(old)}, after={len(values)}'
        check_files(values)
        screen('voice-group-30-sends')
        log('Group chat: 30 new unique, readable voice files verified in offline storage.')
    check('voice-group-30-continuous-sends', group_stress)

if '--voice-stress-group' in sys.argv:
    adb('install', '-r', str(APK))
    adb('push', str(Path(os.environ['RUNNER_TEMP']) / 'voice-touch.jar'), '/data/local/tmp/voice-touch.jar')
    shell('wm', 'size', '540x1200')
    shell('wm', 'density', '240')
    shell('cmd', 'uimode', 'night', 'no')
    shell('cmd', 'connectivity', 'airplane-mode', 'enable')
    shell('svc', 'wifi', 'disable')
    shell('settings', 'put', 'global', 'hide_error_dialogs', '1')
    shell('pm', 'grant', PKG, 'android.permission.RECORD_AUDIO')
    adb('root')
    adb('wait-for-device')
    log(f'Android API {API}; offline; 540x1200 / 240dpi')
    log('Artifact SHA-256 ' + sha256(APK.read_bytes()).hexdigest())
    voice_stress(group_only=True)
    raise SystemExit(1 if errors else 0)

if '--voice' in sys.argv:
    refining = Path('voice-legacy/Penlia-x86_64.apk').is_file()
    if refining:
        check('voice-version-upgrade-and-cold-start', legacy_voice_and_launcher)
        adb('unroot')
        adb('wait-for-device')
    try:
        voice_review()
    except SystemExit:
        if not refining:
            raise
    if refining:
        adb('root')
        adb('wait-for-device')
        voice_stress()
    raise SystemExit(1 if errors else 0)

if '--launcher-comparison' in sys.argv:
    check('launcher-comparison', launcher_comparison)
    raise SystemExit(1 if errors else 0)

if '--chat-colors' in sys.argv:
    chat_review()
    raise SystemExit(0)


adb('install','-r',str(APK))
adb('install','-r','approved/Penlia-x86_64.apk')
adb('install','-r','original/Penlia-x86_64.apk')
shell('wm','size','540x1200')
shell('wm','density','240')
shell('settings','put','system','font_scale','1.30' if API < 31 else '1.0')
shell('cmd','uimode','night','yes' if API < 31 else 'no')
shell('settings','put','secure','show_ime_with_hard_keyboard','1')
shell('svc','wifi','disable')
shell('svc','data','disable')
if API >= 35:
    shell('am','force-stop','com.android.launcher3')
log('Android API ' + str(API) + '; offline; 540x1200 / 240dpi')
log('Artifact SHA-256 ' + sha256(APK.read_bytes()).hexdigest())
check('side-by-side-installation', separate_installs)
check('cold-start-inbox', launch)
check('protected-switch-and-dock', protection)
check('targeted-native-surfaces', surfaces)
check('simulated-call-history', calls)
if errors:
    raise SystemExit('Incomplete: ' + ', '.join(errors))
