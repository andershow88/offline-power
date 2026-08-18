import { useEffect } from 'react'
import { Keyboard, Lightbulb, Rocket, Wrench, X } from 'lucide-react'
import { type Lang, getLang, t } from '../lib/i18n'

/**
 * Tips & tricks: practical guidance and the app's real keyboard shortcuts —
 * nothing listed here that the current implementation does not actually do.
 * Content is colocated per language (it is prose, not UI chrome).
 */

interface Tip {
  title: string
  body: string
}
interface TipSection {
  icon: typeof Lightbulb
  title: string
  tips: Tip[]
}

const CONTENT: Record<Lang, TipSection[]> = {
  en: [
    {
      icon: Keyboard,
      title: 'Keyboard shortcuts',
      tips: [
        { title: 'Enter', body: 'Send your message. Shift+Enter inserts a line break instead.' },
        { title: 'Esc', body: 'Stops a running answer or image generation. Inside dialogs it closes the dialog first; in a search field it clears the search first.' },
        { title: 'Enter in dialogs', body: 'Confirms the highlighted action in confirmation dialogs.' },
        { title: '⌘F in the file preview', body: 'Focuses the in-file search. Enter jumps to the next match, Shift+Enter to the previous one.' },
        { title: 'Drag & drop', body: 'Drop documents anywhere in the window (Documents and Code sections). Drag chats onto folders to organize them — or onto the plain list to pull them back out.' },
        { title: 'Drag to resize', body: 'The sidebar and the project file panel resize at their edges; the file preview resizes at its bottom-right corner and has a maximize button. Dragging the sidebar far past its minimum closes it.' },
      ],
    },
    {
      icon: Rocket,
      title: 'Working faster',
      tips: [
        { title: 'Let files live in the project folder', body: 'In the Code section, Markdown, JSON, config files — and even Excel, Word, PowerPoint and PDF — are picked up straight from the project folder. No upload needed: drop the file into the folder and rescan.' },
        { title: 'Focus the model with the file panel', body: 'Tick specific files in the project panel and answers use exactly those files. A pill above the input shows the active selection; clear it to use the whole project again.' },
        { title: 'Preview before you select', body: 'Click a file name in the project panel for a read-only preview — searchable and resizable. The include checkbox sits right in its header.' },
        { title: 'Apply code changes safely', body: 'Ask for a fix or feature and the model proposes change cards. Nothing is written until you press Apply; every application is backed up automatically and Revert restores the previous state.' },
        { title: 'Reuse image settings', body: 'Every generated image stores its prompt, seed, size and steps. "Use settings" in the gallery restores all of them — same seed plus same prompt reproduces the same image; tweak one detail for controlled variations.' },
        { title: 'Enhance short image ideas', body: 'A two-word idea becomes a detailed English prompt with the Enhance button — it runs on the chat model before the image model starts.' },
      ],
    },
    {
      icon: Lightbulb,
      title: 'Better answers',
      tips: [
        { title: 'Verify with Sources', body: 'Every document and code answer carries a Sources panel with the exact passages the model saw. One glance verifies a citation.' },
        { title: 'Name the document', body: 'With several documents attached, naming one ("in the NASA handbook…") restricts the search to it. Comparison questions automatically draw from every document.' },
        { title: 'Small models for quick tasks', body: 'Pick a small model (1.7B/3B/4B) for quick questions and a large one (8B–14B) for quality — the model menu sits top right, the estimator in the Dashboard shows what to expect.' },
        { title: 'Free memory when needed', body: 'The model menu has "Unload model — free RAM". The next question reloads it automatically.' },
        { title: 'One model at a time', body: 'Images and chat never run together: generating frees the chat model first, and the image model leaves memory right after the picture. A few loading seconds afterwards are normal.' },
      ],
    },
    {
      icon: Wrench,
      title: 'Good to know',
      tips: [
        { title: 'Export a chat', body: 'The ⋯ menu of any chat exports the conversation as a Markdown file.' },
        { title: 'Bulk-delete chats', body: 'The checklist button next to the chat search turns on multi-select for deleting several chats at once.' },
        { title: 'Take it with you', body: 'A folder named BuettiMind-Data next to the app makes chats, settings, images and extra models travel with an external drive. The Help article "Moving to another Mac" has the details.' },
        { title: 'Clean up storage', body: 'Library shows every indexed document; its Cleanup removes leftovers of deleted chats. The Dashboard shows memory, disk and usage statistics.' },
        { title: 'Language and theme', body: 'The EN/DE switch and the light/dark switch live on the welcome screen (top left) and in the sidebar footer. Both apply instantly, everywhere.' },
        { title: 'Name and order your models', body: 'The AI Library (book icon in the sidebar status row) gives every model a display alias and a dropdown rank — the technical name keeps loading the model and stays visible there.' },
      ],
    },
  ],
  de: [
    {
      icon: Keyboard,
      title: 'Tastaturkürzel',
      tips: [
        { title: 'Enter', body: 'Sendet deine Nachricht. Umschalt+Enter fügt stattdessen einen Zeilenumbruch ein.' },
        { title: 'Esc', body: 'Stoppt eine laufende Antwort oder Bildgenerierung. In Dialogen schließt es zuerst den Dialog; in einem Suchfeld leert es zuerst die Suche.' },
        { title: 'Enter in Dialogen', body: 'Bestätigt die hervorgehobene Aktion in Bestätigungsdialogen.' },
        { title: '⌘F in der Dateivorschau', body: 'Fokussiert die Suche in der Datei. Enter springt zum nächsten Treffer, Umschalt+Enter zum vorherigen.' },
        { title: 'Ziehen & Ablegen', body: 'Dokumente einfach irgendwo ins Fenster ziehen (Bereiche Dokumente und Code). Chats auf Ordner ziehen, um sie zu organisieren — oder auf die freie Liste, um sie wieder herauszuholen.' },
        { title: 'Größe per Ziehen', body: 'Seitenleiste und Projektdatei-Panel lassen sich an der Kante ziehen; die Dateivorschau an der Ecke unten rechts, plus Maximieren-Knopf. Die Seitenleiste weit über ihr Minimum hinaus ziehen schließt sie.' },
      ],
    },
    {
      icon: Rocket,
      title: 'Schneller arbeiten',
      tips: [
        { title: 'Dateien im Projektordner lassen', body: 'Im Code-Bereich werden Markdown, JSON, Config-Dateien — und sogar Excel, Word, PowerPoint und PDF — direkt aus dem Projektordner gelesen. Kein Upload nötig: Datei in den Ordner legen und neu scannen.' },
        { title: 'Das Modell mit dem Datei-Panel fokussieren', body: 'Hake bestimmte Dateien im Projekt-Panel an, und Antworten nutzen genau diese Dateien. Eine Pille über dem Eingabefeld zeigt die aktive Auswahl; aufheben nutzt wieder das ganze Projekt.' },
        { title: 'Vor der Auswahl reinschauen', body: 'Ein Klick auf einen Dateinamen im Projekt-Panel öffnet eine Lesevorschau — durchsuchbar und in der Größe änderbar. Die Einbeziehen-Checkbox sitzt direkt in ihrer Kopfzeile.' },
        { title: 'Code-Änderungen sicher anwenden', body: 'Bitte um einen Fix oder ein Feature, und das Modell schlägt Änderungskarten vor. Geschrieben wird erst nach deinem Klick auf Anwenden; jede Anwendung wird automatisch gesichert, Rückgängig stellt den vorherigen Stand wieder her.' },
        { title: 'Bild-Einstellungen wiederverwenden', body: 'Jedes erzeugte Bild speichert Prompt, Seed, Größe und Schritte. „Einstellungen übernehmen" in der Galerie stellt alles wieder her — gleicher Seed plus gleicher Prompt reproduziert dasselbe Bild; ändere ein Detail für kontrollierte Variationen.' },
        { title: 'Kurze Bild-Ideen verbessern lassen', body: 'Aus einer Zwei-Wort-Idee macht der Verbessern-Knopf einen detaillierten englischen Prompt — er läuft auf dem Chat-Modell, bevor das Bildmodell startet.' },
      ],
    },
    {
      icon: Lightbulb,
      title: 'Bessere Antworten',
      tips: [
        { title: 'Mit Quellen prüfen', body: 'Jede Dokument- und Code-Antwort trägt ein Quellen-Panel mit den exakten Passagen, die das Modell gesehen hat. Ein Blick genügt, um ein Zitat zu prüfen.' },
        { title: 'Das Dokument benennen', body: 'Sind mehrere Dokumente angehängt, beschränkt das Nennen eines Dokuments („im NASA-Handbuch…") die Suche darauf. Vergleichsfragen ziehen automatisch aus allen Dokumenten.' },
        { title: 'Kleine Modelle für schnelle Aufgaben', body: 'Wähle ein kleines Modell (1,7B/3B/4B) für schnelle Fragen und ein großes (8B–14B) für Qualität — das Modellmenü sitzt oben rechts, der Kapazitätsschätzer im Dashboard zeigt, was dich erwartet.' },
        { title: 'Speicher freigeben, wenn nötig', body: 'Im Modellmenü gibt es „Modell entladen — RAM freigeben". Die nächste Frage lädt es automatisch neu.' },
        { title: 'Ein Modell zur Zeit', body: 'Bilder und Chat laufen nie gleichzeitig: Die Generierung gibt erst das Chat-Modell frei, und das Bildmodell verlässt den Speicher direkt nach dem Bild. Ein paar Ladesekunden danach sind normal.' },
      ],
    },
    {
      icon: Wrench,
      title: 'Gut zu wissen',
      tips: [
        { title: 'Chat exportieren', body: 'Das ⋯-Menü jedes Chats exportiert die Unterhaltung als Markdown-Datei.' },
        { title: 'Chats gesammelt löschen', body: 'Der Checklisten-Knopf neben der Chat-Suche schaltet die Mehrfachauswahl ein, um mehrere Chats auf einmal zu löschen.' },
        { title: 'Zum Mitnehmen', body: 'Ein Ordner namens BuettiMind-Data neben der App lässt Chats, Einstellungen, Bilder und Zusatzmodelle auf einem externen Laufwerk mitreisen. Der Hilfe-Artikel „Umzug auf einen anderen Mac" hat die Details.' },
        { title: 'Speicher aufräumen', body: 'Die Bibliothek zeigt jedes indexierte Dokument; ihr Aufräumen entfernt Überbleibsel gelöschter Chats. Das Dashboard zeigt Speicher, Festplatte und Nutzungsstatistiken.' },
        { title: 'Sprache und Design', body: 'Der EN/DE-Schalter und der Hell/Dunkel-Schalter sitzen auf dem Startbildschirm (oben links) und im Fuß der Seitenleiste. Beides wirkt sofort, überall.' },
        { title: 'Modelle benennen und ordnen', body: 'Die KI-Bibliothek (Buch-Symbol in der Statuszeile der Seitenleiste) gibt jedem Modell einen Anzeige-Alias und einen Dropdown-Rang — der technische Name lädt das Modell weiterhin und bleibt dort sichtbar.' },
      ],
    },
  ],
}

export function TipsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault() // consumed: must not also stop a running generation
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  const sections = CONTENT[getLang()]

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="flex h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
          <h2 className="text-base font-semibold">{t('app.tips')}</h2>
          <button
            title={t('common.close')}
            onClick={onClose}
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
          {sections.map((s) => (
            <section key={s.title}>
              <div className="mb-2 flex items-center gap-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                  <s.icon className="size-4" />
                </span>
                <h3 className="text-sm font-semibold">{s.title}</h3>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {s.tips.map((tip) => (
                  <div key={tip.title} className="rounded-xl border border-border px-3.5 py-2.5">
                    <div className="text-[13px] font-medium">{tip.title}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{tip.body}</div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
