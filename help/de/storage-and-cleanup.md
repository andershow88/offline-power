---
id: storage-and-cleanup
title: Speicher und Aufräumen
category: Speicher & Aufräumen
---

Alles, was die App speichert, liegt **im privaten Datenordner der App auf diesem Computer**. Nirgendwo sonst.

## Was gespeichert wird

- **Chats und Nachrichten** — deine Unterhaltungen, in jedem Bereich.
- **Extrahierter Text pro Seite** — der lesbare Text aus deinen Dokumenten.
- **Suchindizes und Embeddings** — der Stichwortindex und die numerischen Fingerabdrücke für die bedeutungsbasierte Suche.
- **Erzeugte Bilder** — die PNGs aus dem Bilder-Bereich (jeweils mit eingebettetem Prompt).
- **Code-Änderungs-Backups** — automatische Sicherheitskopien der Dateien, die das Modell für dich geändert hat, damit Rückgängig immer funktioniert.

**Deine Originaldateien werden nicht behalten.** Die App speichert nur den extrahierten Text; deine Originale bleiben, wo du sie aufbewahrst. Und legst du die **identische Datei** in mehrere Chats, wird ihr Inhalt **nur einmal gespeichert**.

## Was Löschen bewirkt

- **Ein Dokument aus einem Chat entfernen** löscht seine gespeicherten Daten — sobald **kein anderer Chat** dieselbe Datei mehr nutzt.
- **Einen Chat löschen** entfernt die Unterhaltung. Bleiben Dokumentdaten übrig, entfernt sie das **Aufräumen der Bibliothek**.
- **Ein Bild löschen** entfernt die Bilddatei endgültig.

## Eine Kopie behalten

**Exportieren** (im ⋯-Menü eines Chats) speichert die Unterhaltung als Markdown-Datei, die dir gehört — für eine dauerhafte Kopie außerhalb der App.

## Musst du regelmäßig aufräumen?

Nein. Bei normaler Nutzung **braucht nichts regelmäßiges Aufräumen**. Die App verwaltet ihren Speicher selbst; die **Bibliothek** zeigt, was indexiert ist, und bietet das Aufräumen an, und das **Dashboard** warnt dich, falls Festplatte oder Speicher je Aufmerksamkeit brauchen.
