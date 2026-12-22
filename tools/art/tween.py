"""Smooth in-between drawings from two key drawings, on the GPU with torch alone (no model to download).
A smooth displacement field that turns A into B (and one that turns B into A) is fitted from coarse to fine; the
in-between warps both part of the way and joins them where both have paint."""
import numpy as np, torch, torch.nn.functional as F

DEV = "cuda" if torch.cuda.is_available() else "cpu"

def tens(rgba):
    a = torch.from_numpy(np.asarray(rgba).copy()).float().to(DEV) / 255
    return torch.cat([a[..., :3] * a[..., 3:], a[..., 3:]], -1).permute(2, 0, 1)

def grid(n, s):
    y, x = torch.meshgrid(torch.linspace(-1 + 1 / s, 1 - 1 / s, s, device=DEV), torch.linspace(-1 + 1 / s, 1 - 1 / s, s, device=DEV), indexing="ij")
    return torch.stack([x, y], -1).expand(n, s, s, 2)

def warp(im, flow):
    s = im.shape[-1]
    return F.grid_sample(im, grid(len(im), s) + flow.permute(0, 2, 3, 1), align_corners=False, padding_mode="border")

def fit(a, b, smooth=0.9):
    """Flow per pair so that warp(a, flow) looks like b. Batched."""
    flow = torch.zeros(len(a), 2, 6, 6, device=DEV)
    for s, cells, steps in ((24, 6, 90), (48, 10, 90), (96, 18, 90), (160, 30, 70)):
        A, B = (F.interpolate(t, (s, s), mode="area") for t in (a, b))
        flow = F.interpolate(flow, (cells, cells), mode="bicubic", align_corners=True).detach().requires_grad_()
        opt = torch.optim.Adam([flow], lr=0.012)
        w = torch.tensor([1, 1, 1, 1.6], device=DEV).view(1, 4, 1, 1)
        for _ in range(steps):
            up = F.interpolate(flow, (s, s), mode="bicubic", align_corners=True)
            d = ((warp(A, up) - B) * w).abs().mean((1, 2, 3))
            reg = (flow[..., 1:, :] - flow[..., :-1, :]).pow(2).mean((1, 2, 3)) + (flow[..., 1:] - flow[..., :-1]).pow(2).mean((1, 2, 3))
            loss = (d + smooth * reg * cells / 6).sum()
            opt.zero_grad(); loss.backward(); opt.step()
    return flow.detach()

def between(a, b, ts):
    """[N,4,H,W] keys a, b (premultiplied) -> (list over ts of [N,4,H,W], misfit per pair).
    The misfit is how much paint still differs after the warp; above about 0.07 the poses are too far apart to join."""
    S = a.shape[-1]
    f, g = (F.interpolate(x, (S, S), mode="bicubic", align_corners=True) for x in (fit(a, b), fit(b, a)))
    ink = (a[:, 3:].mean((1, 2, 3)) + b[:, 3:].mean((1, 2, 3))).clamp(min=1e-3)
    miss = ((warp(a, f) - b).abs().mean((1, 2, 3)) + (warp(b, g) - a).abs().mean((1, 2, 3))) / ink
    out = []
    for t in ts:
        p, q = warp(a, f * t), warp(b, g * (1 - t))
        # a soft but quick hand-over keeps the drawing crisp instead of a long double exposure
        k = min(1, max(0, (t - 0.5) * 2.2 + 0.5))
        out.append(p * (1 - k) + q * k)
    return out, miss.tolist()

def image(t):
    from PIL import Image
    a = t[3:].clamp(1e-4, 1); rgb = (t[:3] / a).clamp(0, 1) * (t[3:] > 0.004)
    return Image.fromarray((torch.cat([rgb, t[3:].clamp(0, 1)]).permute(1, 2, 0) * 255).round().byte().cpu().numpy(), "RGBA")
