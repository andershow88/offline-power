---
id: moving-to-another-mac
title: Moving to another Mac
category: Get started
---

BüttiMind is fully self-contained: the app bundle carries every model and engine it needs. Nothing else has to be installed on the other Mac — no extra tools, no downloads, no internet.

## What the other Mac needs

- A Mac with **Apple Silicon** (M1 or newer). Intel Macs are not supported.
- **macOS 12 Monterey** or newer.
- **Memory:** 8 GB runs the smaller models; 16 GB or more is recommended for the large chat models and image generation.
- **Disk:** about 55 GB free if you copy the app onto the Mac — or none at all if you run it directly from the drive.

## The drive matters (read this first)

The app bundle contains internal links that only survive on Mac-formatted drives:

- **APFS or Mac OS Extended: ✅** — copy `BuettiMind.app` directly onto the drive. It can even run straight from the drive.
- **exFAT / FAT32: ❌ for a direct copy** — the app breaks (FAT32 additionally cannot hold the model files at all). On such drives, transport the **DMG installer file** instead and install on the target Mac.

A fast SSD (USB 3 or Thunderbolt) is strongly recommended — models load straight from the drive, so drive speed is loading speed.

## Steps

1. Copy `BuettiMind.app` onto an **APFS-formatted** external drive (or copy the DMG onto any drive).
2. On the other Mac: run the app from the drive, or drag it into `/Applications` first (faster).
3. **First launch takes several minutes** — macOS scans the large app once. Later launches are normal.
4. If macOS reports an unverified developer: right-click the app → **Open** → **Open**. This is needed at most once.

## Taking your chats with you (portable mode)

By default, chats and settings live on each Mac separately. To carry them on the drive instead:

1. Create a folder named exactly **`BuettiMind-Data`** in the same folder as `BuettiMind.app` (e.g. on the drive: `SSD/BuettiMind.app` and `SSD/BuettiMind-Data`).
2. Start the app. From now on, chats, settings, generated images — and any extra models you put into `BuettiMind-Data/models` — live in that folder and travel with the drive.

Remove or rename the folder and the app returns to its normal per-Mac data. Note: each data location is independent — chats do not merge between them.
