---
id: creating-images
title: Creating images
category: Images
---

The **Images** section generates pictures from a text description, fully offline on this Mac. Open it from the start screen or the switcher at the top of the window.

## What you need (one-time setup)

Image generation uses **Ollama** as a local image engine — a free tool that runs entirely on this computer:

1. Install Ollama from `ollama.com`.
2. In the Terminal, download an image model: `ollama pull x/z-image-turbo`
3. Keep Ollama running. The Images section detects it automatically — use **Check again** if needed.

The app itself never downloads anything and never contacts the internet; it only talks to Ollama on this computer (`127.0.0.1`). If Ollama is not installed, the rest of the app works exactly as before.

## Generating an image

1. Pick an **image model** (top left). `z-image-turbo` gives excellent photorealistic quality (~1 minute per image); `flux2-klein` is smaller and usually faster.
2. Describe the image in the **Prompt** field. **English prompts work best.** Details help: subject, setting, lighting, style.
3. Optional: **Enhance prompt** — the chat model turns a short idea (any language) into a detailed English prompt. It runs *before* the image model, never at the same time.
4. Choose **Size**, **Steps** (Default is recommended) and optionally a **Seed**, then press **Generate**. A progress bar shows the elapsed time; Cancel or Esc stops it.

**Seed:** the same seed with the same prompt and settings reproduces the same image — leave it empty for a random one each time. Every finished image shows its seed, and **Use settings** in the gallery restores everything for variations.

## One model at a time

To keep memory healthy, the app never runs two large models together: starting a generation frees the chat model first, and the image model is removed from memory right after the picture is done. Your next chat question simply reloads its model — a few familiar seconds. (The small embedding model for document search is unaffected.)

## Where images are stored

Every image is saved locally under the app's data folder in `images/`, with its prompt, model, seed and settings recorded — the prompt is even embedded inside the PNG file itself. Use the gallery to view, download or delete images. Deleting removes the file from this computer permanently. The Dashboard shows how much space images use.

## Good to know

- Images are generated on this Mac's own chip — nothing is uploaded, nothing leaves the computer.
- Chat and document analysis are unaffected while you are *not* generating; during a generation, new questions are refused with a short message — ask again once the image is done.
- A running generation keeps going while you visit other sections — switch back to Images to see the progress or cancel.
- The quality sweet spot: detailed English prompts of one to three sentences.
