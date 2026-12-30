import { Soft } from '../shell/ShellPopup'
import { computed, signal, View, reduceMotion } from 'nsh'
import { Skeleton } from 'shadcn-nsh/skeleton'
import type { Glyph } from '../icons'
import { go, toggle } from '../state'
import { CatalogActions } from '../ui/Library'
import { Button, IconButton, Label, Cover } from '../ui/controls'
import { Select } from '../ui/Select'
import { DetailArtwork } from '../ui/ImagePreview'
import { DetailTag, DetailTitle, detailCoverSize } from '../ui/DetailTitle'
import { palette as c } from '../ui/theme'
import type { Detail } from './data'
import type { Actions } from './Dialogs'
import type { Credit } from './model'

function CreditName(p: { person: Credit; link: boolean; i: number }) {
  const hover = signal(false),
    active = () => p.link && !!p.person.id
  return (
    <View
      class="shrink min-w-0"
      testID={'detail-author-' + p.i}
      classList={{ 'cursor-pointer': active() }}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      onPress={
        active()
          ? () =>
              go({
                key: 'author',
                id: String(p.person.id),
                title: p.person.name,
                artwork: p.person.avatar_url,
              })
          : undefined
      }
    >
      <Label
        text={p.person.name}
        size={13}
        weight={600}
        lineHeight={20}
        color={hover() && active() ? c().accent : c().text}
      />
    </View>
  )
}
function tagList(v: string | string[] | undefined) {
  return Array.isArray(v) ? v : (v || '').split(',')
}
function Metadata(p: { d: Detail }) {
  const d = p.d
  const info = d.info
  const credits = computed<Credit[]>(() =>
    d.album
      ? (info().artists ?? [])
      : info().creator_name
        ? [{ name: info().creator_name!, avatar_url: info().creator_avatar_url }]
        : [],
  )
  const date = () => {
    const published = info().published_at?.trim().split(/[ T]/)[0]
    if (d.book) return [published, info().publisher].filter(Boolean).join(' · ')
    if (published) return published + (d.album ? ' 发行' : ' 发布')
    if (info().created_at_seconds) {
      const date = new Date(info().created_at_seconds! * 1000)
      return (
        [
          date.getFullYear(),
          String(date.getMonth() + 1).padStart(2, '0'),
          String(date.getDate()).padStart(2, '0'),
        ].join('-') + ' 创建'
      )
    }
    return credits().length ? '' : d.route.subtitle || ''
  }
  const tags = computed(() => [
    ...new Set(
      (d.book ? [info().category, info().language] : [info().language, ...tagList(info().tags)])
        .map((t) => t?.trim() || '')
        .filter(Boolean),
    ),
  ])
  const counts = () =>
    [
      d.total() + ' 首歌曲',
      info().album_count ? info().album_count + ' 张专辑' : '',
      info().mv_count ? info().mv_count + ' MV' : '',
    ]
      .filter(Boolean)
      .join(' • ')
  const fans = () => {
    const n = info().fans ?? 0
    return [
      n ? (n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(n)) + ' 粉丝' : '',
      info().birthday ? '🎂 ' + info().birthday : '',
    ]
      .filter(Boolean)
      .join('  ')
  }
  return (
    <View
      class="h-5 flex-row items-center overflow-hidden"
      testID="detail-meta"
      style={{ gap: d.width() < 680 ? 4 : 12 }}
    >
      {d.artist ? (
        <>
          <Label text={counts()} lineHeight={20} size={11} weight={600} color={c().secondary} />
          <Label text={fans()} lineHeight={20} size={11} weight={600} color={c().secondary} />
        </>
      ) : (
        <>
          {credits().length > 0 && (
            <View class="flex-row items-center gap-2 shrink min-w-0">
              <Cover id="detail-avatar" size={20} round url={credits()[0]?.avatar_url} />
              <View class="flex-row items-center shrink min-w-0" style={{ gap: d.width() < 680 ? 2 : 4 }}>
                {credits().map((person, i) => (
                  <>
                    {i > 0 && <Label text="/" size={13} color={c().secondary} />}
                    <CreditName person={person} link={d.album} i={i} />
                  </>
                ))}
              </View>
            </View>
          )}
          {!!date() && <Label text={date()} size={11} lineHeight={20} weight={600} color={c().secondary} />}
          <View
            class="flex-row items-center shrink min-w-0 overflow-hidden"
            style={{ gap: d.width() < 680 ? 4 : 8 }}
          >
            {tags().map((tag) => (
              <DetailTag text={tag} />
            ))}
          </View>
        </>
      )}
    </View>
  )
}
function Introduction(p: { d: Detail }) {
  const d = p.d
  const text = () => (d.info().summary?.trim() || d.info().description || '').replace(/\s+/g, ' ').trim()
  const natural = signal(0),
    available = signal(0)
  const overflow = () => !!text() && natural() > available() + 0.5
  const show = () => d.artist || (d.album && !d.book) || overflow()
  return (
    <View class="h-5 flex-row items-center gap-2" testID="detail-intro-line">
      {!d.artist && (
        <Label
          text={d.total() + (d.book ? ' 集' : ' 首歌曲')}
          size={11}
          lineHeight={20}
          weight={600}
          color={c().secondary}
        />
      )}
      {(d.projection()?.invalid ?? 0) > 0 && (
        <IconButton
          id="detail-invalid"
          icon="info-circle"
          label={'已过滤 ' + (d.projection()?.invalid ?? 0) + ' 首无效歌曲'}
          size={18}
          glyph={14}
          press={() => toggle('detail-invalid-info')}
        />
      )}
      <View class="flex-1 h-5 overflow-hidden" onLayout={(e) => available.set(e.bounds.size.width)}>
        {!!text() && (
          <View
            class="absolute left-0 flex-row opacity-0"
            accessibilityElementsHidden
            style={{ width: 65536, pointerEvents: 'none' }}
          >
            <View onLayout={(e) => natural.set(e.bounds.size.width)}>
              <Label text={text()} size={11} lineHeight={20} />
            </View>
          </View>
        )}
        <View class="flex-row items-center gap-2">
          <Label fill text={text()} size={11} lineHeight={20} color={c().secondary} />
          {show() && (
            <View
              testID="detail-intro"
              class="cursor-pointer"
              role="button"
              focusable
              onPress={() => toggle('detail-intro-dialog')}
            >
              <Label text="查看详情" size={11} lineHeight={20} weight={600} color={c().accent} />
            </View>
          )}
        </View>
      </View>
    </View>
  )
}
export function DetailHeader(p: { d: Detail; actions: Actions }) {
  const d = p.d,
    a = p.actions
  const progress = d.page.progress
  const pinned = () => progress() >= 0.72
  const below = () => d.width() < (d.artist && d.main() ? 620 : 530)
  const hasTools = () => d.artist || (d.owned() && d.main())
  const tight = () => hasTools() && d.width() < 430
  const compact = () =>
    pinned() ||
    d.width() < (d.artist && d.main() ? 900 : d.playlist ? (d.editable() && d.main() ? 710 : 680) : 560)
  const opacity = () => Math.max(0, 1 - progress() * 3.5)
  const top = () => 10 + 2 * progress()
  const coverSize = () => detailCoverSize(d.width(), progress(), below())
  const gap = () => 20 - progress() * 8
  const left = () => coverSize() + gap()
  const type = d.artist ? 'ARTIST' : d.book ? 'AUDIOBOOK' : d.album ? 'ALBUM' : 'PLAYLIST'
  const waiting = () => !d.first() && d.first.loading()
  const button = (id: string, label: string, icon: Glyph, press: () => void, on = false, disabled = false) =>
    compact() ? (
      <IconButton
        id={id}
        label={id === 'playlist-delete' && pinned() ? '删除歌单' : label}
        color={id === 'playlist-delete' ? '#ef4444' : undefined}
        icon={icon}
        size={pinned() ? 34 : 36}
        width={tight() ? 26 : undefined}
        glyph={16}
        press={press}
        selected={on}
        disabled={disabled}
      />
    ) : d.owned() ? (
      <Soft id={id} label={label} before={icon} glyphSize={16} strong height={36}
        tone={id === 'playlist-delete' ? 'danger' : undefined} press={press} selected={on} disabled={disabled} />
    ) : (
      <Button id={id} label={label} icon={icon} press={press} selected={on} disabled={disabled} />
    )
  const actionWidth = signal(0),
    actionHeight = signal(36)
  const wrap = () => pinned() && hasTools() && d.width() - 48 < 136 + actionWidth()
  const height = () => (wrap() ? Math.max(56 + actionHeight(), d.page.height()) : d.page.height())
  return (
    <View testID="detail-heading" class="overflow-hidden" style={{ height: height() }}>
      <View
        testID="detail-cover"
        class="absolute left-0"
        style={{ top: top(), width: coverSize(), height: coverSize() }}
      >
        {waiting() ? (
          <Skeleton
            style={{ width: coverSize(), height: coverSize(), borderRadius: d.artist ? coverSize() / 2 : 6 }}
          />
        ) : (
          <DetailArtwork
            video={d.album && !d.book && !pinned() && !reduceMotion() ? d.info().video_urls : undefined}
            radius={6}
            album={d.album}
            size={coverSize()}
            title={d.artist ? '歌手头像' : d.book ? '有声封面' : d.album ? '专辑封面' : '歌单封面'}
            round={d.artist}
            source={d.artwork()}
          />
        )}
      </View>
      <View class="absolute right-0" style={{ top: top(), left: left(), height: 150 - 118 * progress() }}>
        <DetailTitle
          id="detail"
          text={d.title()}
          type={type}
          progress={progress()}
          below={below()}
          trailing={pinned() && !wrap() ? actionWidth() + 12 : 0}
        />
        {!pinned() && (
          <View
            class="flex-1 min-h-0"
            style={{
              opacity: opacity(),
              pointerEvents: progress() > 0.4 ? 'none' : 'auto',
              paddingBottom: 36,
            }}
          >
            <View class="flex-1" />
            {waiting() ? <Skeleton class="w-52 h-4" /> : <Metadata d={d} />}
            <View class="flex-1" />
            {waiting() ? <Skeleton class="w-72 h-4" /> : <Introduction d={d} />}
            <View class="flex-1" />
          </View>
        )}
      </View>
      <View
        class="absolute flex-row items-center"
        testID="detail-actions"
        onLayout={(e) => {
          actionWidth.set(e.bounds.size.width)
          actionHeight.set(e.bounds.size.height)
        }}
        style={{
          gap: tight() || d.width() < 380 ? 4 : 8,
          top: pinned()
            ? wrap()
              ? height() - actionHeight() - 4
              : (height() - actionHeight()) / 2
            : top() + 150 - actionHeight() - 118 * progress(),
          left: pinned() ? undefined : below() ? 0 : left(),
          right: pinned() ? 0 : undefined,
          opacity: pinned() ? 1 : opacity(),
          pointerEvents: pinned() || progress() <= 0.4 ? 'auto' : 'none',
        }}
      >
        {d.songTab() && (
          <CatalogActions
            detail
            tight={tight()}
            compact={compact() && !pinned()}
            pinned={compact()}
            route={d.activeRoute()}
            pages={d.currentPages()}
            table={d.activeTable()}
            items={d.activeTable().items()}
            playlistRemoval={d.canRemove() ? a.removal : undefined}
          />
        )}
        {d.artist && d.main() && (
          <>
            {button('artist-memory', '听歌足迹', 'clock', a.memory)}
            {button(
              'artist-follow',
              d.relation()?.following ? '已关注' : '关注',
              d.relation()?.following ? 'heart-filled' : 'heart',
              () => a.artist(false),
              d.relation()?.following,
              a.busy(),
            )}
            {button(
              'artist-block',
              d.relation()?.blocked ? '取消屏蔽' : '屏蔽歌手',
              'eye-off',
              () => a.artist(true),
              d.relation()?.blocked,
              a.busy(),
            )}
          </>
        )}
        {!d.artist &&
          !d.owned() &&
          button(
            'detail-collect',
            a.collected() ? '已收藏' : '收藏',
            a.collected() ? 'heart-filled' : 'heart',
            a.collect,
            a.collected(),
            a.busy(),
          )}
        {d.editable() && button('playlist-edit', '编辑', 'pencil', () => toggle('playlist-edit-dialog'))}
        {(!d.artist || d.main()) && button('detail-share', '分享', 'share', a.share)}
        {d.editable() && button('playlist-delete', '删除', 'trash', () => toggle('playlist-delete-dialog'), false, a.busy())}
        {d.owned() && d.main() && (compact() ? (
          <IconButton id="playlist-sort" icon="arrows-sort" label="调整歌曲顺序" size={36} width={tight() ? 26 : undefined}
            glyph={pinned() ? 18 : 16} disabled={a.busy()} press={a.sort} />
        ) : <Soft id="playlist-sort" before="arrows-sort" glyphSize={16} strong height={36} label="排序"
            name="调整歌曲顺序" disabled={a.busy()} press={a.sort} />)}
        {d.artist && !d.words() && (
          <Select
            id="artist-order"
            width={d.width() < 740 ? 88 : 108}
            plain={pinned()}
            title="排序"
            choices={
              d.main()
                ? [
                    { id: 'new', label: '最新' },
                    { id: 'hot', label: '最热' },
                  ]
                : [
                    { id: 'hot', label: '最热' },
                    { id: 'new', label: '最新' },
                  ]
            }
            value={d.main() ? d.songOrder() : d.albumOrder()}
            change={d.order}
          />
        )}
      </View>
    </View>
  )
}
