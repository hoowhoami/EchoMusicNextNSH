// Logical pixels, shared by the resting cover and its transition endpoint.
// As in CoverPlayback, hiding controls never changes the lyric or cover bounds.
export function playbackStage(
  width: number,
  height: number,
  empty: boolean,
  skin: import('./coverStyle').Skin,
  hasImage: boolean,
  wallpaper = false,
) {
  const narrow = width <= 768
  const portrait = skin === 'portrait',
    ktv = skin === 'ktv',
    wall = skin === 'photoWall'
  const simple = skin === 'lyric' || portrait || ktv || wall
  const full = skin === 'fullCover' && !narrow && hasImage
  const centered = empty && !full && !simple
  const classic = !narrow && skin === 'cover'
  const y = wallpaper && !simple ? 48 : classic ? 56 : 96
  const w = classic ? width : full ? width - 64 : Math.min(width, 1400) - 64
  const h = Math.max(0, height - y - (wallpaper ? 48 : 88))
  const short = centered ? h < 260 : h - 96 < 400
  const column = narrow ? w : classic ? w * 0.45 : Math.max(280, Math.min((w + 64) * 0.35, 420))
  const size = narrow
    ? short
      ? Math.max(48, Math.min(140, centered ? h - 12 : h - 224))
      : 160
    : Math.max(
        48,
        classic
          ? Math.min(h - 108, Math.max(200, Math.min((column - 96) * 0.85, height * 0.5)))
          : Math.min(h - 132, 380, Math.max(220, column * 0.8)),
      )
  const block = narrow ? (short ? size + 6 : 260) : h
  const top = narrow
    ? (short ? 6 : 16) + (centered ? (h - block) / 2 : 0)
    : classic
      ? Math.max(0, Math.min((height - 136 - size) / 2 - height * 0.11, h - size - 108))
      : Math.max(24, (h - size - 108 + 24) / 2)
  const cx = centered || narrow ? width / 2 : (width - w + column) / 2
  const left = simple
    ? (width - Math.min(900, width)) / 2 + 32
    : (width - w) / 2 + (narrow ? 0 : classic ? column : (full ? w * 0.46 : column) + 32)
  const right = simple ? (width - Math.min(900, width)) / 2 + 32 : classic ? 80 : (width - w) / 2
  const lyricTop = y + (simple ? 0 : full ? 90 : narrow ? block + (short ? 6 : 16) : 0)
  const font = full
    ? Math.max(12, height * 0.045, width * 0.0225)
    : narrow
      ? Math.max(12, width * 0.08)
      : Math.max(12, height * 0.05, width * 0.025)
  const frame = portrait
    ? (width - Math.max(0, Math.min(920, width - (width < 600 ? 48 : 128)))) / 2
    : ktv
      ? 0
      : left
  const bottom = wallpaper ? (ktv || portrait ? 24 : simple ? 96 : 48) : ktv ? 88 : 184
  return {
    portrait,
    ktv,
    wall,
    bottom,
    simple,
    full,
    classic,
    centered,
    narrow,
    size,
    cx,
    top: y + top,
    metadata: !(narrow && short),
    metadataWidth: Math.min(classic ? size - 16 : 348, column - 32),
    left: frame,
    right: portrait || ktv ? frame : right,
    lyricTop: ktv ? 0 : portrait ? Math.max(112, height - bottom - Math.max(260, height * 0.43)) : lyricTop,
    font: portrait
      ? Math.max(22, Math.min(32, width * 0.03))
      : ktv
        ? Math.max(20, Math.min(84, width * 0.04, height * 0.068))
        : font,
    textInset: simple ? 0 : Math.max(0, 64 - right),
    showCover: !simple && !full,
  }
}
