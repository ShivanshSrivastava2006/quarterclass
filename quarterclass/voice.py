"""The tutor's own voice on the laptop (Phonon, voice "Harper"), and how it says numbers, units and formulas.

A separate program makes the sound, so a crash there cannot touch the call. voice_words() needs nothing but Python."""
import json
import os
import re
import struct
import subprocess
import sys
import threading
import time
from pathlib import Path

HOME = Path(os.environ.get('QUARTERCLASS_VOICE', Path.home() / '.local/share/quarterclass/voice'))
RATE = 24000
RAISED = str.maketrans('⁻⁰¹²³⁴⁵⁶⁷⁸⁹', '-0123456789')
LARGE = {'K': 'thousand', 'M': 'million', 'B': 'billion', 'T': 'trillion'}
LETTER_S = 1 / 14.5  # her pace, until the length of a sentence is known
FIRST_S = 2.5  # no sound by then: the backup voice speaks
EAR_LATE = .06  # the matched start of a word against the real end of the silence before it
BOARD_EARLY_S = .25
SLOWER = .15  # her own dial, for a line that must sink in: about 8 %; a listener found 15 % irritating

ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split()
UNITS = {'KB': 'kilobytes', 'MB': 'megabytes', 'GB': 'gigabytes', 'TB': 'terabytes', 'PB': 'petabytes', 'GiB': 'gibibytes', 'MiB': 'mebibytes',
         'KiB': 'kibibytes', 'ms': 'milliseconds', 'us': 'microseconds', 'µs': 'microseconds', 'μs': 'microseconds', 'ns': 'nanoseconds', 'GHz': 'gigahertz', 'MHz': 'megahertz',
         'FLOP': 'flops', 'FLOPs': 'flops', 'GFLOP': 'gigaflops', 'TFLOP': 'teraflops', 'PFLOP': 'petaflops', 'teraFLOP': 'teraflops', 'W': 'watts'}
NAMES = {'SiLU': 'sigh loo', 'GELU': 'gell you', 'ReLU': 'rell you', 'SwiGLU': 'swig loo', 'GeGLU': 'gee gloo', 'GLU': 'G L U', 'MoE': 'M O E', 'RMSNorm': 'R M S norm', 'LayerNorm': 'layer norm', 'LoRA': 'Laura', 'RoPE': 'rope', 'FLOPs': 'flops', 'FLOP': 'flop', 'FLOPS': 'flops'}
GREEK = dict(zip('αβγδεζηθκλμνπρστφχψωΔΣΦΩΓΛ', 'alpha beta gamma delta epsilon zeta eta theta kappa lambda mu nu pi rho sigma tau phi chi psi omega delta sum phi omega gamma lambda'.split()))
LOWERED = str.maketrans('₀₁₂₃₄₅₆₇₈₉₋₊ₜₓᵢⱼₙₖ', '0123456789-+txijnk')
SIGNS = {'->': 'gives', '≈': 'is about', '≥': 'is at least', '>=': 'is at least', '≤': 'is at most', '<=': 'is at most', '≠': 'is not equal to', '→': 'to', '←': 'becomes', '⊙': 'times', '÷': 'divided by', '∝': 'grows with', '∞': 'infinity', '×': 'times', '·': 'times', '=': 'equals'}


def number(n):
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + (' ' + ONES[n % 10] if n % 10 else '')
    return ONES[n // 100] + ' hundred' + (' ' + number(n % 100) if n % 100 else '')


def power(m):
    return ' ' + {'2': 'squared', '3': 'cubed', 'T': 'transpose'}.get(m[1] or m[2], 'to the power of ' + (m[1] or m[2]).replace('-', 'minus '))


def rounded(m):
    """16,777,216 is said as "about 16.8 million"; the screen keeps every digit.
    Up to 99,999 it is said in full: 10,900 is rounded up to 11,008, not to "about 11 thousand". So is a number whose last
    digits are the point: "exactly", "a multiple of", or another number in the same words that would sound the same."""
    digits = m[2].replace(',', '')
    value = float(digits)
    if value and value < .001:
        tiny = f'{value:.0e}'.split('e')
        return m[1] + ('' if tiny[0] == '1' else tiny[0] + ' times ') + f'10 to the power of minus {abs(int(tiny[1]))}'
    if value >= 100000:
        if re.search(r'(?i)\b(exact(ly)?|precisely|multiple of|divisible|power of)\b', m.string):
            return m[0]
        if len(digits.split('.')[0].rstrip('0')) <= 3:
            return m[0]
        size, name = next((s, n) for s, n in ((1e12, 'trillion'), (1e9, 'billion'), (1e6, 'million'), (1e3, 'thousand')) if value >= s)
        short = f'{value / size:.3g} {name}'
    elif len(digits.partition('.')[2]) > 3:
        short = f'{value:.3g}'
    else:
        return m[0]
    if value >= 100000 and any(n != digits and float(n) >= 100000 and f'{float(n) / size:.3g}' == f'{value / size:.3g}'
                               for n in re.findall(r'\d+(?:\.\d+)?', m.string.replace(',', ''))):
        return m[0]
    return m[1] + ('' if re.search(r'(?i)(about|roughly|nearly|almost|around|≈)\s*$', m[1]) else 'about ') + short


def voice_words(text):
    """Names, units and plain formulas as people say them. The board and the text on the left keep the real ones."""
    text = re.sub(r'((?:\b(?:about|roughly|nearly|almost|around)\s+|≈\s*)?)(?<![\w.,/_])(\d+(?:,\d{3})*(?:\.\d+)?)(?![\w,]*\d|[A-Za-z_^])', rounded, text, flags=re.I)
    text = re.sub('[₀-₉₋₊ₜₓᵢⱼₙₖ]+', lambda m: '_{' + m[0].translate(LOWERED) + '}', text)
    text = re.sub(r'_(?:\{([^{}]+)\}|(\w+))', lambda m: ' ' + re.sub(r'\s*([-+])\s*', lambda s: ' minus ' if s[1] == '-' else ' plus ', m[1] or m[2]) + ' ', text)
    text = re.sub(r'(?<![^\s(,=])[−-](?=\d)', 'minus ', text).replace('ᵀ', ' transpose').replace('′', ' prime').replace('’s', "'s")
    text = re.sub('[' + ''.join(GREEK).replace('μ', '') + ']', lambda m: ' ' + GREEK[m[0]] + ' ', text)
    text = re.sub(r'(?<=[a-z])[–](?=[a-z])', ' ', text)
    text = re.sub('[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]{2,}|[⁴-⁹⁰¹]', lambda m: '^{' + m[0].translate(RAISED) + '}', text)
    text = re.sub(r'(?<=\d) B\b(?!\s?/s)', ' bytes', text)  # 12 B are bytes, 70B are billions
    text = re.sub(r'(?<=\d) ?[·×]? ?([A-Z])[·×]?([A-Z])\b(?![/-])', lambda m: m[0] if m[1] + m[2] in UNITS else f' {m[1]} {m[2]}', text)  # 6ND
    text = re.sub(r'\b([A-Z])(\d{1,3})s\b', lambda m: m[1] + ' ' + number(int(m[2])) + 's', text)  # H100s, not seconds
    text = re.sub(r'(?<=\d)([KMBT])\b(?!/)', lambda m: ' ' + LARGE[m[1]], text)
    text = re.sub(r'(?<=\d)e(\d+)\b', r' × 10^\1', text)
    text = re.sub(r'(?<=\d)\s?–\s?(?=\d)', ' to ', text)
    text = re.sub(r'\b(max|min)\(([^(),]+),\s*([^(),]+)\)', lambda m: f"the {'larger' if m[1] == 'max' else 'smaller'} of "
                  + ' and '.join(half.strip().replace('/', ' divided by ') for half in m.group(2, 3)), text)
    text = re.sub(r'\bO\(([^()]+)\)', r'order \1', text)
    text = re.sub(r'\bsqrt\(([^()]+)\)|√\(?(\w+)\)?', lambda m: 'the square root of ' + (m[1] or m[2]), text)
    text = re.sub(r'\bsoftmax\(([^()]+)\)', r'softmax of \1', text)
    text = re.sub(r'\b([A-Z])([A-Z])(?=\^T\b)', r'\1 times \2', text)
    text = re.sub(r'\s*\^(?:\{([^{}]+)\}|(-?\w+))', power, text).replace('²', ' squared').replace('³', ' cubed')
    text = re.sub(r'\bseq[ _]?(\d?)\b', lambda m: 'sequence ' + (ONES[int(m[1])] if m[1] else ''), text)
    unit = '|'.join(sorted(UNITS, key=len, reverse=True))
    text = re.sub(rf'(?<=\d)\s?({unit})(/s\b)?(?!\w)', lambda m: ' ' + UNITS[m[1]] + (' per second' if m[2] else ''), text)
    text = re.sub(rf'\b({unit})/s\b', lambda m: UNITS[m[1]] + ' per second', text)
    text = re.sub(r'\b(fp|FP|bf|BF)(\d{1,3})\b', lambda m: ' '.join(m[1].upper()) + ' ' + number(int(m[2])), text)
    text = re.sub(r'\b(u?int)(\d{1,3})\b', lambda m: {'int': 'int', 'uint': 'unsigned int'}[m[1]] + ' ' + number(int(m[2])), text)
    text = re.sub(r'\b([A-Z])(\d{1,3})\b(?!\.\d)', lambda m: m[1] + ' ' + number(int(m[2])), text)  # H100, A100, L2
    text = re.sub(r'\b(' + '|'.join(NAMES) + r')\b', lambda m: NAMES[m[1]], text)
    text = re.sub('|'.join(map(re.escape, SIGNS)), lambda m: f' {SIGNS[m[0]]} ', text)
    text = re.sub(r'(?<=[\w)%]) \+ (?=[\w(])', ' plus ', text)
    text = re.sub(r'(?<=[\w)]) [−-] (?=[\w(])', ' minus ', text)
    text = re.sub(r'(?<=\w) \* (?=\w)', ' times ', text)
    text = re.sub(r'(?<=[\w)]) / (?=\w)', ' divided by ', text)
    text = re.sub(r'(?<![\d.])(\d+)\.(\d+)(?![\d.]*\.\d)', lambda m: f"{m[1]} point {' '.join(ONES[int(d)] for d in m[2])}" + ' ' * m.string[m.end():][:1].isalpha(), text)  # 2.25: two point two five
    return re.sub(r'\s+([.,;:?!])', r'\1', re.sub(r'\s+', ' ', text)).strip()


class Harper:
    """The program that makes the sound. say() yields it piece by piece; several sentences may be asked for in a row."""

    def __init__(self):
        self.lock, self.proc, self.number, self.ready = threading.Lock(), None, 0, threading.Event()
        self.failed = 0
        self.start()

    def start(self):
        python = HOME / 'bin/python'
        if not python.exists():
            return
        self.proc = subprocess.Popen([str(python), '-u', __file__], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.DEVNULL, env={**os.environ, 'HF_HUB_OFFLINE': '1'})
        threading.Thread(target=self._warm, args=(self.proc,), daemon=True, name='harper-warm').start()

    def _warm(self, proc):
        if proc.stdout.read(8) == struct.pack('<II', 0, 0):
            self.ready.set()
            print('Harper ready', flush=True)

    def usable(self):
        return self.ready.is_set() and self.failed < 2 and self.proc.poll() is None

    def say(self, text, slow=False, first=None):
        first = first or FIRST_S
        with self.lock:
            self.number += 1
            number, proc = self.number, self.proc
            finished = False

            def read(size):  # a read cannot time out; the clock runs only while we wait for her, not while she is heard
                watch = threading.Timer(first, proc.kill)
                watch.daemon = True
                watch.start()
                try:
                    data = proc.stdout.read(size)
                finally:
                    watch.cancel()
                if len(data) < size:
                    raise OSError('Harper stopped')
                return data
            try:
                proc.stdin.write((json.dumps(dict(id=number, text=voice_words(text), slow=slow)) + '\n').encode())
                proc.stdin.flush()
                while True:
                    item, size = struct.unpack('<II', read(8))
                    sound = read(size) if size else b''
                    if item != number:
                        continue
                    if not size:
                        finished = True
                        self.failed = 0
                        return
                    yield sound
            except OSError:
                self.failed += 1
                self.ready.clear()
                if self.failed < 2:
                    self.start()
                raise
            finally:
                if not finished and proc.poll() is None:  # somebody speaks: the rest of this sentence is not needed
                    try:
                        proc.stdin.write((json.dumps(dict(cancel=number)) + '\n').encode())
                        proc.stdin.flush()
                    except OSError:
                        pass

    def close(self):
        if self.proc and self.proc.poll() is None:
            self.proc.kill()
            self.proc.wait(2)


class Clock:
    """How far one spoken sentence is: when it started, how much sound there is and when each word begins."""

    def __init__(self, words, sound=None):
        self.start, self.seconds, self.whole, self.sound = None, 0, False, sound
        self.guess = len(voice_words(words)) * LETTER_S
        self.words = guessed(words)

    def length(self):
        return self.seconds if self.whole else max(self.guess, self.seconds)

    def word(self, i):
        """Seconds from the start of the sentence to its word i: heard in the sound itself, guessed until that is ready."""
        times = self.sound and self.sound.times
        return times[i] if times else self.words[i]


def guessed(words):
    """Her pace, measured on 30 sentences of a lecture: 9 of 10 words within .27 s in the first seconds."""
    at, starts = 0, []
    for word in words.split():
        starts.append(.01 + at * .0487)
        said = voice_words(word)
        at += 1.2 + sum(4.5 if c.isdigit() else 3 if c.isupper() and said.isupper() and len(said) > 1 else c.isalpha() for c in said)
        at += 8 * bool(re.search(r'[,;:.?!]["”)]?$', word))
    return starts


class Ear:
    """Matches the known words to the finished sound: a tiny model on the laptop, .3 s a sentence. Without it the pace is guessed."""

    def __init__(self):
        self.lock, self.model = threading.Lock(), None
        threading.Thread(target=self._load, daemon=True, name='harper-ear').start()

    def _load(self):
        try:
            from faster_whisper import WhisperModel
            from faster_whisper.tokenizer import Tokenizer
            model = WhisperModel('tiny', device='cpu', compute_type='int8', cpu_threads=4, local_files_only=True)
            self.tokens = Tokenizer(model.hf_tokenizer, model.model.is_multilingual, task='transcribe', language='en')
            self.model = model
            print('Word times ready', flush=True)
        except Exception as exc:
            print('Word times:', type(exc).__name__, flush=True)

    def times(self, words, pcm):
        """When each word starts, in seconds; None when that is not certain."""
        if not self.model:
            return None
        import numpy as np
        sound = np.frombuffer(pcm, '<i2').astype('f4') / 32768
        length = len(sound) / RATE
        if not .3 < length < 29:
            return None
        n = int(len(sound) * 16000 / RATE)
        sound = np.interp(np.arange(n) * RATE / 16000, np.arange(len(sound)), sound).astype('f4')
        tokens, owner = [], []
        for i, word in enumerate(words.split()):
            more = self.tokens.encode(' ' + (voice_words(word) or word))
            tokens += more
            owner += [i] * len(more)
        with self.lock:
            features = self.model.feature_extractor(sound)[:, :3000]
            frames = features.shape[-1]
            features = np.pad(features, ((0, 0), (0, 3000 - frames)))
            pairs = self.model.model.align(self.model.encode(features), self.tokens.sot_sequence, [tokens], [frames], median_filter_width=7)[0].alignments
        starts = {}
        for token, frame in pairs:
            if token < len(owner):
                starts.setdefault(owner[token], frame * .02 - EAR_LATE)
        count = len(words.split())
        if len(starts) < count * .8:
            return None
        known = sorted(starts)
        times = np.maximum.accumulate(np.interp(range(count), known, [starts[i] for i in known]))
        return [float(max(0, t)) for t in times] if times[-1] < length else None


class Sound:
    """One sentence, made faster than it is heard. Whoever plays it reads the pieces as they come."""

    def __init__(self, voice, words, slow, current):
        self.pieces, self.whole, self.ended, self.times, self.error = [], False, False, None, None
        self.stop, self.more = False, threading.Condition()
        threading.Thread(target=self._make, args=(voice, words, slow, current), daemon=True, name='harper-sound').start()

    def _make(self, voice, words, slow, current):
        try:
            made = voice.say(words, slow)
            try:
                for piece in made:
                    if self.stop or not current():
                        break
                    with self.more:
                        self.pieces.append(piece)
                        self.more.notify_all()
                else:
                    self.whole = True
            finally:
                made.close()
        except Exception as exc:
            self.error = exc
        finally:
            with self.more:
                self.ended = True
                self.more.notify_all()
        try:
            if self.whole and _ear:
                self.times = _ear.times(words, b''.join(self.pieces))
        except Exception as exc:
            print('Word times:', type(exc).__name__, flush=True)

    def __iter__(self):
        i = 0
        while True:
            with self.more:
                while i == len(self.pieces) and not self.ended:
                    self.more.wait()
                if i == len(self.pieces):
                    if self.error:
                        raise self.error
                    return
                piece = self.pieces[i]
            i += 1
            yield piece


_ear, _next = None, None  # _ear = Ear() gives real word times; _next is the sentence after the one that is heard
_said, SAID_S = {}, 1200  # this call's sentences as they sounded: going back plays the same sound, about 115 MB


def prepare(voice, words, slow, current):
    """The next sentence is made while this one is heard, so its word times are known before its first word."""
    global _next
    _next = (voice, words, slow), _said.get((voice, words, slow)) or Sound(voice, words, slow, current)


def sound_of(voice, words, slow, current):
    global _next
    ready, _next = _next, None
    if ready and ready[0] == (voice, words, slow) and not ready[1].error and (ready[1].whole or not ready[1].ended):
        return ready[1]
    if ready:
        ready[1].stop = True
    return _said.get((voice, words, slow)) or Sound(voice, words, slow, current)


def keep(voice, words, slow, sound):
    _said[voice, words, slow] = sound
    while sum(len(piece) for s in list(_said.values()) for piece in s.pieces) > SAID_S * RATE * 2:
        _said.pop(next(iter(_said)))


def play(voice, words, target, current, started, slow=False):
    """One sentence into the call's speaker. True when all of it was heard."""
    sound = sound_of(voice, words, slow, current)
    clock, player = Clock(words, sound), None
    try:
        for chunk in sound:
            if not current():
                return False
            if player is None:
                player = target()
                clock.start = time.monotonic() + .05
                started(player, clock)
            player.stdin.write(chunk)
            player.stdin.flush()  # held back, the first words of a sentence still being made came .6 s late
            clock.seconds += len(chunk) / 2 / RATE
        if player is None or not sound.whole:
            return False
        clock.whole = True
        keep(voice, words, slow, sound)
        player.stdin.close()
        return player.wait(clock.length() + 5) == 0 and current()
    except (OSError, ValueError, subprocess.TimeoutExpired):  # the player was stopped: somebody speaks
        if player is None:
            raise
        return False
    finally:
        sound.stop = True
        if player:
            if player.poll() is None:
                player.kill()
                player.wait(2)
            try:
                player.stdin.close()
            except OSError:
                pass


def serve():
    import queue

    import numpy as np
    import ptts
    voice = ptts.TTS(lang='en', voice='Harper')
    for _ in voice.stream('Ready.'):
        pass
    out, jobs, dropped = sys.stdout.buffer, queue.Queue(), set()

    def read():
        for line in sys.stdin:
            job = json.loads(line)
            dropped.add(job['cancel']) if 'cancel' in job else jobs.put(job)
        jobs.put(None)

    threading.Thread(target=read, daemon=True).start()
    out.write(struct.pack('<II', 0, 0))
    out.flush()
    while job := jobs.get():
        voice.set_conditions({'duration_delta': SLOWER} if job.get('slow') else {})
        for chunk in voice.stream(job['text']):
            if job['id'] in dropped:
                break
            sound = (np.asarray(chunk).ravel() * GAIN * 32767).clip(-32768, 32767).astype('<i2').tobytes()
            if sound:
                out.write(struct.pack('<II', job['id'], len(sound)) + sound)
                out.flush()
        out.write(struct.pack('<II', job['id'], 0))
        out.flush()


GAIN = 1.1  # about as loud as the other voices

if __name__ == '__main__':
    serve()
