import { useState } from 'react'
import type { Business } from '../db/types'
import { signIn, signUp } from '../lib/auth'

interface AuthScreenProps {
  onSignedUp: (business: Business) => void
}

type Mode = 'signin' | 'signup'

export function AuthScreen({ onSignedUp }: AuthScreenProps) {
  const [mode, setMode] = useState<Mode>('signin')
  const [businessName, setBusinessName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmEmailNotice, setConfirmEmailNotice] = useState(false)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setConfirmEmailNotice(false)
    setSubmitting(true)

    try {
      if (mode === 'signin') {
        const business = await signIn(email, password)
        if (business) {
          onSignedUp(business)
        } else {
          throw new Error('Esta cuenta no tiene un negocio asociado.')
        }
      } else {
        if (!businessName.trim()) {
          throw new Error('Ponle un nombre a tu negocio')
        }
        const result = await signUp(email, password, businessName)
        if (result.needsEmailConfirmation) {
          setConfirmEmailNotice(true)
        } else if (result.business) {
          onSignedUp(result.business)
        }
      }
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Algo salió mal')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="app app--centered">
      <section className="panel auth-panel">
        <h1>Carta Offline</h1>
        <p className="muted">
          {mode === 'signin' ? 'Inicia sesión en tu negocio' : 'Crea la cuenta de tu negocio'}
        </p>

        <div className="tabs auth-tabs">
          <button
            type="button"
            className={`tab ${mode === 'signin' ? 'tab--active' : ''}`}
            onClick={() => setMode('signin')}
          >
            Iniciar sesión
          </button>
          <button
            type="button"
            className={`tab ${mode === 'signup' ? 'tab--active' : ''}`}
            onClick={() => setMode('signup')}
          >
            Crear cuenta
          </button>
        </div>

        {confirmEmailNotice ? (
          <p className="muted">
            Revisa tu correo ({email}) y confirma tu cuenta para poder iniciar sesión.
          </p>
        ) : (
          <form onSubmit={handleSubmit}>
            {mode === 'signup' && (
              <label className="field">
                <span>Nombre del negocio</span>
                <input
                  type="text"
                  placeholder="Ej. Café Mi Barrio"
                  value={businessName}
                  onChange={(event) => setBusinessName(event.target.value)}
                />
              </label>
            )}

            <label className="field">
              <span>Correo</span>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>

            <label className="field">
              <span>Contraseña</span>
              <input
                type="password"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>

            {error && <p className="form-error">{error}</p>}

            <button type="submit" className="primary-button" disabled={submitting}>
              {submitting
                ? 'Un momento…'
                : mode === 'signin'
                  ? 'Iniciar sesión'
                  : 'Crear cuenta'}
            </button>
          </form>
        )}
      </section>
    </main>
  )
}
