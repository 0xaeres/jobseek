import { useEffect, useState } from 'react'
import { Button, buttonVariants } from './components/button'
import { Dialog } from './components/dialog'
import { Input } from './components/input'
import { ExternalLink, Problem } from './parts'
import { api, createStore, gmail, useResource, useStore } from './state'

const shown = createStore(false)
export const openGmailSettings = () => shown.set(true)

export function GmailSettings() {
  return <Dialog open={useStore(shown)} onOpenChange={open => shown.set(open)} title="Gmail settings" className="max-h-[80vh] overflow-y-auto p-6"><Connection/></Dialog>
}

async function client(file) {
  if (file.size > 32000) throw new Error('Choose the Desktop app client JSON file.')
  let data
  try { data = JSON.parse(await file.text()) } catch { throw new Error('That file is not valid JSON. Download the client file from Google again.') }
  if (!data?.installed?.client_id || !data.installed.client_secret) throw new Error('Choose a Desktop app client file.')
  return { client_id: data.installed.client_id, client_secret: data.installed.client_secret }
}

function Connection() {
  const { data, error: unread } = useResource(gmail)
  const [file, setFile] = useState(null)
  const [url, setUrl] = useState('')
  const [state, setState] = useState({})
  // Sign-in finishes in another window.
  useEffect(() => {
    addEventListener('focus', gmail.load)
    return () => removeEventListener('focus', gmail.load)
  }, [])
  const { email, configured } = data ?? {}
  async function attempt(work) {
    setState({ busy: true })
    try { setState(await work() ?? {}) } catch (error) { setState({ error: error.message }) }
  }
  const connect = () => attempt(async () => {
    if (!file && !configured) throw new Error('Choose the Desktop app client JSON first.')
    const { url } = await api('/api/gmail/connect', { installed: file ? await client(file) : undefined })
    setUrl(url)
  })
  const copy = () => attempt(async () => {
    try { await navigator.clipboard.writeText(url) } catch { throw new Error('Copy the destination of the sign-in link manually.') }
    return { text: 'Sign-in link copied. Open it in your browser within 10 minutes.' }
  })
  const check = () => attempt(async () => {
    await gmail.load()
    if (!gmail.get().data?.email) throw new Error('Not connected yet. Finish sign-in, or close this and start again.')
  })
  const disconnect = () => attempt(async () => {
    const { warning } = await api('/api/gmail/disconnect', {})
    setUrl('')
    await gmail.load()
    if (warning) throw new Error(warning)
  })
  return <div className="grid justify-items-start gap-4">
    <p className="text-muted-foreground"><strong className="font-medium text-foreground">Open in Gmail</strong> on an application’s Outreach page needs no setup. Connect an account only to send from here with the PDF attached.</p>
    <p role="status" className="wrap-anywhere">{state.text ?? (!data ? 'Checking the connection.' : email ? `Connected as ${email}.` : 'No account connected.')}</p>
    {data && !email && !url && <>
      <p className="text-muted-foreground">Jobseek asks for your email address and permission to send. It cannot read your inbox.</p>
      <ol className="grid list-decimal gap-2 pl-5">
        <li>Choose a project and <ExternalLink href="https://console.cloud.google.com/apis/library/gmail.googleapis.com">enable Gmail API</ExternalLink>.</li>
        <li>Configure <ExternalLink href="https://console.cloud.google.com/auth/overview">Google Auth Platform</ExternalLink>. In testing, add your Gmail address as a test user.</li>
        <li>Create a <ExternalLink href="https://console.cloud.google.com/auth/clients">Desktop app OAuth client</ExternalLink> and download its JSON file.</li>
      </ol>
      <label className="grid w-full gap-1.5 text-sm font-medium">{configured ? 'Desktop client saved. Choose a file only to replace it.' : 'Desktop client JSON'}
        <Input type="file" accept=".json,application/json" className="font-normal" onChange={e => setFile(e.target.files[0] ?? null)}/></label>
      <p className="text-sm text-muted-foreground">Jobseek keeps the client details and refresh token in a private file on this computer. Testing mode can require weekly sign-in.</p>
    </>}
    {data && !email && url && <p className="text-muted-foreground">Complete sign-in in your regular browser on this computer, then return here.</p>}
    {(state.error || unread) && <Problem>{state.error ?? unread}</Problem>}
    <div className="flex flex-wrap gap-2">
      {email ? <Button variant="outline" disabled={state.busy} onClick={disconnect}>Disconnect Gmail</Button>
        : url ? <><a href={url} target="_blank" rel="noreferrer" className={buttonVariants()}>Sign in with Google</a>
          <Button variant="outline" onClick={copy}>Copy sign-in link</Button><Button variant="outline" disabled={state.busy} onClick={check}>Check connection</Button></>
        : <Button disabled={!data || state.busy} onClick={connect}>Continue with Google</Button>}
      <Button variant="outline" onClick={() => shown.set(false)}>Close</Button>
    </div>
  </div>
}
