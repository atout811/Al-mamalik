"""Builds the battle effect sounds in apps/client/public/assets/sfx/ from Kenney CC0 recordings and generated noise.

Kenney has metal, wood, glass and footsteps but no fire, blast, wind, bow or horn: those are generated here.
Run: uv run --no-project --with numpy python tools/audio/build_battle_sfx.py <folder of the kenney-audio packs>
Needs ffmpeg. The same input always gives the same sounds.
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parents[2] / 'apps/client/public/assets/sfx'
PACKS = Path(sys.argv[1])
rng = np.random.default_rng(7)


def rec(name: str, rate: float = 1.0) -> np.ndarray:
    """A Kenney recording, peak 1; a lower rate is deeper and slower."""
    path = next(PACKS.rglob(f'{name}.ogg'))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).astype(float)
    x = np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), x)
    return x / np.abs(x).max()


def t(sec: float) -> np.ndarray:
    return np.arange(int(SR * sec)) / SR


def band(x: np.ndarray, lo: float, hi: float) -> np.ndarray:
    """Keeps lo..hi Hz with soft edges."""
    f = np.fft.rfftfreq(len(x), 1 / SR) + 1e-9
    gain = 1 / np.sqrt(1 + (lo / f) ** 4) / np.sqrt(1 + (f / hi) ** 4)
    y = np.fft.irfft(np.fft.rfft(x) * gain, len(x))
    return y / (np.abs(y).max() + 1e-9)


def noise(sec: float, lo: float, hi: float) -> np.ndarray:
    return band(rng.standard_normal(int(SR * sec)), lo, hi)


def fade(sec: float, attack: float, decay: float) -> np.ndarray:
    x = t(sec)
    return np.minimum(1, x / attack) * np.exp(-np.maximum(0, x - attack) / decay) * np.minimum(1, (sec - x) / 0.03)


def whoosh(sec: float, f0: float, f1: float) -> np.ndarray:
    """Air whose pitch slides from f0 to f1, loudest in the middle."""
    x = t(sec) / sec
    out = np.zeros(len(x))
    centre = np.log(f0) + (np.log(f1) - np.log(f0)) * x
    for c in np.geomspace(min(f0, f1) * 0.7, max(f0, f1) * 1.4, 14):
        out += noise(sec, c * 0.85, c * 1.18) * np.exp(-(((centre - np.log(c)) / 0.28) ** 2))
    out *= np.sin(np.pi * x) ** 1.3
    return out / np.abs(out).max()


def boom(sec: float, f0: float = 130, f1: float = 42) -> np.ndarray:
    x = t(sec)
    f = f1 + (f0 - f1) * np.exp(-x * 14)
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) + noise(sec, 40, 420) * 0.7) * fade(sec, 0.004, sec / 4) / 1.4


def crackle(sec: float, per_sec: float) -> np.ndarray:
    out = np.zeros(int(SR * sec) + 900)
    for at in rng.integers(0, int(SR * sec), int(sec * per_sec)):
        n = int(rng.integers(90, 800))
        out[at:at + n] += rng.standard_normal(n) * np.exp(-np.arange(n) / (n / 5)) * rng.uniform(0.2, 1) ** 2
    return band(out[:int(SR * sec)], 700, 6500)


def twang(freq: float) -> np.ndarray:
    x = t(0.2)
    return sum(np.sin(2 * np.pi * freq * k * x + k) * np.exp(-x * (16 + 9 * k)) / k for k in range(1, 7)) / 1.8


def room(x: np.ndarray, sec: float, wet: float) -> np.ndarray:
    tail = noise(sec, 250, 4500) * np.exp(-t(sec) * 5 / sec)
    n = len(x) + len(tail)
    y = np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(tail, n), n)
    return np.pad(x, (0, len(tail))) + y / (np.abs(y).max() + 1e-9) * wet


def mix(*parts: tuple[float, float, np.ndarray]) -> np.ndarray:
    """(second, gain, sound) laid over each other."""
    out = np.zeros(max(int(at * SR) + len(x) for at, _, x in parts))
    for at, gain, x in parts:
        i = int(at * SR)
        out[i:i + len(x)] += x * gain
    return out


def horn() -> np.ndarray:
    out = np.zeros(int(SR * 1.25))
    for at, sec, f in ((0, 0.3, 233.1), (0.27, 0.95, 349.2)):
        x = t(sec)
        ph = 2 * np.pi * np.cumsum(f * (1 - 0.05 * np.exp(-x * 30)) * (1 + 0.004 * np.sin(2 * np.pi * 5.2 * x))) / SR
        swell = np.minimum(1, x / 0.07) * np.minimum(1, (sec - x) / 0.16)
        y = sum(np.sin(k * ph) * swell ** (0.8 + k * 0.3) / k ** 1.15 for k in range(1, 12))
        i = int(at * SR)
        out[i:i + len(x)] += y[:len(out) - i]
    return room(out / np.abs(out).max(), 0.5, 0.22)


def chime() -> np.ndarray:
    parts = []
    for k, f in enumerate((784, 988, 1175, 1568)):
        x = t(0.8)
        y = sum(a * np.sin(2 * np.pi * f * m * x) * np.exp(-x * d) for m, a, d in ((1, 1, 5), (2.76, 0.3, 11), (5.4, 0.1, 20)))
        parts.append((k * 0.075, 0.5 + 0.12 * k, y * np.minimum(1, x / 0.004)))
    return room(mix(*parts, (0, 0.12, whoosh(0.6, 2500, 6000))), 0.5, 0.2)


def pick(name: str, n: int) -> str:
    return f'{name}_{n % 5:03d}'


def sounds() -> dict[str, np.ndarray]:
    fire = noise(2.3, 120, 1100) * (0.75 + 0.25 * np.interp(t(2.3) * 13, np.arange(40), rng.uniform(-1, 1, 40)))
    gusts = 0.6 + 0.4 * np.sin(2 * np.pi * t(3) / 1.15 + 1)
    swirl = 0.6 + 0.4 * np.sin(2 * np.pi * 3.2 * t(1.7))
    return {
        'arrows': mix(*((k * 0.034, 0.75 - k * 0.07, twang(150 + 17 * (k * 3 % 5))) for k in range(5)),
                      *((0.03 + k * 0.05, 0.5, whoosh(0.34, 3600 - k * 300, 1300)) for k in range(3))),
        'arrowsHit': mix(*((k * 0.043 + 0.012 * (k % 2), 0.9 - k * 0.1, rec(pick('impactSoft_medium', k), 1.5 + 0.12 * k)) for k in range(5)),
                         *((k * 0.07, 0.35, rec(pick('impactWood_light', k), 1.5)) for k in range(3))),
        'aimed': mix((0, 0.3, rec('creak1', 1.6)[:int(SR * 0.2)] * np.hanning(int(SR * 0.2))), (0.16, 1, twang(118)), (0.165, 0.7, twang(177)),
                     (0.18, 0.75, whoosh(0.5, 5200, 1500)), (0.2, 0.12, chime()[:SR // 2] * fade(0.5, 0.01, 0.15))),
        'mirror': room(mix((0, 0.8, rec('impactMetal_light_001', 1.25)), (0.01, 0.35, rec('impactBell_heavy_002', 1.7)),
                           (0.05, 0.5, whoosh(0.4, 1200, 4200)), (0.09, 0.4, rec('impactMetal_light_003', 1.5))), 0.35, 0.2),
        'potThrow': mix((0, 0.8, whoosh(0.5, 380, 900)), (0, 0.4, whoosh(0.5, 900, 2200)), (0.05, 0.25, crackle(0.45, 60))),
        'potSmash': mix((0, 0.9, rec('impactGlass_heavy_001', 0.72)), (0, 0.5, rec('impactPlank_medium_002', 0.9)), (0.05, 0.45, rec('impactGlass_medium_003', 0.8)),
                        (0.02, 0.8, whoosh(0.6, 260, 800)), (0.12, 0.35, crackle(0.75, 70) * fade(0.75, 0.05, 0.3))),
        'burst': mix((0, 1, boom(1.2)), (0.1, 0.7, boom(0.9, 160, 55)), (0.24, 0.6, boom(0.9, 110, 38)), (0, 0.5, noise(0.6, 300, 5000) * fade(0.6, 0.003, 0.1)),
                     (0.05, 0.35, rec('impactGlass_heavy_003', 0.7)), (0.32, 0.25, rec('impactMining_002', 0.8)), (0.45, 0.2, rec('impactMining_004', 0.9)),
                     (0.25, 0.4, crackle(1.4, 55) * fade(1.4, 0.1, 0.5))),
        'charge': mix(*((k * 0.062, 0.25 + k * 0.08, rec(f'footstep0{k % 5}', 0.8)) for k in range(4)), (0.2, 0.75, boom(0.5, 150, 55)),
                      (0.2, 0.7, rec('impactPunch_heavy_001', 0.85)), (0.21, 0.5, rec('impactPlate_heavy_002', 0.9)), (0.27, 0.35, rec('impactWood_heavy_001', 0.9)),
                      (0.22, 0.3, noise(0.5, 200, 1800) * fade(0.5, 0.02, 0.15))),
        'brace': mix((0, 0.4, rec('drawKnife2', 1.3)), (0.1, 0.8, rec('impactMetal_medium_001')), (0.13, 0.6, rec('impactMetal_medium_003', 0.85)),
                     (0.15, 0.75, rec('impactWood_heavy_003', 1.1)), (0.24, 0.4, rec('impactPlank_medium_001', 1.4))),
        'breach': mix((0, 0.9, rec('impactPlate_heavy_001', 0.8)), (0.01, 0.6, boom(0.4, 170, 60)), (0.03, 0.8, rec('impactWood_heavy_002', 0.85)),
                      (0.12, 0.45, rec('impactPlank_medium_003', 1.3)), (0.19, 0.35, rec('impactMetal_light_002', 0.8))),
        'heal': chime(),
        'shieldWall': mix((0, 0.7, rec('impactPlate_medium_001', 0.9)), (0.08, 0.75, rec('impactPlate_medium_003', 0.95)),
                          (0.17, 0.95, rec('impactPlate_medium_000', 0.8)), (0.17, 0.4, rec('impactWood_medium_002', 0.8))),
        'fireTrap': mix((0, 0.9, whoosh(0.75, 180, 1300)), (0.18, 0.75, boom(0.8, 120, 48)), (0.2, 0.6, fire * fade(2.3, 0.15, 0.9)),
                        (0.25, 0.45, crackle(2.1, 60) * fade(2.1, 0.1, 0.9))),
        'sandPit': mix((0, 0.6, boom(0.9, 85, 38)), (0, 0.85, noise(1.7, 150, 900) * swirl * fade(1.7, 0.2, 0.7)),
                       (0.05, 0.4, noise(1.6, 1500, 5000) * swirl[:int(SR * 1.6)] * fade(1.6, 0.25, 0.5))),
        'stakes': mix((0, 0.5, noise(0.4, 150, 1300) * fade(0.4, 0.02, 0.12)), *((k * 0.05, 0.95 - k * 0.1, rec(pick('impactWood_heavy', k), 0.85 + 0.09 * k)) for k in range(6)),
                      (0.12, 0.4, rec('impactMining_001', 0.9))),
        'storm': (noise(3, 180, 750) * gusts + noise(3, 700, 2600) * 0.45 * np.roll(gusts, SR // 5)) * np.minimum(1, t(3) / 0.5) * np.minimum(1, (3 - t(3)) / 1.3),
        'horn': horn(),
        'clash': mix((0, 0.7, rec('impactMetal_light_000', 1.15)), (0.07, 0.4, rec('knifeSlice2', 1.3)), (0.13, 0.5, rec('impactMetal_light_004', 1.3))),
    }


def main() -> None:
    for name, x in sounds().items():
        x = band(x, 45, 11000)
        # Rounds off the sharpest peaks so quiet phone speakers still carry the body of the sound.
        x = np.tanh(x * 1.6)
        x *= 0.8 / np.abs(x).max()
        last = np.nonzero(np.abs(x) > 0.004)[0][-1] + 1
        x = x[:last] * np.minimum(1, np.arange(last)[::-1] / (SR * 0.06))
        out = OUT / f'{name}.ogg'
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libvorbis',
                        '-q:a', '2', '-map_metadata', '-1', str(out)], input=x.astype(np.float32).tobytes(), check=True)
        rms = 20 * np.log10(np.sqrt(np.mean(x[:int(SR * 0.4)] ** 2)))
        print(f'{name:11}{len(x) / SR:5.2f}s {out.stat().st_size / 1024:5.1f} KB  first 0.4s {rms:6.1f} dB')


if __name__ == '__main__':
    main()
