---
id: creating-images
title: Creating images
category: Images
---

The **Images** section generates pictures from a text description, fully offline on this computer. Open it from the start screen or the switcher at the top of the window.

## What you need (one-time setup)

Image generation uses a **built-in engine** (stable-diffusion.cpp) — no extra program has to be installed or running. It only needs the model files on disk, in an `images` folder inside the models folder:

1. Create the folder `models/images` next to the other model folders (a pre-built app may already include it).
2. Put the three files of a model set there. For **z-image-turbo** (about 6.5 GB total):
   - the diffusion model, e.g. `z_image_turbo-Q4_K.gguf` (from `huggingface.co/leejet/Z-Image-Turbo-GGUF`)
   - the VAE, e.g. `ae-f16.gguf` (from `huggingface.co/wbruna/Z-Image-Turbo-sdcpp-GGUF`)
   - the Qwen3-4B-Instruct text encoder, e.g. `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` (from `huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF`)

   For **flux2-klein** (about 5.3 GB total):
   - the diffusion model, e.g. `flux-2-klein-4b-Q4_0.gguf` (from `huggingface.co/leejet/FLUX.2-klein-4B-GGUF`)
   - the VAE `flux2-vae.safetensors` (from `huggingface.co/Comfy-Org/flux2-dev`, under `split_files/vae/`)
   - the plain Qwen3-4B text encoder, e.g. `Qwen3-4B-Q4_K_M.gguf` (from `huggingface.co/unsloth/Qwen3-4B-GGUF`)
3. The Images section detects the files automatically — use **Check again** if needed.

The app itself never downloads anything and never contacts the internet; generation runs entirely on this computer. If the files are missing, the rest of the app works exactly as before.

## Generating an image

1. Pick an **image model** (top left). `z-image-turbo` gives excellent photorealistic quality; `flux2-klein` is smaller and faster, and good at readable text.
2. Describe the image in the **Prompt** field. **English prompts work best.** Details help: subject, setting, lighting, style.
3. Optional: **Enhance prompt** — the chat model turns a short idea (any language) into a detailed English prompt. It runs *before* the image model, never at the same time.
4. Choose **Size**, **Steps** (Default is recommended) and optionally a **Seed**, then press **Generate**. A progress bar shows the elapsed time; Cancel or Esc stops it.

**Seed:** the same seed with the same prompt and settings reproduces the same image — leave it empty for a random one each time. Every finished image shows its seed, and **Use settings** in the gallery restores everything for variations.

## One model at a time

To keep memory healthy, the app never runs two large models together: starting a generation frees the chat model first, and the image model is removed from memory right after the picture is done. Your next chat question simply reloads its model — a few familiar seconds. (The small embedding model for document search is unaffected.)

## Where images are stored

Every image is saved locally under the app's data folder in `images/`, with its prompt, model, seed and settings recorded — the prompt is even embedded inside the PNG file itself. Use the gallery to view, download or delete images. Deleting removes the file from this computer permanently. The Dashboard shows how much space images use.

## Good to know

- Images are generated on this computer's own chip — nothing is uploaded, nothing leaves the computer.
- Chat and document analysis are unaffected while you are *not* generating; during a generation, new questions are refused with a short message — ask again once the image is done.
- A running generation keeps going while you visit other sections — switch back to Images to see the progress or cancel.
- The quality sweet spot: detailed English prompts of one to three sentences.
