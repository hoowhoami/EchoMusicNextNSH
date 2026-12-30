# Noxus 与 EchoMusicNext 对照和实施顺序

界面基准 `0a88c3dfdfea078c49c2eaf4810253a9ebf86bda`，本轮启动、推荐、详情页头、标题栏、播放栏与播放页对照 `ad1db196f3e00440ccfde447ca402ba983f1183a`，均取自本地 EchoMusicNext 主分支。路径相对其 `modules/EchoMusic`。Rust 导入版本独立记录在 [REVISION](../ext/echo/REVISION)，此次盘点不移动它。Vue 版仅作补充参考。

[基础组件和业务卡片清单](controls-parity.md) 记录实际使用方、离屏测量和剩余差异。当前基准新增的透明角命中已用于内容卡片、部分侧栏入口和主图。照片墙、主题和插件入口仍未覆盖。

## 先做什么

| 批次 | 依赖与可独立交付的成果 | 通过条件 |
| --- | --- | --- |
| A 公共层 | 先统一窗口、导航、按钮、弹层、拖动，再抽出歌曲列表、吸顶头部与批量操作。用播放历史作为第一个完整使用方 | 同一组布局和交互用例在宽窄侧栏、深浅色、缩放和重复开关下成立 |
| B 日常播放 | A → 首页卡片、发现和搜索 → 歌曲、歌单、专辑、歌手详情 → 队列、播放页、历史 | 从推荐或搜索进入详情，播放、切歌、返回、重新打开，状态一致。无网络时可走本地文件 |
| C 个人资料与资料库 | A 的弹层和 B 的曲目标识 → 登录会话 → 收藏、歌单、云盘、已购、历史同步 | 访客、过期、切账号互相隔离。写操作有确认、失败恢复、重载核对 |
| D 播放体验与内容 | B 的播放会话 → 皮肤、歌词、音效、MV、评论、分享。涉及用户写入的功能再接 C | 同一首歌跨视图进度同步。音频不因切页重建，异步结果不会串歌 |
| E 系统与扩展 | A 的主题和设置、C 的权限、D 的音频输出 → 平台适配、插件、投放、识曲、一起听 | 每项分别有模拟测试和对应平台、设备或账号验收记录 |

顺序以依赖和复用范围为主。已接通的 B、D 功能遇到回归随当前批次修复。B3 搜索和 B4 普通来源队列已接通，接下来按 **A1 跨页状态恢复 → A3 歌曲表与键盘操作 → B2 发现和 B3 详情媒体、评论及账号联调 → B1 私人 FM 与 B4 动态队列** 推进。每次先核对以下表格和上游差异，再选能从入口走到结果的一条路径。

## 功能清单

“部分”代表至少一条路径已接通，“缺失”包括禁用入口、空页和只有底层接口的功能。“待核”需要进一步核查平台或服务行为。以下覆盖 33 个页面文件（含页面基类），弹窗、平台和服务另列。覆盖表示已纳入计划，不能作为完成率。

| 编号 | Next 入口或实现 | Noxus 现状 | 下一项可验收的差异 |
| --- | --- | --- | --- |
| A1 | `App/StartupPage.qml`、`Shell/RoutePage.qml`、`Shell/RouteHost.qml` | 部分 · [启动流程](../src/shell/startup.ts) 分阶段恢复，支持重试、设备及播放失败受限进入、就绪后 200 毫秒交接和首次进入推荐页确认条款。默认切页释放旧页面，新页面淡入 220 毫秒，减少动态效果时直接显示 | 加载、空、错误重试分离，核对多页滚动位置、返回焦点、插件转场与刷新生命周期 |
| A2 | `Shell/Sidebar.qml`、`Shell/TitleBar.qml`、`Controls/EchoDrawer.qml`、`Theme/Theme.qml` | 部分 · TitleBar、ShellPopup 支持更多应用、固定、拖动排序、Alt 加上下键、恢复默认、弹层开合与概念免费听入口 | 识曲、一起听，动态应用名宽度及系统焦点验收 |
| A3 | `Music/SongDetailHeader.qml`、`Music/SongListHeader.qml`、`Music/SongRow.qml`、`Music/SongCatalogBatchDrawer.qml`、`Music/SongContextMenu.qml` | 部分 · [DetailTitle](../src/ui/DetailTitle.tsx) 统一标题行与靠右的类型标签。[DetailTabs](../src/ui/DetailTabs.tsx) 统一数字槽和指示条，切换中途反向保留当前宽度与位置。歌曲表使用 36 点定位按钮，目标完整可见时不滚动。LibraryPage、SongTable、BatchDrawer、songMenu 共用歌曲操作。搜索、资料库、发现及详情使用双行歌曲、响应式列宽、悬停 MV 与评论、三态排序、跨页批量与定位 | 大字下的列宽、键盘操作、单曲分享、不感兴趣和插件菜单 |
| A3 | `Playback/AddToPlaylistDialog.qml`、`PlaybackLibraryActions.cpp`、`PlaybackAddTargetsModel.cpp` | [添加到](../src/playlists/AddToDialog.tsx) 共用单曲、批量和队列入口。分组折叠记忆、侧栏排序和默认项显隐、多选、候播以及按目标重试。Rust 临时表保存歌曲顺序，按 300 首分批写入云端，只把喜欢歌单中成功的歌曲同步到本机收藏 | Playlists、App、Range 离屏用例与本机 SQLite 验证。真实账号云端回写、多平台字形与动效仍待验收 |
| B1 | `Discovery/HomePage.qml`、`Discovery/RecommendationPanel.qml`、`Controls/EchoCarouselView.qml`、`Discovery/RecommendationDetailPage.qml`、`Discovery/DiscoverFlowPage.qml` | 部分 · Home、Recommendations、PersonalFm 支持编辑、返回定位、分组轮播、盲盒预览、风格跨组多选、VIP 唱片套、小众推荐和 FM 模式与范围预览。首页、侧栏和标题栏均可进入 [概念免费听](../src/discovery/DiscoverFlow.tsx)，支持模式、场景、滚轮切歌和队尾追加 | 验证账号反馈、场景权限和跨进程续播。盲盒播放当前分组预览，更多按标签请求详情。原生列表吸附与箭头过渡仍需实机对比 |
| B2 | `Discovery/DailyRecommendPage.qml`、`Discovery/DiscoverySongsPage.qml`、`Discovery/FreeListenPage.qml`、`Discovery/PersonalFmPage.qml` | 部分 · Daily 使用吸顶页头和日期下拉，切历史时丢弃过期追加。私人 FM 详情与首页共用候选、歌曲范围、反馈和续播。推荐详情用礼物封面，新歌速递按五个地区分别分页、切换和恢复滚动 | 核对在线免费听、日期权限、FM 真实账号反馈和唱片动画 |
| B2 | `Discovery/ExplorePage.qml`、`Discovery/PlaylistCategoriesPage.qml`、`Discovery/RankingPage.qml`、`Discovery/ArtistRecommendationsPage.qml` | 部分 · Explore 三组轮播使用 Next 的 top_playlist、top_ip、top_album。推荐类型和新碟地区分别记忆预览位置。Directory 支持分组分类和歌手筛选，横排字母切换，类别加载失败可重试。Ranking 合并 Rust 推荐和全部榜单，支持简介、吸顶切榜及重试 | 核对在线榜单发布信息与空目录、跨宽度返回定位、歌手长目录 |
| B3 | `Search/SearchBox.qml`、`Search/SearchDiscovery.qml`、`Search/SearchSuggestionModel.cpp` | 已接通 · SearchBox、search.rs 使用 Next 的热搜、推荐词和联想接口，20 条本机历史、280 毫秒防抖、方向键选择和迟到响应丢弃 | 实际输入法组合、账号切换、热搜榜样式与网络失败恢复 |
| B3 | `Search/SearchRoutePage.qml`、`Search/SearchPage.qml`、`Search/SearchSongToolbar.qml` | 已接通 · Catalog、SongTable、searchModel 展示六类结果，保留分类回退，使用 Rust 提供的 UTF-16 高亮。跨页筛选、排序和批量操作共用歌曲列表 | 已测首批结果回退时的排序、筛选与位置。还需核对跨多页滚动后的恢复与在线数据 |
| B3 | `Albums/AlbumDetailPage.qml` | 部分 · [DetailPage](../src/details/DetailPage.tsx) 显示作者、专辑介绍、歌曲或有声节目、评论、收藏和分享。联合请求失败回退到独立数据 | 动态封面解码、介绍中长文本与真实评分、跨页评论 |
| B3 | `Artists/ArtistDetailPage.qml` | 部分 · 歌曲、专辑、热词分区，歌曲与专辑各自排序、筛选。支持资料、足迹、关注、屏蔽、复制分享 | 资料及足迹图表的像素核对、线上关系同步、热词超长文本和缩放 |
| B3 | `Playlists/PlaylistDetailPage.qml` | 部分 · 自建与收藏分流，歌曲、评论、作者、介绍、分享、无效曲目说明。详情写操作由 [detail.rs](../ext/noxus-native/src/detail.rs) 校验账号及歌单 | 账号切换及云端版本冲突联调、长列表回退和评论交互 |
| B3 | `Details/SongDetailPage.qml` | 部分 · SongDetail 使用已有歌曲信息，支持歌手、专辑跳转和独立评论页。歌曲和评论共用可收起的页头，右侧标注 SONG 或 COMMENT | 在线完整资料、收藏数与 MV 多清晰度切换 |
| B3 | `Controls/EchoCoverPreviewButton.qml`、`Controls/EchoImagePreview.qml`、`Controls/EchoRoundedHitMask.qml` | 部分 · 详情及评论图共用 ImagePreview，支持按需大图、圆角内悬停和点击、回退、缩放及拖动 | 评论组图切换与抽屉预览，实机验证触控板和图片清晰度。插件卡片见 E3 |
| B4 | `Playback/PlaybackQueueDrawer.qml`、`Playback/PlaybackQueueRow.qml`、`Playback/PlaybackQueueReorder.qml` | 普通来源已接通 · QueueDrawer、music.ts 和 Rust library/queues.rs 支持四个来源、独立预览、恢复曲目、定位、删除、拖动重排、候播优先级、随机轮播和仅载入当前歌曲 | 私人 FM 和一起听的动态来源隔离与恢复、账号隔离、云端歌单写入 |
| B4 | `Shell/PlayerBar.qml`、`Shell/PlayerLayoutBoard.qml` | 部分 · PlayerBar 按可用宽度收纳，四区拖动编辑、徽标、音量增益、倍速、模式、定时及 AB 循环共用播放状态 | 音质可用性及即时切换、系统关机、多位歌手独立导航、跑马灯、高潮标记和歌词吸附 |
| B5 | `History/HistoryPage.qml`、`History/HistoryService.cpp` | 部分 · Rust library、ui/HistoryStats 按版本累计，支持最近 1000 条、本机统计、单条与批量移除 | 补统计分享、专辑故事、云端周榜和总榜、续播分类 |
| C1 | `Account/LoginOverlay.qml`、`Account/VerificationOverlay.qml`、`Account/AuthExpiredDialog.qml`、`Account/AccountSwitcherDialog.qml`、`Profile/ProfilePage.qml` | 部分 · [登录](../src/account/Login.tsx)支持三种扫码、验证码、账号密码、短信多账号选择。[通用验证](../src/account/Verification.tsx)处理安全验证、登录确认和登录过期。[侧栏账号](../src/account/AccountPanel.tsx)展示资料与会员，[账号弹窗](../src/account/AccountDialogs.tsx)支持切换、重新登录、管理移除与确认退出。[个人中心](../src/profile/ProfilePage.tsx)接入资料与头像、会员权益、听歌成长与排行、社交与私信、登录设备、听歌偏好和黑名单 | 真实账号联调、不同平台字体及动画逐帧核对 |
| C2 | `Favorites/FavoritesPage.qml`、`Shell/SidebarPlaylistHeader.qml`、`Library/PlaylistCreateDialog.qml`、`Library/PlaylistImportDialog.qml`、`Library/PlaylistOrderDialog.qml`、`Library/PlaylistRemoveDialog.qml`、`Library/PlaylistEditDialog.qml`、`Library/PlaylistEditTags.qml`、`Library/PlaylistEditModel.cpp` | 部分 · 侧栏折叠后保留封面入口。自建组支持创建、链接和截图导入，任务中心可恢复进度。两组支持拖动、步进和指定位置排序。右键菜单是 Noxus 扩展，按类型提供编辑、删除或取消收藏。侧栏和详情页共用编辑弹窗，支持标签、简介、换图预览，上传前后复核归属、版本与顺序。详情页可调整歌曲顺序和移除歌曲 | 真实账号云端写入与跨设备回读、智能分类和跨列表喜欢同步 |
| C3 | `Cloud/CloudPage.qml`、`Purchased/PurchasedPage.qml` | 部分 · 云盘吸顶歌曲表、筛选、批量播放、分页和剩余容量换算。[已购音乐](../src/discovery/Purchased.tsx) 支持访客提示、账号校验、单曲与专辑分页、独立筛选、计数、失败重试与详情返回 | 云盘上传和取消、已购真实账号切换与长列表深处返回。任务页接真实进度 |
| D1 | `Playback/PlaybackPage.qml`、`Playback/CoverPlayback.qml`、`Playback/LyricSkinSettings.qml` | 部分 · 封面展开和返回、底栏自动收起、歌词来源预览与应用、翻译音译、全局及单曲偏移、进度吸附、双击定位、勾选与复制。[逐字填色](../src/shell/TimedLine.tsx)按换行后的字宽、起点和时长推进，长音抬升和缩放。[逐行跟随](../src/shell/lyricMotion.ts)按可见行错峰并保留速度，大步跳转直接定位。[歌词时间线](../src/shell/lyricSchedule.ts)处理提前跟随、重叠行、间奏和注音分组 | macOS 使用 Core Text 字形位置处理双向文字和连字。其他平台仅有双向重排和字素宽度回退，跨字体的光晕、缩放仍需逐帧核对 |
| D2 | `Playback/SimplePlayback.qml`、`Playback/PortraitPlayback.qml`、`Playback/PhotoWallPlayback.qml`、`Playback/KtvPlayback.qml` | 部分 · [换肤抽屉](../src/shell/SkinDrawer.tsx) 分开预览、选用和编辑，六种内置皮肤各自保存文字和收起设置，照片墙用当前队列封面。[播放页背景](../src/shell/PlaybackBackground.tsx)按封面取色，五款风景、律动网格和低频脉动，支持全屏封面自动裁边和柔焦比例校正。[写真与 KTV](../src/shell/MediaBackdrop.tsx)支持写真切换、收起、定时轮播与封面回退，KTV 交替排列双行、间奏倒计时、静音视频分段同步、清晰度和填充方式。[macOS 视频补边](../ext/noxus-native/src/playback_macos.m)复用当前播放器取帧 | 线上账号授权与不同 CDN 实测，照片墙动态构图。非 macOS 视频补边仍使用封面。网格反求与中间纹理精度需要逐帧比对 |
| D3 | `Playback/PlaybackEffectPopup.qml`、`Playback/PlaybackAccompanimentPopup.qml` | 部分 · Equalizer 五个页签，均衡器与设置页共用十段竖条、八个预设和 Rust 实时调节 | 歌曲音效、我的音效、广场和引擎服务、伴唱分轨 |
| D4 | `Details/MvDetailPage.qml`、`Details/CommentsView.qml`、`Details/CommentMedia.qml`、`Sharing/ShareResolvePage.qml` | 部分 · Catalog 能加载 MV，SongDetail 经 Music.songComments 读取全部、最热和最新，支持分页及图片预览 | MV 切换音频、弹幕、评论分类、热词、回复、分享解析和失败返回 |
| E1 | `Settings/SettingsDialog.qml`、`Themes/ThemeCenterPage.qml` | 部分 · [偏好设置](../src/shell/Preferences.tsx) 支持搜索和紧凑导航、字体、窗口恢复、音质设备、增益及歌词选项。[主题中心](../src/shell/ThemeCenter.tsx) 支持三种内置主题独立配置和本地图预览、应用、还原。支持启动播放、进度记忆、淡入淡出、播放失败切换、设备断开暂停、网络超时、本机 HTTP 代理、音频 User-Agent、曲库缓存统计及清理、外观与布局备份恢复、全局和皮肤字色跟随封面、音译样式、歌词过滤和 macOS 播放时防休眠 | 引擎缓存与重载策略、系统集成、DoH 和 PAC、全量备份、日志诊断与更新、第三方主题 |
| E2 | `Shell/MiniPlayerWindow.qml`、`Shell/DesktopLyricWindow.qml`、`Settings/TaskbarLyricSettingsSection.qml` | 部分 · Mini 字号、字重、行距、对齐、背景和独立字体，[桌面歌词](../src/shell/DesktopLyrics.tsx)支持横竖排、锁定、悬停工具栏、置顶、预览、交替对齐、粗体和四档阴影。两个窗口可分别设置三个颜色 | 跨平台锁定穿透实测、系统媒体键切歌、Windows 单行任务栏歌词和桌面壁纸、系统级实机验证。快捷键和 macOS 歌词见下文 |
| E3 | `PluginSdk/EchoPluginPage.qml`、`Plugins/PluginManagementPage.qml`、`Plugins/PluginShareResolvePage.qml` | 部分 · [管理页](../src/plugins/Management.tsx)和[宿主](plugin-system.md)接入标题栏、设置和任务中心，支持开放 .echomod、可选自签、独立 JS 运行时、本地导入、在线源、更新、授权、启停、安全模式、数据保留、分享定位、主题和频谱 | 真实线上第三方源更新、跨平台文件关联、完整歌词皮肤和原生音效扩展仍待验收或移植 |
| E4 | `Discovery/RecognizePage.qml`、`ListenTogether/ListenTogetherPage.qml`、`Playback/PlaybackCastPopup.qml` | 部分 · 播放栏可打开投放设置，列出系统已暴露且标有 AirPlay 的输出。识曲入口禁用 | DLNA、AirPlay 独立发现、录音授权、识曲返回、会话重连、投放接管释放本机输出与断开恢复，逐设备验证 |

## 本机数据

本地 Next `a1c1f102` 的 `Music/CatalogSongList.qml` 结合遮挡区域与缓存距离上报可见行。`Music/SongCatalogWindow.cpp` 按来源编号保留重叠项，并在读取完成后逐行核对当前需求。`Music/SongList.qml` 与 `Playback/PlaybackQueueDrawer.qml` 开启行复用，分别按 60 和 56 点的行高保留 10 行缓冲。

本地 Next `df8c8213` 的 `ContentGrid.qml`、`ArtistDirectory.qml` 以行高设置网格缓冲，`EchoCarouselView.qml` 在滑动方向保留相邻卡片。`HomePage.qml` 和 `PlaylistCollectionSection.qml` 根据纵向视口激活预览区。`RecommendationCards.cpp` 读取分组时只展示前三首。最新提交还调整了 Qt 普通推荐行的字形缓存。NSH 端一次读取并展示至多六首普通预览，未模拟 Qt 字形分帧逻辑。

- [dataWindow.ts](../src/ui/dataWindow.ts) 使用 NSH List 上报的可见索引，歌曲表沿滚动方向多留 6 行。连续输入合并读取，非重叠跳转最多两批在途。滚动到冷行时显示等高静态骨架。数据源切换或销毁后，旧回调不会覆盖当前内容。
- [CardGrid.tsx](../src/ui/CardGrid.tsx) 用于搜索的五类卡片、分类歌单、歌手目录和歌手专辑。歌手足迹网格也使用同一读取逻辑。网格每侧预留两行，沿滚动方向再多一行。冷数据用固定尺寸的静态占位。
- [Carousel.tsx](../src/ui/Carousel.tsx) 每侧预留两张，沿滚动方向再多两张。首页和歌单广场的轮播离开纵向视口时卸载内容，保留高度和位置。[preview.ts](../src/discovery/preview.ts) 用独立会话库保存首页歌曲，分组只带前三首预览。点击播放由 Rust 将对应范围的全部歌曲直接写入队列。
- [cardDataset.ts](../src/ui/cardDataset.ts) 和 [dataset.rs](../ext/noxus-native/src/dataset.rs) 在会话 SQLite 中按页去重。目录仅保留分区偏移，专辑筛选仅返回命中行号。未分页接口的初次响应仍会临时进入 JS，滚动时只读取窗口缺失项。
- [library/views.rs](../ext/noxus-native/src/library/views.rs) 通过队列序号或顺序索引切出窗口，再读取曲目内容。排序和筛选复用最近一次查询的临时行号索引。历史视图显示 1000 条，账本保留早期记录。首页不预读历史列表。
- [storage.rs](../ext/noxus-native/src/storage.rs) 分开管理本机状态和公开资料缓存，应用只使用新建的 SQLite 库。[account.rs](../ext/noxus-native/src/account.rs) 管理登录尝试、扫码轮询、授权交换、保存和退出。密码、验证码、扫码会话和验证结果不落库。
- [dataset.rs](../ext/noxus-native/src/dataset.rs) 与 [songDataset.ts](../src/ui/songDataset.ts) 保存分页结果和轻量标识，连续区间走范围查询，离散行保持原顺序。歌单编辑及网络分页仍会临时持有额外数据。
- [Range.test.tsx](../Range.test.tsx) 覆盖本地四类列表、批量抽屉、会话库、延迟返回、跨窗口深跳、返回定位和恢复播放。离屏计时包含测试驱动与事件处理，不能推算真实显示帧率。

## 封面加载与回收

- [coverSource.tsx](../src/ui/coverSource.tsx) 对照 Next 的 `EchoCover` 和 `EchoImageMetrics`。同一张封面连续缩小时复用已请求的规格，解绑后重新测量。只替换路径中的尺寸模板或已知图片域名的无查询参数尺寸路径。新绑定有独立标识，旧回调无法更新复用后的卡片。
- 封面与 SQLite 的预读范围分开。歌曲表上下各加两首，网格上下各加一行，轮播左右各加一张。侧栏根据分区位置和滚动偏移计算歌单范围。离屏或进入后台时移除图片节点，保留占位和布局。NSH 负责请求合并、最后一个使用者退出时取消请求，以及按缓存策略复用图片。解绑后已解码内容仍可能留在原生缓存中。

## 主窗口和侧栏

按 `Shell/WindowController.cpp`、`Shell/ShellSettings.cpp` 和 `App/Main.qml` 设置 500 × 500 下限。Next 还会按屏幕可用区域缩小下限。Noxus 使用固定的 500 点下限，未验证可用区域不足 500 点的显示器。

[主窗口离屏测试](../App.test.tsx) 覆盖 1000、999、700、600、500 和 1150 点宽。宽度低于 1000 时侧栏默认占 80 点，临时展开不写入宽窗口偏好。低于 600 时展开到 230 点，内容区保持原宽，点击遮罩或切换路由收起。同步检查搜索框、标题栏按钮、上下曲、播放和更多按钮保持在窗口内，左右操作区不挤入中间控制区。另测输入搜索词后缩放，保留输入和焦点底色。窗口宽 600 时展开侧栏，布局编辑器宽 346 点。窗口宽 500 时，编辑器宽 476 点。测试通过设置视口验证布局，未操作 macOS 窗口边缘或系统按钮。

侧栏宽度、账户区域、分组行高、图标间距与文字透明度共用 320 毫秒进度。按 Next 的 `Theme.sidebarPhase` 在 35%–100% 区间调整宽度。离屏测试暂停时钟，每 34 毫秒读取一次侧栏和内容区位置，检查单调变化、途中反向及减少动态效果下直接落位。

`make perf-window` 在 macOS arm64 的 NSH 0.11.1 图形宿主中离屏运行[窗口基准](../tests/WindowScenario.tsx)。使用真实侧栏、标题栏、首页和播放栏，固定推荐数据，不下载封面。每隔 500 毫秒切换侧栏，折叠与展开各 6 次。再用 `Window.setBounds` 在 6 秒内从 1150 × 750 到 780 × 630 往返 4 次，跨越侧栏自动切换阈值。此测试不覆盖鼠标拖动原生窗口边框的事件路径。

宽度变化时，标题栏固定按钮与播放栏各区按按钮顺序比较，保留仍在原位的控件。侧栏收起时隐藏固定标签和按钮，歌单与封面仍按需释放。60 Hz 下优化前 3 轮、优化后 6 轮的结果如下。

| 操作 | NSH FPS | 帧耗时 P95 | 超出一帧预算 | 主线程应用更新 P95 |
| --- | ---: | ---: | ---: | ---: |
| 侧栏反复开合 | 32 → 45 | 37.78 → 11.57 ms | 37% → 1% | 50.56 → 11.89 ms |
| 持续缩放窗口 | 29 → 60 | 58.19 → 15.84 ms | 71% → 4% | 35.47 → 8.80 ms |

每阶段跳过跨阶段的第一条秒报，各项先按秒报取中位数，再按轮取中位数。P95 是各秒报分位值的中位数。侧栏 FPS 包含动作间的停顿。单看内容区实际变宽或变窄的阶段，折叠和展开时相邻宽度变化的间隔均从约 43 ms 降到约 16 ms。优化后有一轮缩放出现一次 7 FPS 秒报，主线程应用更新 P95 达到 133.86 ms，原始记录未区分窗口操作和 Core Animation 提交，见下方在线复测。保留多份日志后可用 `python3 scripts/window-perf.py 文件1 文件2` 汇总并检查最低值。

首页歌曲预览仅在推荐源或可见性改变时重建，宽度只决定单列或双列。用 `HomeFixture` 将窗口宽度从 920 连续缩到 900 再放大，调试时统计初次挂载和 15 次调整。修复前挂载 16 次，修复后 1 次，悬停丢失从 15 次降至 0 次。另在 732 点附近反复跨过分栏阈值，检查同行和换行时的 84 点行距、54 点封面和推荐理由。

### 在线封面与连续缩放

`make perf-window-live` 用隔离的访客目录请求真实首页数据。为反复触发分栏，把每日推荐和风格推荐放在前两位，沿用上述尺寸轨迹，每轮往返 12 次，共 18 秒。三轮分别返回每日推荐 30 首、风格推荐 27–30 首，每组只展示前六首。下表对比本次修改前后各三轮，使用同一台 60 Hz 的 macOS 图形宿主。联网数据会变化。

| 连续缩放指标 | 修改前 | 修改后 |
| --- | ---: | ---: |
| 每轮不同封面地址 / 成功回调数 | 12 / 84 | 12 / 12 |
| FPS 中位数 / 最低秒报 | 59 / 10 | 60 / 55 |
| 帧耗时 P95 | 18.12 ms | 15.27 ms |
| 超预算占比 | 7% | 3% |
| 三轮动画回调间隔超过 35 ms 的次数 | 49 | 6 |
| 上述间隔中内容区宽 732 ± 8 点的次数 | 22 | 0 |

内容区变为单列后，前六首歌最多把下方分组推远 252 点。缩放期间仅保留已进入过视口、短暂移到下边界外这段距离内的歌曲预览。隐藏行不参与布局，停止缩放 160 毫秒或滚动后按实际视口回收。[窗口回归](../WindowPerf.test.tsx) 覆盖快速折返、停在窄窗口、再次显示和滚动释放。回调包含缓存命中，无法用它推算下载次数。动画回调间隔取自 `requestAnimationFrame`，FPS 和帧耗时来自 NSH 监视器。

使用独立测试入口将时限设为 95 秒，另测连续 60 秒、往返 40 次的在线缩放。中位数 60 FPS，最低秒报 57 FPS，帧耗时 P95 为 15.54 毫秒，超预算占比 4%。超过 35 毫秒的动画回调间隔共 4 次，最长 48 毫秒，分栏临界点附近为 0 次。12 张在线封面均只触发一次成功回调。

另测首页加载和缩放同时开始，12 张封面在第 522–870 毫秒完成加载，首次动画回调等待了 189 毫秒。这个启动样本未计入表内的持续缩放结果。

独立诊断构建在 NSH 的 macOS 主线程分别计时。封面绑定已稳定时仍观察到一次 12 FPS 秒报，其中一个原生更新批次耗时 128.8 毫秒，事务内处理约 28.2 毫秒（包含设置窗口大小约 23.5 毫秒），其余约 100.6 毫秒在 Core Animation 事务边界。该次没有新的图片回调，JS 和核心计算 P95 均小于 2 毫秒。这解释了同类低谷中时间花在哪一层，无法反推历史 7 FPS 样本的唯一诱因。诊断用的长测记录采集结束后超过了命令行步骤的 30 秒限时，不计入上表。正式构建和表中复测使用未修改的 NSH。

## 标题栏、播放栏和播放页

对照 Next 的 TitleBarMorePopup、PlayerBarMorePopup、EchoAnchoredPopup、PlaybackOptionsPopup、PlaybackVolumePanel 和 PlaybackPage。[离屏用例](../Playback.test.tsx) 在 1150×750 下读取 Noxus 控件布局。表中单位为逻辑点，采用默认布局，音量说明收起。除音质一项使用测试曲目外，弹层测量均不加载歌曲。标题栏弹层在按钮下方右对齐，播放器弹层在上方居中，碰到窗口边缘时留 12 点。

| 入口 | 离屏宽 × 高 | 按钮间隔 | 操作校验 |
| --- | --- | --- | --- |
| 更多应用 | 280 × 304 | 8 | 6 行，行高 38、间距 3，固定、拖动、取消固定、恢复 |
| 更多功能 | 280 × 181 | 8 | 无壁纸服务时 3 行，编辑布局、跨区拖动、恢复 |
| 音量 | 320 × 179 | 8 | 轨道 268，100% 对齐三分之二，增益填充、静音恢复、查看说明 |
| 倍速 | 360 × 124 | 8 | 预设 1.25 倍，悬停重置，恢复 1 倍 |
| 播放模式 | 184 × 162 | 8 | 行高 36、间距 2，选中后收起 |

音质为 208 × 281，伴唱为 320 × 179，定时为 596 × 459。标题栏宽度为默认短标题场景。1150 宽下“更多”按钮左侧为 1058，菜单左侧为 812。桌面歌词徽标随按钮和窗口关闭操作更新，AB 循环未启用时显示 OFF。另对照 Next 工作区 ShellActionButton 与 DesktopPagesPlayback1 新增的可见性检查，关闭徽标会卸载节点，重新显示后按按钮右边界减去徽标宽度的 65% 放置左边缘。

[弹窗内部用例](../Playback.test.tsx) 对比相对弹层左上角的坐标和尺寸，布局容差为 1 点。字号、字重及部分颜色直接取自排版结果。图标检查占位和位置，未渲染矢量路径。

- 标题栏检查任务图标、文字、固定按钮、悬停颜色和拖动占位。播放栏检查 AB 状态、编辑入口、四区位置和返回时的面板切换。
- 音量检查静音、说明、轨道和 100% 位置。倍速七档按钮从左至右宽 41、48、38、46、38、40、41，间距 6。播放模式检查勾选位置，音质检查标签的高度和右边界。
- 定时检查两列布局、自定义分钟数、开关和选中图标。数字输入范围 1–180，支持方向键、提交和 Esc 撤销。音效检查分类、预设、频段和紧凑开关。
- 标题栏搜索采用 NSH 基础输入框，聚焦时只改变外层底色。检查 220 × 30 的外框在输入前后保持不变，验证清空、联想、历史和键盘操作。离屏接口无法读取原生焦点环。

交叉检查使用本地 Next 既有的 `build/inline-counts-1223/playback-final/` 浅色和深色 `*-1-above.png` 参考图。按 2 倍像素读取面板外框和浅色图的部分内部间距，七个播放弹层的宽高与上述断言一致。截图来自不同高度的测试窗口，仅作为布局参考，锚点和服务可见性以当前源码为准。Next 在 macOS Cocoa 上有壁纸服务，在离屏环境中隐藏该动作。Noxus 当前没有壁纸服务，所有平台均隐藏。投放、伴唱分轨、部分音效、系统关机及缺少服务的标题栏动作仍不可用。音质选择只影响下次加载。

另测暗色双层阴影、快速切换与 Esc、单曲分享链接、定时取消和到期。播放页从 1150×750 调整至 1420×860，核对封面、歌词视口、工具按钮和底部进度条位置，返回时保留前进历史。歌词来源使用模拟数据。以上检查不能验证实际字形、阴影像素、动态背景或动画逐帧观感。

## 歌词与背景专项复核

本次对照本地 EchoMusicNext `ad1db196`。以下为 macOS 窗口、测试数据和源码核对范围。

| 原版位置 | Noxus 实现 | 验证与边界 |
| --- | --- | --- |
| `LyricTimeline.cpp`、`LyricSpring.cpp`、`LyricInterlude.cpp` | 非重叠行最多提前 600 毫秒跟随。逐字时间保持原值。进入和离开高亮分别为 300 和 450 毫秒。间奏达到 7 秒时显示三点 | 覆盖提前、重叠、回退、停顿及间奏。窗口检查 35% 对齐时歌词块和间奏圆点的位置 |
| `LyricModel::rubyAt`、`LyricRubyLine.qml`、`LyricLine.cpp` | 注音字号取正文的 75%，按原词分组、共用高亮进度。使用原生文字轮廓和独立光晕，缺少逐字时间时保留独立音译行 | 测试分组数量不相等、无时间、无匹配、歌词过滤后展示及换句。混排按 UTF-16 时间段映射到原生字形簇，正文和注音都保留整行塑形 |
| `BackgroundArtwork.qml`、`BackgroundMesh.cpp` | 律动网格按封面生成，32 像素调色纹理，横纵各四次模糊。柔焦使用 128 像素。切歌保留旧背景至新图过渡完毕 | 检查律动、封面模糊、柔焦及风景样式切换。WGSL 反求原三角网格的纹理坐标，未做 Qt 与 NSH 逐像素对比 |
| `KtvPlayback.qml`、`KtvLine.qml` | macOS 完整显示且有空边时，取前景视频的解码帧，居中裁切至最长边 160 像素，模糊并降低亮度。默认已播蓝色、未播白色，预览描边 | 本地无声视频定位到 1.5 和 4.5 秒，核对红蓝画面切换、上下补边以及裁切模式。未使用线上账号或受限内容 |
| `CommonLyricSettingsSection.qml`、`PageLyricSettingsSection.qml` | 音译样式、过滤、全局字色与副行颜色可保存，皮肤覆盖优先。过滤不改变复制和跳转使用的原文 | 自定义过滤使用 Rust regex，不支持回溯引用和环视。无效表达式提示错误并保留歌词。已播、未播和副行分别支持固定色及封面取色 |

### 2026-12-30 离屏复核

本轮对照本地 Next `ad1db196` 源码，使用 NSH 逻辑测试和 macOS `--target macos --headless` 原生截图。没有打开可见窗口。原版和移植版使用不同的字形及图形渲染器，未做同帧 Qt 像素差分。

| 对照项 | 结果与边界 |
| --- | --- |
| 播放页字号与间距 | 按用户要求，六种皮肤的默认字号调整为 70%。保留已有配置，重置单个皮肤时回到 70%。1150 × 750 封面模式下基准字号从 37.5 降到 26.25，行距按字号联动，封面、工具栏、歌词视口的位置不变。Mini 和桌面歌词使用独立字号。 |
| `LyricLine.cpp` 字形与逐字高亮 | [排版](../src/shell/lyricShape.ts)按实际换行、UTF-16 起点及[原生字形簇](../ext/noxus-native/src/lyric_shape.m)视觉位置绘制。数字保持左到右，希伯来文与阿拉伯文从右向左。Hoefler Text 的 fi 与阿拉伯文连字、组合音标和带连接符的表情保留完整字形。跨时间戳的连字按各段占用的 UTF-16 长度分摊进度。 |
| Qt 6.12.1 离屏字形对照 | 按原版的 QTextBoundaryFinder、QTextLayout 和 SplitLigature 规则核对 Hoefler Text、Times New Roman、PingFang SC 三种常规字体，14、20、34、42、51 五档字号和四条混排样例。60 组的字形簇起点与方向一致，整行原始宽度最大差 0.157 个逻辑像素以内。覆盖阿拉伯附标的定位偏移，不代表其他字体、字重和所有换行边界都已验证。 |
| `EchoColorPickerDialog.qml`、`EchoColorPicker.qml` | 380 宽的弹窗内有两行六列的预设色。点击预览色块展开 264 × 214 调色板。拖动编辑，方向键调整饱和度与明度，Shift 放大步长，色相每次移动 1°。Esc 先关闭调色板，取消不保存。500 × 440、150% 字号下确认了文案与按钮。 |
| `PlaybackArtwork.cpp`、`AccentPalette.cpp`、`LyricColors.qml` | [封面分析](../ext/noxus-native/src/artwork.rs)复用 NSH 缓存，64 × 64 取样后按 18 个色相区间加权，忽略低透明度、低饱和、过暗和过亮像素。红蓝测试图的字色从 #ee4d2b 变为 #388ce0。全局、皮肤、Mini 和桌面歌词分别保存并恢复。无可用颜色时使用默认蓝和深色背景。 |
| `lyric-fluid.frag`、`portrait-background.frag`、`CoverTrim.cpp` | [WGSL](../src/shell/backgroundMesh.ts)按封面比例裁切柔焦，合成全屏封面的 60% 区域和上下渐暗、写真亮度及下方遮罩。全屏封面默认裁去对称空白和纯色细框。以静态截图核对模糊、柔焦、律动、流沙、极光、水光、星河和沙丘。极光运行时两张图不同，暂停冻结后间隔 1.1 秒的两张 PNG 完全相同。动态背景有固定抖动，纯色加全屏封面走单独的着色路径。 |
| `MiniLyricSettingsSection.qml`、`DesktopLyricSettingsSection.qml` | Mini 主副字号默认 14 和 11，间距 2，字重 780，三档对齐。桌面歌词默认交替对齐，无注音及副行时可预览下一行，横排主字号随窗口高度变化，竖排随宽度变化。两者各有独立字体和颜色。 |

### 桌面歌词与逐帧对照

以 EchoMusicNext `ad1db196` 为参照。布局和操作可用 [DesktopLyrics.test.tsx](../DesktopLyrics.test.tsx) 复查。

| 场景 | 布局和行为 |
| --- | --- |
| 横排 | 默认 720 × 200，左右各留 24，上留 64，下留 12。默认主字号 41，随高度在 20 到 96 之间变化，三行时缩至七成。副行取主字号的 72%，预览行取 80%。 |
| [竖排](../src/shell/VerticalLyrics.tsx) | 左留 16，右留 62，上下各留 18。主字号 20 到 64。字素自上而下、从右往左换列，字间隔 2，汉字直立，拉丁字母和数字按连续文本侧排。副行在主行左侧，字号为主行的 64%。 |
| 悬停和锁定 | 工具栏按钮横排 32、竖排 30。悬停底色过渡 300 毫秒，窄窗用系统菜单收纳更多操作。锁定时禁用拖动和调整大小。macOS 每 150 毫秒检测指针位置，其他平台在启用解锁按钮时常显。设置页保留桌面歌词总开关。 |
| 阴影和换句 | 关闭、柔和、标准、清晰四档，默认标准。用 NSH 投影近似 Qt 模糊效果。非逐字行进入和退出高亮分别为 300 和 450 毫秒，模糊过渡 400 毫秒。逐字行直接按时间填色。 |
| [窗口和托盘](../src/shell/windowBehavior.ts) | 接入启动最小化、登录自启、关闭行为和 macOS 后台图标设置。托盘可播放、切歌、开关桌面歌词、锁定及解锁。离屏检查关闭和恢复，未写入系统登录项，未验证跨应用鼠标穿透。 |

运行 `make next-frames NEXT=../EchoMusicNext`，需要带 Qt Quick 的 Qt 6 和 qmake。[脚本](../scripts/lyric-frames.py) 在临时目录编译原版歌词和弹簧代码，使用可控时钟与固定字宽。[逐帧测试](../tests/qt/compareFrames.ts) 在 60 和 120 Hz 下分别取 0、320、1200 毫秒三种换句间隔，每组覆盖 3 秒。共 1626 个采样点，比较跟随、缩放、高亮、模糊、逐字推进、抬升、光晕、时钟等 14 项，最大绝对误差为 0.000255，阈值为 0.001。

另在实际挂载的桌面歌词组件上检查前 800 毫秒的退场透明度，60 Hz 共 49 帧，120 Hz 共 97 帧，最大绝对误差小于 0.00000003。此检查覆盖动画数值，未逐像素比较所有皮肤、字形和阴影。

### 全局快捷键、菜单栏歌词和动态歌词壁纸

对照 EchoMusicNext `ad1db196`。以下尺寸为逻辑点。

| 原版入口 | 布局、字体与间距 | 交互和动画 |
| --- | --- | --- |
| `Settings/ShortcutSettingsSection.qml`、`Settings/ShortcutRecorder.qml`、`Shell/ShortcutService.cpp` | [快捷键](../src/shell/settings/Shortcuts.tsx)按原顺序显示 15 行。录制框常规尺寸 140 × 36，列距 16，行距 12。功能名 13 半粗，说明与表头 12。窄窗将功能说明移到录制框上方 | [按键处理](../src/shell/shortcuts.ts)区分应用内和全局两列。全局默认关闭，录制时暂时注销。支持清空、逐行重置、全部恢复、同列冲突和系统注册失败提示。输入文字时保留空格和导航键 |
| `Settings/MenuBarLyricSettingsSection.qml`、`Shell/MenuBarLyricController.cpp` | [菜单栏歌词](../ext/noxus-native/src/system_macos.m)默认最大宽度 280、字号 13、字重 500。双行间距 2，副行缩小到 80%，按实际字形高度缩放。支持原文、副行优先、单行和双行双语 | 支持注音、封面色、自定义颜色、逐字进度和长句滚动。无逐字时间时以每秒 28 点往返，两端各停 1.5 秒。悬停可换模式、切歌、播放暂停和收藏 |
| `Settings/WallpaperSettingsSection.qml`、`Shell/LyricWallpaper.qml`、`Shell/WallpaperController.cpp`、`Shell/MacWallpaper.mm` | [动态歌词壁纸](../src/shell/Wallpaper.tsx)默认跟随播放页。仅歌词模式高度 90%，宽度取屏宽的 62%，下限 640 且不超过屏宽。支持四种配色、透出系统壁纸或使用封面色 | macOS 每屏独立开关和帧率，默认 60 帧，按刷新率筛选档位。暂停时可冻结或隐藏。仅歌词模式可调压暗和浮尘，减少动态效果时关闭浮尘 |

在 macOS 上，`make next-frames` 还会临时编译原版 `services/platform/MacMenuBarLyric.mm` 的逐字位置与长句滚动算法。[菜单栏逐帧对照](../tests/qt/MenuBarFrames.mm)用 CoreText 测量同一段混排文字。在 60 Hz 和 120 Hz 下各取 12 秒，覆盖正向播放、倒退定位、词间停顿和四种溢出宽度。合计 2162 个时间点，最大位置误差小于 0.000001 点。此项比较的是取整前的几何位置，不代表系统菜单栏实际刷新率或逐像素一致。

壁纸测试从原版 `Shell/LyricWallpaper.qml` 读取浮尘委托，交给 Qt Quick 离屏渲染引擎求值。1200 × 800、60 Hz 和 1920 × 1080、120 Hz 各采样 3 秒，对照三颗粒子的横纵坐标、宽高和透明度。1626 个样本的最大绝对误差小于 0.000001。此测试不包含显示器实际呈现帧率。

[设置和窗口离屏测试](../SystemSettings.test.tsx)检查录制、冲突、输入保护、模拟全局注册与释放、歌词内容、壁纸和模拟 Windows 窗口行为。`make test-menu-lyrics` 在 macOS 内存画布上检查原生排版、滚动和悬停操作。测试不占用系统快捷键，不安装状态项，也不改变桌面。跨应用热键、实机菜单栏空间和多屏桌面层级仍需实机验证。

## 偏好设置、主题和歌词弹窗

按 EchoMusicNext `ad1db196` 的 QML 布局核对，尺寸为逻辑点。运行 [Appearance.test.tsx](../Appearance.test.tsx)、[Playback.test.tsx](../Playback.test.tsx) 和 [LyricScroll.test.tsx](../LyricScroll.test.tsx) 可复查下列行为。

| 入口与原版位置 | 布局、字体与间距 | 交互与动画 |
| --- | --- | --- |
| 设置 · `Settings/SettingsDialog.qml` | 最大 820 × 620。500 × 520 窗口中为 484 × 488。标题 18 粗体。分类 168 × 38，弹窗窄于 560 时改为横向 116 × 38。分组间距 28，组内边距、行间距各 20 | 搜索栏从右向左展开 250 毫秒，收起 200 毫秒。Esc 先收搜索，再关设置。歌词页的全局设置直达歌词分类 |
| 主题 · `Themes/ThemeCenterPage.qml` | 页边距 24，标题 28，卡片横向间距 18、纵向 24。缩略图为 1.6 比 1。卡片名 14，说明 12，预留两行 | 调整内置主题后分别保存。自定义图可拖动、缩放。取消退出恢复原来的主题、深浅模式与强调色 |
| 换肤 · `Playback/LyricSkinDrawer.qml` | 1150 × 750 时抽屉位于 (778, 62)，大小 360 × 588。每列 164，卡片宽 156，预览区宽 134。抽屉标题 16，皮肤名 13 | 选用皮肤与设置齿轮互相独立。已选项再点进入设置。抽屉从右侧 16 点处滑入并淡入 240 毫秒，退出 140 毫秒。减少动态效果时立即关闭 |
| 选择歌词 · `Playback/LyricSourceDialog.qml` | 宽度取窗口的 92%，最大 800。弹窗宽度不超过 680 时来源与预览上下排列，不超过 480 时搜索按钮另起一行 | 更换候选只更新预览。应用后再替换播放页内容。切歌、关闭时丢弃未应用结果 |
| 复制歌词 · `Playback/LyricCopyDialog.qml` | 最大宽度 560，边距 24，标题和已选计数为 18 粗体。底部按钮在 400 以下缩小 | 默认选择当前行，支持 Shift 连选、全选、回到当前行、单独勾选翻译或音译。对话框淡入 180 毫秒，退出 140 毫秒 |

本轮用合成歌词及本地图片在 macOS 离屏宿主核对显示。播放页的逐字填色、动态背景、写真与视频验证范围见上表。

## 离屏回归项目

### 登录与酷狗验证

- [Switcher.test.tsx](../Switcher.test.tsx) 覆盖侧栏下拉定位、访客入口、退出和移除确认、候选账号验证、关闭后的迟到结果、失效重登、深色窄高度与长列表滚动。长列表使用 NSH List，按账号 ID 保持行身份，非当前账号的时长查询最多并发四个。
- [saved.rs](../ext/noxus-native/src/account/saved.rs) 只向界面返回显示字段。切换先用候选账号独立验证，成功后把原账号存入非活动账号表，在同一 SQLite 事务中替换当前会话。退出仅删除当前账号，其他账号按最近使用顺序保留。登录凭证在本机 SQLite 中明文存储。
- [Profile.test.tsx](../Profile.test.tsx) 用模拟账号检查个人中心双栏和窄窗布局、会员日期、设备二次确认、资料失败重试、听歌榜单、千人列表回收、关注和私信、偏好及黑名单。真实账号写入、私信投递和头像审核结果未验证。
- [Account.test.tsx](../Account.test.tsx) 用模拟响应检查登录卡片和二维码尺寸、窄窗口滚动、三种扫码、刷新、验证码倒计时、账号选择、密码表单、过期提示和验证弹窗。测试不发送短信，不提交真实账号信息。浏览器调用由 NSH 记录，不打开外部页面。
- [verification.rs](../ext/noxus-native/src/verification.rs) 合并同一身份和登录尝试中的相同事件，区分账号和独立登录请求。原操作挂起，验证成功最多重试一次，取消和切换账号时释放等待者。腾讯验证使用仅监听本机的临时回调，重开、取消或超时后旧回调失效。极验等暂不支持的类型保留说明和取消入口。
- 离屏测试覆盖协议解析和状态流转。登录签发、运营商短信、腾讯控件和酷狗风控仍需真实账号及服务端联调。


### 启动、发现和共享页头

2026-12-30 在 macOS arm64 核对启动阶段、错误重试、用户条款、私人 FM 预览与队列反馈、免费听场景切换和追加。见 [Startup.test.tsx](../Startup.test.tsx)。账号、设备注册、反馈和网络响应使用测试数据，播放和 SQLite 另有本机回归。原生窗口核对私人 FM、歌单、评论、排行榜、新歌及明暗主题下的长短标题和计数。390 点宽的榜单选择随播放操作放置，歌曲数量与筛选框各自保留空间。歌曲详情进入评论后，另测 500 点窗口、滚动至 56 点和返回。没有验证线上账号或其他桌面平台。


本轮在 macOS arm64 执行 `make test-offscreen`，合计 130 项 NSH 用例和 22 项 Rust 用例通过，含[窗口更新量回归](../WindowPerf.test.tsx)和静音传输，未运行在线目录测试。断言覆盖滚动中的可见标题、封面绑定、位置和回读量。常规回归使用隔离数据，线上封面另用访客模式测试。

- 1150×750 窗口下，每个入口连续输入 50 次，每次滚动 1、3、5、−3 或 −4 行。收藏与历史各从读取 521 行降至 187 行，队列从 518 行降至 192 行。本地音乐读取 187 行。该组单次最多读取 36 行。
- 2000 首的会话库每帧向下 4 行再向上 3 行。手动时钟下连续 100 帧，每帧核对 10 个可见标题与行组件。同时覆盖 SQLite 返回滞后两次输入、深跳时前一批尚未返回、返回第 4001 行附近以及筛选后批量入队。
- [CardRangeFixture.tsx](../tests/CardRangeFixture.tsx) 在 920×650 下用 2000 条卡片验证可见范围。连续正反滚动 100 帧，逐帧核对 8 张网格卡片，横向正反输入 80 次，每次核对 4 张轮播卡片。两组均无缺卡和位置偏差，窗口峰值分别为 32 张、10 张。另测 688 和 1128 宽时切换到三列和五列、上下边缘半行、深跳、翻页、恢复和整组入队。峰值统计窗口中的记录数，不包含初次响应、在途读取、渲染资源和封面缓存。
- 2000 条记录下，歌曲表首屏绑定 12 张封面，滚动 10 行后绑定 14 张。网格首屏 12 张，滚动三行后含边缘半行及预留行共 20 张，进入后台降至 0 张，恢复后回到 20 张。轮播首屏 5 张，移到中间 6 张。歌曲表和网格各 100 帧、轮播 80 次输入均逐次检查可见图片节点。另测侧栏折叠、队列及批量抽屉关闭、加载失败和迟到回调。
- [cover_cache.rs](../ext/noxus-native/tests/cover_cache.rs) 使用 NSH 原生加载器、模拟传输和隔离磁盘目录。两个并发读者、内存命中和清除内存后的磁盘命中合计一次源请求，另一笔请求在最后一个读者退出后取消。离屏未测真实解码、显存和显示帧率。
- 额外离屏负载将卡片总数增至 20000。网格每帧移动两行，连续正反滚动 100 帧后跳到索引 16928。轮播每次移动两张，正反共输入 400 次。标题和坐标检查通过，窗口峰值仍为 32 和 10。
- 离屏测试驱动会等待异步工作和动画结束，不能把单次操作耗时直接换算为实际帧率。

### 上一轮记录

2026-12-29 在 macOS arm64 使用 NSH 0.11.1、shadcn-nsh 0.33.2 和 huacnlee/cargo 0.103.0-6。分开运行 `make check`、`make test test-audio`，通过 77 项 NSH 用例（69 项应用、3 项排序、1 项歌词滚动、4 项音频交互）和 14 项 Rust 用例（含大队列重开、缓存过期、登录恢复、按范围读取、详情分区请求、云歌单大整数标识、榜单编号、MV 源选择、FM 请求参数和单独运行的静音传输）。未发现响应式写入警告。排行榜、新歌、每日、云盘、私人 FM、推荐、评论、三类详情及跨页用例采用离屏测试数据，未运行在线访客测试或真实账号验证。发布资源构建、未签名 macOS 打包和 `git diff --check` 通过。`make next-audit` 核对了 33 个页面、119 个 QML 控件、54 个底层支持文件和 14 个以 Card 命名的业务卡片。包内可执行文件与 runner 逐字节一致。soundtouch-rs 仍有 9 个弃用警告。没有启动可见窗口。

| 入口 | 具体检查 | 证据位置 |
| --- | --- | --- |
| 数据库与账号 | 大于 5 MiB 的队列重开、缓存过期与淘汰、扫码取消、账号恢复与清除。模拟扫码确认和退出，闲置离开历史后重读 | ext/noxus-native/src/storage.rs、account.rs、App.test.tsx |
| 可见范围 | 1 万首验证 SQL 查询和限量回读。2000 首离屏跳转到第 1501 首和末尾，再回顶、筛选、倒序。歌曲缓冲峰值少于 40 行，只统计完整行缓冲 | ext/noxus-native/src/dataset.rs、tests/DatasetFixture.tsx、App.test.tsx |
| 共享控件 | 主题中心不重开即可切换明暗及强调色。搜索页头 64 收到 56，拖动右侧 12 宽滚动条，返回顶部。队列头 78，行宽 360。进度条分别从轨道和滑块偏心起拖 | App.test.tsx、Playback.test.tsx |
| 发现和云盘 | 排行榜合并、选择、简介、失败重试和逐层 Esc。每日追加迟到，地区切换后回退，键盘左右切换。云盘 16 GB 剩余 12 GB 时使用条宽 58，翻页无计数时保留容量，空云盘不显示 | tests/DiscoveryFixture.tsx、App.test.tsx、ext/noxus-native/src/discovery.rs |
| 歌曲表 | 验证 60 高、46 封面、歌手与标题左对齐、操作间隔、搜索页 768 断点和从评论返回的排序与位置。歌手及歌单目录从详情返回时恢复筛选 | tests/SearchFixture.tsx、tests/ExploreFixture.tsx、App.test.tsx |
| 内容卡片 | 920 宽下三组横向轮播、歌单分类和地区、整宽歌手头像与字母筛选、首页歌曲间距与悬停。搜索六类结果切换、标题与副标题、透明角 | tests/ExploreFixture.tsx、tests/HomeFixture.tsx、tests/SearchFixture.tsx |
| 搜索 | 热榜、推荐词开关的默认行为、历史展开与清除、20 条上限、迟到响应、键盘选择、分类回退、筛选后复制原始信息和 UTF-16 高亮 | tests/SearchFixture.tsx、App.test.tsx、ext/noxus-native/src/search.rs |
| 来源和重排 | 保存 4 个来源，按最近使用展示、按创建顺序淘汰。检查两次拖动后进度与候播、200 首边缘滚动、中途 Esc、重开定位、筛选移除、历史删除、随机轮内去重和回退 | App.test.tsx |
| 搜索到播放 | 使用零音量本地合成 FLAC，按关键词分队列，单曲追加、右键立即播放、更换来源后回到原曲。播放中拖动、预览和暂停 | Playback.test.tsx、audioFixture.ts、tests/SearchFixture.tsx |
| 右键菜单与队列 | 将当前曲前的歌曲设为下一首，检查当前对象、42 秒进度、优先顺序、候播移除、复制信息与历史移除取消 | App.test.tsx |
| 跨页 | 合并重叠页，按时长排序后全选入队，搜索未加载的曲目并只选择命中项。中途失败可重试，取消或切换专辑后旧响应不再打开抽屉 | tests/CatalogFixture.tsx、App.test.tsx |
| 首页结构 | 说明换行、四类骨架加载前后位置、深色和减少动态效果、管理面板安全边距、键盘跨组选项、详情返回和缩窗保留锚点 | tests/HomeLoadingFixture.tsx、tests/HomeFixture.tsx |
| 首页私人 FM | 本地样例核对海报、唱片、模式与歌曲范围请求。原生请求区分 Login 和 ChangeSongPool，拒绝越界编号。预览不喜欢刷新候选，播放时反馈并追加，已验证模拟响应和本地队列 | Startup.test.tsx、tests/FmFixture.tsx、ext/noxus-native/src/catalog.rs |
| 推荐 | 920 宽下分组宽 414、间距 12，步进后复制第二组首曲，检查拖动中的位置、240 毫秒吸附落点、窄屏重排后反向拖动。多选保持弹层，690 宽变为单列。检查 VIP 与小众卡片高度 | tests/HomeFixture.tsx、App.test.tsx |
| 歌曲详情和评论 | 由右键进入详情再返回。模拟超大版本 ID、三种排序、重试和翻页去重。Rust 单测校验分页与图片过滤 | tests/CommentFixture.tsx、App.test.tsx、ext/noxus-native/src/catalog.rs |
| 历史与收藏 | 1100×650 下列表首行距页头 276，封面随滚动从 150 收到 32，展开和吸顶都能批量操作。筛选后按时长排序，只移除勾选版本 | App.test.tsx 中的历史吸顶与批量抽屉用例 |
| 播放记录 | 跨来源版本、超大数字、同 ID 异版本、本机文件分开核对。暂停不累计，继续或右键立即播放当前曲不重复计次，删除后旧会话不会写回 | App.test.tsx、Playback.test.tsx |
| 封面歌词 | 1440×900 深色，检查默认值、弹层期间保留控制栏、空闲淡出、鼠标和滚轮恢复，封面几何不跳动 | App.test.tsx 中的封面交互用例 |
| 均衡器 | 540×460 弹层，88 宽侧栏。切换预设并拖动单个频段，检查其他频段、实际保存值、重开和重置 | App.test.tsx 中的均衡器用例 |
| 详情吸顶 | 封面、标题、元信息、操作区、筛选、标签、列头分别滚动。指针固定在距页顶 170 点时来回穿过各层，核对每步 8 点和首行位置。深色减少动态效果时在 86.4 和 120 点两侧重复换向 | App.test.tsx、tests/MediaDetailFixture.tsx、src/ui/pageWheel.ts |
| 侧栏歌单 | 对照 `ad1db196`。模拟账号检查创建、拖拽、版本冲突、筛选截图目标、重名、停止上传、后台轮询、未匹配分页、切换账号与确认。Rust 校验文件、精确编号和排序固定位置。未对真实账号执行写操作 | Playlists.test.tsx、src/playlists、ext/noxus-native/src/detail/playlists.rs |
| 三类详情 | 歌单介绍、过滤与自建操作，专辑、节目和评论重试，歌手资料、关系、听歌足迹、专辑返回和热词旧响应。使用注入的测试服务，不执行线上变更 | tests/MediaDetailFixture.tsx、App.test.tsx、ext/noxus-native/src/detail.rs |
| 主图预览 | 检查方形主图 (1,1) 和圆形头像 (15,15) 不开预览。测试就绪按钮、按键、缩放后拖到边界、Esc、重开、两级图片请求失败。离屏引擎不解码图片，从已就绪按钮开始 | App.test.tsx、tests/DetailFixture.tsx |

## 服务与验证

- 源码更新先对比 `crates/echo-api`、`echo-audio`、`echo-opencc`、`echo-log` 与 `ext/echo`。Next 使用 Qt 的 controller 和 repository 时提取其业务规则，在 NSH 用 Rust 原生类型承载耗时工作，界面保留短期交互状态。曲目版本、队列来源和账号归属分别建模。
- C 先核对 services 下 account、credentials、storage、library、cache，再处理网络失败与跨账号隔离。D 对照 playback、lyrics、network。E 对照 settings、backups、platform、plugins、pluginfiles、sharing、startup、logging 与独立的媒体控制、捕获、投放 Rust 库。桥接层按 Noxus 的运行时适配。
- 每轮运行 `make next-audit` 检查页面文件和基准之后的变更，`make next-diff` 另查 Rust 导入后的差异。新增页面先归类，修改已有文件时也要复查关联入口。仅在完成复核后更新上方界面基准。
- 每批记录 Next 文件、Noxus 落点、可复现操作和结果。离屏用 `make test-offscreen`，覆盖最小窗口 500×500、1100×650、默认 1150×750、宽屏、浅深色、拖动、弹层内外点击、Esc、重开和持久化。播放使用合成文件与零音量。再跑 `make build` 和 `git diff --check`。离屏无法证明的真实字形、动画观感、系统权限、云端写入和设备切换分开列为待验。
