export function watcher() {
  let version = 1,
    prompt: Record<string, unknown> | null = null,
    wake: (() => void) | undefined
  function send(provider: string, props: Record<string, unknown> = {}) {
    prompt = provider ? { id: 'event', provider, state: 'ready', browser: false, error: '', ...props } : null
    version++
    wake?.()
    wake = undefined
  }
  const modules = {
    'Verification.next': async (seen: number) => {
      if (seen === version)
        await new Promise<void>((resolve) => {
          wake = resolve
        })
      return { version, prompt }
    },
    'Verification.cancel': () => send(''),
    'Verification.stop': () => send(''),
  }
  return { modules, send }
}
