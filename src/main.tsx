import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { PublicMenu } from './components/PublicMenu.tsx'

// Sin librería de rutas: solo hay dos "páginas" en todo el sitio. La carta
// pública vive en /menu/{slug} — todo lo demás es la app interna (login,
// pedidos, cocina, administración).
const publicMenuMatch = window.location.pathname.match(/^\/menu\/([^/]+)\/?$/)

const root = publicMenuMatch ? <PublicMenu slug={decodeURIComponent(publicMenuMatch[1])} /> : <App />

createRoot(document.getElementById('root')!).render(<StrictMode>{root}</StrictMode>)
