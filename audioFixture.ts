import { open } from './tests/open'
// A synthetic FLAC with a one-pixel PNG and a timed lyric. Always mute before play.
export async function openFixture(withLibrary = false) {
  const track = {
    path: 'ext/echo/crates/echo-audio/tests/fixtures/embedded-metadata.flac',
    title: '内嵌标题',
    key: 'fixture',
    artist: '',
    album: '',
    duration: 20,
    hash: '',
    id: 0,
    albumId: 0,
    cover: '',
  }
  const playback = {
    volume: 0,
    speed: 1,
    quality: 'standard',
    mode: 0,
    gains: Array(10).fill(0),
    lyricProfile: 's2t',
  }
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    initial: {
      ...(withLibrary
        ? {
            favorites: JSON.stringify(
              Array.from({ length: 4 }, (_, i) => ({ ...track, key: 'local-' + i, title: '静音样例' + i })),
            ),
          }
        : {}),
      queue: JSON.stringify([track]),
      playback: JSON.stringify(playback),
    },
  })
  await app.waitFor('manage')
  return app
}
