import '@fontsource-variable/big-shoulders-display'
import '@fontsource-variable/onest'
import './styles/tokens.css'
import './styles/base.css'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { ApiError } from './api'
import { App } from './App'
import { NoticeProvider } from './ui/kit'

// The session can end on another device. Forgetting the user here sends them to sign in.
const signedOut = (e: Error) => {
  if (e instanceof ApiError && e.status === 401) client.setQueryData(['me'], null)
}

const client = new QueryClient({
  queryCache: new QueryCache({ onError: signedOut }),
  mutationCache: new MutationCache({ onError: signedOut }),
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      networkMode: 'always',
      retry: (count, e) => e instanceof ApiError && e.offline && count < 2,
    },
  },
})

// After an update the old page files are gone. Loading the page again gets the new ones.
addEventListener('vite:preloadError', (e) => {
  if (sessionStorage.getItem('reloaded') === location.pathname) return
  sessionStorage.setItem('reloaded', location.pathname)
  e.preventDefault()
  location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <NoticeProvider>
          <App />
        </NoticeProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
