import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { requestPersistentStorage } from './db'
import './styles.css'
import './theme-palettes.css'
import './print.css'

void requestPersistentStorage()

function keepStore() {
  void requestPersistentStorage()
}

window.addEventListener('pointerdown', keepStore, { once: true })
window.addEventListener('pagehide', keepStore)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') keepStore()
})

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
