import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Business } from '../db/types'
import { DEFAULT_BUSINESS_THEME } from '../db/types'

function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase no está configurado.')
  }
  return supabase
}

// "Mi Café" -> "mi-cafe-x7f2" — el sufijo evita choques de slug entre negocios
// con nombres parecidos, sin tener que validar unicidad contra la base.
const ACCENT_MAP: Record<string, string> = {
  à: 'a',
  á: 'a',
  è: 'e',
  é: 'e',
  ì: 'i',
  í: 'i',
  ñ: 'n',
  ò: 'o',
  ó: 'o',
  ù: 'u',
  ú: 'u',
  ü: 'u',
}

function stripAccents(value: string): string {
  return value.replace(/./g, (char) => ACCENT_MAP[char] ?? char)
}

function slugify(name: string): string {
  const base = stripAccents(name.trim().toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const suffix = Math.random().toString(36).slice(2, 6)
  return `${base || 'negocio'}-${suffix}`
}

function remoteRowToBusiness(row: Record<string, unknown>): Business {
  return {
    id: row.id as string,
    ownerId: row.owner_id as string,
    name: row.name as string,
    slug: row.slug as string,
    theme: (row.theme as Business['theme']) ?? DEFAULT_BUSINESS_THEME,
    updatedAt: row.updated_at as string,
    synced: true,
  }
}

export interface SignUpResult {
  business: Business | null
  needsEmailConfirmation: boolean
}

export async function signUp(
  email: string,
  password: string,
  businessName: string,
): Promise<SignUpResult> {
  const client = requireSupabase()

  const { data, error } = await client.auth.signUp({ email, password })
  if (error) {
    throw new Error(error.message)
  }

  if (!data.session || !data.user) {
    return { business: null, needsEmailConfirmation: true }
  }

  const { data: businessRow, error: businessError } = await client
    .from('businesses')
    .insert({
      owner_id: data.user.id,
      name: businessName.trim(),
      slug: slugify(businessName),
    })
    .select()
    .single()

  if (businessError) {
    throw new Error(`No se pudo crear el negocio: ${businessError.message}`)
  }

  return { business: remoteRowToBusiness(businessRow), needsEmailConfirmation: false }
}

export async function signIn(email: string, password: string): Promise<Business | null> {
  const client = requireSupabase()
  const { error } = await client.auth.signInWithPassword({ email, password })
  if (error) {
    throw new Error(error.message)
  }
  // signInWithPassword ya dejó la sesión activa en el cliente, así que ya
  // podemos traer el negocio del usuario y devolverlo. Antes esto se delegaba
  // a un evento onAuthStateChange que nadie escuchaba para SIGNED_IN — por eso
  // iniciar sesión "no hacía nada".
  return getBusinessForCurrentUser()
}

export async function signOut(): Promise<void> {
  const client = requireSupabase()
  await client.auth.signOut()
}

export async function getCurrentSession(): Promise<Session | null> {
  const client = requireSupabase()
  const { data } = await client.auth.getSession()
  return data.session
}

export function onAuthStateChange(
  callback: (event: AuthChangeEvent, session: Session | null) => void,
): () => void {
  const client = requireSupabase()
  const {
    data: { subscription },
  } = client.auth.onAuthStateChange(callback)
  return () => subscription.unsubscribe()
}

// Trae el negocio del usuario autenticado. Devuelve null si el usuario no
// tiene negocio todavía (no debería pasar salvo estado inconsistente).
//
// Filtra por owner_id a mano a propósito: la política `businesses_select_public`
// (using true), que existe para la carta pública, deja que cualquier request lea
// TODOS los negocios. Sin este filtro, `.maybeSingle()` traería más de una fila
// en cuanto exista más de una cuenta y fallaría. RLS ya no basta para acotarlo.
export async function getBusinessForCurrentUser(): Promise<Business | null> {
  const client = requireSupabase()
  const {
    data: { session },
  } = await client.auth.getSession()
  if (!session) {
    return null
  }

  const { data, error } = await client
    .from('businesses')
    .select('*')
    .eq('owner_id', session.user.id)
    .maybeSingle()
  if (error) {
    throw new Error(`No se pudo cargar el negocio: ${error.message}`)
  }
  return data ? remoteRowToBusiness(data) : null
}
