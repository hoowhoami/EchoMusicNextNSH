import { mount } from 'nsh'
import { Window } from 'nsh/desktop'
import { Home } from '../src/discovery/Home'
import { account } from '../src/music'
import { layout } from '../src/state'
import { applyControlTheme } from '../src/ui/theme'
applyControlTheme()
account.set({ nickname: '听众', avatar_url: '' })
layout.cards.set(['fm'])
let n = 0
mount(() => (
  <Window id="fixture" title="私人 FM">
    {() => (
      <Home
        fmSource={async (mode, pool, change) => {
          const batch = ++n
          return {
            songs: Array.from({ length: 6 }, (_, i) => ({
              id: String(batch * 10 + i),
              title: [batch, mode, pool, change ? '切换' : '初始', i].join('-'),
              artists: [{ name: '歌手' }],
            })),
          }
        }}
      />
    )}
  </Window>
))
