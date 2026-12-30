"""Train the offline reader on generated examples of the bundled DM Sans masks.

Run with --glare for the optional second opinion on washed-out letters.
Only needed to regenerate the two CNN assets. The Python build and browser
do not need the training libraries. Reference run uses CPU PyTorch 2.10.0,
NumPy 2.3.5 and Python 3.12. This script reads no camera data.
"""

import argparse
from pathlib import Path
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F
import time

ROOT = Path(__file__).resolve().parents[1]
torch.set_num_threads(3)
torch.manual_seed(81262)
alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZÆØÅ"
masks = (
    torch.from_numpy(
        np.fromfile(ROOT / "assets/dm-masks.bin", np.uint8).reshape((29, 3, 32, 32))
    ).float()
    / 255
)
xy = torch.arange(32).float() - 15.5
x = xy[None, None, :]
y = xy[None, :, None]


def noise(n):
    return torch.randn(n, 1, 1)


def samples(n, glare=False):
    def rnd(lo=0.0, hi=1.0):
        return torch.rand(n, 1, 1) * (hi - lo) + lo

    letters = torch.randint(0, len(alphabet), (n,))
    tiles = masks[letters, torch.randint(0, 3, (n,))]
    # Perspective, registration error, slightly different proportions.
    angle = rnd(-0.19, 0.19)
    size = rnd(0.88, 1.10)
    cx = x - noise(n).clamp(-2, 2) * 1.45
    cy = y - noise(n).clamp(-2, 2) * 1.55
    u = (cx + (angle + rnd(-0.09, 0.09)) * cy) / (size * rnd(0.85, 1.1))
    v = (cy - angle * cx) / (size * rnd(0.85, 1.1))
    # Fonts differ in where the diagonal strokes meet. Vary their
    # junction independently of the upright strokes.
    apex = (letters == alphabet.index("M"))[:, None, None]
    v = v + apex * (1 - (u / 9).abs()).clamp_min(0) * rnd(-1.5, 5)
    glyph = F.grid_sample(
        tiles[:, None], torch.stack([u, v], dim=3) / 16, align_corners=False
    )[:, 0]
    # Tiny point value near the lower right.
    spot = (cx - rnd(13, 20)) ** 2 + (cy - rnd(10, 18)) ** 2 * 0.45
    glyph = glyph + (spot < rnd(1, 6)) * rnd(0.2, 0.8)
    # Include non-letters: borders, streaks, small bonus text and off-centre fragments.
    reject = rnd() < 0.16
    stripe = (u + rnd(-14, 14) + v * rnd(-0.3, 0.3)).abs() < rnd(0.7, 4)
    other = (v + rnd(-14, 14)).abs() < rnd(0.8, 5)
    lines = (stripe * rnd(0.2, 1.0) + other * rnd(0.2, 1.0)).clamp(0, 1)
    dots = F.interpolate(torch.rand(n, 1, 6, 9), size=(32, 32), mode="nearest")[:, 0]
    background = torch.where(
        rnd() < 0.4, lines, (dots > 0.6) * (v.abs() < rnd(2, 11)) * rnd(0.2, 1.0)
    )
    background = torch.where(
        rnd() < 0.4, (u + v * rnd(-1, 1) > rnd(-12, 10)).float(), background
    )
    glyph = torch.where(reject, background, glyph)
    letters[reject.flatten()] = len(alphabet)

    # A shallow view spreads strokes more in one direction.
    def bluraxis(sigma):
        dist = (xy[None, :, None] - xy[None, None, :]) / sigma
        return torch.softmax(-0.5 * dist.square(), 2)

    a = rnd(0.25, 1.55)
    b = a + rnd(0, 4.5) * rnd(0.4, 1.1)
    vert = rnd() < 0.84
    glyph = (
        bluraxis(torch.where(vert, b, a)) @ glyph @ bluraxis(torch.where(vert, a, b))
    )
    if glare:
        # A webcam at table height may have only 3–10 sensor rows
        # across the print. Sample those rows *before* clipping, then
        # interpolate back to the grid, with a different phase each time.
        pitch = rnd(1.6, 5.4)
        phase = rnd(-0.5, 0.5)
        uv = torch.stack([x.expand(n, 32, 32), ((y + phase) * pitch).expand(n, 32, 32)], -1)
        glyph = torch.where(vert, glyph, glyph.transpose(1, 2))
        sensor = F.grid_sample(glyph[:, None], uv / 16, align_corners=False)[:, 0]
        peak = sensor.amax((1, 2), keepdim=True).clamp_min(0.01)
        ink = sensor / peak + noise(n) * x * 0.002
        # Some horizontal bars disappear almost entirely. Simulate
        # highlight rolloff, camera noise and a slight post-capture blur.
        cutoff = rnd(0.08, 0.63)
        ink = (ink - cutoff).clamp_min(0) + ink * rnd(0.01, 0.16)
        ink = ink + torch.randn_like(ink) * rnd(0.002, 0.035)
        uv = torch.stack([x.expand(n, 32, 32), (y / pitch - phase).expand(n, 32, 32)], -1)
        glyph = F.grid_sample(ink[:, None], uv / 16, align_corners=False)[:, 0]
        glyph = torch.where(vert, glyph, glyph.transpose(1, 2))
        glyph = glyph + torch.randn_like(glyph) * rnd(0.001, 0.017)
        return norm(F.avg_pool2d(glyph[:, None], 2)), letters
    # Exposure clipping, directional light and noise.
    glyph = glyph / glyph.amax((1, 2), keepdim=True).clamp_min(0.01)
    glyph = glyph + noise(n) * x * 0.003 + noise(n) * y * 0.003
    glyph = torch.clamp((glyph - rnd(-0.1, 0.42)) * rnd(0.9, 1.85), 0, 1)
    glyph = glyph + torch.randn_like(glyph) * rnd(0.002, 0.09)
    glyph = F.avg_pool2d(glyph[:, None], 2)
    return norm(glyph), letters


def norm(a):
    x = a - a.mean((2, 3), keepdim=True)
    return x / (x.square().mean((2, 3), keepdim=True) + 0.000001).sqrt()


def conv(a, b):
    return [nn.Conv2d(a, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU()]


def model():
    return nn.Sequential(
        *conv(1, 12),
        nn.MaxPool2d(2),
        *conv(12, 20),
        nn.MaxPool2d(2),
        *conv(20, 32),
        nn.Flatten(),
        nn.Dropout(0.18),
        nn.Linear(512, 30),
    )


def train(end=3200, n=128, glare=False):
    net = model()
    opt = torch.optim.AdamW(net.parameters(), lr=0.004)
    sched = torch.optim.lr_scheduler.OneCycleLR(
        opt, 0.005, total_steps=end, pct_start=0.1
    )
    start = time.monotonic()
    for i in range(1, end + 1):
        a, b = samples(n, glare)
        opt.zero_grad()
        out = net(a)
        loss = F.cross_entropy(out, b, label_smoothing=0.02)
        loss.backward()
        opt.step()
        sched.step()
        if i % 150 == 0 or i in (end, 10):
            print(
                i,
                round(time.monotonic() - start, 1),
                round(loss.item(), 3),
                round((out.argmax(1) == b).float().mean().item(), 3),
                flush=True,
            )
    return net.eval()


@torch.no_grad()
def export(net, filename="tile-cnn.bin"):
    # Fold BN into each convolution. Store one float32 scale per output
    # channel, followed by float32 biases and signed byte weights (OIHW).
    data = bytearray()
    for i, layer in enumerate(net):
        if isinstance(layer, nn.Conv2d):
            layer = torch.nn.utils.fusion.fuse_conv_bn_eval(layer, net[i + 1])
        elif not isinstance(layer, nn.Linear):
            continue
        w = layer.weight.flatten(1)
        scale = w.abs().amax(1) / 127
        data.extend(scale.numpy().astype("<f4").tobytes())
        data.extend(layer.bias.numpy().astype("<f4").tobytes())
        data.extend((w / scale[:, None]).round().to(torch.int8).numpy().tobytes())
    (ROOT / "assets" / filename).write_bytes(data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--glare", action="store_true")
    if parser.parse_args().glare:
        export(train(4500, glare=True), "glare-cnn.bin")
    else:
        export(train())
