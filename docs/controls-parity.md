# 基础组件和业务卡片对照

按本地 EchoMusicNext 的实际调用关系检查，界面版本见[页面清单](next-parity.md)。上游路径相对 `modules/EchoMusic`。只有写明场景的尺寸和手势有离屏用例。清单覆盖数用于发现新文件，不表示视觉还原度。NSH 离屏模式没有窗口像素，无法验证字形、阴影、封面解码和逐帧观感。

## 跨页面组件

| Next 基准 | Noxus 使用方 | 离屏检查和差异 |
| --- | --- | --- |
| Music/SongListGeometry、SongListHeader、SongRow | [SongTable](../src/ui/SongTable.tsx)，用于搜索、历史、喜欢、歌单、专辑、歌手、云盘和发现详情 | 行高 60，序号宽至少 40，封面 46。歌手在歌名下方。MV、评论、喜欢按钮宽 28，常规间隔 6。专辑宽 142，时长宽 68。搜索页不足 768 隐藏专辑。历史保留直接移除按钮。 |
| Music/SongDetailHeader、SongCatalogView | [LibraryPage](../src/ui/LibraryPage.tsx)、[ThemedCover](../src/ui/ThemedCover.tsx) | 页头从 176 收到 56，封面 150 收到 32。工具行高 56，排序行高 44。新歌和推荐详情隐藏排序，首行从 232 起。排行榜可展开简介和更换榜单，历史日期切换重置筛选。 |
| Cloud/CloudPage | [CloudCapacity](../src/ui/CloudCapacity.tsx) | 宽度上限 232，轨道高 4。优先用总量减剩余量，没有剩余量时使用接口已用值。隐藏未知容量和折叠状态，上传和删除待接。 |
| Controls/EchoPageState | [Page](../src/ui/Page.tsx)、[Directory](../src/discovery/Directory.tsx)、[Explore](../src/discovery/Explore.tsx) | 按导航记录隔离状态，等待列表布局后恢复。验证单曲、歌手、歌单分类和新碟回退。搜索重新拉取首页数据，跨多页深处的定位仍需补齐。 |

## 播放、加载和偏好设置

对照 EchoMusicNext `ad1db196`，尺寸单位为逻辑点。[加载指示器](../src/ui/Spinner.tsx)按入口选择图形，开启减少动态效果时保留静态图形。

| 入口 | 图形与尺寸 |
| --- | --- |
| 播放栏 | 38 点播放按钮使用 20 点圆角播放、暂停图标。加载时换成 16 点圆弧，线宽 2，800 毫秒一圈。 |
| 歌曲列表、队列、侧栏歌单和推荐封面 | 使用 `loader-2` 圆弧，900 毫秒一圈。列表、队列和侧栏 14，普通及分组推荐 18，精选和 VIP 16。 |
| 概念免费听 | 首次加载 24，播放 26，追加 16。追加时保留下一首按钮的位置。 |
| 通用加载 | 带底环的指示器每圈 800 毫秒。验证和图片预览 28，登录二维码 26，私人 FM、分页和评论 18，普通操作按钮 16。 |
| 偏好设置 | 界面与外观的四个下拉框均宽 180，Next 的深浅色模式单独使用 144。开关保留 44 × 24 和紧凑型 36 × 20，不随同排文字压缩。小窗分类宽度随字号调整，水平滚动按实际宽度步进。 |

macOS 原生宿主截图核对了播放、暂停、加载和减少动态效果，以及宽度 1150、620、500 下的设置界面。离屏测试另检查加载前后的图标、指示器居中、选项对齐和 150% 字号下的开关尺寸。

## 歌单、歌手和专辑详情

本地基准为 `Music/SongDetailHeader.qml` 与三个业务目录下的 DetailHeader 和 DetailPage。[详情页头](../src/details/Header.tsx)、[分区](../src/details/DetailPage.tsx) 和 [操作及弹层](../src/details/Dialogs.tsx) 使用同一套页面滚动位置。尺寸单位为逻辑点。

| 核对项 | 实现和验证范围 |
| --- | --- |
| 展开和吸顶 | 920 宽下，左右留 24，主图距顶部 10，标题从 x=194 起，操作行从 y=124 起。页头 176→56，主图 150→32，间隔 20→12，标题字号 24→17.5。进度 72% 时切换为右侧操作。标题、标签和列头均在列表上方，歌曲首行从 y=276 起。 |
| 标题与类型 | [DetailTitle](../src/ui/DetailTitle.tsx) 供私人 FM、资料库、推荐、排行榜、歌单、专辑和歌手等页头使用。类型标签靠右，标题与标签之间保留 12，长标题截断。标签淡出期间留位。 |
| 详情选项卡 | 56 高的行中，36 高的选项框垂直居中。标题底部距框底 4，数字距标题 3，中心上移 1。按当前字体最宽数字预留四位，未知时留空，零值可见，超宽等比缩小。16×3 指示条对齐标题中心。用 [TitleFixture](../tests/TitleFixture.tsx) 核对长短标题、异步计数、125% 字体和窄窗选择。 |
| 指针留在上方 | [滚轮处理](../src/ui/pageWheel.ts) 区分按点和按行输入，保留未回报的小数位移。测试按点、滚动反向、鼠标动画打断、从页头到列表再返回。920×380 测试窗口内固定指针往返 32 次，逐步核对首行和页头。按行测试使用可控时钟。 |
| 歌单 | 点开介绍、无效歌曲说明、收藏及取消、评论追加、返回后保持折叠。另测自建歌单编辑、拖动排序、移除和删除确认。大文件编号按字符串传递，隐藏条目保留位置。 |
| 歌手 | 歌曲与专辑有独立的筛选和排序。920 宽时专辑卡宽 203，首行 y=248。600 宽时头像 102，动作行排在下面，排序框宽 88。热词区随列表收起，按可用宽度取 7、5 或 3 列。 |
| 专辑和有声 | 署名可进入歌手页，普通专辑支持静音循环动态封面及静态回退，收起或减少动态效果时关闭视频。测了介绍、评论失败重试、节目数据，深色模式下重复经过吸顶切换点。 |
| 仍需实机核对 | NSH 无窗口用例不能验证真实设备惯性、帧时间、字形和动态封面解码。详情服务使用模拟数据，真实账号写入、长列表返回到未载入页、完整评论互动另行验收。 |

## 首页逐项核对

对照 `Discovery/HomePage.qml`、`RecommendationPanel.qml` 和 `PersonalFmRecommendation.qml`。下表的尺寸均为逻辑点，动画时间来自源码。离屏用例检查布局、命中和交互结果。

| 项目 | Next 与当前实现 | 验证与余项 |
| --- | --- | --- |
| 页头和滚动位置 | [Home](../src/discovery/Home.tsx) 页头高 108，随内容滚动。外边距 24，卡片内边距 16，段间距 32，底部 24。返回时按卡片标识和偏移定位。 | 从 VIP 的更多页返回，再切到单列，检查同一卡片纵向位置。返回顶部后首段回到页头下方。 |
| 管理推荐 | [OrderEditor](../src/ui/OrderEditor.tsx) 的虚线按钮宽高 36。弹层宽 520，距按钮底部 8，右侧和下方各留 12。行高 42，间距 6。 | 点击透明角、拖动、增删、最后一项禁删、恢复、窗口变高与变矮、关闭后立即重开。 |
| 推荐标题 | 每日、风格、3014 才显示说明。标题和操作区测宽后给说明留 120，风格筛选留 168。放不下时说明另起一行。 | 窄屏风格标题从 28 变为 64。内宽 652 为歌曲单双列分界。 |
| 推荐偏好 | [OptionPicker](../src/ui/OptionPicker.tsx) 使用 500 宽的分组弹窗，分段选择器高 44。勾选跨组保留，完成或 Esc 关闭。 | 检查切换分组、请求返回后仍在当前组、键盘左右切换、深色背景和减少动态效果。 |
| 加载占位 | [RecommendationSkeleton](../src/discovery/RecommendationSkeleton.tsx) 分普通歌曲、分组、小众和 VIP。视口外仅保留高度。 | 920 宽页面的四种预览高度依次为 252、240、240、322。用延迟返回的本地数据检查加载前后各段高度和起点。 |
| 私人 FM | [PersonalFm](../src/discovery/PersonalFm.tsx) 游客提示区高 96，登录后展示 256 高预览。海报 248，唱片 176，间距 28，紧凑分段栏 32。内宽小于 460 时歌曲范围换行。 | 离屏样例检查红心、小众模式、切换范围、换一批和窄屏隐藏放不下的唱片。Rust 单测核对请求动作。旋转、回正和新唱片入场已接入，旧唱片退出、跨槽连续移动、真实图片和播放反馈仍需补验。 |

## 先从页面看卡片

| 实际入口与 Next 文件 | Noxus 实现 | 本轮检查与差异 |
| --- | --- | --- |
| 首页常规歌曲 `Discovery/RecommendationPanel.qml`、`Discovery/RecommendationSongRow.qml` | [SongCard](../src/ui/SongCard.tsx)、[Home](../src/discovery/Home.tsx) | 内宽达到 652 时双列。82 高，行距 2，列距 12。悬停封面显示播放层，双击整行播放，右键复制原曲。保留推荐人、理由和喜欢按钮。大字下封面跟随文字增高、付费标签和概念免费听的专用播放逻辑仍有差异。 |
| 首页分组 `Discovery/RecommendationGroupCard.qml`、`Discovery/RecommendationFeatureSong.qml`、`Discovery/RecommendationVipSong.qml` | [Recommendations](../src/discovery/Recommendations.tsx) | 整组悬停显示直径 40 的播放按钮，小众和 VIP 使用 36 的圆角按钮。测了分组选择、预览、步进、拖动、播放层居中和尺寸。曲风盲盒和 VIP 唱片套的材质、文字行距还需图像比较。 |
| 首页独立定义 `Discovery/HomeSongCard.qml`、`Discovery/HomeFeatureCard.qml` | 未单独移植 | 本地首页常规歌曲的委托实际加载 RecommendationSongRow。不能把此处 62 高的另一套定义当成首页 82 高的行。 |
| 歌单和新碟 `Discovery/PlaylistCollectionSection.qml`、`Music/ContentCard.qml` | [Explore](../src/discovery/Explore.tsx)、[ContentCard](../src/ui/ContentCard.tsx) | 推荐、编辑精选、新碟上架各自横滚。920 宽内容区下封面 195，卡高 265，间隔 20。验证分类与地区切换、进入详情和回退。推荐类型使用下拉选择，地区使用分组选项。 |
| 搜索歌单、专辑、有声、歌手和 MV `Music/ContentGrid.qml` | [Catalog](../src/discovery/Catalog.tsx)、[ContentCard](../src/ui/ContentCard.tsx) | 预留 4 上浮空间，文字和命中区固定。方形封面、1.78 视频、82% 头像上限 180。测了创建者、歌曲数、出版日期、集数、时长和圆角命中。加载时的骨架覆盖和媒体详情仍有差异。 |
| 歌手目录 `Music/ArtistDirectory.qml`、`Music/ArtistDirectoryAvatar.qml` | [Directory](../src/discovery/Directory.tsx) | 整宽圆形头像、12 间隔、16 号单行姓名。920 宽时直径 203，卡高 247。测了字母、性别、类型、吸顶及从歌手详情返回。混合文字目录仍待核对。 |
| 续播和用户 `Music/ResumeCard.qml`、`Favorites/FavoriteUserCard.qml`、`Profile/PreferenceCard.qml` | 未接 | 需接续播进度、收藏用户资料及个人偏好。 |
| 播放扩展 `Playback/DspInstalledProviderCard.qml`、`Playback/DspProviderControlCard.qml`、`Playback/LyricSkinCard.qml`、`Playback/PlaybackEffectCard.qml` | 未接 | 已有均衡器和歌词窗口。仍缺对应卡片、安装状态、切换与操作入口。 |
| 主题、插件和房间 `Themes/ThemeCatalogCard.qml`、`Plugins/PluginCard.qml`、`ListenTogether/ListenRoomCard.qml` | 未接 | 依赖主题目录、插件服务和一起听房间。 |

## Controls 对照

“共用”表示至少两个入口使用同一实现。“部分”表示有相近能力，表中列出还缺的行为。“未接”表示没有对应的完整入口。NSH 自带能力按实际用途归类。

| 分组 | Next 控件 | 状态与实现 | 验证或缺口 |
| --- | --- | --- | --- |
| 页面滚动 | `EchoPageScrollBar`、`EchoPopupScrollBar`、`EchoScrollBar` | 共用 [ScrollBar.tsx](../src/ui/ScrollBar.tsx) | 12 宽区域，右留 2，滑块 4 到 8。离屏拖动搜索和队列，检查贴边。尚未逐个弹窗量距。 |
| 吸顶与返回 | `EchoPageScrollContainer`、`EchoPageStickyHeader`、`EchoBackToTop` | 共用 [Page.tsx](../src/ui/Page.tsx) | 搜索、资料库、歌手和分类页共用滚动控制。超过 300 显示返回顶部，进出各 120 毫秒，按下缩至 96%。首页已支持返回定位，其他路由和无障碍焦点恢复待补。 |
| 虚拟化 | `EchoBoundedListView`、`EchoViewPoolGuard`、`EchoVirtualGridSection`、`EchoListPositioning`、`EchoScrollLoadMore` | 共用 [dataWindow.ts](../src/ui/dataWindow.ts)、[CardGrid.tsx](../src/ui/CardGrid.tsx)、[SongTable.tsx](../src/ui/SongTable.tsx) | NSH List 上报可见项，SQLite 补齐窗口，分页保留重叠内容。已验网格深跳、变列和半行。仍需检查缩放、长列表图像回收和内存。 |
| 轮播 | `EchoCarouselView` | 共用 [Carousel.tsx](../src/ui/Carousel.tsx) | 首页和推荐歌单共用按需读取、横向拖动、方向键、落点和 240 毫秒吸附。滚出页面可见区后释放预览，回滚恢复原位置。箭头 40 × 48。NSH 右侧滚动条会截获按钮中心的点击，两边各内移 4，箭头离内容 4。还需实际触控板对照。 |
| 排序 | `EchoListReorder`、`EchoReorderRow`、`EchoListInsertMotion` | 部分 [reorder.ts](../src/ui/reorder.ts) | 首页、侧栏、队列拖动让位、边缘滚动和撤销有回归用例。列表首屏逐项进场仍缺。 |
| 歌曲定位 | `SongLocateButton`、`EchoListPositioning` | 共用 [controls.tsx](../src/ui/controls.tsx)、[SongTable.tsx](../src/ui/SongTable.tsx) | 按钮 36 × 36，图标 18，圆角 6，底色透明度依次为常态 5%、悬停 10%、按下 14%。搜索页无当前曲或无结果时禁用。歌曲行完整可见则不移动，吸顶遮挡或离屏时居中。队列保留 28 点按钮，筛选中定位会退出筛选。 |
| 普通按钮 | `EchoActionBackground`、`EchoActionButton`、`EchoButton`、`EchoButtonContent`、`EchoControlContent`、`EchoControlSize`、`EchoSoftButton`、`EchoIconButton`、`EchoNavigationButton`、`EchoCardButton` | 共用 [controls.tsx](../src/ui/controls.tsx) | shadcn-nsh 按钮和 nsh-icon。尺寸、禁用、选中、悬停和按压。普通按钮与每个导航入口的键盘焦点仍需比对。 |
| 播放按钮 | `EchoPlayPauseIcon`、`EchoPlaybackButton`、`EchoProgressBusyOverlay` | 部分 [SongCard.tsx](../src/ui/SongCard.tsx) | [播放栏](../src/ui/controls.tsx) 双图标共用 180 毫秒淡化和缩放，加载时显示圆弧，首次恢复跳过过渡。列表、队列、推荐卡片共用加载指示器。 |
| 滑块 | `EchoSlider`、`EchoThemeAppearanceRange` | 部分 [ProgressBar.tsx](../src/ui/ProgressBar.tsx) | 播放条与播放页共用按压、拖动、取消和键盘步进。音量、倍速和均衡器使用 controls.Range。音量按 100% 分隔标准段和增益段，倍速预设支持小数。外观范围未接。 |
| 文字与计数 | `EchoTextLine`、`EchoTextTagRow`、`EchoCountLabel`、`EchoBadge`、`EchoTag`、`EchoLabelSurface`、`EchoStatusDot`、`EchoSelectionBadge` | 部分 [controls.tsx](../src/ui/controls.tsx) | 标题、固定计数槽、单行标签和截断。缺字形基线校正、多种状态点与完整标签流式布局。 |
| 标签与筛选 | `EchoDetailTabs`、`EchoTabBar`、`EchoFilterButton`、`EchoOptionPicker`、`EchoSelect`、`EchoSelectOption` | 部分 [DetailTabs.tsx](../src/ui/DetailTabs.tsx) | 搜索、历史、新歌和已购共用 240 毫秒指示条。数字与标题间隔 3，保留四位宽度，指示条对准标题中心，支持焦点内方向键切换。目录、歌单和首页复用 OptionPicker。分组和私人 FM 共用 [Tabs](../src/ui/Surface.tsx)，指示块移动 180 毫秒。推荐歌单、每日和榜单使用 [Select](../src/ui/Select.tsx)，已验证嵌套弹层内方向键选择与逐层退出。 |
| 文本输入 | `EchoInputBackground`、`EchoTextField`、`EchoTextCursor`、`EchoTextEditingMenu` | 部分 [controls.tsx](../src/ui/controls.tsx) | Field 使用 NSH 基础输入框，外层统一显示焦点底色，保留输入法合成、清空、回车和联想。系统编辑菜单与光标颜色待核。 |
| 其他输入 | `EchoTextArea`、`EchoTextDialog`、`EchoSpinBox`、`EchoSendButton`、`EchoColorPicker`、`EchoColorPickerDialog` | 部分 [PopupControls.tsx](../src/shell/PopupControls.tsx) | 定时分钟数支持输入、按住步进、方向键、提交和撤销。多行输入、发送、拾色与编辑弹窗未接。 |
| 切换与日期 | `EchoCheckBox`、`EchoSwitch`、`EchoDatePicker` | 部分 [BatchDrawer.tsx](../src/ui/BatchDrawer.tsx) | 多选、设置开关和每日推荐的历史日期选择。[PopupSwitch](../src/shell/PopupControls.tsx) 用于定时、AB 循环与音效，提供 44 × 24 和 36 × 20 两种尺寸。未实现通用日历。 |
| 图片 | `EchoCover`、`EchoCoverPreviewButton`、`EchoImagePreview`、`EchoRoundedImage`、`EchoRoundedHitMask`、`EchoRoundedRect` | 共用 [coverSource.tsx](../src/ui/coverSource.tsx) 和 [ImagePreview.tsx](../src/ui/ImagePreview.tsx) | 封面、头像、网格和侧栏按可见范围加载。已测离屏与后台回收、复用时的迟到回调、透明角、拖动缩放与 Esc。照片墙、动态图及真机解码待验。 |
| 基础绘制 | `EchoIcon`、`EchoDashedFrame`、`EchoDivider`、`EchoSurfaceShadow` | 部分 [controls.tsx](../src/ui/controls.tsx) | nsh-icon、虚线边框、分隔和弹层阴影。需实机逐项测描边和模糊。 |
| 弹层 | `EchoAnchoredPopup`、`EchoPopupArrow`、`EchoPopupContentClip`、`EchoPopupCoordinator`、`EchoPopupLifecycle`、`EchoPopupLoader`、`EchoPopupMotion`、`EchoPopupSurface`、`EchoFloatingSurface` | 部分 [overlay.ts](../src/ui/overlay.ts) | [标题栏和播放器](../src/shell/ShellPopup.tsx) 使用无边框锚定弹层、双层阴影、8 点间隔和 12 点边界。[搜索建议](../src/discovery/SearchBox.tsx) 保留面板细边线，复用弹层动效，进入 180 毫秒，退出 120 毫秒。管理推荐与选项弹层使用 [Dialog](../src/ui/Surface.tsx)，180 毫秒进入，140 毫秒退出。关闭时停止接收输入，重开取消上次退出。其他弹层的箭头、裁剪与嵌套焦点待核对。 |
| 抽屉与对话框 | `EchoDrawer`、`EchoDrawerHeader`、`EchoDialog`、`EchoDialogCloseButton`、`EchoPopconfirm` | 部分 [controls.tsx](../src/ui/controls.tsx) | 历史移除、批量选择和队列。仍缺统一弹窗角色、确认位置及焦点归还。 |
| 菜单与提示 | `EchoMenu`、`EchoMenuEntry`、`EchoMenuSeparator`、`EchoToolTip`、`EchoToolTipPopup` | 部分 [songMenu.ts](../src/ui/songMenu.ts) | 歌曲右键使用 NSH 原生菜单，图标提示复用 Hint。菜单视觉和多屏避让仍待核。 |
| 文件 | `EchoFileDialogLoader`、`EchoFolderDialogLoader` | 部分 | 本地音乐使用系统文件选择。缺目录对话框与统一的回退处理。 |
| 加载和错误 | `EchoAsyncContent`、`EchoContentLoader`、`EchoLoadError`、`EchoErrorCopyButton`、`EchoSpinner`、`EchoSkeleton`、`EchoSkeletonAnimation` | 部分 [Library.tsx](../src/ui/Library.tsx) | 共用 Status，首页和发现使用骨架。歌曲列表冷行使用静态占位，首屏仍使用 shadcn 动画，未对齐 Next 的 1350 毫秒扫光。缺错误详情复制和统一保留旧内容策略。 |
| 动效 | `EchoMotionScope`、`EchoEnter`、`EchoSlideMotion`、`EchoRollingNumber`、`EchoRoutePresentation` | 部分 [motion.ts](../src/ui/motion.ts) | 默认路由切换时释放旧页面，220 毫秒淡入新页面。标签快速反向延续当前指示条轮廓。尚缺统一停用策略、数字滚动与插件自定义转场。 |
| 窗口 | `EchoWindowDragArea` | 部分 | 标题栏使用 NSH 原生拖动区。不同平台标题栏需分别验证。 |
| 未接主题 | `EchoAppearanceSettingsDialog`、`EchoGlassButton`、`EchoGlassSurface`、`EchoLiquidGlass`、`EchoThemePaletteGallery`、`EchoThemeStandardSettings` | 未接 | 有浅深主题和强调色，缺材质、外观弹层和主题预览。 |
| 未接业务 | `EchoArtistLinks`、`EchoLegalSection` | 未接 | 需要逐个歌手命中、链接导航和协议分区。 |
| 动态布局 | `EchoUiAnchorPadding`、`EchoUiColumn`、`EchoUiColumnHeader`、`EchoUiControlContentVisibility`、`EchoUiGrid`、`EchoUiMenuProjection`、`EchoUiNativeStyle`、`EchoUiPart`、`EchoUiPartHost`、`EchoUiRegion`、`EchoUiRow` | 未接 | 当前使用 NSH 布局和 Tailwind。尚无 Next 动态区域、部件和菜单投影协议。 |


## Controls 底层支持

下表记录控件所依赖的 Qt 实现，以文件名为索引。C++ 源文件和仅含头文件的类型分别计入一次。NSH 和 Rust 要按使用场景验证对应能力。

| 分组 | 原生实现 | 现有行为与待核对项 |
| --- | --- | --- |
| 滚动与定位 | `EchoWheelForwarder.cpp`、`EchoWheelScroll.cpp`、`EchoPageScrollMetrics.cpp`、`EchoPagePresentation.cpp`、`EchoPageState.cpp` | 部分。NSH 转发页头滚轮，精确设备沿用原始位移。普通鼠标按 NSH 回报行数每行 24 点，120 毫秒 OutCubic 滚动，同向累积，换向从当前已发出的位置接续。路由锚点未统一。 |
| 图文度量 | `EchoTextInkMetrics.cpp`、`EchoTextPresentation.cpp`、`EchoPixelSnap.cpp`、`EchoImageMetrics.cpp` | 部分。封面长边按物理像素向上取整到 32 的倍数，再选取 100、150、240、400、800 或 1600 像素规格。排版依赖 NSH，需对照中英文字体、缩放、行高和真实字形。 |
| 窗口与输入 | `EchoActionCursor.cpp`、`EchoInputFocus.cpp`、`EchoItemObserver.cpp`、`EchoItemTranslation.cpp`、`EchoWindowCaption.h` | 部分。指针、焦点和布局由 NSH 提供，尚未按平台检查标题栏和焦点顺序。 |
| 弹层宿主 | `EchoPopupAnchor.cpp`、`EchoPopupContentRegion.cpp`、`EchoPopupDismissGuard.cpp`、`EchoHintPopup.cpp`、`EchoFileDialog.cpp` | 部分。使用 Overlay、Tooltip、系统选择器及后台关闭保护。多屏锚点和嵌套弹层仍需验收。 |
| 图像与动效 | `EchoBackdropRoot.cpp`、`EchoColorValue.cpp`、`EchoCoverRegistry.cpp`、`BarCoverProvider.cpp`、`EchoSkeletonSweep.cpp`、`EchoDashedFrameSurface.cpp`、`EchoEffectOwnership.cpp`、`EchoIconSource.cpp`、`EchoLyricEffectRegistry.cpp`、`QuickAnimationDriver.cpp` | 部分。播放栏请求 800 像素、全屏歌词请求 1600 像素。共用 NSH 图片缓存和离屏解绑逻辑。多个骨架共享的扫光图层与特效注册待补。 |
| 列表与菜单 | `EchoErrorReport.cpp`、`EchoQueuedNotice.h`、`EchoSelectModel.cpp`、`EchoSongMenuRegistry.cpp` | 部分。原生歌曲菜单和提示已有入口，待补错误报告、菜单注册和选择模型。 |
| 布局契约 | `EchoUiAnchorGroup.cpp`、`EchoUiColumnGroup.cpp`、`EchoUiContentFactory.cpp`、`EchoUiControlContentFactory.cpp`、`EchoUiLayout.cpp`、`EchoUiNativeContract.cpp`、`EchoUiPartRegistration.cpp`、`EchoUiPartRegistry.cpp`、`EchoUiPresentation.cpp`、`EchoUiScope.cpp`、`EchoUiStructure.cpp` | 未接。需核对可编辑区域、部件创建和销毁。 |
| 模型与扩展 | `EchoUiExtensionModel.cpp`、`EchoUiFocusLease.cpp`、`EchoUiFocusOrder.cpp`、`EchoUiIndexSet.h`、`EchoUiInspectorProbe.cpp`、`EchoUiModelAdapter.cpp`、`EchoUiModelCell.cpp`、`EchoUiModelOrder.cpp`、`EchoUiPropertyRelay.cpp`、`EchoUiSelectionModel.cpp`、`EchoUiValue.cpp`、`EchoUiValueModel.cpp` | 未接。需核对扩展模型、焦点租约和编辑操作。 |
