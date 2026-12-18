import { test, expect, open } from 'nsh/test'
import { displacement } from './src/ui/reorder'

test('上移、下移时只让经过的行移动一格', () => {
  const rows = [0, 1, 2, 3, 4]
  expect(rows.map((i) => displacement(1, 3, i))).toEqual([0, 0, -1, -1, 0])
  expect(rows.map((i) => displacement(3, 1, i))).toEqual([0, 1, 1, 0, 0])
})

test('拖动中显示落点，松手落位后仅保存一次', async () => {
  const app = await open('./App.tsx', { width: 1150, height: 750 })
  await app.waitFor('manage')
  await app.press('manage')
  await app.dragAndHold('row-私人 FM', { y: 99 })
  await app.waitFor('slot-2')
  expect(app.storage()['noxus.cards']).toBe(undefined)
  await app.drop()
  await app.waitUntil(() => app.storage()['noxus.cards'] === '["daily","3001","fm","style","new"]')
  expect(app.count('slot-2')).toBe(0)
  await app.dragAndHold('row-私人 FM', { y: -95 })
  await app.waitFor('slot-0')
  await app.drop()
  await app.waitUntil(() => app.storage()['noxus.cards'] === '["fm","daily","3001","style","new"]')
})

test('长列表拖至下沿继续滚动，保持按住时不写配置', async () => {
  const ids = [
    'fm',
    'daily',
    '3001',
    'style',
    'new',
    '3014',
    '3005',
    '3004',
    '3006',
    '3103',
    '3102',
    '3107',
    '3101',
  ]
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    storage: { 'noxus.cards': JSON.stringify(ids) },
  })
  await app.waitFor('manage')
  await app.press('manage')
  const row = app.layout('row-私人 FM')!,
    scroll = app.layout('order-scroll')!
  const distance = scroll.y + scroll.height - row.y - row.height / 2 - 6
  await app.dragAndHold('row-私人 FM', { y: distance })
  await app.wait(820)
  expect(app.layout('row-私人 FM')!.y).toBeLessThan(row.y - 20)
  expect(app.storage()['noxus.cards']).toBe(JSON.stringify(ids))
  await app.drop()
  await app.waitUntil(
    () => JSON.parse(app.storage()['noxus.cards']).indexOf('fm') > Math.round(distance / 48),
  )
})
