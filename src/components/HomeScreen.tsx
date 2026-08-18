import { CodeXml, FileText, Images, MessagesSquare } from 'lucide-react'
import type { ImagesStatus } from '../../shared/types'
import { Logo } from './Logo'
import { t } from '../lib/i18n'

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
      view: 'chat',
      icon: MessagesSquare,
      title: t('home.chatTitle'),
      desc: t('home.chatDesc'),
    },
    {
      view: 'docs',
      icon: FileText,
      title: t('home.docsTitle'),
      desc: t('home.docsDesc'),
    },
    {
      view: 'code',
      icon: CodeXml,
      title: t('home.codeTitle'),
      desc: t('home.codeDesc'),
    },
    {
      view: 'images',
      icon: Images,
      title: t('home.imagesTitle'),
      desc: t('home.imagesDesc'),
      hint:
        imagesStatus && !imagesStatus.available
          ? t('home.imagesHint')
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
          <p className="text-sm font-medium tracking-wide text-muted-foreground">{t('home.subtitle')}</p>
        </div>
        <p className="text-sm text-muted-foreground">{t('home.question')}</p>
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
      <p className="text-xs text-muted-foreground">{t('home.switchHint')}</p>
    </div>
  )
}
