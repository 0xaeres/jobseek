import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, CircleAlert } from 'lucide-react'
import { render } from '../lib/render.js'
import { filled } from './resume'
import { count } from './text'

// Chromium prints this A4 page as whole pixels: 794 by 1123, less the 10mm and 12mm margins of lib/render.js.
// The same text is laid out here in columns of that size, so it breaks where the PDF does. test/e2e/editor.test.js compares them.
const width = 794, height = 1123, gap = 24, line = 15.5
const css = `html, body { background: none; margin: 0; }
  body { width: ${width}px; text-rendering: geometricPrecision; }
  .page { padding: ${(height - 1047) / 2}px ${(width - 704) / 2}px; max-width: none; column-count: 1; column-fill: auto; column-height: 1047px; column-wrap: wrap;
    row-gap: ${height - 1047 + gap}px; background: repeating-linear-gradient(#fff 0 ${height}px, transparent ${height}px ${height + gap}px); }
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

// Puts the resume into a frame that was loaded with `blank`. Only the text is replaced, so nothing flickers and the scroll position stays.
function fill(document, resume) {
  const next = new DOMParser().parseFromString(render(filled(resume)), 'text/html')
  const text = document.createElement('div')
  text.append(...next.querySelector('.page').childNodes)
  document.querySelector('.page').replaceChildren(text)
}

// The one measurement of printed length. Null while nothing is laid out.
function measured(document) {
  const parts = [...document.querySelector('.page > div')?.getClientRects() ?? []]
  if (!parts.length) return null
  return { pages: parts.length, over: Math.max(1, Math.round(parts.slice(1).reduce((sum, part) => sum + part.height, 0) / line)) }
}

const past = over => `About ${count(over, 'line')} run${over === 1 ? 's' : ''} past the first page.`

// The printed length of a resume, laid out in a frame nobody sees. Null until measured.
function useLength(resume) {
  const [length, setLength] = useState(null)
  useEffect(() => {
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-same-origin')
    frame.style.cssText = `position: fixed; left: -${2 * width}px; top: 0; width: ${width}px; height: ${height}px; visibility: hidden`
    frame.srcdoc = blank
    frame.onload = () => {
      fill(frame.contentDocument, resume)
      const next = measured(frame.contentDocument)
      frame.remove()
      setLength(next)
    }
    document.body.append(frame)
    return () => frame.remove()
  }, [resume])
  return length
}

const tooLong = ({ pages, over }) => `the resume prints on ${count(pages, 'page')}. ${past(over)}`

// What to say when a resume does not fit one page, or '' when it does.
export function useTooLong(resume) {
  const length = useLength(resume)
  return length?.pages > 1 ? tooLong(length).replace('t', 'T') : ''
}

// The length with the changes kept so far, said again after each choice.
export function Length({ resume }) {
  const length = useLength(resume), over = length?.pages > 1
  const Icon = over ? CircleAlert : Check
  return <p role="status" className={'flex gap-2 ' + (over ? 'text-caution' : 'text-good')}>
    {length && <><Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0"/>With these choices {over ? tooLong(length) : 'the resume fits one page.'}</>}</p>
}

export function TooLong({ resume }) {
  const text = useTooLong(resume)
  return text && <p className="flex gap-2 text-caution"><CircleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0"/>{text}</p>
}

export function Pages({ resume, onPick }) {
  const frame = useRef(null), box = useRef(null)
  const [ready, setReady] = useState(false)
  const [{ pages, over, scale }, setSize] = useState({ pages: 1, over: 0, scale: 1 })
  function measure() {
    const length = measured(frame.current.contentDocument)
    // Nothing is laid out while the preview is hidden on a narrow window.
    if (!length || !box.current.clientWidth) return
    const next = { ...length, scale: Math.min(1, box.current.clientWidth / width) }
    setSize(now => JSON.stringify(now) === JSON.stringify(next) ? now : next)
  }
  useLayoutEffect(() => {
    if (!ready) return
    fill(frame.current.contentDocument, resume)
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
    <p className="flex min-h-10 shrink-0 items-center px-5 text-sm text-muted-foreground tabular-nums sm:px-8"><span><span className="font-medium text-foreground">{count(pages, 'page')}</span>{pages > 1 && <span className="text-caution">{`. ${past(over)}`}</span>}</span></p>
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-8 sm:px-8">
      <div ref={box} className="mx-auto max-w-[794px]" style={{ height: tall * scale }}>
        <iframe ref={frame} srcDoc={blank} onLoad={open} sandbox="allow-same-origin" title="Resume preview" className="origin-top-left drop-shadow-[0_2px_6px_var(--shadow)]"
          style={{ colorScheme: 'light', width, height: tall, transform: `scale(${scale})` }}/>
      </div>
    </div>
  </section>
}
