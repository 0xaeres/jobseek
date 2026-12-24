import { createRoot } from 'react-dom/client'
import { App } from './app'

if (/Electron/.test(navigator.userAgent) && navigator.platform.startsWith('Mac')) document.documentElement.dataset.frameless = ''
createRoot(document.getElementById('app')).render(<App/>)
