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


def spoken(text):
    # Normalize prosodic boundaries only. Preserve literal digits and words.
    text = re.sub(r'["“”《》「」『』]', '', text)
    text = re.sub(r'—+|…+', '，', text)
    text = re.sub(r'([。！？!?])[，,、]+', r'\1', text)
    text = re.sub(r'(?<=[一-鿿]) +(?=[一-鿿])', '', text)
    text = re.sub(r'(?<=[一-鿿a-zA-Z0-9])\.(?=[A-Za-z]{2,5}\b|[A-Za-z]{2,5}[一-鿿])', '点', text)
    return re.sub(r'[，、,]+$', '。', text.strip()).lstrip('，、')


def phrases(text):
    rest = spoken(text)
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


def synthesize(text, voice):
    if len(text) > 280:
        raise ValueError()
    for part in phrases(text):
        if re.search(r'\w',part):
            yield from speak_phrase(part,voice)


def speak_phrase(text, voice):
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
        temperature=.45 if risky else .70, stream=True, streaming_interval=.64,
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
            if quiet <= rate * (.36 if voiced else .16):
                keep.append(window)
        if not keep:
            continue
        pcm = np.concatenate(keep)
        frames += len(pcm)
        if frames / rate > limit:
            raise DurationLimit()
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
