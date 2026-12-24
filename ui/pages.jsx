import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { render } from '../lib/render.js'
import { filled } from './resume'
import { count } from './text'

// Chromium prints this A4 page as whole pixels: 794 by 1123, less the 11mm and 14mm margins of lib/render.js.
// The same text is laid out here in columns of that size, so it breaks where the PDF does. test/e2e/editor.test.js compares them.
const width = 794, height = 1123, gap = 24, line = 15.5
const css = `html, body { background: none; margin: 0; }
  body { width: ${width}px; text-rendering: geometricPrecision; }
  .page { padding: ${(height - 1040) / 2}px ${(width - 688) / 2}px; max-width: none; column-count: 1; column-fill: auto; column-height: 1040px; column-wrap: wrap;
    row-gap: ${height - 1040 + gap}px; background: repeating-linear-gradient(#fff 0 ${height}px, transparent ${height}px ${height + gap}px); }
  @supports not (column-wrap: wrap) { html { background: #fff; overflow-x: auto; } .page { height: ${height}px; } }`
const blank = render({}).replace('</head>', () => `<style>${css}</style></head>`)

const sections = { '.job': 'work', '.project': 'projects', '.edu-item': 'education', '.award-item': 'awards', '.skill-item': 'skills' }
// The field that a printed element comes from.
function source(element, resume) {
  const page = element.closest('.page')
  for (const [selector, key] of Object.entries(sections)) {
    const entry = element.closest(selector)
    if (!entry) continue
    const path = key + '.' + [...page.querySelectorAll(selector)].indexOf(entry)
    const bullet = element.closest('li')
    if (!bullet) return path
    // Blank bullets are not printed.
    const { highlights } = resume[key][path.split('.')[1]]
    return `${path}.highlights.${[...highlights.keys()].filter(i => highlights[i])[[...entry.querySelectorAll('li')].indexOf(bullet)]}`
  }
  return element.closest('.header') ? 'basics' : element.closest('.summary-text') ? 'basics.summary' : null
}

export function Pages({ resume, onPick }) {
  const frame = useRef(null), box = useRef(null)
  const [ready, setReady] = useState(false)
  const [{ pages, over, scale }, setSize] = useState({ pages: 1, over: 0, scale: 1 })
  const flow = () => frame.current.contentDocument.querySelector('.page > div')
  function measure() {
    const parts = [...flow()?.getClientRects() ?? []]
    // Nothing is laid out while the preview is hidden on a narrow window.
    if (!parts.length || !box.current.clientWidth) return
    const next = { pages: parts.length, over: Math.max(1, Math.round(parts.slice(1).reduce((sum, part) => sum + part.height, 0) / line)), scale: Math.min(1, box.current.clientWidth / width) }
    setSize(now => JSON.stringify(now) === JSON.stringify(next) ? now : next)
  }
  // Only the text inside the frame is replaced, so nothing flickers and the scroll position stays.
  useLayoutEffect(() => {
    if (!ready) return
    const { contentDocument } = frame.current
    const next = new DOMParser().parseFromString(render(filled(resume)), 'text/html')
    const text = contentDocument.createElement('div')
    text.append(...next.querySelector('.page').childNodes)
    contentDocument.querySelector('.page').replaceChildren(text)
    measure()
  }, [ready, resume])
  useEffect(() => {
    if (!ready) return
    const observer = new ResizeObserver(measure)
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [ready])
  const pick = useRef()
  pick.current = event => {
    // Links do not open from the preview.
    event.preventDefault()
    const path = source(event.target, resume)
    if (path && frame.current.contentWindow.getSelection().isCollapsed) onPick(path)
  }
  function open() {
    frame.current.contentDocument.addEventListener('click', event => pick.current(event))
    setReady(true)
  }
  const tall = pages * (height + gap) - gap
  return <section aria-label="Preview" className="glass flex h-full flex-col rounded-xl">
    <p className="flex min-h-10 shrink-0 items-center px-5 text-sm text-muted-foreground tabular-nums sm:px-8"><span><span className="font-medium text-foreground">{count(pages, 'page')}</span>{pages > 1 && <span className="text-caution">{`. About ${count(over, 'line')} run${over === 1 ? 's' : ''} past the first page.`}</span>}</span></p>
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-8 sm:px-8">
      <div ref={box} className="mx-auto max-w-[794px]" style={{ height: tall * scale }}>
        <iframe ref={frame} srcDoc={blank} onLoad={open} sandbox="allow-same-origin" title="Resume preview" className="origin-top-left drop-shadow-[0_2px_6px_var(--shadow)]"
          style={{ colorScheme: 'light', width, height: tall, transform: `scale(${scale})` }}/>
      </div>
    </div>
  </section>
}
