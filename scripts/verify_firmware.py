"""
Verify generated MicroPython firmware in two layers:
1. Bytecode compile (SyntaxError check) for main.py and ssd1306.py.
2. Execute real firmware inside a mocked MicroPython runtime for a virtual 15-second
   run, feeding real serial commands (PING / GET / CMD / SET) through stdin bytes,
   asserting STATUS telemetry, command ACKs, safe pin modes, and clean exit.
"""
import json
import sys
import types


def run_case(case):
    name = case['name']
    main_src = case['main']
    ssd_src = case['ssd']
    board = case['board']
    compile(main_src, 'main.py', 'exec')
    compile(ssd_src, 'ssd1306.py', 'exec')

    # Save real modules to restore later
    saved = {}
    for mod_name in ('machine', 'framebuf', 'ssd1306', 'dht', 'select', 'time', 'sys'):
        if mod_name in sys.modules:
            saved[mod_name] = sys.modules[mod_name]

    clock = {'ms': 0}
    rx_buf = bytearray()
    script = b'PING\nGET\nCMD start\nSET alarm=3 silent=0\nCMD pause\nCMD start\nSET soil=25 light=20\n'
    stdin_stream = script + b''
    rx_pos = [0]
    stdout_lines = []
    created_pins = []

    class FakePin:
        IN = 1
        OUT = 2
        PULL_UP = 4
        OPEN_DRAIN = 8

        def __init__(self, id, mode=-1, pull=-1, value=None):
            self.id = int(id)
            self.mode = mode
            self.pull = pull
            self.val = 0 if value is None else int(value)
            created_pins.append((self.id, mode, pull))
            if board == 'esp32' and mode == FakePin.OUT and self.id in (34, 35, 36, 39):
                raise RuntimeError(f'Input-only GPIO{self.id} configured as OUTPUT in {name}')
            if board == 'esp32' and self.id in (6, 7, 8, 9, 10, 11):
                raise RuntimeError(f'Flash pin GPIO{self.id} touched in {name}')

        def value(self, v=None):
            if v is None:
                # Buttons with pull-up idle HIGH
                if self.pull == FakePin.PULL_UP:
                    return 1
                return self.val
            self.val = int(v)
            return None

    class FakeADC:
        ATTN_11DB = 3

        def __init__(self, pin):
            self.pin = pin

        def atten(self, _):
            pass

        def read_u16(self):
            # Healthy mid-range value -> no false alarm on boot
            return 30000

    class FakePWM:
        def __init__(self, pin, freq=1000, duty_u16=None):
            self.pin = pin
            self.d = 0

        def duty_u16(self, v=None):
            if v is not None:
                self.d = v
            return self.d

        def duty(self, v=None):
            if v is not None:
                self.d = v * 64
            return self.d

    class FakeI2C:
        def __init__(self, scl=None, sda=None, freq=400000):
            self.writes = 0

        def writeto(self, addr, buf):
            self.writes += 1
            return len(buf)

    class FakeFrameBuffer:
        def __init__(self, buf, w, h, fmt):
            self.buf = buf
            self.w = w
            self.h = h

        def pixel(self, x, y, c=None):
            if x < 0 or y < 0 or x >= self.w or y >= self.h:
                return 0
            return 1

        def fill(self, c):
            pass

        def fill_rect(self, x, y, w, h, c):
            pass

        def hline(self, x, y, w, c):
            pass

        def rect(self, x, y, w, h, c):
            pass

        def show(self):
            pass

    class FakeDHT22:
        def __init__(self, pin):
            self.pin = pin

        def measure(self):
            pass

        def temperature(self):
            return 25.0

        def humidity(self):
            return 50.0

    class FakePollObj:
        def register(self, *args, **kwargs):
            pass

        def poll(self, timeout=0):
            # Advance virtual device time by 5ms per main-loop idle tick
            clock['ms'] += 5
            if clock['ms'] >= 15000:
                raise KeyboardInterrupt('end of 15s virtual test window')
            if rx_pos[0] < len(stdin_stream):
                return [(stdin_obj, 1)]
            return []

    class FakeStdin:
        def read(self, n=1):
            if rx_pos[0] < len(stdin_stream):
                ch = bytes([stdin_stream[rx_pos[0]]])
                rx_pos[0] += 1
                return ch
            return b''

    stdin_obj = FakeStdin()

    machine_mod = types.ModuleType('machine')
    machine_mod.Pin = FakePin
    machine_mod.ADC = FakeADC
    machine_mod.PWM = FakePWM
    machine_mod.SoftI2C = FakeI2C

    framebuf_mod = types.ModuleType('framebuf')
    framebuf_mod.FrameBuffer = FakeFrameBuffer
    framebuf_mod.MONO_VLSB = 0

    dht_mod = types.ModuleType('dht')
    dht_mod.DHT22 = FakeDHT22

    select_mod = types.ModuleType('select')
    select_mod.POLLIN = 1
    select_mod.poll = FakePollObj

    time_mod = types.ModuleType('time')
    time_mod.ticks_ms = lambda: clock['ms']
    time_mod.ticks_diff = lambda a, b: a - b

    fake_sys = types.ModuleType('sys')
    fake_sys.stdin = stdin_obj
    fake_sys.modules = sys.modules

    def fake_print(*args, **kwargs):
        s = ' '.join(str(a) for a in args)
        stdout_lines.append(s)

    sys.modules.update({
        'machine': machine_mod,
        'framebuf': framebuf_mod,
        'dht': dht_mod,
        'select': select_mod,
        'time': time_mod,
    })

    try:
        # Load real ssd1306 driver module first so `import ssd1306` inside main resolves to it
        ssd_mod = types.ModuleType('ssd1306')
        exec(compile(ssd_src, 'ssd1306.py', 'exec'), ssd_mod.__dict__)
        sys.modules['ssd1306'] = ssd_mod

        ns = {'__name__': '__main__', 'print': fake_print, 'sys': fake_sys}
        # Also bind fake sys inside ns globals via builtins import trick:
        import builtins
        real_import = builtins.__import__

        def custom_import(modname, *args, **kwargs):
            if modname == 'sys':
                return fake_sys
            return real_import(modname, *args, **kwargs)

        import builtins as bmod
        bmod.__import__ = custom_import
        try:
            exec(compile(main_src, 'main.py', 'exec'), ns)
        finally:
            bmod.__import__ = real_import
    except Exception as e:
        raise RuntimeError(f'Runtime failure in {name}: {type(e).__name__}: {e}\nLast stdout: {stdout_lines[-10:]}') from e
    finally:
        for k in ('machine', 'framebuf', 'ssd1306', 'dht', 'select', 'time', 'sys'):
            if k in saved:
                sys.modules[k] = saved[k]
            elif k in sys.modules and k != 'sys':
                del sys.modules[k]

    joined = '\n'.join(stdout_lines)
    status_count = sum(1 for l in stdout_lines if l.startswith('STATUS mode='))
    assert 'PONG HF1' in joined, f'{name}: missing PONG reply; got {stdout_lines[:8]}'
    assert status_count >= 5, f'{name}: expected >=5 STATUS frames in 15s, got {status_count}'
    assert 'OK CMD START' in joined, f'{name}: missing CMD ACK; tail={stdout_lines[-15:]}'
    assert 'OK SET' in joined, f'{name}: missing SET ACK; tail={stdout_lines[-15:]}'
    assert rx_pos[0] == len(stdin_stream), f'{name}: not all serial bytes consumed ({rx_pos[0]}/{len(stdin_stream)})'

    return {
        'name': name,
        'ok': True,
        'virtualMs': clock['ms'],
        'statusFrames': status_count,
        'pinsInitialized': len(created_pins),
    }


def main():
    path = sys.argv[1]
    with open(path, 'r', encoding='utf-8') as f:
        cases = json.load(f)
    results = [run_case(c) for c in cases]
    print(json.dumps({'passed': len(results), 'total': len(cases), 'results': results}, ensure_ascii=False))


if __name__ == '__main__':
    main()
