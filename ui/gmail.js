// Opens the finished draft in Gmail. `prepare` saves it, asks the server for the address and returns it.
export async function openInGmail(prepare, { open = (...args) => window.open(...args), agent = navigator.userAgent } = {}) {
  const desktop = agent.includes('Electron/')
  // Open during the click so browsers allow the new tab while the draft saves. Electron blocks blank tabs.
  const tab = desktop ? null : open('about:blank', '_blank')
  if (!desktop && !tab) throw new Error('Allow pop-ups for Jobseek to open Gmail.')
  if (tab) tab.opener = null
  try {
    const url = await prepare()
    if (desktop) open(url, '_blank', 'noopener')
    else tab.location.replace(url)
  } catch (error) {
    tab?.close()
    throw error
  }
}
