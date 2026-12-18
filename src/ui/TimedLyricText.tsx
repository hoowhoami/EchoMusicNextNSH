import { Text } from 'nsh'
import type { Line } from '../model'

export function TimedLyricText(p: { words: Line['words']; seconds: number; accent: string; dim: string }) {
  return (
    <Text testID="timed-lyric-line" style={{ fontSize: 25, fontWeight: '600', color: p.dim }}>
      {p.words.map((word) => (
        <Text style={{ color: p.seconds >= word.time ? p.accent : p.dim }}>{word.text}</Text>
      ))}
    </Text>
  )
}
