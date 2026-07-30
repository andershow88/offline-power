# Offline Image Generation — Feasibility Analysis & Plan

Date: 30.07.2026 · Status: **analysis only — nothing implemented, awaiting approval**
Scope: add an image generation section to the Mac version of Offline Document Power.
Windows version stays frozen (per the standing agreement) and is not affected.

---

## 1. Executive summary

**Verdict: highly feasible, low effort, proven on this exact machine.**

The user's Mac already has everything needed: Ollama 0.32.4 with the image model
`x/z-image-turbo` (Alibaba, Apache 2.0). A real benchmark on this M5 Pro produced
photorealistic 1024×1024 images in **~54–57 seconds each**, fully offline.

Recommended architecture: treat the locally installed Ollama as an **optional image
backend** — the app detects it at `127.0.0.1:11434`, shows the new Images section only
when Ollama + model are present, and enforces the one-model-at-a-time rule itself.
Zero new bytes shipped, zero new dependencies, crash-isolated, ~1–2 days of work for
the MVP.

What does NOT work today: image generation on **Windows** (Ollama's image engine is
macOS-only as of July 2026 — fits our frozen-Windows policy), and true image
**editing** (inpainting/img2img is not yet exposed by any viable offline path on this
hardware) — v1 is generation only, editing is a revisit item.

---

## 2. Locked design decisions (user requirements)

These came out of the design discussion and are fixed:

1. **Separate app section** for images ("Images" panel) — image work never mixes into
   the document chat.
2. **One large model at a time, enforced by the app** — starting an image generation
   automatically unloads the chat model first, and vice versa. Manual stop remains
   possible but is never required.
3. **Exception:** the embedding model (~1 GB) may coexist, as it does today with chat.
4. **Optional "Enhance prompt" convenience:** a button that briefly loads the small
   chat model, turns a short (possibly German) idea into a detailed English image
   prompt, unloads it, then runs the image model. Strictly sequential — never parallel.
5. **UI fully in English**, like the rest of the app.
6. **v1 = generation only.** Editing comes later if/when a solid offline path exists.

---

## 3. Ground truth: measured on THIS machine (30.07.2026)

| Measurement | Result |
|---|---|
| Model | `x/z-image-turbo` (6B DiT + Qwen3-4B text encoder, FP8) |
| On disk / resident while generating | **12 GB** (`ollama ps`; earlier 9.1 GB estimate was a rounding artifact) |
| Cold start (first image incl. model load) | **57 s** |
| Warm (model already loaded) | **54–57 s per image** (two independent runs: 54 s and 57 s) |
| Output | 1024×1024 PNG, 1.1–2.3 MB |
| Quality (visually inspected) | Genuinely photorealistic (water droplets, depth of field, correct lighting); style prompts (watercolor) followed accurately |
| Memory release | Ollama auto-unloads after ~5 min idle; `keep_alive: 0` forces immediate release |

Planning number: **~60 s per image, warm.** The earlier concern about M5-specific
Metal-kernel failures in Ollama (issues #13833/#13896, early 2026) is **retired** —
generation demonstrably works on this M5 Pro with Ollama 0.32.4.

---

## 4. Technology landscape (verified July 2026)

### 4.1 Ollama image generation — the macOS path (recommended)

- Experimental feature since 20.01.2026. Official models: `x/z-image-turbo`
  (Apache 2.0) and `x/flux2-klein` (4B: Apache 2.0, 5.7 GB; 9B: non-commercial).
- **macOS-only** — implemented via an MLX runner; Windows/Linux "coming soon" since
  January, still unshipped as of v0.32.5 (27.07.2026).
- API: `POST http://127.0.0.1:11434/api/generate` — same endpoint as text. Response is
  NDJSON; progress events stream during denoising (usable for a progress bar with
  `stream: true`), final line carries the finished PNG as base64 in an `image` field.
  Parameters: `width`, `height` (default 1024), `steps` (model default 8–9), `seed`.
  An OpenAI-compatible `/v1/images/generations` also exists.
- Detection is trivial and offline-safe: `GET /api/version` + `/api/tags`.
- Not supported by Ollama's image engine yet: LoRA, ControlNet, inpainting, img2img.
- Caveat: the API is explicitly experimental and may change between Ollama versions →
  isolate all calls in one adapter module; degrade gracefully if the contract drifts.

### 4.2 stable-diffusion.cpp — the future Windows path (not now)

- The llama.cpp sibling for images: MIT, very actively maintained, supports every
  relevant family incl. Z-Image (since 12/2025) and Qwen-Image. Small prebuilt
  binaries (Windows Vulkan 38 MB, CPU 24 MB) + an `sd-server` with HTTP API.
- **Unusable on macOS today:** the official Mac binary is CPU-only, and the Metal
  backend has confirmed open performance bugs (issues #1030, #1145 — up to minutes
  per *step*). Verified by the critique pass with the primary sources.
- On Windows it is the credible future path (Vulkan build + Z-Image GGUF ~6.5 GB
  pipeline), **when** we ever want image generation there. CPU-only PCs would see
  many minutes per image — expectation management required.
- Node bindings exist but are immature/unmaintained → if ever used, spawn the binary
  as a child process (also gives crash isolation).

### 4.3 Direct MLX / Python bundling — rejected

Bundling Python+MLX inside the Electron app would add hundreds of MB and a fragile
dependency chain. Pointless here: Ollama's image runner IS MLX — we get that
performance through a stable local HTTP API without shipping anything.

### 4.4 Model shortlist for this hardware (24 GB M5 Pro)

| Model | Size | Speed (M5 Pro est.) | License | Verdict |
|---|---|---|---|---|
| **Z-Image Turbo** | 12 GB FP8 | **~60 s measured** | Apache 2.0 | **v1 choice — installed & proven; top open-weight quality in its class, best-in-class text rendering (EN/ZH)** |
| FLUX.2 klein 4B | 5.7 GB | est. 20–45 s (untested) | Apache 2.0 | Worth a later test: smaller + likely faster, `ollama pull x/flux2-klein:4b` — same API, zero code changes |
| Z-Image base | ~12 GB | est. 4–6 min (30–50 steps) | Apache 2.0 | Higher artistic ceiling, too slow for interactive use |
| Qwen-Image 20B | ~21 GB quantized | minutes | Apache 2.0 | Best text-in-image, but does not fit 24 GB alongside anything |
| SDXL / SD3.5 family | 3.5–16 GB | varies | permissive | Outclassed in 2026 — only interesting as a weak-Windows-PC tier someday |
| HiDream-O1 (05/2026) | ~10 GB | n/a | MIT | Top arena ranking but no Mac tooling yet — watch item |

All models want **English prompts** — which is exactly what the Enhance-prompt button
solves for German input.

---

## 5. Recommended architecture

```
┌──────────────────────────── Electron app ───────────────────────────┐
│  UI: new "Images" panel (prompt, size/steps/seed, gallery)          │
│  Express server                                                     │
│   ├─ engine.ts (chat, node-llama-cpp)      ← unloaded before image  │
│   ├─ embedder.ts (1 GB, may stay)                                   │
│   └─ imagegen.ts (NEW adapter)                                      │
│        │  probe /api/version + /api/tags → feature on/off           │
│        │  POST /api/generate  stream:true  keep_alive:0             │
│        ▼                                                            │
│  127.0.0.1:11434  Ollama (external, user-installed)  ── MLX runner  │
└──────────────────────────────────────────────────────────────────────┘
Generated images → DATA_DIR/images/<yyyy-MM>/img-<timestamp>-<seed>.png
                   + images/manifest.json (prompt, model, seed, steps,
                     size, duration, createdAt) — mirrors library pattern
```

Key mechanics:

- **One-model rule enforcement:** the image route refuses to start while the chat
  engine `isBusy()`; before generating it unloads the chat model (new explicit unload
  in engine.ts) and sends `keep_alive: 0` so Ollama evicts the 12 GB image model right
  after the PNG arrives. Chat reloads lazily on the next question (a few seconds —
  the already-familiar first-question cost).
- **Enhance prompt (optional button):** load small chat model → one translation/
  expansion request (German or short English in → detailed English prompt out) →
  unload → generate. Sequential by construction.
- **Graceful absence:** no Ollama running or model missing → the Images icon shows a
  friendly English explanation ("Install Ollama and pull x/z-image-turbo to enable
  offline image generation") instead of the panel. The app never starts, installs, or
  updates Ollama itself, and never triggers `ollama pull` — 100 % offline guarantee
  untouched (localhost-only traffic; fits the existing Host-guard philosophy).
- **Storage & stats:** images live under `DATA_DIR/images/` next to `library/`;
  prompt embedded as PNG `tEXt` chunk so exported files are self-describing;
  `imagesBytes` added to the storage dashboard; cleanup/export follow the existing
  data-control patterns.
- **Progress UX:** NDJSON progress events drive a real progress bar (~60 s runtime
  makes this matter).

## 6. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Ollama's image API is experimental, may change | Single adapter module; runtime probe; feature hides itself on contract drift instead of breaking the app |
| User updates Ollama and image gen breaks | Feature-detection at runtime (not version pinning); the chat side of the app is completely unaffected either way |
| RAM pressure (12 GB image model) | One-model rule + `keep_alive: 0`; refuse generation when available memory is critically low (reuse metrics.ts) |
| Ollama not running when panel opened | Probe + clear English hint; no auto-start of external software |
| German prompts give weak images | Enhance-prompt button (local translation), documented in Help |
| "Editing" expectation | Explicitly out of scope for v1 (no viable offline editing path on this hardware yet); revisit when Ollama or sd.cpp ships it usably |

## 7. Proposed implementation phases (after approval)

- **P0 — MVP (~1–2 days):** imagegen adapter + probe, Images panel (prompt, size,
  steps, seed, progress, result view), one-model enforcement, storage + manifest,
  Help article. Tests: adapter probe/absence, route gating, manifest integrity.
- **P1 — Comfort:** Enhance-prompt button, gallery grid with delete/export,
  dashboard integration (imagesBytes, generation stats), seed-reuse ("variations").
- **P2 — Later/optional:** try `x/flux2-klein:4b` as selectable second model (same
  API), image editing when a real offline path exists, Windows via sd.cpp/Vulkan if
  Ollama's Windows support ships and the frozen-Windows policy is lifted for it.

Nothing from this document is implemented. P0 starts only on explicit approval.

---
*Method: local inventory + two independent live benchmarks on the target machine,
5 parallel research agents (Ollama, stable-diffusion.cpp, MLX, model landscape,
integration architecture) + adversarial critique pass over their outputs; key claims
spot-checked against primary sources (Ollama blog/tags, sd.cpp issues #1030/#1145,
community M5 benchmarks).*
