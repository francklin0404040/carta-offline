import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AppRoutes } from './AppRoutes'

// Reemplazamos las páginas por marcadores: aquí solo se prueba la tabla de
// rutas, no lo que cada página hace por dentro (que depende de Supabase y de
// IndexedDB). Lo que importa es que /admin NUNCA caiga en la vista de cliente
// ni al revés.
vi.mock('./pages/CustomerPage', () => ({
  CustomerPage: () => <div>PAGINA_CLIENTE</div>,
}))
vi.mock('./pages/AdminPage', () => ({
  AdminPage: () => <div>PAGINA_ADMIN</div>,
}))

function renderAt(path: string): string {
  return renderToString(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

describe('tabla de rutas', () => {
  it('la raíz muestra la carta del cliente', () => {
    const html = renderAt('/')
    expect(html).toContain('PAGINA_CLIENTE')
    expect(html).not.toContain('PAGINA_ADMIN')
  })

  it('/menu/:slug muestra la carta del cliente', () => {
    const html = renderAt('/menu/cafe-demo')
    expect(html).toContain('PAGINA_CLIENTE')
    expect(html).not.toContain('PAGINA_ADMIN')
  })

  it('/admin muestra el panel del negocio', () => {
    const html = renderAt('/admin')
    expect(html).toContain('PAGINA_ADMIN')
    expect(html).not.toContain('PAGINA_CLIENTE')
  })

  // La ruta comodín (`*`) redirige a `/` con <Navigate>, que navega desde un
  // useEffect. renderToString no corre efectos, así que aquí solo se puede
  // comprobar lo que sí importa: una ruta desconocida no llega al admin.
  it('una ruta desconocida no llega al panel del negocio', () => {
    expect(renderAt('/no-existe')).not.toContain('PAGINA_ADMIN')
  })
})
