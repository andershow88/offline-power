import { CodeXml, FileText, Images, MessagesSquare } from 'lucide-react'
import type { ImagesStatus } from '../../shared/types'
import { Logo } from './Logo'

export type AppView = 'home' | 'chat' | 'docs' | 'images' | 'code'

interface HomeScreenProps {
  imagesStatus: ImagesStatus | null
  onSelect: (view: Exclude<AppView, 'home'>) => void
}

/**
 * Launch chooser — the app opens here so one click lands the user exactly in
 * the section they came for. Every section stays one click away afterwards
 * via the switcher in the header.
 */
export function HomeScreen({ imagesStatus, onSelect }: HomeScreenProps) {
  const cards: Array<{
    view: Exclude<AppView, 'home'>
    icon: typeof FileText
    title: string
    desc: string
    hint?: string
  }> = [
    {
      view: 'docs',
      icon: FileText,
      title: 'Documents',
      desc: 'Upload documents and ask questions — answers come with page-level citations you can verify.',
    },
    {
      view: 'chat',
      icon: MessagesSquare,
      title: 'Chat',
      desc: 'Talk to the model directly — general questions, writing, brainstorming. No documents involved.',
    },
    {
      view: 'code',
      icon: CodeXml,
      title: 'Code',
      desc: 'Point at a local project folder — analyze the code, ask questions, write new code.',
    },
    {
      view: 'images',
      icon: Images,
      title: 'Images',
      desc: 'Generate images from a text prompt, fully offline on this Mac.',
      hint:
        imagesStatus && !imagesStatus.available
          ? 'Needs Ollama with an image model — the section explains the setup.'
          : undefined,
    },
  ]

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-8 overflow-y-auto p-8">
      <div className="flex flex-col items-center gap-3">
        <Logo className="size-12" />
        {/* the ONLY place the name is stacked: title + smaller subtitle */}
        <div className="flex flex-col items-center gap-0.5">
          <h1 className="text-xl font-semibold">BüttiMind</h1>
          <p className="text-sm font-medium tracking-wide text-muted-foreground">Local AI Studio</p>
        </div>
        <p className="text-sm text-muted-foreground">What do you want to do? Everything stays on this computer.</p>
      </div>
      <div className="grid w-full max-w-4xl gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <button
            key={c.view}
            onClick={() => onSelect(c.view)}
            className="group flex cursor-pointer flex-col items-start gap-3 rounded-xl border border-border bg-background p-5 text-left transition-all hover:-translate-y-0.5 hover:border-ring hover:shadow-md"
          >
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-muted text-muted-foreground transition-colors group-hover:bg-accent group-hover:text-foreground">
              <c.icon className="size-5" />
            </span>
            <span className="text-sm font-semibold">{c.title}</span>
            <span className="text-[13px] leading-relaxed text-muted-foreground">{c.desc}</span>
            {c.hint && <span className="text-[11px] leading-snug text-amber-600 dark:text-amber-500">{c.hint}</span>}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">You can switch sections anytime from the top of the window.</p>
    </div>
  )
}
