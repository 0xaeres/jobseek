import { useId, useLayoutEffect, useRef } from 'react'
import { CircleAlert } from 'lucide-react'
import { Button } from './components/button'
import { Input } from './components/input'
import { joinEmail, splitEmail, words } from './edits'
import { count } from './text'

// The server's wording is part of a saved confirmation, so it is explained here and not changed there.
const meanings = [[/Not in your resume/, 'Your resume does not show that this happened'], [/Rejected edit/, 'It relies on a resume edit you left out'], [/Cut bullet/, 'It relies on a bullet you cut'], [/Missing evidence/, 'No line of your resume or answers supports this'],
  [/Link missing from resume/, 'This link is not in your resume or the posting'],
  [/(?:Confirm new figures or units|Check figures, units or order) \((.+?)\)/, 'Your resume does not show this figure in this way: $1'],
  [/Check terminology or ownership \((.+?)\)/, 'Your resume does not say this about your work: $1'],
  [/Check terminology \((.+?)\)/, 'These words are not in the original line: $1'],
  [/Check removed or reordered measurements/, 'A measurement was removed or moved'], [/Check removed skills/, 'A listed skill was removed']]
export const explain = warning => meanings.reduce((text, [code, plain]) => text.replace(code, plain), warning).replace(/\.?$/, '.')

export const Unchecked = () => <p role="status" className="flex max-w-[76ch] gap-2 rounded-lg bg-caution-wash px-4 py-3 text-caution"><CircleAlert size={16} className="mt-0.5 shrink-0"/><span>The second read did not finish, so check what this says about your work yourself.</span></p>

const text = 'col-start-1 row-start-1 w-full border px-3 py-2.5 text-[0.9375rem] leading-[1.6] whitespace-pre-wrap wrap-anywhere'

// A plain text field that marks unsupported sentences where they stand, with a note beside each.
export function Writing({ label, id, value, onChange, claims = [], onConfirm, target, rows = 8, maxLength = 50000 }) {
  const own = useId()
  const area = useRef(null), mirror = useRef(null), notes = useRef(null)
  const flags = claims.map(claim => ({ ...claim, at: value.indexOf(claim.text) })).filter(claim => claim.warning && claim.at >= 0).sort((a, b) => a.at - b.at)
  const parts = []
  let end = 0
  for (const flag of flags) {
    if (flag.at < end) continue
    parts.push(value.slice(end, flag.at), <mark key={flag.at} data-at={flag.at} className="visible bg-caution/20 text-transparent underline decoration-caution decoration-2 underline-offset-4">{flag.text}</mark>)
    end = flag.at + flag.text.length
  }
  useLayoutEffect(() => {
    const align = () => {
      const beside = notes.current.offsetTop < mirror.current.offsetHeight
      let bottom = 0
      for (const [i, note] of [...notes.current.querySelectorAll('li')].entries()) {
        const mark = mirror.current.querySelector(`[data-at="${note.dataset.for}"]`)
        const gap = Math.max(i && 12, beside && mark ? mark.offsetTop - bottom : 0)
        note.style.marginTop = gap + 'px'
        bottom += gap + note.offsetHeight
      }
    }
    align()
    const watch = new ResizeObserver(align)
    watch.observe(mirror.current)
    return () => watch.disconnect()
  })
  const show = flag => {
    area.current.focus()
    area.current.setSelectionRange(flag.at, flag.at + flag.text.length)
    mirror.current.querySelector(`[data-at="${flag.at}"]`)?.scrollIntoView({ block: 'center' })
  }
  const total = words(value), [least, most] = target ?? []
  const length = !target || !total ? '' : total < least ? `, ${least - total} short of ${least} to ${most}` : total > most ? `, ${total - most} over ${least} to ${most}` : `, within ${least} to ${most}`
  return <div className="@container">
    <div className={"relative grid items-start gap-x-4 gap-y-3 " + (flags.length ? '@min-[540px]:grid-cols-[minmax(0,1fr)_200px]' : 'grid-cols-[minmax(0,1fr)]')}>
      <div className="min-w-0">
        <div className="relative grid rounded-lg bg-well">
          <div ref={mirror} aria-hidden="true" className={text + ' mirror invisible relative border-transparent'} style={{ minHeight: rows * 1.5 + 'rem' }}>{parts}{value.slice(end)}{'\n'}</div>
          <textarea ref={area} id={id} aria-label={label} aria-describedby={own} value={value} maxLength={maxLength} onChange={e => onChange(e.target.value)}
            className={text + ' relative h-full resize-none overflow-hidden rounded-md border-input bg-transparent'}/>
        </div>
        <p id={own} className="mt-1.5 text-sm text-muted-foreground tabular-nums">{count(total, 'word')}{length}.</p>
      </div>
      <div ref={notes} role="group" aria-label={`Claims to check in ${label.toLowerCase()}`} className="min-w-0 text-sm">
        <p role="status" className="sr-only">{flags.length ? `${count(flags.length, 'claim')} to check.` : 'No claims to check.'}</p>
        <Claims flags={flags} onConfirm={onConfirm} onShow={show}/>
      </div>
    </div>
  </div>
}

function Claims({ flags, onConfirm, onShow }) {
  return <ul>{flags.map((flag, i) => <li key={flag.at + ':' + i} data-for={flag.at} className="grid justify-items-start gap-1.5 wrap-anywhere">
    <p className="flex gap-1.5 text-caution"><CircleAlert size={16} className="mt-px shrink-0"/><span>{explain(flag.warning)}</span></p>
    <p className="line-clamp-2 text-muted-foreground">“{flag.text}”</p>
    <div className="flex flex-wrap gap-1.5">
      <Button variant="outline" size="sm" aria-label={`Show in text: ${flag.text}`} onClick={() => onShow(flag)}>Show in text</Button>
      {onConfirm && <Button variant="outline" size="sm" aria-label={`I can support this: ${flag.text}`} onClick={() => onConfirm(flag)}>I can support this</Button>}
    </div>
  </li>)}</ul>
}

export function EmailEditor({ value, onChange, claims = [], onConfirm }) {
  const id = useId()
  const { subject, body } = splitEmail(value)
  const set = changes => onChange(joinEmail({ subject, body, ...changes }))
  const inSubject = claims.filter(claim => claim.warning && !body.includes(claim.text) && subject.includes(claim.text)).map(claim => ({ ...claim, at: subject.indexOf(claim.text) }))
  return <div className="grid gap-4">
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">Subject</label>
      <Input id={id} value={subject} maxLength={180} onChange={e => set({ subject: e.target.value })}/>
      {inSubject.length > 0 && <div role="group" aria-label="Claims to check in the subject" className="mt-2 text-sm"><Claims flags={inSubject} onConfirm={onConfirm}
        onShow={flag => { const input = document.getElementById(id); input.focus(); input.setSelectionRange(flag.at, flag.at + flag.text.length) }}/></div>}
    </div>
    <div>
      <p className="mb-1.5 text-sm font-medium" aria-hidden="true">Message</p>
      <Writing label="Message" value={body} onChange={body => set({ body })} claims={claims} onConfirm={onConfirm} target={[80, 120]}/>
    </div>
  </div>
}
