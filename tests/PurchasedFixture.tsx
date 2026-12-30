import { mount, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { Purchased } from '../src/discovery/Purchased'
import { account } from '../src/music'
import { current, go, travel } from '../src/state'
import { Button, Label } from '../src/ui/controls'
import { applyControlTheme, palette as c } from '../src/ui/theme'
applyControlTheme()
account.set({ id: '42', nickname: '听众', avatar_url: '' })
go('purchased')
const source = async <T,>(op: string, input?: unknown): Promise<T> => {
  const { page } = input as { page: number }
  const songs = op === 'user_purchased_songs'
  const total = songs ? 36 : 34
  return {
    total,
    items: Array.from({ length: Math.min(30, total - (page - 1) * 30) }, (_, i) => {
      const n = (page - 1) * 30 + i + 1
      return {
        id: String(n),
        title: (songs ? '单曲作品' : '专辑作品') + n,
        artists: [{ name: '创作者' + n }],
        duration_ms: 193000,
        song_count: 10,
      }
    }),
  } as T
}
mount(() => (
  <Window id="fixture" title="已购音乐" defaultSize={{ width: 920, height: 700 }}>
    {() => (
      <View class="flex-1" style={{ backgroundColor: c().base }}>
        {current().key === 'purchased' ? (
          <Purchased source={source} />
        ) : (
          <View>
            <Label text={current().key + '/' + current().id} />
            <Button label="返回" press={() => travel(-1)} />
          </View>
        )}
      </View>
    )}
  </Window>
))
