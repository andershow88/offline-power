import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { highlightCode } from '../lib/highlight'

const EXTERNAL_LINK = /^https?:\/\//i

const components: Components = {
  // Fenced code blocks get offline syntax highlighting; the declared fence
  // language wins, small unlabeled blocks are auto-detected, everything else
  // stays plain. highlight.js escapes the content itself, so the innerHTML is
  // safe. Inline code and unhighlightable blocks keep the default rendering.
  code: ({ className, children, ...rest }) => {
    const raw = String(children ?? '')
    const lang = /language-([\w+#.-]+)/.exec(className ?? '')?.[1]
    const isBlock = !!lang || raw.includes('\n')
    if (isBlock) {
      const lit = highlightCode(raw.replace(/\n$/, ''), lang)
      if (lit) {
        return (
          <code
            {...rest}
            className={`${className ?? ''} hljs`}
            // eslint-disable-next-line react/no-danger
            dangerouslySetInnerHTML={{ __html: lit.html }}
          />
        )
      }
    }
    return (
      <code {...rest} className={className}>
        {children}
      </code>
    )
  },
  // A remote image is fetched the moment it renders, which would be the one way
  // model output could reach the network. Documents are untrusted input, so this
  // is never rendered as an <img> — the app must stay offline.
  img: ({ alt }) => (
    <span className="text-muted-foreground italic">[image{alt ? `: ${alt}` : ''} — not loaded, this app stays offline]</span>
  ),
  // Only real web links stay clickable (they open in the browser, never in-app);
  // anything else (javascript:, file:, …) is flattened to plain text. Because a
  // malicious document could plant a link carrying data in its URL, opening one
  // always asks first and shows the full destination (review finding).
  a: ({ href, children }) =>
    href && EXTERNAL_LINK.test(href) ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          if (!window.confirm(`Open this link in your browser?\n\n${href}`)) e.preventDefault()
        }}
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
}

export function Markdown({ text }: { text: string }) {
  return (
    <div className="md prose prose-zinc max-w-none text-[15px] leading-relaxed dark:prose-invert prose-p:my-2.5 prose-headings:mb-2 prose-headings:mt-5 prose-li:my-0.5">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
}
