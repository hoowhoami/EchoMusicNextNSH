import { signal, UrlScheme } from 'nsh'
import { Application } from 'nsh/desktop'
import { go } from '../state'

type Request = { files: string[] } | { id: string }
export const requests = signal<Request[]>([])
function enqueue(request: Request) {
  requests.update((list) => [...list, request].slice(-16))
  go('plugin-management')
}
export function dropPackages(paths: string[]) {
  const files = paths.filter((path) => /\.echomod$/i.test(path)).slice(0, 64)
  if (files.length) enqueue({ files })
}
export function listenForPlugins() {
  const off = Application.on('openFiles', (e) => dropPackages(e.paths))
  const offLink = UrlScheme.on('open', (e) => {
    const match = /^noxus:\/\/plugin\/([a-zA-Z0-9_.-]{1,150})$/.exec(e.url)
    if (match) enqueue({ id: match[1] })
  })
  return () => {
    off()
    offLink()
  }
}
