---
id: documents-and-search
title: So funktioniert die Dokumentsuche
category: Dokumente & Suche
---

Wenn du ein Dokument hinzufügst, bereitet die App es so auf, dass Fragen schnell beantwortet werden können — auch bei sehr langen Dateien. Das funktioniert für jedes unterstützte Format gleich — PDF, Word, Excel (als Tabellen), PowerPoint (pro Folie), Markdown, CSV, JSON und reiner Text. Hier ist, was passiert, in einfachen Worten.

## Dein Dokument wird Seite für Seite gelesen

Die App **extrahiert den Text jeder Seite** (bei Tabellen: jedes Blatt; bei Präsentationen: jede Folie). Dieser Text wird in kleine, **überlappende Abschnitte** von rund 350 Tokens geschnitten (ein Token entspricht etwa 4 Zeichen). Jeder Abschnitt merkt sich, **von welcher Seite er stammt** und **unter welcher Überschrift er steht** — so können Antworten die richtige Stelle zitieren.

## Zwei Suchen, die zusammenarbeiten

Jeder Abschnitt wird auf zwei Arten indexiert:

- Die **exakte Stichwortsuche** findet präzise Zeichenketten. Ideal für IDs, Codes und Abkürzungen — Dinge wie **TT&C** oder **SC-PWR-0123**, bei denen es auf die exakten Zeichen ankommt.
- Die **bedeutungsbasierte semantische Suche** findet Abschnitte, die inhaltlich zu deiner Frage passen, auch wenn sie andere Wörter verwenden. Deshalb kannst du in eigenen Worten fragen.

## Warum Antworten schnell sind

Bei einer Frage durchsucht die App beide Indizes und wählt die **8 besten Passagen**. Nur diese Passagen gehen an die KI — nicht das ganze Dokument. Darum antwortet auch ein **300-Seiten-Handbuch** in Sekunden: Die KI liest immer nur die Handvoll Abschnitte, die für deine Frage zählen.

## Kleine Dokumente sind ein Sonderfall

Ist ein Dokument klein (insgesamt unter rund **4.000 Tokens**), braucht es gar keine Suche — die App gibt der KI einfach das **ganze Dokument**. Kurze Dateien bekommen also immer Antworten mit vollem Kontext.
