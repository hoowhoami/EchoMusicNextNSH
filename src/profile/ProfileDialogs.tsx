import { windowSize } from 'nsh'
import { Modal, fadePresence } from '../ui/Surface'
import { Host } from './Surface'
import { type Close, type Panel } from './model'
import { Editor, Devices } from './Settings'
import { Grade, MembershipGrowth } from './Ranks'
import { Social } from './Social'
import { Preferences } from './Preferences'

export function ProfileDialogs(p: Close & { panel: Panel; tab: number }) {
  const editor = fadePresence(() => p.panel === 'edit', 180, 120)
  const preferences = fadePresence(() => p.panel === 'preferences', 180, 120)
  const narrow = () => windowSize().width <= 420
  return (
    <>
      {editor.mounted() && <Editor phase={editor} close={p.close} />}
      {preferences.mounted() && <Preferences phase={preferences} close={p.close} />}
      <Host
        visible={p.panel === 'devices'}
        id="profileDeviceDialog"
        title="登录设备管理"
        width={480}
        close={p.close}
        body={() => <Devices />}
      />
      <Host
        visible={p.panel === 'grade'}
        id="profileGradeDialog"
        title="听歌等级"
        titleSize={16}
        width={600}
        close={p.close}
        body={() => <Grade close={p.close} />}
      />
      <Host
        visible={p.panel === 'growth'}
        id="profileMembershipGrowthDialog"
        title="会员成长值"
        titleSize={16}
        width={460}
        close={p.close}
        body={() => <MembershipGrowth close={p.close} />}
      />
      <Modal
        drawer
        open={p.panel === 'social'}
        id="profileSocialDrawer"
        width={Math.min(460, windowSize().width - (narrow() ? 16 : 24))}
        height={windowSize().height - (narrow() ? 154 : 170)}
        close={p.close}
      >
        {() => <Social tab={p.tab} close={p.close} />}
      </Modal>
    </>
  )
}
