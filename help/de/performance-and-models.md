---
id: performance-and-models
title: Leistung und Modelle
category: Leistung & Modelle
---

Die App bringt eine Auswahl an Chat-Modellen plus eigene Code-Modelle mit. Du wechselst jederzeit im **Dropdown oben rechts** — deine Dokumente und Chats bleiben exakt, wie sie sind; nur das Modell, das die Antworten schreibt, ändert sich.

## Die Chat-Modelle

Klein und schnell → groß und gründlich:

- **qwen3-1.7b-param** (~1,4 GB) — das kleinste und schnellste. Läuft auch auf 8-GB-Rechnern. Gut für schnelle Dokumentfragen; wichtige Details in den Quellen gegenprüfen.
- **llama3.2-3b** (~2,0 GB) — ein kompakter Allrounder.
- **qwen3-4b-param** (~2,5 GB) — der Sweet Spot für Dokumentfragen: deutlich verlässlicher als die kleinsten Modelle, trotzdem schnell.
- **llama3.1-8b** (~4,9 GB) und **qwen3-8b-Param** (~5,2 GB) — ausgefeiltere Antworten, gut für freien Chat, wo Schreibqualität zählt.
- **qwen3-14b** (~9,3 GB) — die gründlichsten Antworten, im gemächlichsten Tempo. Am besten mit 16 GB+ Speicher.

## Die Code-Modelle

Der **Code-Bereich** nutzt sein eigenes Modell, gewählt oben rechts, während du dort bist — standardmäßig **qwen2.5-coder-14b**, spezialisiert auf das Lesen und Schreiben von Quellcode und auf anwendbare Änderungsblöcke.

## Die KI-Bibliothek: Aliasse und Dropdown-Reihenfolge

Das Buch-Symbol in der **Statuszeile unten links** in der Seitenleiste (neben dem aktiven Modellnamen) öffnet die **KI-Bibliothek** — alle konfigurierten Modelle an einem Ort, gruppiert genau so, wie die App sie zuordnet:

- **Chat, Dokumente & Bild-Prompts** — ein gemeinsamer Pool: Diese Modelle beantworten Chat- und Dokumentfragen und verbessern Bild-Prompts.
- **Code** — unabhängig: Code-Chats nutzen immer ein Modell aus `models/coding/`; die beiden Pools mischen sich nie.
- **Bildmodelle** — die Generatoren aus `models/images`.

Pro Modell kannst du festlegen:

- einen **Alias** — einen frei gewählten Anzeigenamen. Überall, wo die App ein Modell anzeigt (Dropdowns, Statuszeile, Dashboard, Kapazitätsschätzer), erscheint der Alias; ohne Alias steht dort wie bisher der technische Name. Der **technische Name ändert sich nie** — er identifiziert und lädt das Modell weiterhin und bleibt in der KI-Bibliothek sichtbar, damit du immer weißt, auf welche Datei ein Alias zeigt. Ein doppelt vergebener Alias innerhalb einer Gruppe wird markiert, aber nicht blockiert.
- einen **Rang** — steuert die Dropdown-Reihenfolge: kleinere Zahlen zuerst, Modelle ohne Rang danach in ihrer bisherigen Reihenfolge. Ränge gelten pro Gruppe — Chat-, Code- und Bild-Menü behalten je ihre eigene Ordnung. Der Rang ändert nur die Darstellung, nie welches Modell geladen wird.

Beides wird lokal in den App-Einstellungen gespeichert und überlebt Neustarts.

## Was du bei den Antwortzeiten erwarten kannst

- Die **erste Frage nach dem Start** dauert länger — das Modell lädt erst in den Speicher. Danach bleibt es geladen.
- Vor dem Antworten durchläuft das Modell eine begrenzte **Denkphase**, die die Qualität verbessert.
- Der **Kapazitätsschätzer** im **Dashboard** zeigt erwartete Antwortzeiten pro Modell — inklusive der Bildmodelle — basierend auf Messungen auf diesem Rechner.

## Wenn es sich langsam anfühlt

Das Tempo hängt stark vom freien Speicher ab. Werden Antworten zäh:

- Wirf einen Blick ins **Dashboard** mit dem aktuellen Speicherstatus.
- Schließe andere speicherhungrige Apps oder nutze **„Modell entladen — RAM freigeben"** im Modellmenü.
- Oder wechsle auf ein **kleineres Modell** — kleinere Modelle brauchen weniger Speicher und antworten schneller.

## Ein Modell zur Zeit

Chat und Bilderzeugung laufen nie gleichzeitig: Eine Bildgenerierung gibt zuerst das Chat-Modell frei, und das Bildmodell verlässt den Speicher direkt nach dem Bild. Deine nächste Frage lädt ihr Modell einfach neu — ein paar vertraute Sekunden.
