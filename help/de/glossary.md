---
id: glossary
title: Glossar
category: Antworten verstehen
---

Verständliche Erklärungen der Begriffe, die dir in dieser App begegnen können.

**Token** — Die Einheit, in der KI-Modelle Text messen. Ein Token entspricht grob **4 Zeichen**, also meist einem kurzen Wort oder Wortteil. Alle Größenlimits dieser App sind in Tokens angegeben.

**Kontextfenster** — Das **Arbeitsgedächtnis** des Modells: alles, was es beim Antworten gleichzeitig „sehen" kann — deine Frage, die gefundenen Passagen und den bisherigen Gesprächsverlauf. Hier sind es **40.960 Tokens**. Was nicht hineinpasst, ist für das Modell schlicht unsichtbar.

**Chunk / Abschnitt** — Ein kleines Stück eines Dokuments, rund **350 Tokens** lang, das seine **Seitenzahl** und Überschrift mitträgt. Dokumente werden in diese überlappenden Stücke geschnitten, damit die Suche genau die richtige Stelle findet und Zitate auf die richtige Seite zeigen.

**Embedding / Vektor** — Ein **numerischer Fingerabdruck der Bedeutung**. Jeder Textabschnitt wird in eine Zahlenliste verwandelt, die erfasst, worum es geht. Abschnitte mit ähnlichen Fingerabdrücken haben ähnliche Bedeutung — so findet die App passende Passagen, auch wenn deine Frage andere Wörter benutzt als das Dokument.

**Stichwortindex** — Die **Exakt-Wort-Suche** der App. Sie trifft präzise Zeichenketten und ist damit ideal für IDs, Teilenummern und Abkürzungen, bei denen es auf die exakten Zeichen ankommt.

**RAM / Unified Memory** — Der schnelle Speicher, **in dem Modelle während der Nutzung leben**. Der Bedarf reicht von etwa **1,4 GB (1,7B)** bis etwa **9,3 GB (14B)**; der **Embedder** (der die numerischen Fingerabdrücke erzeugt) kommt mit rund **0,7 GB** dazu. Ist der freie Speicher knapp, laufen Modelle langsamer — das Dashboard zeigt den aktuellen Status, und sein Kapazitätsschätzer listet die Größe jedes Modells.
