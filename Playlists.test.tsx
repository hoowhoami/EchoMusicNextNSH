import { test, expect, type App } from 'nsh/test'
import { open, snapshot } from './tests/open'
const owner = { id: '10201', nickname: '测试账号', avatar_url: '' }
const revision = '9007199254740995'
async function launch(
  handle: (input: any) => any = () => ({}),
  extra = 0,
  pick: () => string | null = () => '/mock/夏夜.webp',
  songs = 0,
) {
  const second = { id: '202', nickname: '第二账号', avatar_url: '' }
  let user = owner
  const userLists = ['我喜欢', '城市漫步', '周末', '清晨', '夜色', '收藏一', '收藏二'].map((title, i) => ({
    kind: i < 5 ? 'owned' : 'collected',
    title,
    source_code: 1,
    global_id: 'list' + i,
    tags_present: false,
    description_present: true,
    creator_id: owner.id,
    cloud_list_id: '900719925474099' + (i + 1),
    sort_index: i,
    default_kind: i ? 0 : 1,
    song_count: i + 1,
  }))
  userLists.push({
    ...userLists[5],
    title: '专辑不可混入侧栏',
    cloud_list_id: '456',
    sort_index: 0,
    source_code: 2,
  })
  for (let i = 0; i < extra; i++)
    userLists.push({
      ...userLists[1],
      title: '长列表 ' + i,
      cloud_list_id: String(i + 10),
      sort_index: i + 10,
    })
  const app = await open('./App.tsx', {
    shelves: songs ? [{ shelf: 'favorites', count: songs, prefix: '选曲' }] : [],
    width: 1150,
    height: 1050,
    platform: 'macos',
    clock: {},
    modules: {
      'noxus-native': {
        'Music.query': () => ({ page: { items: [] } }),
        'Music.searchHot': () => [],
        'Music.detailInfo': () => ({ tags: '民谣', description: '不要覆盖现有简介' }),
        'Music.detailLibrary': () => ({
          owner: user.id,
          total_revision: revision,
          items: user === owner ? userLists : [],
        }),
        'Music.playlistAction': (id: string, input: any) => handle({ ...input, owner: id }),
        'Music.changePlaylist': (input: any) => handle(input),
        'Session.restore': () => owner,
        'Session.renew': () => user,
        'Session.saved': () => [owner, second],
        'Session.validate': () => ({ expired: false }),
        'Session.accept': () => {
          user = second
          return second
        },
        'Session.panel': () => ({}),
      },
      'nsh/desktop': {
        'FileDialog.openFile': pick,
        'FileDialog.openFiles': () => ['/mock/a.jpg', '/mock/b.png'],
      },
    },
  })
  await app.waitFor('sidebar-list-owned-0')
  await app.clock!.runFor(250)
  return app
}
async function click(app: App, id: string) {
  await app.press(id)
  await app.clock!.runFor(250)
}
async function add(app: App, id: string) {
  await click(app, 'sidebarPlaylistAdd')
  await app.waitFor('sidebarPlaylistAddMenu')
  await click(app, id)
}
test('侧栏添加菜单仅限自建组，创建隐私歌单后回收弹窗', async () => {
  const calls: any[] = []
  const app = await launch((input) => {
    calls.push(input)
    return {}
  })
  expect(app.count('sidebarCollectedPlaylistAdd')).toBe(0)
  expect(app.count('专辑不可混入侧栏')).toBe(0)
  await add(app, 'sidebarPlaylistNew')
  await app.waitFor('playlistCreateDialog')
  expect(app.layout('playlistCreateDialog')!.width).toBe(420)
  await click(app, 'playlistSubmit')
  await app.waitFor('请输入歌单名称')
  await app.type('playlistTitle', '  雨天  ')
  await click(app, 'playlistPrivateSwitch')
  await click(app, 'playlistSubmit')
  expect(calls).toEqual([{ owner: owner.id, action: 'create', title: '雨天', private: true }])
  expect(app.count('playlistCreateDialog')).toBe(0)
})
test('排序支持选中、上下移、还原、拖放与精确 ID，固定歌单不送入可移动项', async () => {
  const calls: any[] = []
  const app = await launch((input) => {
    calls.push(input)
    return {}
  })
  await click(app, 'sidebarPlaylistOrder')
  await app.waitFor('playlistOrderRow-0')
  await click(app, 'playlistDown')
  await app.waitFor('有未保存的调整')
  await click(app, 'playlistReset')
  expect(app.count('有未保存的调整')).toBe(0)
  await app.drag('playlistOrderRow-0', { y: 54 })
  await app.clock!.runFor(350)
  await click(app, 'playlistSave')
  expect(calls).toEqual([
    {
      owner: owner.id,
      action: 'order',
      kind: 'owned',
      revision,
      ids: ['9007199254740993', '9007199254740992', '9007199254740994', '9007199254740995'],
    },
  ])
  await click(app, 'sidebarCollectedPlaylistOrder')
  await app.waitFor('调整收藏歌单顺序')
  await app.clear('playlistOrderPosition')
  await app.type('playlistOrderPosition', '2')
  expect(app.value('playlistOrderPosition')).toBe('2')
  await click(app, 'playlistMove')
  await click(app, 'playlistSave')
  expect(calls[1].ids).toEqual(['9007199254740997', '9007199254740996'])
})
test('右键菜单限制默认项，删除须确认，折叠时收藏可取消', async () => {
  const calls: any[] = []
  const app = await launch((input) => {
    calls.push(input)
    return {}
  })
  await app.rightClick('sidebar-list-owned-0')
  expect(app.menu()!.some((i) => i.label === '删除歌单')).toBe(false)
  await app.closeMenu()
  await app.rightClick('sidebar-list-owned-1')
  await app.chooseMenuItem('删除歌单')
  await app.waitFor('确定要删除「城市漫步」吗？')
  await click(app, 'playlistRemoveDialogClose')
  expect(calls.length).toBe(0)
  await click(app, 'collapse')
  await app.clock!.runFor(300)
  await app.rightClick('sidebar-list-collected-0')
  await app.chooseMenuItem('取消收藏')
  await app.waitFor('确定要取消收藏「收藏一」吗？')
  await click(app, 'playlistSubmit')
  expect(calls[0].command).toBe('uncollect')
  expect(calls[0].cloud).toBe('9007199254740996')
})
test('链接导入转后台，通过任务中心返回，按页获取未匹配项', async () => {
  let completed = false,
    pages = 0
  const app = await launch((input) => {
    if (input.action === 'link') return { task_id: revision }
    if (input.action === 'status')
      return [{ status: completed ? 3 : 1, cloud_list_id: '22', total: 104, imported: 3, missed: 101 }]
    if (input.action === 'result') {
      pages++
      return {
        missed_tracks: Array.from({ length: input.page === 1 ? 100 : 1 }, () => ({
          title: '未匹配示例',
          reason: '未识别',
          artist: '',
        })),
      }
    }
  })
  await add(app, 'sidebarPlaylistImport')
  await app.type('playlistImportLink', '分享 https://example.org/playlist')
  await click(app, 'playlistImportStart')
  await click(app, 'playlistImportDialogClose')
  await app.waitFor('playlistImportReminder')
  await click(app, 'playlistBackgroundConfirm')
  await click(app, '任务中心')
  await click(app, 'playlistImportResume')
  completed = true
  await app.clock!.runFor(1800)
  await app.waitFor('成功 3 · 未匹配 101 · 失败 0')
  expect(pages).toBe(2)
  await click(app, 'playlistImportDone')
  expect(app.count('playlistImportDialog')).toBe(0)
})
test('截图导入校验重名、逐张上传，再提交云端识别', async () => {
  const actions: string[] = []
  const app = await launch((input) => {
    actions.push(input.action)
    if (input.action === 'inspect') return ['a', 'b']
    if (input.action === 'create') return { cloud_list_id: '24' }
    if (input.action === 'screenshot') return { task_id: '32' }
    if (input.action === 'status') return [{ status: 3, imported: 1, total: 1 }]
    return {}
  })
  await add(app, 'sidebarPlaylistImport')
  await click(app, 'playlistImportMode-1')
  await click(app, 'playlistImportImages')
  await app.waitFor('已选择 2 张截图')
  await click(app, 'playlistImportTargetMode-1')
  await app.type('playlistImportTitle', '城市漫步')
  await click(app, 'playlistImportStart')
  await click(app, 'playlistDuplicateConfirm')
  await app.waitFor('成功 1 · 未匹配 0 · 失败 0')
  expect(actions).toEqual([
    'inspect',
    'inspect',
    'inspect',
    'create',
    'upload',
    'upload',
    'screenshot',
    'status',
  ])
})

test('排序保存遇到版本变化保留草稿，重新加载后才可再次调整', async () => {
  const app = await launch((v) => {
    if (v.action === 'order') throw Error('列表已在其他位置更新，请重新加载后排序')
  }, 60)
  await click(app, 'sidebarPlaylistOrder')
  expect(app.count('playlistOrderRow-55')).toBe(0)
  await click(app, 'playlistDown')
  await click(app, 'playlistSave')
  await app.waitFor('列表已在其他位置更新，请重新加载后排序')
  await app.waitFor('有未保存的调整')
  await click(app, 'playlistReload')
  expect(app.count('有未保存的调整')).toBe(0)
  expect(app.count('playlistReload')).toBe(0)
})
test('筛选截图目标，已存在的歌单不重复创建，上传完成后停止查看不再轮询', async () => {
  let requests = 0
  const sent: any[] = []
  const app = await launch((v) => {
    sent.push(v)
    if (v.action === 'inspect') return ['a', 'b']
    if (v.action === 'screenshot') return { task_id: revision }
    if (v.action === 'status') {
      requests++
      return [{ status: 1 }]
    }
    return {}
  }, 80)
  await add(app, 'sidebarPlaylistImport')
  await click(app, 'playlistImportMode-1')
  await click(app, 'playlistImportImages')
  await click(app, 'playlistImportTarget')
  expect(app.count('playlistImportTarget-80')).toBe(0)
  await app.type('playlistImportTarget-filter', '长列表 11')
  await click(app, 'playlistImportTarget-21')
  await click(app, 'playlistImportStart')
  await app.waitFor('停止查看')
  await click(app, 'playlistImportStop')
  const atStop = requests
  expect(atStop).toBeGreaterThan(0)
  await app.waitFor('playlistImportInput')
  await app.clock!.runFor(3600)
  expect(requests).toBe(atStop)
  expect(sent.some((v) => v.action === 'create')).toBe(false)
  expect(sent.find((v) => v.action === 'screenshot').cloud).toBe('21')
})
test('输入失败保留草稿，后台轮询在切换账号后终止', async () => {
  let polls = 0,
    submitted = 0
  const app = await launch((v) => {
    if (v.action === 'link') {
      if (!submitted++) throw Error('导入请求失败')
      return { task_id: '301' }
    }
    if (v.action === 'status') {
      polls++
      return [{ status: 2 }]
    }
  })
  await add(app, 'sidebarPlaylistImport')
  await app.type('playlistImportLink', 'https://example.org/test')
  await click(app, 'playlistImportStart')
  await app.waitFor('导入请求失败')
  await click(app, 'playlistImportStart')
  await click(app, 'playlistImportBackground')
  await app.waitFor('sidebarAccountTrigger')
  await click(app, 'sidebarAccountTrigger')
  await click(app, 'accountSwitchAction')
  await click(app, 'savedAccountAction-202')
  await app.waitFor('第二账号')
  const last = polls
  await app.clock!.runFor(3500)
  expect(polls).toBe(last)
  expect(app.count('sidebar-list-owned-0')).toBe(0)
  await click(app, '任务中心')
  await app.waitFor('暂无进行中的任务')
})
test('普通自建歌单可编辑和删除，确认前不写入', async () => {
  const calls: any[] = []
  const app = await launch((input) => {
    calls.push(input)
    return {}
  })
  await app.rightClick('sidebar-list-owned-1')
  await app.chooseMenuItem('编辑歌单')
  await app.waitFor('playlistEditDescription')
  await app.type('playlistEditDescription', '更新简介')
  await click(app, 'playlistEditSave')
  expect(calls[0].command).toBe('edit')
  expect(calls[0].title).toBe('城市漫步')
  expect(calls[0].description).toBe('更新简介')
  expect(calls[0].tags).toBe('民谣')
  expect(calls[0].revision).toBe(revision)
  await app.rightClick('sidebar-list-owned-1')
  await app.chooseMenuItem('删除歌单')
  await app.waitFor('playlistRemoveDialog')
  expect(calls.length).toBe(1)
  await click(app, 'playlistSubmit')
  expect(calls[1].command).toBe('delete')
  expect(calls[1].cloud).toBe('9007199254740992')
})

test('截图上传中止后忽略迟到的请求结果，不再上传或提交识别', async () => {
  let release!: (value: unknown) => void
  const first = new Promise((resolve) => (release = resolve))
  let uploads = 0,
    submitted = false
  const app = await launch((v) => {
    if (v.action === 'inspect') return ['a', 'b']
    if (v.action === 'upload') {
      uploads++
      return first
    }
    if (v.action === 'screenshot') submitted = true
    return {}
  })
  await add(app, 'sidebarPlaylistImport')
  await click(app, 'playlistImportMode-1')
  await click(app, 'playlistImportImages')
  await click(app, 'playlistImportTarget')
  await click(app, 'playlistImportTarget-9007199254740992')
  await click(app, 'playlistImportStart')
  await app.waitFor('停止导入')
  await click(app, 'playlistImportStop')
  release({ uploaded: true })
  await app.clock!.runFor(400)
  expect(uploads).toBe(1)
  expect(submitted).toBe(false)
})
test('新建请求期间屏蔽重复提交及遮罩关闭，失败时保留隐私选项和歌单名', async () => {
  let reject!: (error: Error) => void
  const first = new Promise((_, fail) => (reject = fail))
  let calls = 0
  const app = await launch(() => {
    calls++
    return first
  })
  await add(app, 'sidebarPlaylistNew')
  await app.type('playlistTitle', '春雨')
  await click(app, 'playlistPrivateSwitch')
  await click(app, 'playlistSubmit')
  expect(app.enabled('playlistSubmit')).toBe(false)
  await app.keyboard.press('escape')
  await app.press('playlistCreateDialogBackdrop', { position: { x: 12, y: 12 } })
  expect(app.count('playlistCreateDialog')).toBe(1)
  reject(new Error('创建失败，请重试'))
  await app.waitFor('创建失败，请重试')
  expect(app.value('playlistTitle')).toBe('春雨')
  expect(app.accessibility('playlistPrivateSwitch')?.checked).toBe('true')
  expect(calls).toBe(1)
})

test('跨过窄窗断点后关闭添加菜单，重新展开不会自动弹出', async () => {
  const app = await launch()
  await click(app, 'sidebarPlaylistAdd')
  await app.waitFor('sidebarPlaylistAddMenu')
  await app.setViewport(890, 700)
  await app.clock!.runFor(460)
  expect(app.count('sidebarPlaylistAddMenu')).toBe(0)
  await click(app, 'collapse')
  await app.clock!.runFor(420)
  expect(app.count('sidebarPlaylistAddMenu')).toBe(0)
  await click(app, 'sidebarPlaylistAdd')
  await app.waitFor('sidebarPlaylistNew')
  await app.press('sidebarPlaylistNew', { position: { x: 1, y: 1 } })
  expect(app.count('playlistCreateDialog')).toBe(0)
  await click(app, 'sidebarPlaylistNew')
  await app.waitFor('playlistCreateDialog')
})
async function editDialog(app: App) {
  await app.rightClick('sidebar-list-owned-1')
  await app.chooseMenuItem('编辑歌单')
  await app.waitFor('playlistEditTitle')
  await app.clock!.runFor(240)
}
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
test('编辑器布局、标签归一化、未提交的草稿和空名称校验', async () => {
  const writes: any[] = []
  const app = await launch((v) => {
    writes.push(v)
    return {}
  })
  await editDialog(app)
  expect(app.layout('playlistEditDialog')?.width).toBe(480)
  expect(app.layout('playlistEditCover')?.width).toBe(96)
  expect(app.layout('playlistEditPickCover')?.height).toBe(36)
  expect(app.layout('playlistEditTitle')?.height).toBe(36)
  expect(app.layout('playlistEditTags')?.height).toBe(36)
  expect(app.layout('playlistEditDescriptionScroll')?.height).toBe(88)
  expect(app.enabled('playlistEditSave')).toBe(false)
  await app.type('playlistEditTagsInput', ' 民谣，')
  expect(app.enabled('playlistEditSave')).toBe(false)
  await app.type('playlistEditTagsInput', '雨天, 夜晚')
  await app.submit('playlistEditTagsInput')
  await app.waitFor('删除标签 夜晚')
  await app.press('playlistEditTagRemove-1')
  expect(app.count('删除标签 雨天')).toBe(0)
  await app.clear('playlistEditTitle')
  await click(app, 'playlistEditSave')
  await app.waitFor('歌单名称不能为空')
  expect(writes.length).toBe(0)
  await app.type('playlistEditTitle', ' 新名称 ')
  await app.type('playlistEditTagsInput', '轻音乐')
  await click(app, 'playlistEditSave')
  expect(writes[0].title).toBe('新名称')
  expect(writes[0].tags).toBe('民谣,夜晚,轻音乐')
  expect(writes[0].cover).toBe('')
  expect(writes[0].position).toBe(1)
})
test('换封面只准备预览，取消和错误保留上次选图，保存失败可重试', async () => {
  const writes: any[] = []
  let picked = 0,
    requests = 0
  const app = await launch(
    (v) => {
      if (v.action === 'cover') {
        if (++requests === 2) throw Error('图片无法读取，请重新选择')
        return png
      }
      writes.push(v)
      if (writes.length === 1) throw Error('上传失败')
      return {}
    },
    0,
    () => (++picked === 2 ? null : '/mock/夏夜.webp'),
  )
  await editDialog(app)
  await click(app, 'playlistEditPickCover')
  await app.waitFor('夏夜.webp')
  expect(app.count('playlistEditPreview')).toBe(1)
  expect(app.enabled('playlistEditSave')).toBe(true)
  await click(app, 'playlistEditPickCover')
  expect(requests).toBe(1)
  await click(app, 'playlistEditPickCover')
  await app.waitFor('图片无法读取，请重新选择')
  expect(app.count('夏夜.webp')).toBe(1)
  expect(writes.length).toBe(0)
  await click(app, 'playlistEditSave')
  await app.waitFor('上传失败')
  expect(writes[0].cover).toBe(png)
  expect(writes[0].tags).toBe('民谣')
  expect(writes[0].title).toBe('城市漫步')
  expect(app.count('playlistEditPreview')).toBe(1)
  await click(app, 'playlistEditSave')
  expect(writes[1].cover).toBe(png)
  expect(app.count('playlistEditDialog')).toBe(0)
})
test('编辑歌单丢弃旧弹窗读图结果，重新加载清空草稿和预览', async () => {
  let done!: (v: string) => void
  let n = 0
  const app = await launch((v) => {
    if (v.action !== 'cover') throw Error('意外写入')
    if (++n === 1) return new Promise((resolve) => (done = resolve))
    return png
  })
  await editDialog(app)
  await app.type('playlistEditTitle', '新')
  await click(app, 'playlistEditPickCover')
  expect(app.enabled('playlistEditSave')).toBe(false)
  await click(app, 'playlistEditCancel')
  await editDialog(app)
  done(png)
  await app.clock!.runFor(80)
  expect(app.count('playlistEditPreview')).toBe(0)
  await click(app, 'playlistEditPickCover')
  await app.waitFor('playlistEditPreview')
  await app.clear('playlistEditTitle')
  await click(app, 'playlistEditSave')
  await click(app, 'playlistEditReload')
  await app.waitFor('playlistEditTitle')
  expect(app.value('playlistEditTitle')).toBe('城市漫步')
  expect(app.count('playlistEditPreview')).toBe(0)
  expect(app.enabled('playlistEditSave')).toBe(false)
  await app.keyboard.press('escape')
  await app.clock!.runFor(250)
  expect(app.count('playlistEditDialog')).toBe(0)
})
test('编辑歌单保存中锁住退出和重复保存，成功后淡出回收', async () => {
  let done!: (v: any) => void
  let count = 0
  const app = await launch(() => {
    count++
    return new Promise((resolve) => (done = resolve))
  })
  await editDialog(app)
  await app.type('playlistEditTitle', '新')
  await click(app, 'playlistEditSave')
  await app.waitFor('正在保存…')
  expect(app.enabled('playlistEditSave')).toBe(false)
  expect(app.enabled('playlistEditCancel')).toBe(false)
  await app.keyboard.press('escape')
  await app.press('playlistEditDialogBackdrop', { position: { x: 8, y: 8 } })
  expect(app.count('playlistEditDialog')).toBe(1)
  expect(count).toBe(1)
  app.clock!.pause()
  done({})
  await app.clock!.runFor(30)
  expect(app.count('playlistEditDialogLeaving')).toBe(1)
  await app.clock!.runFor(240)
  expect(app.count('playlistEditDialogLeaving')).toBe(0)
})

test('编辑时连续添加标签只生成完整的词，自动折行并允许空输入退格删除', async () => {
  const app = await launch()
  await editDialog(app)
  const tags = ['轻音乐', '城市', '夜晚', '公路', '散步', '旅行', '清晨', '钢琴', '摇滚']
  await app.type('playlistEditTagsInput', tags.join('，') + '，')
  await app.clock!.runFor(80)
  for (const tag of tags) expect(app.count('删除标签 ' + tag)).toBe(1)
  expect(app.count('playlistEditTagRemove-10')).toBe(0)
  expect(app.value('playlistEditTagsInput')).toBe('')
  expect(app.layout('playlistEditTags')!.height > 36).toBe(true)
  await app.keyboard.press('backspace')
  expect(app.count('删除标签 摇滚')).toBe(0)
  await app.press('playlistEditDialogBackdrop', { position: { x: 12, y: 12 } })
  await app.clock!.runFor(200)
  expect(app.count('playlistEditDialog')).toBe(0)
})

const playlistTarget = (i: number) => 'addToTarget-playlist/900719925474099' + i
async function fromRow(app: App, i = 0) {
  await app.waitFor('song-row-' + i)
  await app.rightClick('song-row-' + i)
  await app.chooseMenuItem('添加到')
  await app.waitFor('addToPlaylistDialog')
  await app.clock!.runFor(210)
}
test('歌曲添加到弹窗按可写范围展示，折叠分组保留选择，重新打开重置多选', async () => {
  const calls: any[] = []
  const app = await launch(
    (input) => {
      calls.push(input)
      return { failed: [] }
    },
    0,
    undefined,
    3,
  )
  await click(app, 'nav-favorites')
  await fromRow(app)
  expect(app.layout('addToPlaylistDialog')!.width).toBe(420)
  const left = app.layout('addToPlayNext')!,
    right = app.layout('addToEnqueue')!
  expect(left.height).toBe(40)
  expect(right.x - left.x - left.width).toBe(10)
  expect(app.layout('addToSection-playlists')!.height).toBe(28)
  expect(app.layout(playlistTarget(1))!.height).toBe(40)
  expect(app.layout(playlistTarget(2))!.y - app.layout(playlistTarget(1))!.y).toBe(50)
  expect(app.count(playlistTarget(6))).toBe(0)
  expect(app.count('addToTarget-playlist/456')).toBe(0)
  expect(app.count('addToSubmit')).toBe(0)
  await click(app, 'addToMultipleSwitch')
  await click(app, playlistTarget(2))
  await click(app, 'addToSection-playlists')
  expect(app.count(playlistTarget(2))).toBe(0)
  expect(app.texts()).toContain('1/6')
  await click(app, 'addToSelectAll')
  expect(app.texts()).toContain('6/6')
  await app.keyboard.press('escape')
  await app.clock!.runFor(230)
  expect(app.count('addToPlaylistDialog')).toBe(0)
  await fromRow(app, 1)
  expect(app.count('addToSubmit')).toBe(0)
  expect(app.count(playlistTarget(2))).toBe(0)
  await click(app, 'addToSection-playlists')
  await click(app, playlistTarget(2))
  await app.waitUntil(() => calls.length > 0)
  expect(calls.length).toBe(1)
  expect(calls[0].action).toBe('add_tracks')
  expect(calls[0].cloud).toBe('9007199254740992')
  expect(calls[0].owner).toBe(owner.id)
  expect(calls[0].slots).toEqual([0])
})
async function bulk(app: App) {
  await click(app, 'nav-favorites')
  await click(app, '批量')
  await click(app, 'batch-all')
  await click(app, 'batch-0')
  await click(app, 'batchAddTo')
  await app.waitFor('addToPlaylistDialog')
  await click(app, 'addToMultipleSwitch')
}
test('批量添加到队列和歌单按 300 分批，只重试云端拒绝的歌曲', async () => {
  const calls: any[] = []
  const app = await launch(
    (input) => {
      calls.push(input)
      return { failed: calls.length === 1 ? [1, 3] : [] }
    },
    0,
    undefined,
    605,
  )
  await bulk(app)
  await click(app, playlistTarget(2))
  await click(app, 'addToTarget-queue/default')
  await click(app, 'addToSubmit')
  await app.waitFor('重试失败项')
  expect(calls.map((c) => c.slots.length)).toEqual([300, 300, 4])
  expect(calls[2].slots).toEqual([600, 601, 602, 603])
  expect(app.enabled('addToMultipleSwitch')).toBe(false)
  expect(JSON.parse(snapshot(app).queueCatalog).active.count).toBe(604)
  await click(app, 'addToSubmit')
  await app.waitUntil(() => calls.length === 4)
  expect(calls[3].slots).toEqual([1, 3])
  expect(calls[3].token).toBe(calls[0].token)
  await app.waitUntil(() => !app.count('addToPlaylistDialog'))
  expect(app.texts()).toContain('604/605')
})
test('批量添加到多个歌单遇到断网，重试只提交剩余分批和未开始的目标', async () => {
  const calls: any[] = []
  const app = await launch(
    (input) => {
      calls.push(input)
      if (calls.length === 2) throw new Error('模拟网络错误')
      return { failed: calls.length === 1 ? [6] : [] }
    },
    0,
    undefined,
    305,
  )
  await bulk(app)
  await click(app, playlistTarget(3))
  await click(app, playlistTarget(2))
  await click(app, 'addToSubmit')
  await app.waitFor('重试失败项')
  expect(calls.length).toBe(2)
  await click(app, 'addToSubmit')
  await app.waitUntil(() => calls.length === 5)
  expect(calls.map((c) => c.cloud.slice(-1))).toEqual(['2', '2', '2', '3', '3'])
  expect(calls[2].slots).toEqual([6, 300, 301, 302, 303])
  expect(calls[3].slots.length).toBe(300)
  expect(calls[4].slots).toEqual([300, 301, 302, 303])
  await app.waitUntil(() => !app.count('addToPlaylistDialog'))
})

test('未登录时歌曲添加到只提供本机队列，插队与候播保留当前曲和进度', async () => {
  const app = await open('./App.tsx', {
    width: 1050,
    height: 720,
    platform: 'macos',
    clock: {},
    shelves: [
      { shelf: 'favorites', count: 6, prefix: '曲目' },
      { shelf: 'queue/default', count: 3, index: 1, time: 42, prefix: '曲目' },
    ],
  })
  await app.waitFor('manage')
  await click(app, 'nav-favorites')
  await fromRow(app, 3)
  expect(app.count('addToSection-playlists')).toBe(0)
  await click(app, 'addToEnqueue')
  await app.waitUntil(() => !app.count('addToPlaylistDialog'))
  await app.clock!.runFor(180)
  await fromRow(app, 4)
  await click(app, 'addToPlayNext')
  await app.waitUntil(() => !app.count('addToPlaylistDialog'))
  expect(JSON.parse(snapshot(app).queue).map((track: { id: number }) => track.id)).toEqual([1, 2, 5, 4, 3])
  expect(JSON.parse(snapshot(app).position)).toEqual({ index: 1, time: 42 })
})
test('歌曲添加到长目录只挂载附近行，滚动切换分组后仍按目标编号写入', async () => {
  const calls: any[] = []
  const app = await launch(
    (input) => {
      calls.push(input)
      return { failed: [] }
    },
    300,
    undefined,
    3,
  )
  await click(app, 'nav-favorites')
  await fromRow(app)
  await click(app, 'addToMultipleSwitch')
  await click(app, playlistTarget(2))
  expect(app.count('addToTarget-playlist/210')).toBe(0)
  await app.wheel('playlistAddTargets', { y: 10200 })
  await app.clock!.runFor(200)
  await app.waitFor('addToTarget-playlist/210')
  await click(app, 'addToTarget-playlist/210')
  await app.wheel('playlistAddTargets', { y: -13000 })
  await app.clock!.runFor(200)
  await click(app, 'addToSection-queues')
  expect(app.texts()).toContain('2/306')
  await click(app, 'addToSubmit')
  await app.waitUntil(() => calls.length === 2)
  expect(calls.map((c) => c.cloud)).toEqual(['9007199254740992', '210'])
})

test('添加到提交时禁用重复操作，取消仅关闭弹窗，淡出后释放内容', async () => {
  let done!: (v: any) => void
  let calls = 0
  const app = await launch(
    () => {
      calls++
      return new Promise((resolve) => (done = resolve))
    },
    0,
    undefined,
    5,
  )
  await bulk(app)
  await click(app, playlistTarget(2))
  await click(app, 'addToSubmit')
  await app.waitFor('添加中…')
  expect(app.enabled('addToSubmit')).toBe(false)
  expect(app.enabled('addToEnqueue')).toBe(false)
  expect(app.enabled('addToSelectAll')).toBe(false)
  expect(app.enabled('addToMultipleSwitch')).toBe(false)
  app.clock!.pause()
  done({ failed: [] })
  await app.clock!.runFor(30)
  expect(app.count('addToPlaylistDialogLeaving')).toBe(1)
  await app.clock!.runFor(180)
  expect(app.count('addToPlaylistDialogLeaving')).toBe(0)
  expect(app.texts()).toContain('4/5')
  await click(app, 'batchAddTo')
  await app.waitFor('addToPlaylistDialog')
  await click(app, 'addToMultipleSwitch')
  await click(app, '取消')
  expect(app.count('addToPlaylistDialogLeaving')).toBe(0)
  expect(app.texts()).toContain('4/5')
  expect(calls).toBe(1)
})

const fileId = (n: number) => '9007199254741' + String(n).padStart(4, '0')
function playlistSongs(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    file_id: fileId(i),
    sort_index: i,
    song: {
      id: String(1000 + i),
      title: '曲目' + (i + 1),
      hash: 'a'.repeat(32),
      album_id: '8',
      artists: [{ name: '晨星' }, { name: '晴空' }],
    },
  }))
}
type Edit = { command: string; cloud: string; owner: string; files: string[]; revision: string }
async function trackPage(
  n: number,
  write: (input: Edit) => any,
  opts: { kind?: string; fixed?: boolean; other?: boolean; page?: (page: number) => any } = {},
) {
  const rows = playlistSongs(n)
  const item = {
    kind: opts.kind ?? 'owned',
    creator_id: opts.other ? '9' : '42',
    title: '夜航',
    source_code: 1,
    cloud_list_id: '99',
    global_id: 'list99',
    default_kind: opts.fixed ? 2 : 0,
    song_count: n,
    revision: '10',
  }
  const app = await open('./tests/TrackFixture.tsx', {
    platform: 'macos',
    width: 960,
    height: 760,
    clock: {},
    modules: {
      'noxus-native': {
        'Music.detailLibrary': () => ({ owner: '42', total_revision: '33', items: [item] }),
        'Music.detailInfo': () => item,
        'Music.detailPage': (_: string, _id: string, page: number) =>
          opts.page?.(page) ?? {
            revision,
            page: { total: n, items: rows.slice((page - 1) * 300, page * 300).reverse() },
          },
        'Music.changePlaylist': write,
      },
    },
  })
  await app.waitFor('song-row-0')
  await app.clock!.runFor(270)
  return app
}
test('自建曲目排序使用独立顺序，保留隐藏文件位置，失败后可重新加载', async () => {
  const calls: Edit[] = []
  const rows = playlistSongs(6)
  rows[1].song.title = '歌手 - 未命名.MP3'
  rows[2].song.title = ' '
  const data = [rows[5], rows[2], rows[0], rows[3], rows[4], rows[1]]
  const app = await trackPage(
    6,
    (input) => {
      calls.push(input)
      if (calls.length === 1) throw Error('列表已在其他位置更新，请重新加载后排序')
      return {}
    },
    {
      page: () => ({
        revision,
        page: {
          total: 6,
          items: data.map((row) => ({ ...row, metadata: { source_file_name: '唱片.flac' } })),
        },
      }),
    },
  )
  await app.type('detail-filter', '曲目6')
  await click(app, 'playlist-sort')
  await app.waitFor('playlistOrderRow-0')
  expect(app.layout('playlistOrderDialog')!.width).toBe(540)
  expect(app.layout('playlistOrderDialog')!.height).toBe(480)
  expect(app.layout('playlistOrderRow-0')!.height).toBe(52)
  expect(app.texts()).toContain('5 首歌曲')
  expect(app.texts()).toContain('晨星、晴空')
  expect(app.texts()).toContain('唱片')
  expect(app.enabled('playlistSave')).toBe(false)
  await app.drag('playlistOrderRow-0', { y: 53 })
  await app.clock!.runFor(350)
  await click(app, 'playlistSave')
  await app.waitFor('playlistReload')
  expect(calls[0].files).toEqual([2, 1, 0, 3, 4, 5].map(fileId))
  expect(calls[0].revision).toBe(revision)
  expect(app.texts()).toContain('有未保存的调整')
  await click(app, 'playlistReload')
  await app.waitFor('playlistOrderRow-0')
  expect(app.enabled('playlistSave')).toBe(false)
  await click(app, 'playlistDown')
  await click(app, 'playlistReset')
  await app.clear('playlistOrderPosition')
  await app.type('playlistOrderPosition', '5')
  await click(app, 'playlistMove')
  await click(app, 'playlistSave')
  await app.waitUntil(() => !app.count('playlistOrderDialog'))
  expect(calls[1].files).toEqual([2, 1, 3, 4, 5, 0].map(fileId))
  expect(app.value('detail-filter')).toBe('')
})
test('自建曲目批量移除支持全选反选和独立取消，604 首按原序分批并移除已确认的行', async () => {
  const calls: Edit[] = []
  const app = await trackPage(605, (input) => {
    calls.push(input)
    return {}
  })
  await click(app, '批量')
  await app.waitFor('batch-0')
  expect(app.enabled('batchRemove')).toBe(false)
  await click(app, 'batch-all')
  await click(app, 'batch-0')
  await click(app, 'batchRemove')
  await app.waitFor('batchRemoveConfirm')
  expect(app.layout('batchRemoveConfirm')!.width).toBe(420)
  expect(app.texts()).toContain('确认从当前歌单移除选中的 604 首歌曲？此操作无法撤销。')
  await app.keyboard.press('escape')
  await app.clock!.runFor(240)
  expect(app.texts()).toContain('604/605')
  await click(app, 'batchRemove')
  await click(app, '取消')
  expect(app.texts()).toContain('604/605')
  expect(calls.length).toBe(0)
  await click(app, 'batchRemove')
  await click(app, 'batchRemoveConfirmAction')
  await app.waitFor('已从歌单移除')
  expect(calls.map((i) => i.files.length)).toEqual([300, 300, 4])
  expect(calls.every((i) => i.owner === '42' && i.cloud === '99' && i.command === 'remove')).toBe(true)
  expect(calls.flatMap((v) => v.files)).toEqual(Array.from({ length: 604 }, (_, i) => fileId(i + 1)))
  await app.clock!.runFor(260)
  expect(app.count('batch-drawer')).toBe(0)
  expect(app.count('song-row-1')).toBe(0)
  expect(app.texts()).toContain('曲目1')
})
test('自建曲目第二批失败时保留未确认的行，重试不会提交首批', async () => {
  const calls: Edit[] = []
  const app = await trackPage(304, (input) => {
    calls.push(input)
    if (calls.length === 2) throw Error('连接中断')
    return {}
  })
  await click(app, '批量')
  await app.waitFor('batch-all')
  await click(app, 'batch-all')
  await click(app, 'batchRemove')
  await click(app, 'batchRemoveConfirmAction')
  await app.waitFor('曲目301')
  expect(calls.length).toBe(2)
  await click(app, '批量')
  await click(app, 'batch-all')
  expect(app.texts()).toContain('4/4')
  await click(app, 'batchRemove')
  await click(app, 'batchRemoveConfirmAction')
  expect(calls[2].files).toEqual([300, 301, 302, 303].map(fileId))
})
test('自建曲目删除整张歌单确认、失败保留错误、提交期间防止重复和退出', async () => {
  const calls: Edit[] = []
  let finish!: (result: unknown) => void
  const app = await trackPage(6, (input) => {
    calls.push(input)
    if (calls.length === 1) throw Error('删除失败')
    return new Promise((resolve) => (finish = resolve))
  })
  await click(app, 'playlist-delete')
  await app.waitFor('确定要删除「夜航」吗？')
  await click(app, '取消')
  expect(calls.length).toBe(0)
  await click(app, 'playlist-delete')
  await click(app, 'playlistRemoveConfirm')
  await app.waitFor('删除失败')
  await click(app, 'playlistRemoveConfirm')
  await app.waitFor('处理中…')
  await app.keyboard.press('escape')
  await app.press('playlistRemoveDialogBackdrop', { position: { x: 10, y: 10 } })
  expect(app.count('playlistRemoveDialog')).toBe(1)
  expect(app.enabled('playlistRemoveConfirm')).toBe(false)
  expect(calls.map((v) => v.command)).toEqual(['delete', 'delete'])
  finish({})
  await app.waitFor('已返回')
})
