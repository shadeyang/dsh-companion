"""Offline streaming TTS child. Only read text from stdin, never log it."""
import base64
import io
import json
import os
from pathlib import Path
import re
import sys
import wave

wire = os.fdopen(os.dup(1), 'w', encoding='ascii')
os.dup2(2, 1)


def emit(**event):
    print(json.dumps(event, allow_nan=False), file=wire, flush=True)


def spoken(text, continuous=False):
    # Normalize prosodic boundaries only. Preserve literal digits and words.
    text = re.sub(r'["“”《》「」『』]', '', text)
    text = re.sub(r'—+|…+', '，', text)
    text = re.sub(r'([。！？!?])[，,、]+', r'\1', text)
    text = re.sub(r'(?<=[一-鿿]) +(?=[一-鿿])', '', text)
    text = re.sub(r'(?<=[一-鿿a-zA-Z0-9])\.(?=[A-Za-z]{2,5}\b|[A-Za-z]{2,5}[一-鿿])', '点', text)
    if continuous:
        # Preserve natural clause endings. Reduce repeated exclamation marks
        # in the speech input only; captions retain the original punctuation.
        text = re.sub(r'[!！]{2,}', '！', text)
        text = re.sub(r'[?？]{2,}', '？', text)
        return text.strip().lstrip('，、')
    return re.sub(r'[，、,]+$', '。', text.strip()).lstrip('，、')


def phrases(text, continuous=False):
    rest = spoken(text, continuous)
    # Let Serena infer intonation across short clauses. Prefer a true sentence
    # boundary; do not turn an intermediate comma into a full stop.
    if continuous:
        while len(rest) > 56:
            cuts = [m.end() for m in re.finditer('[。！？!?；]', rest)
                    if 18 <= m.end() <= 52 and len(rest)-m.end() >= 6]
            if not cuts:
                cuts = [m.end() for m in re.finditer('[，、,]', rest)
                        if 18 <= m.end() <= 52 and len(rest)-m.end() >= 6]
            if not cuts:
                break
            yield rest[:cuts[-1]]
            rest = rest[cuts[-1]:].strip()
        if rest:
            yield rest
        return
    while len(rest) > 23:
        cuts = [m.end() for m in re.finditer('[，。！？、!?]', rest)
                if 7 <= m.end() <= 22 and len(rest) - m.end() >= 5]
        if not cuts:
            break
        cut = min(cuts, key=lambda i:abs(i-15))
        yield spoken(rest[:cut])
        rest = rest[cut:].strip()
    if rest:
        yield rest


class DurationLimit(Exception):
    pass


class Level:
    def __init__(self):
        self.gain = None

    def apply(self, pcm):
        # Estimate the speaking level, ignoring pauses and faint breath.
        # A gain ramp rather than independent chunk normalization prevents pumping.
        n = len(pcm)//480
        if n:
            rms = np.sqrt(np.mean(pcm[:n*480].reshape(n,480)**2, axis=1))
            active = rms[rms > .009]
        else:
            active = []
        goal = self.gain or 1.
        if len(active) >= 4:
            level = np.percentile(active, 70)
            goal = float(np.clip(.072 / level, .45, 3.2))
            if self.gain is None:
                self.gain = goal
        if self.gain is not None:
            ramp = np.arange(1, len(pcm)+1, dtype=np.float32)
            gain = goal + (self.gain-goal)*np.exp(-ramp/7200)
            self.gain = float(gain[-1])
            pcm = pcm * gain
        peak = np.abs(pcm)
        return np.where(peak<=.70, pcm, np.sign(pcm)*(.70+.25*np.tanh((peak-.70)/.25)))


def synthesize(text, voice):
    if len(text) > 280:
        raise ValueError()
    level = Level() if voice == 'serena' else None
    for part in phrases(text, level is not None):
        if re.search(r'\w',part):
            yield from speak_phrase(part,voice,level)


def speak_phrase(text, voice, level):
    if voice not in ('serena', 'vivian') or not 0 < len(text) <= 280:
        raise ValueError()
    chars = len(re.findall(r'\w', text))
    # A single prolonged exclamation can consume the entire token budget.
    # Hold such clauses for validation. Ordinary sentences stream immediately.
    risky = bool(re.match(r'^[\s“「]*(?:咦|啊|哎|嗯|哦|哇|唉|呀|诶|欸|哈|噢)[，。！？…,.!?\s]', text))
    if re.match(r'^[一-鿿]{1,2}[。，][一-鿿]',text):
        risky = True
        text = re.sub(r'^([一-鿿]{1,2})。',r'\1，',text)
    limit = min(36, 1.65 + chars * 0.49)
    if risky:
        limit = min(limit, 1.6 + chars * .36)
    frames = 0
    quiet = 0
    pending = []
    voiced = False
    mx.random.seed(43 if risky else 44)
    for chunk in model.generate(
        text=text, voice=voice, lang_code='chinese' if re.search('[一-鿿]', text) else 'auto',
        temperature=.45 if risky else (.50 if level else .70), stream=True, streaming_interval=.64,
        max_tokens=int((limit + 1) * 12.5), verbose=False,
    ):
        pcm = np.asarray(chunk.audio, dtype=np.float32).flatten()
        rate = int(chunk.sample_rate)
        if not len(pcm):
            continue
        if rate != 24000 or not np.isfinite(pcm).all():
            raise ValueError()
        # Bound dead air without treating a long natural pause as an engine
        # crash. Keep a short tail and only count emitted frames for duration.
        keep = []
        for start in range(0, len(pcm), 480):
            window = pcm[start:start+480]
            quiet = quiet + len(window) if np.max(np.abs(window)) < .004 else 0
            voiced |= quiet == 0
            pause = (.27 if voiced else .075) if level else (.36 if voiced else .16)
            if quiet <= rate * pause:
                keep.append(window)
        if not keep:
            continue
        pcm = np.concatenate(keep)
        frames += len(pcm)
        if frames / rate > limit:
            raise DurationLimit()
        if level:
            pcm = level.apply(pcm)
        buf = io.BytesIO()
        with wave.open(buf, 'wb') as output:
            output.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
            output.writeframes((np.clip(pcm, -1, 1) * 32767).astype('<i2').tobytes())
        packet = dict(audio=base64.b64encode(buf.getvalue()).decode('ascii'), seconds=len(pcm)/rate)
        if risky:
            pending.append(packet)
        else:
            yield packet
    if not frames or not voiced:
        raise DurationLimit()
    yield from pending


if __name__ == '__main__':
    from mlx_audio.tts.utils import load_model
    import mlx.core as mx
    import numpy as np
    model = load_model(str(Path(sys.argv[1]).resolve()))
    for line in sys.stdin:
        try:
            job = json.loads(line)
            warm = job.get('op') == 'warm'
            for event in synthesize('早上好。' if warm else job['text'], job.get('voice','serena')):
                if not warm:
                    emit(**event)
            emit(done=True)
        except DurationLimit:
            emit(error='NATURAL_LIMIT')
        except Exception:
            emit(error='NATURAL_SYNTH')
