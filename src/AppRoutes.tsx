import { Navigate, Route, Routes } from 'react-router-dom'
import { CustomerPage } from './pages/CustomerPage'
import { AdminPage } from './pages/AdminPage'

// Los dos lados de la app, separados por ruta:
//   /              carta del cliente (anónima, sin nada de administración)
//   /menu/:slug    la misma carta, para el QR de un negocio concreto
//   /admin         panel del negocio (pide login; ver AdminPage)
//
// Vive aparte de main.tsx para poder probar la tabla de rutas sin montar
// un navegador (ver AppRoutes.test.tsx).
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<CustomerPage />} />
      <Route path="/menu/:slug" element={<CustomerPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
