from concurrent.futures import Future
import threading

import pytest

from quarterclass import hearing, voice


@pytest.mark.parametrize('raw, said', [
    ('An H100 does 989 teraFLOP/s and moves 3.35 TB/s.', 'An H one hundred does 989 teraflops per second and moves 3 point three five terabytes per second.'),
    ('In fp32 it needs 280 GB, in int8 only 70 GB.', 'In F P thirty two it needs 280 gigabytes, in int eight only 70 gigabytes.'),
    ('Attention costs O(n^2) time.', 'Attention costs order n squared time.'),
    ('softmax(QK^T / sqrt(d))', 'softmax of Q times K transpose divided by the square root of d'),
    ('x² ≈ 10^-3', 'x squared is about 10 to the power of minus 3'),
    ('It took 5 ms, then 3.5x more.', 'It took 5 milliseconds, then 3 point five x more.'),
    ('We met at 5. I paid $5 and/or left.', 'We met at 5. I paid $5 and/or left.'),
    ('Read the CPU and I/O notes from A to B.', 'Read the CPU and I/O notes from A to B.'),
    ('6.3×10²⁴ operations for 70B parameters', '6 point three times 10 to the power of 24 operations for 70 billion parameters'),
    ('time ≈ max(bytes/bandwidth, FLOPs/peak)', 'time is about the larger of bytes divided by bandwidth and flops divided by peak'),
    ('6ND FLOPs, 12 B per weight, 70B, 80 GB on 8 H100s', '6 N D flops, 12 bytes per weight, 70 billion, 80 gigabytes on 8 H one hundreds'),
    ('10–20 ms, 5.3e9, n², 3 GB', '10 to 20 milliseconds, 5 point three times 10 to the power of 9, n squared, 3 gigabytes'),
])
def test_names_units_and_formulas_are_said_like_people_say_them(raw, said):
    assert voice.voice_words(raw) == said


class FakeProc:
    """Stands in for the program that makes or hears sound."""
    def __init__(self, dead=False):
        self.dead, self.stdin = dead, self
        self.sent = []

    def poll(self):
        return 1 if self.dead else None

    def write(self, data):
        if self.dead:
            raise BrokenPipeError
        self.sent.append(data)

    def flush(self):
        pass

    def kill(self):
        self.dead = True


@pytest.fixture
def ears(monkeypatch):
    ears = object.__new__(hearing.Nemotron)
    ears.lock, ears.proc, ears.ready, ears.turns, ears.number = threading.Lock(), FakeProc(), threading.Event(), {}, 0
    ears.ready.set()
    monkeypatch.setattr(hearing, 'LATE_S', .05)
    return ears


class Backup:
    def __init__(self, text):
        self.text, self.got = text, []

    def feed(self, data):
        self.got.append(data)

    def finish(self):
        answer = Future()
        answer.set_result(self.text) if self.text else answer.cancel()
        return answer


def test_the_laptop_hears_and_nobody_else_is_asked(ears):
    turn = hearing.Turn(ears, lambda text: text, lambda: pytest.fail('the backup was asked'))
    turn.feed(b'ab')
    answer = turn.finish()
    turn.heard('What is MFU?', True)
    assert answer.result(1) == 'What is MFU?' and answer.by == 'nemotron'


@pytest.mark.parametrize('fault', ['dead', 'silent', 'empty'])
def test_backup_gets_the_whole_sound_when_the_laptop_fails(ears, fault):
    ears.proc.dead = fault == 'dead'
    backup = Backup('What is MFU?')
    turn = hearing.Turn(ears, lambda text: text or None, lambda: backup)
    turn.feed(b'ab')
    turn.feed(b'cd')
    answer = turn.finish()
    if fault == 'empty':
        turn.heard('', True)
    assert answer.result(1) == 'What is MFU?' and answer.by == 'backup'
    assert backup.got == [b'ab', b'cd']


def test_it_plays_a_sentence_and_stops_when_somebody_speaks():
    class Voice:
        closed = False

        def say(self, words, slow):
            try:
                for _ in range(5):
                    yield b'\0\0' * 240
            finally:
                Voice.closed = True

    class Player:
        def __init__(self):
            self.stdin, self.got, self.dead = self, 0, None

        def write(self, data):
            self.got += 1

        def flush(self):
            pass

        def close(self):
            pass

        def wait(self, seconds):
            self.dead = 0
            return 0

        def poll(self):
            return self.dead

        def kill(self):
            self.dead = -9
    began, player = [], Player()
    assert voice.play(Voice(), 'Hello there.', lambda: player, lambda: True, lambda p, clock: began.append(clock))
    assert player.got == 5 and began[0].whole and began[0].length() == pytest.approx(.05)
    player = Player()
    assert not voice.play(Voice(), 'Hello there.', lambda: player, lambda: player.got < 2, lambda *a: None)
    assert player.got == 2 and player.dead is not None and Voice.closed


def test_the_first_sound_leaves_before_the_rest_is_made(tmp_path):
    import subprocess
    import sys
    import time
    early = []

    class Voice:
        def say(self, words, slow):
            yield b'\1\0' * 240
            until = time.monotonic() + 5
            while time.monotonic() < until and not early:
                if heard.exists() and heard.stat().st_size:
                    early.append(True)
                time.sleep(.01)
            yield b'\1\0' * 240
    heard = tmp_path / 'heard'
    code = f'import os\nf = open({str(heard)!r}, "wb", 0)\nwhile b := os.read(0, 9999): f.write(b)'
    assert voice.play(Voice(), 'A sentence of its own.', lambda: subprocess.Popen([sys.executable, '-c', code], stdin=subprocess.PIPE), lambda: True, lambda *a: None)
    assert early and heard.stat().st_size == 960


def test_digits_after_the_point_are_said_one_by_one():
    assert voice.voice_words('It is 2.25, on version 1.2.3.') == 'It is 2 point two five, on version 1.2.3.'


def test_long_numbers_are_rounded_only_in_speech():
    say = voice.voice_words
    assert say('That is 16,777,216 numbers.') == 'That is about 16 point eight million numbers.'
    assert say('about 16,777,216 numbers') == 'about 16 point eight million numbers' and 'about about' not in say('≈ 10,923 wide') and 'is about 10,923 wide' in say('F ≈ 10,923 wide') and '11008, rounded' in say('The used value is 11008, rounded up to a multiple of 256.') and say('from 16,777,216 to 16,777,217') == 'from 16,777,216 to 16,777,217'
    assert say('a day has 86,400 seconds') == 'a day has 86,400 seconds' and '4,096' in say('4,096 rows') and '1,024' in say('1,024 tokens')
    assert say('It is 0.00000001 here.') == 'It is 10 to the power of minus 8 here.' and '0 point one one seven' in say('off by 0.117')
    assert say('It costs 3.14159 now.') == 'It costs about 3 point one four now.'
