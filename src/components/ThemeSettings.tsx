import { useState } from 'react'
import type { Business, CornerStyle, Density } from '../db/types'
import { applyTheme } from '../lib/theme'
import { updateBusinessTheme } from '../services/businessService'

interface ThemeSettingsProps {
  business: Business
  onThemeChanged: (business: Business) => void
}

const CORNER_LABELS: Record<CornerStyle, string> = {
  sharp: 'Recto',
  soft: 'Suave',
  round: 'Redondeado',
}

const DENSITY_LABELS: Record<Density, string> = {
  compact: 'Compacto',
  comfortable: 'Cómodo',
  spacious: 'Espacioso',
}

export function ThemeSettings({ business, onThemeChanged }: ThemeSettingsProps) {
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)

  const publicMenuUrl = `${window.location.origin}/menu/${business.slug}`

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(publicMenuUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Sin permiso de portapapeles — el link igual queda seleccionable en el input.
    }
  }

  async function persist(theme: Business['theme']) {
    setError(null)
    applyTheme(theme) // vista previa inmediata, antes de que termine de guardar
    setSaving(true)
    try {
      const updated = await updateBusinessTheme(theme)
      onThemeChanged(updated)
    } catch (persistError) {
      applyTheme(business.theme) // revierte la vista previa si falló el guardado
      setError(persistError instanceof Error ? persistError.message : 'No se pudo guardar el tema')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <section className="panel appearance-panel">
        <h2>Tu menú público</h2>
        <p className="muted">
          Comparte este enlace con tus clientes — ven el menú, sin poder pedir ni entrar a
          administración.
        </p>
        <div className="admin-inline-form">
          <input type="text" readOnly value={publicMenuUrl} onFocus={(event) => event.target.select()} />
          <button type="button" className="primary-button primary-button--inline" onClick={handleCopyLink}>
            {copied ? 'Copiado' : 'Copiar enlace'}
          </button>
        </div>
      </section>

      <section className="panel appearance-panel">
        <h2>Apariencia de tu carta</h2>
        <p className="muted">Cambia cómo se ve tu menú para tus clientes y tu equipo.</p>

        <label className="field">
          <span>Color principal</span>
          <input
            type="color"
            value={business.theme.primaryColor}
            disabled={saving}
            onChange={(event) => persist({ ...business.theme, primaryColor: event.target.value })}
          />
        </label>

        <div className="field">
          <span>Forma de las esquinas</span>
          <div className="segmented">
            {(Object.keys(CORNER_LABELS) as CornerStyle[]).map((option) => (
              <button
                key={option}
                type="button"
                className={`segmented__option ${business.theme.cornerStyle === option ? 'segmented__option--active' : ''}`}
                disabled={saving}
                onClick={() => persist({ ...business.theme, cornerStyle: option })}
              >
                {CORNER_LABELS[option]}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span>Densidad</span>
          <div className="segmented">
            {(Object.keys(DENSITY_LABELS) as Density[]).map((option) => (
              <button
                key={option}
                type="button"
                className={`segmented__option ${business.theme.density === option ? 'segmented__option--active' : ''}`}
                disabled={saving}
                onClick={() => persist({ ...business.theme, density: option })}
              >
                {DENSITY_LABELS[option]}
              </button>
            ))}
          </div>
        </div>

        {error && <p className="form-error">{error}</p>}
      </section>
    </>
  )
}
