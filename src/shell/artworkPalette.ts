import { computed, effect, Image, signal } from 'nsh'
import { Player, type ArtworkStyle } from 'noxus-native'
import { artwork } from '../music'
import { coverUrl } from '../ui/coverSource'

const fallback: ArtworkStyle = { accent: '#2b8cee', background: '#1a1d22', aspect: 1, insetX: 0, insetY: 0 }
export const artworkPalette = signal(fallback)
export const coverSource = computed(() => coverUrl(artwork(800), 800))
// Share pending work across the playback page, the Mini window and the picker.
const cached = new Map<string, Promise<ArtworkStyle>>()
export function readPalette(url: string): Promise<ArtworkStyle> {
  const existing = cached.get(url)
  if (existing) return existing
  const task = loadPalette(url)
  if (url.length < 4096 && !url.startsWith('file:')) {
    if (cached.size >= 4) cached.delete(cached.keys().next().value!)
    cached.set(url, task)
    void task.then(
      (value) => {
        if (value === fallback && cached.get(url) === task) cached.delete(url)
      },
      () => {
        if (cached.get(url) === task) cached.delete(url)
      },
    )
  }
  return task
}
async function loadPalette(url: string) {
  if (!url) return fallback
  if (!url.startsWith('data:image/')) await Image.prefetch(url)
  return (await Player.artworkStyle(url)) ?? fallback
}
export function watchArtworkPalette() {
  effect(() => {
    const url = coverSource()
    let live = true
    void readPalette(url)
      .catch(() => fallback)
      .then((value) => {
        if (live && url === coverSource()) artworkPalette.set(value)
      })
    return () => {
      live = false
    }
  })
}
