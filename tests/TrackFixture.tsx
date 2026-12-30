import { mount, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { DetailPage } from '../src/details/DetailPage'
import { applyControlTheme } from '../src/ui/theme'
import { Label } from '../src/ui/controls'
import { current, go, message } from '../src/state'
import { account } from '../src/music'

applyControlTheme()
account.set({ id: '42', nickname: '测试账号', avatar_url: '' })
go({ key: 'cloud-list', id: '99' })
mount(() => (
  <Window id="details" title="歌单">
    {() => (
      <View class="flex-1">
        {current().key === 'cloud-list' ? <DetailPage /> : <Label text="已返回" />}
        {!!message() && <Label text={message()} />}
      </View>
    )}
  </Window>
))
