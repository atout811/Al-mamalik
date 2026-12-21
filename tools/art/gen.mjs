// Generate painted game assets through a local ComfyUI (FLUX.2 klein 4B, 4 steps).
// Usage: node tools/art/gen.mjs <jobs.json> [onlyName,...]
// jobs.json: { "style": "...", "ref": "path/to/style-ref.png"?, "out": "dir", "jobs": [{ "name", "prompt", "seeds": [n], "w"?, "h"?, "ref"? }] }
// Each job is rendered once per seed to <out>/<name>-<seed>.png. A ref image (style reference) is fed through
// ReferenceLatent so every asset shares the approved look. Raw output goes to art-src/ (not in git); sources are listed in docs/m4-assets.md.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

const API = process.env.COMFY ?? 'http://127.0.0.1:8188';
const [jobsPath, only] = process.argv.slice(2);
const cfg = JSON.parse(await readFile(jobsPath, 'utf8'));
const base = dirname(resolve(jobsPath));
const outDir = resolve(base, cfg.out);
await mkdir(outDir, { recursive: true });

const uploaded = new Map();
async function upload(path) {
  if (uploaded.has(path)) return uploaded.get(path);
  const buf = await readFile(path);
  const fd = new FormData();
  fd.append('image', new Blob([buf], { type: 'image/png' }), 'mml-' + basename(path));
  fd.append('overwrite', 'true');
  const r = await fetch(`${API}/upload/image`, { method: 'POST', body: fd });
  const j = await r.json();
  uploaded.set(path, j.name);
  return j.name;
}

function graph(text, seed, w, h, refName) {
  const g = {
    1: {
      class_type: 'UNETLoader',
      inputs: { unet_name: 'flux-2-klein-4b.safetensors', weight_dtype: 'default' },
    },
    2: {
      class_type: 'CLIPLoader',
      inputs: { clip_name: 'qwen_3_4b_fp4_flux2.safetensors', type: 'flux2', device: 'default' },
    },
    3: { class_type: 'VAELoader', inputs: { vae_name: 'flux2-vae.safetensors' } },
    4: { class_type: 'CLIPTextEncode', inputs: { text, clip: ['2', 0] } },
    5: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['4', 0] } },
    6: {
      class_type: 'CFGGuider',
      inputs: { model: ['1', 0], positive: ['4', 0], negative: ['5', 0], cfg: 1 },
    },
    7: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    8: { class_type: 'Flux2Scheduler', inputs: { steps: 4, width: w, height: h } },
    9: { class_type: 'EmptyFlux2LatentImage', inputs: { width: w, height: h, batch_size: 1 } },
    10: { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
    11: {
      class_type: 'SamplerCustomAdvanced',
      inputs: {
        noise: ['10', 0],
        guider: ['6', 0],
        sampler: ['7', 0],
        sigmas: ['8', 0],
        latent_image: ['9', 0],
      },
    },
    12: { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
    13: { class_type: 'SaveImage', inputs: { images: ['12', 0], filename_prefix: 'mml' } },
  };
  if (refName) {
    g[20] = { class_type: 'LoadImage', inputs: { image: refName } };
    g[21] = {
      class_type: 'ImageScaleToTotalPixels',
      inputs: { image: ['20', 0], upscale_method: 'lanczos', megapixels: 1, resolution_steps: 1 },
    };
    g[22] = { class_type: 'VAEEncode', inputs: { pixels: ['21', 0], vae: ['3', 0] } };
    g[23] = { class_type: 'ReferenceLatent', inputs: { conditioning: ['4', 0], latent: ['22', 0] } };
    g[6].inputs.positive = ['23', 0];
  }
  return g;
}

async function run(g) {
  const r = await fetch(`${API}/prompt`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: g }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(body));
  const id = body.prompt_id;
  for (;;) {
    await new Promise((res) => setTimeout(res, 700));
    const item = (await (await fetch(`${API}/history/${id}`)).json())[id];
    if (!item) continue;
    if (item.status?.status_str === 'error') throw new Error(JSON.stringify(item.status.messages));
    const img = Object.values(item.outputs ?? {}).flatMap((o) => o.images ?? [])[0];
    if (img) {
      const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder, type: img.type });
      return Buffer.from(await (await fetch(`${API}/view?${q}`)).arrayBuffer());
    }
  }
}

const pick = only ? new Set(only.split(',')) : null;
for (const job of cfg.jobs) {
  if (pick && !pick.has(job.name)) continue;
  const refPath = job.ref === null ? null : (job.ref ?? cfg.ref);
  const refName = refPath ? await upload(resolve(base, refPath)) : null;
  const text = `${job.prompt}. ${job.style ?? cfg.style}`;
  for (const seed of job.seeds ?? [1]) {
    const t = Date.now();
    const png = await run(graph(text, seed, job.w ?? 1024, job.h ?? 1024, refName));
    const file = join(outDir, `${job.name}-${seed}.png`);
    await writeFile(file, png);
    console.log(`${basename(file)} ${((Date.now() - t) / 1000).toFixed(1)}s`);
  }
}
