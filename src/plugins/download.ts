import type { RecordInfo } from './policy'

export async function readArchive(res: Response, progress: (size: number) => void, remaining: number) {
  if (!res.ok || !res.body || (res.url && !res.url.startsWith('https:')))
    throw Error('下载失败 · ' + res.status)
  const reader = res.body.getReader(),
    parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > remaining) {
      await reader.cancel()
      throw Error('下载超出 64 MiB 批次限制，请分批安装')
    }
    parts.push(value)
    progress(size)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    bytes.set(part, at)
    at += part.length
  }
  return bytes
}

export function matchRelease(info: RecordInfo, row: RecordInfo) {
  if (
    !row.digest ||
    info.digest !== row.digest ||
    info.id !== row.id ||
    info.version !== row.version ||
    info.build !== row.build
  )
    throw Error('下载内容与发布清单不一致')
}
