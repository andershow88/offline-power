---
id: coding-with-projects
title: Programmieren mit deinen Projekten
category: Code
---

Der Bereich **Code** ist ein Programmier-Assistent für lokale Projekte — bestehenden Code analysieren, fragen, wie etwas funktioniert, herausfinden, wo ein Feature lebt, oder neuen Code schreiben lassen. Öffne ihn vom Startbildschirm oder über den Umschalter oben. Alles läuft vollständig offline.

## Einen Projektordner wählen

Klicke **Ordner wählen** (oder den Ordner-Chip in der Kopfzeile) und navigiere zu einem beliebigen Ordner mit Code auf diesem Mac. Die App liest die Dateien direkt von der Festplatte — nichts wird kopiert oder hochgeladen. Zuletzt genutzte Ordner erscheinen unten im Dialog für den Ein-Klick-Zugriff.

Was gelesen wird: Quellcode, Konfigurations- und Dokumentationsdateien (TypeScript, Python, Go, Rust, Java, C/C++, HTML/CSS, JSON/YAML, Markdown und viele mehr — jede lesbare Textdatei, egal mit welcher Endung), **plus Office-Dokumente im Ordner: Excel (.xlsx), PowerPoint (.pptx), Word (.docx) und PDF** — ihr extrahierter Text ist durchsuch- und einsehbar wie Code. Was automatisch übersprungen wird: `node_modules`, `.git`, Build-Ausgaben, virtuelle Umgebungen, Binärdateien und Code-Dateien über 500 KB (Office-Dokumente bis 15 MB).

Du kannst auch **ohne** Ordner starten — dann ist der Code-Bereich eine normale Programmier-Unterhaltung: Beschreibe, was du bauen willst, und das Modell schreibt es.

## Fragen zum Code stellen

Jede Frage durchsucht das Projekt nach dem relevantesten Code und zeigt dem Modell nur diese Teile — deshalb antworten auch große Projekte schnell. Antworten zitieren Dateien mit Zeilennummern, und das **Quellen**-Panel unter jeder Antwort zeigt exakt, welchen Code das Modell gesehen hat.

Kleine Projekte bekommt das Modell komplett.

Anschlussfragen funktionieren natürlich: „ergänze jetzt Fehlerbehandlung in dieser Funktion", „schreib einen Test dafür", „erkläre Zeile 42". Erzeugter Code erscheint im Chat — mit dem Kopieren-Knopf in deinen Editor übernehmen.

## Das Projektdatei-Panel

Sobald ein Ordner gewählt ist, öffnet sich neben dem Chat ein **Datei-Panel** (umschaltbar über den Listen-Knopf in der Kopfzeile). Es zeigt jede vom Scan erkannte Datei als auf-/zuklappbaren Baum mit Suche:

- **Klick auf einen Dateinamen** öffnet eine Lesevorschau — mit Syntax-Hervorhebung je nach Dateityp, durchsuchbar (⌘F, Enter/Umschalt+Enter zwischen Treffern) und in der Größe änderbar.
- **Checkboxen anhaken** fokussiert das Modell auf bestimmte Dateien: Antworten nutzen dann genau diese Dateien, und eine Pille über dem Eingabefeld zeigt die aktive Auswahl. Ordner-Checkboxen wählen ganze Teilbäume. Auswahl aufheben nutzt wieder das ganze Projekt.

## Dateien vom Modell ändern lassen

Bitte um eine Änderung („behebe diesen Fehler", „implementiere X"), und das Modell schlägt sie als **Änderungskarten** unter seiner Antwort vor: Pro Datei siehst du genau, was durch was ersetzt wird. **Geschrieben wird erst nach deinem Klick auf Anwenden** — du kannst alle oder nur einzelne Dateien anwenden, jede Anwendung wird automatisch gesichert, und **Rückgängig** stellt den vorherigen Stand wieder her. Hat sich eine Datei auf der Festplatte geändert, seit das Modell sie gelesen hat, schlägt diese Änderung mit einer klaren Meldung fehl, statt die Datei zu beschädigen.

## Dokumente an einen Code-Chat anhängen

Du kannst Dateien auch direkt an einen Code-Chat anhängen — Büroklammer oder Ziehen & Ablegen, wie im Dokumente-Bereich (PDF, Word, Excel, PowerPoint, Markdown, JSON, …). Das Modell sieht dann deinen Code UND die Dokumente zusammen: Gib ihm eine Excel mit den Daten und sag „bau daraus eine HTML-Seite", oder hänge ein Spezifikations-PDF an und bitte um die Umsetzung. Alternativ: Datei einfach in den Projektordner legen — sie taucht automatisch im Datei-Panel auf.

## Die Code-Modelle

Das Dropdown oben rechts bietet (während du im Code-Bereich bist) die Modelle aus `models/coding/` — standardmäßig **qwen2.5-coder-14b** (8,4 GB), mit starkem, schnellem Code-Verständnis und -Schreiben.

Wie überall in der App ist nur **ein Modell zur Zeit im Speicher** — der Wechsel zwischen Chat/Dokumente und Code tauscht die Modelle automatisch (ein paar Sekunden Ladezeit).

## Code-Chats organisieren

Code-Chats leben in der Seitenleiste des Code-Bereichs, getrennt von deinen Dokument-Chats — mit denselben Ordnern, derselben Suche, Umbenennen, Export und Mehrfachauswahl-Löschen. Jeder Code-Chat merkt sich seinen Projektordner; ein Projekt kann viele Chats haben.

## Gut zu wissen

- Der Ordner wird bei jeder Frage neu gelesen — Antworten spiegeln immer deine zuletzt gespeicherten Dateien.
- Sehr große Projekte werden bis zu sinnvollen Grenzen gescannt (2.000 Dateien / 24 MB Text); darüber hinaus findet die Suche trotzdem die relevanten Teile.
- Der Code verlässt diesen Computer nie — dieselbe Offline-Garantie wie überall.
