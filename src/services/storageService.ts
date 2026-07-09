import { supabase } from '../lib/supabase'
import { getCurrentBusinessId } from '../lib/session'

const MAX_DIMENSION = 800
const JPEG_QUALITY = 0.85

// Achica la foto en el cliente antes de subirla — coherente con el enfoque
// "poca conectividad" del proyecto (ver README): no tiene sentido subir fotos
// de varios MB en regiones con internet lento.
async function resizeImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height))
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('No se pudo procesar la imagen')
  }
  ctx.drawImage(bitmap, 0, 0, width, height)

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('No se pudo procesar la imagen'))),
      'image/jpeg',
      JPEG_QUALITY,
    )
  })
}

export async function uploadMenuItemPhoto(menuItemId: string, file: File): Promise<string> {
  if (!supabase) {
    throw new Error('Supabase no está configurado.')
  }

  const blob = await resizeImage(file)
  const path = `${getCurrentBusinessId()}/${menuItemId}.jpg`

  const { error } = await supabase.storage
    .from('menu-images')
    .upload(path, blob, { upsert: true, contentType: 'image/jpeg' })

  if (error) {
    throw new Error(`No se pudo subir la foto: ${error.message}`)
  }

  const { data } = supabase.storage.from('menu-images').getPublicUrl(path)
  // Cache-bust: el path es siempre el mismo por ítem, así que sin esto el
  // service worker (CacheFirst para imágenes) seguiría mostrando la foto vieja.
  return `${data.publicUrl}?v=${Date.now()}`
}
