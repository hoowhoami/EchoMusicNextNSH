import { open } from '../open'
import { test, expect } from 'nsh/test'
import { desktopFrame } from '../../src/shell/DesktopViewport'
import { wordPose, sweepEdge } from '../../src/shell/TimedLine'
import { retarget, clockSample } from '../../src/shell/lyricMotion'
import { dustParticle } from '../../src/shell/Wallpaper'

export function compareDust(samples: number[][]) {
  test('Next Qt 壁纸浮尘位置、大小和透明度逐帧对照', () => {
    let error = 0
    for (const [index, width, height, seconds, ...reference] of samples) {
      const p = dustParticle(index, width, height, seconds)
      const actual = [p.left, p.top, p.width, p.height, p.opacity]
      actual.forEach((v, i) => (error = Math.max(error, Math.abs(v - reference[i]))))
    }
    console.log('Wallpaper samples', samples.length, 'max error', error)
    expect(samples.length).toBe(1626)
    expect(error).toBeLessThan(0.000001)
  })
}

export function compare(samples: number[][]) {
  test('Next Qt 逐帧对照', () => {
    const words = [
      { text: '天地', time: 0, duration: 1.3 },
      { text: 'ABC', time: 1.45, duration: 1.4 },
    ]
    const names = [
      'arrival',
      'scale',
      'scaleOut',
      'stagger',
      'noSpring',
      'highlight',
      'out',
      'blur',
      'edge',
      'lift',
      'grow',
      'push',
      'halo',
      'clock',
    ]
    const maxima = names.map(() => 0)
    const at = names.map(() => 0)
    let total = 0
    for (const [hz, interval, ms, ...ref] of samples) {
      const f = desktopFrame(ms, interval, false)
      const motion = wordPose(
        { word: words[1], j: 1, count: 3, emphasis: true, last: true },
        ms / 1000,
        41,
        f.current.highlight,
      )
      const edge = sweepEdge(words, [82, 82], 41 * 0.6, ms / 1000, f.current.highlight)
      const actual = [
        f.arrival.x,
        f.current.scale,
        f.old.scale,
        retarget({ x: 0, v: 0 }, 74, interval, 98, true)(ms).x,
        retarget({ x: 0, v: 0 }, 74, interval, 0, false)(ms).x,
        f.current.highlight,
        f.old.highlight,
        f.current.blur,
        edge,
        motion.lift,
        motion.scale,
        motion.push,
        motion.halo,
        clockSample(2, 0.35, ms, 1),
      ]
      for (let i = 0; i < actual.length; i++) {
        const diff = Math.abs(actual[i] - ref[i])
        if (!Number.isFinite(diff)) throw Error(names[i] + ' invalid ' + ms)
        if (diff > maxima[i]) {
          maxima[i] = diff
          at[i] = ms
        }
      }
      total++
    }
    console.log('frames', total)
    for (let i = 0; i < names.length; i++) console.log(names[i], maxima[i], at[i])
    expect(total).toBe(1626)
    expect(Math.max(...maxima)).toBeLessThan(0.001)
  })
  for (const rate of [60, 120])
    test('桌面歌词实际换句透明度 ' + rate + ' Hz', async () => {
      const app = await open('./tests/DesktopLyricFixture.tsx', {
        width: 720,
        height: 240,
        platform: 'macos',
        clock: {},
        reducedMotion: false,
      })
      await app.waitFor('desktop-preview')
      app.clock!.pause()
      await app.press('advance')
      let previous = 0,
        error = 0,
        count = 0
      // All intervals at or above 800 ms use the same stiffness.
      for (const [hz, interval, ms, expected] of samples) {
        if (hz !== rate || interval !== 1200 || ms > 800) continue
        if (ms !== previous) await app.clock!.runFor(ms - previous)
        const observed = app.viewStyle('desktop-departing')?.opacity ?? 0
        error = Math.max(error, Math.abs(observed - expected))
        previous = ms
        count++
      }
      console.log(rate, 'Hz', count, 'frames, max opacity error', error)
      expect(count).toBe(1 + rate * 0.8)
      expect(error).toBeLessThan(0.001)
    })
}
