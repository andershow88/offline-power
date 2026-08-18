---
id: creating-images
title: Bilder erzeugen
category: Bilder
---

Der Bereich **Bilder** erzeugt Bilder aus einer Textbeschreibung, vollständig offline auf diesem Computer. Öffne ihn vom Startbildschirm oder über den Umschalter oben im Fenster.

## Was du brauchst (einmalige Einrichtung)

Die Bilderzeugung nutzt eine **eingebaute Engine** (stable-diffusion.cpp) — es muss kein zusätzliches Programm installiert sein oder laufen. Sie braucht nur die Modelldateien auf der Festplatte, in einem Ordner `images` im models-Ordner:

1. Lege den Ordner `models/images` neben den anderen Modellordnern an (eine fertig gebaute App bringt ihn ggf. schon mit).
2. Lege die drei **z-image-turbo**-Dateien hinein (insgesamt ca. 6,5 GB):
   - das Diffusionsmodell, z. B. `z_image_turbo-Q4_K.gguf` (von `huggingface.co/leejet/Z-Image-Turbo-GGUF`)
   - die VAE, z. B. `ae-f16.gguf` (von `huggingface.co/wbruna/Z-Image-Turbo-sdcpp-GGUF`)
   - den Qwen3-4B-Instruct-Text-Encoder, z. B. `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` (von `huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF`)

   Für **flux2-klein** (insgesamt ca. 5,3 GB):
   - das Diffusionsmodell, z. B. `flux-2-klein-4b-Q4_0.gguf` (von `huggingface.co/leejet/FLUX.2-klein-4B-GGUF`)
   - die VAE `flux2-vae.safetensors` (von `huggingface.co/Comfy-Org/flux2-dev`, unter `split_files/vae/`)
   - den normalen Qwen3-4B-Text-Encoder, z. B. `Qwen3-4B-Q4_K_M.gguf` (von `huggingface.co/unsloth/Qwen3-4B-GGUF`)
3. Der Bilder-Bereich erkennt die Dateien automatisch — nutze bei Bedarf **Erneut prüfen**.

Die App selbst lädt nie etwas herunter und kontaktiert nie das Internet; die Generierung läuft komplett auf diesem Computer. Fehlen die Dateien, funktioniert der Rest der App genau wie vorher.

## Ein Bild erzeugen

1. Wähle ein **Bildmodell** (oben links). `z-image-turbo` liefert exzellente fotorealistische Qualität; `flux2-klein` ist kleiner, schneller und gut bei lesbarem Text.
2. Beschreibe das Bild im **Prompt**-Feld. **Englische Prompts funktionieren am besten.** Details helfen: Motiv, Umgebung, Licht, Stil.
3. Optional: **Prompt verbessern** — das Chat-Modell macht aus einer kurzen Idee (in beliebiger Sprache) einen detaillierten englischen Prompt. Es läuft *vor* dem Bildmodell, nie gleichzeitig.
4. Wähle **Größe**, **Schritte** (Standard ist empfohlen) und optional einen **Seed**, dann **Generieren**. Ein Fortschrittsbalken zeigt die Zeit; Abbrechen oder Esc stoppt.

**Seed:** Derselbe Seed mit demselben Prompt und denselben Einstellungen reproduziert dasselbe Bild — leer lassen für jedes Mal ein zufälliges. Jedes fertige Bild zeigt seinen Seed, und **Einstellungen übernehmen** in der Galerie stellt alles für Variationen wieder her.

## Ein Modell zur Zeit

Damit der Speicher gesund bleibt, laufen nie zwei große Modelle gleichzeitig: Eine Generierung gibt zuerst das Chat-Modell frei, und das Bildmodell wird direkt nach dem Bild aus dem Speicher entfernt. Deine nächste Chat-Frage lädt ihr Modell einfach neu — ein paar vertraute Sekunden. (Das kleine Embedding-Modell für die Dokumentsuche ist davon unberührt.)

## Wo Bilder gespeichert werden

Jedes Bild wird lokal im Datenordner der App unter `images/` gespeichert, mit Prompt, Modell, Seed und Einstellungen — der Prompt steckt sogar in der PNG-Datei selbst. Nutze die Galerie zum Ansehen, Herunterladen oder Löschen. Löschen entfernt die Datei endgültig von diesem Computer. Das Dashboard zeigt, wie viel Platz Bilder belegen.

## Gut zu wissen

- Bilder entstehen auf dem Chip dieses Computers — nichts wird hochgeladen, nichts verlässt den Rechner.
- Chat und Dokumentanalyse sind unbeeinflusst, solange du *nicht* generierst; während einer Generierung werden neue Fragen mit einer kurzen Meldung abgelehnt — frag einfach erneut, sobald das Bild fertig ist.
- Eine laufende Generierung läuft weiter, während du andere Bereiche besuchst — wechsle zurück zu Bilder für Fortschritt oder Abbruch.
- Der Qualitäts-Sweet-Spot: detaillierte englische Prompts von ein bis drei Sätzen.
