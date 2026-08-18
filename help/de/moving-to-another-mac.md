---
id: moving-to-another-mac
title: Umzug auf einen anderen Mac
category: Erste Schritte
---

BüttiMind ist vollständig eigenständig: Das App-Paket enthält jedes Modell und jede Engine, die es braucht. Auf dem anderen Mac muss nichts weiter installiert werden — keine Zusatzprogramme, keine Downloads, kein Internet.

## Was der andere Mac braucht

- Einen Mac mit **Apple Silicon** (M1 oder neuer). Intel-Macs werden nicht unterstützt.
- **macOS 12 Monterey** oder neuer.
- **Speicher:** 8 GB reichen für die kleineren Modelle; 16 GB oder mehr sind für die großen Chat-Modelle und die Bilderzeugung empfohlen.
- **Festplatte:** rund 55 GB frei, wenn du die App auf den Mac kopierst — oder gar nichts, wenn du sie direkt vom Laufwerk startest.

## Das Laufwerk entscheidet (zuerst lesen)

Das App-Paket enthält interne Verknüpfungen, die nur auf Mac-formatierten Laufwerken überleben:

- **APFS oder Mac OS Extended: ✅** — `BuettiMind.app` direkt aufs Laufwerk kopieren. Sie kann sogar direkt vom Laufwerk laufen.
- **exFAT / FAT32: ❌ für eine direkte Kopie** — die App geht dabei kaputt (FAT32 kann die Modelldateien zudem gar nicht aufnehmen). Auf solchen Laufwerken stattdessen die **DMG-Installationsdatei** transportieren und auf dem Ziel-Mac installieren.

Eine schnelle SSD (USB 3 oder Thunderbolt) ist dringend empfohlen — Modelle laden direkt vom Laufwerk, Laufwerkstempo ist also Ladetempo.

## Schritte

1. Kopiere `BuettiMind.app` auf ein **APFS-formatiertes** externes Laufwerk (oder die DMG auf ein beliebiges).
2. Auf dem anderen Mac: App vom Laufwerk starten oder erst nach `/Programme` ziehen (schneller).
3. **Der erste Start dauert mehrere Minuten** — macOS scannt die große App einmalig. Spätere Starts sind normal.
4. Meldet macOS einen nicht verifizierten Entwickler: Rechtsklick auf die App → **Öffnen** → **Öffnen**. Das ist höchstens einmal nötig.

## Deine Chats mitnehmen (portabler Modus)

Standardmäßig leben Chats und Einstellungen auf jedem Mac getrennt. Damit sie stattdessen auf dem Laufwerk mitreisen:

1. Lege einen Ordner mit exakt dem Namen **`BuettiMind-Data`** in denselben Ordner wie `BuettiMind.app` (z. B. auf dem Laufwerk: `SSD/BuettiMind.app` und `SSD/BuettiMind-Data`).
2. Starte die App. Ab jetzt leben Chats, Einstellungen, erzeugte Bilder — und alle Zusatzmodelle, die du in `BuettiMind-Data/models` legst — in diesem Ordner und reisen mit dem Laufwerk.

Ordner entfernen oder umbenennen, und die App nutzt wieder ihre normalen Daten pro Mac. Hinweis: Jeder Datenort ist eigenständig — Chats werden zwischen ihnen nicht zusammengeführt.
