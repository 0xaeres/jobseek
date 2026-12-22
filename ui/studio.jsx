import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { Upload, ArrowRight, Award, BriefcaseBusiness, FileText, FolderOpen, GraduationCap,
  Moon, Sun, UserRound, Wrench, PencilLine, FileDown, Sparkles, Search } from 'lucide-react'
import { Button } from './components/button'
import { Input } from './components/input'
import { FieldGroup, Field, FieldLabel } from './components/field'
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from './components/card'
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from './components/accordion'

function Theme() {
  const [dark, setDark] = useState(document.documentElement.classList.contains('dark'))
  const title = dark ? 'Switch to light mode' : 'Switch to dark mode'
  return <Button variant="outline" size="icon" title={title} aria-label={title} onClick={() => {
    document.documentElement.classList.toggle('dark', !dark)
    localStorage.theme = dark ? 'light' : 'dark'
    setDark(!dark)
  }}>{dark ? <Sun/> : <Moon/>}</Button>
}

function Profile({ basics, create }) {
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState({ ...basics, city: basics.location?.city })
  const fields = [
    ['name', 'Full name', 'Your name', 'name'],
    ['label', 'Professional title', 'Software engineer', 'organization-title'],
    ['email', 'Email', 'you@example.com', 'email'],
    ['city', 'City', 'Bengaluru', 'address-level2']
  ]
  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await create(Object.fromEntries(fields.map(([key]) => [key, (draft[key] || '').trim()])))
    } catch (err) { setError(err.message); setBusy(false) }
  }
  return <>
    <form onSubmit={submit}>
      <Card>
        <CardHeader>
          <CardTitle><h2>Create your profile</h2></CardTitle>
          <CardDescription>{manual ? 'Start with your name. You can add the rest later.' : 'Import your CV to fill in your profile and build your master resume.'}</CardDescription>
        </CardHeader>
        <CardContent>
          {!manual ? <div className="cv-start" onDragOver={event => event.preventDefault()}
            onDrop={event => {
              event.preventDefault()
              const input = document.getElementById('cv-file')
              input.files = event.dataTransfer.files
              input.dispatchEvent(new Event('change'))
            }}>
            <Button type="button" size="lg" onClick={() => document.getElementById('cv-file').click()}>
              <Upload data-icon="inline-start"/>Import CV
            </Button>
            <p>Or drop a PDF or DOCX here · Up to 10 MB</p>
          </div> : <FieldGroup>
            {fields.map(([key, title, hint, autocomplete]) =>
              <Field key={key}>
                <FieldLabel htmlFor={'setup-' + key}>{title}</FieldLabel>
                <Input id={'setup-' + key} autoComplete={autocomplete} placeholder={hint}
                  type={key === 'email' ? 'email' : 'text'} required={key === 'name'}
                  pattern={key === 'name' ? '.*\\S.*' : undefined}
                  value={draft[key] || ''} onChange={e => setDraft({...draft, [key]:e.target.value})}/>
              </Field>)}
          </FieldGroup>}
          {error && <p role="alert">{error}</p>}
        </CardContent>
        <CardFooter className="flex-col gap-2">
          {manual && <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? 'Creating…' : 'Create profile'} <ArrowRight data-icon="inline-end"/>
          </Button>}
          <Button type="button" variant="ghost" onClick={() => setManual(!manual)}>
            {manual ? 'Back to CV import' : 'Start from scratch'}
          </Button>
        </CardFooter>
      </Card>
    </form>
    <div className="sample" aria-hidden="true">
      <div className="sample-label"><FileText size={17}/> Master resume preview</div>
      <div className="sheet">
        <b>{draft.name || 'Your name'}</b>
        <div>{draft.label || 'Professional title'}</div>
        <small>{[draft.email, draft.city].filter(Boolean).join('  |  ') || 'Email  |  City'}</small>
        {['Professional summary','Technical skills','Professional experience','Projects','Education'].map((s,i) =>
          <div key={s}><h3>{s}</h3><i/><i/>{i === 2 && <><i/><i/></>}</div>)}
      </div>
    </div>
  </>
}

const sections = {
  Basics: [UserRound, 'Personal details'], Summary: [FileText, 'Professional summary'],
  Skills: [Wrench, 'Technical skills'], Work: [BriefcaseBusiness, 'Professional experience'],
  Projects: [FolderOpen, 'Projects'], Education: [GraduationCap, 'Education'], Awards: [Award, 'Awards']
}

function Editor({ content, basics }) {
  const [open, setOpen] = useState(['Summary'])
  return <>
    <div className="identity">
      <div><h3>{basics.name || 'Personal details'}</h3><p>{basics.label}</p>
        <small>{[basics.email, basics.phone, basics.location?.city].filter(Boolean).join(' · ')}</small>
      </div>
      <Button size="icon" variant="outline" aria-label="Edit personal details" aria-expanded={open.includes('Basics')}
        onClick={() => setOpen(open.includes('Basics') ? open.filter(x => x !== 'Basics') : ['Basics', ...open])}>
        <PencilLine/>
      </Button>
    </div>
    <Accordion multiple value={open} onValueChange={setOpen}>
      {Object.entries(sections).map(([key, [Icon, title]]) =>
        <AccordionItem key={key} value={key} hidden={key === 'Basics' && !open.includes(key)}>
          <AccordionTrigger><Icon size={19}/>{title}</AccordionTrigger>
          <AccordionContent keepMounted>
            <div className="inputs" ref={node => { if (node && node.firstChild !== content[key][0]) node.replaceChildren(...content[key]) }}/>
          </AccordionContent>
        </AccordionItem>)}
    </Accordion>
  </>
}

const form = createRoot(document.getElementById('form'))
const setup = createRoot(document.getElementById('setup'))
const theme = createRoot(document.getElementById('theme'))
theme.render(<Theme/>)
window.studio = {
  setup(basics, create) { setup.render(<Profile basics={basics} create={create}/>) },
  edit(content, basics) {
    setup.render(null)
    flushSync(() => form.render(<Editor content={content} basics={basics}/>))
  }
}
for (const [id, Icon] of [['pdf',FileDown],['ask',Sparkles],['jobs',Search]]) {
  const slot = document.createElement('span')
  document.getElementById(id).prepend(slot)
  createRoot(slot).render(<Icon size={16}/>)
}
