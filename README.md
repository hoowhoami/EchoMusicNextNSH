# Noxus

以本地 EchoMusicNext 的桌面布局为基准，使用 Native Shell 0.10.0、TSX、原生 Tailwind 类和 Rust 实现。当前是可运行的桌面开发版，尚未覆盖 Next 全部功能。

## 运行

本机已在仓库的 `.local/nsh` 下准备 NSH。进入 Noxus 后执行 `make run`。其他机器需安装 [Native Shell 0.10.0](https://github.com/longbridge/nsh/releases/tag/v0.10.0)、Rust 及原生编译工具。当前验证环境为 macOS arm64，Rust 1.100.1。首次编译需要下载 Cargo 依赖并链接原生宿主。

## Rust 音频和音乐服务

Noxus 内含本地 EchoMusicNext 提交 `4c680708370114e85042339187f35aefce12782a` 的四个 Rust 库。构建不依赖同级仓库、Qt 或 Electron。保留源码、词典、音频依赖及上游许可证，见 [ext/echo](ext/echo)。

| 本地源码 | 在 Noxus 中的用途 |
| --- | --- |
| `ext/echo/crates/echo-audio` | 解码、设备输出、播放控制、倍速、均衡器、内嵌歌词和播放事件 |
| `ext/echo/crates/echo-api` | 发现、搜索、播放授权、歌词和登录请求 |
| `ext/echo/crates/echo-log` | 音频引擎及接口库共用的日志实现 |
| `ext/echo/crates/echo-opencc` | 歌词简繁转换及地区字形词典 |

`ext/noxus-native` 直接链接 Rust 库。NSH 从 `Player` 和 `Music` 的方法及 `JsObject` 结构体生成 TypeScript 声明。运行 `make check` 刷新 `.nsh/types/noxus-native.d.ts`。原生模块处理音源解析、任务调度和曲目切换，界面通过 `Player.load`、`Player.seek` 等方法调用。扩展服务使用 `Music.query` 的操作白名单，凭据留在 Rust 内。

## 窗口和共享组件

通用按钮、图标按钮、输入框和歌曲标签使用 [shadcn-nsh 0.21.0](https://github.com/aningdev/shadcn-nsh/tree/v0.21.0)。滑条沿用 shadcn 的主题和轨道填充，由 `nsh/base` 的 `Slider` 管理拖动状态，在拖动结束时提交数值。`src/ui/theme.ts` 负责同步明暗模式与主题色。上游许可及声明见 [docs/licenses/shadcn-nsh](docs/licenses/shadcn-nsh)。

普通弹层和播放队列共用 `src/ui/overlay.ts` 的关闭逻辑。在 macOS 上，应用在后台打开弹层后，其他应用中的点击会被忽略，直到本应用首次回到前台。点击窗口内的弹层外区域或按 Esc 仍可关闭弹层。

[原生图标组件 nsh-icon](https://github.com/native-shell/nsh-icon) 负责矢量绘制。`src/icons.ts` 按名称从 `nsh-icon-tabler` 导入所需图标，保留布局配置中的图标键。`src/ui/controls.tsx` 统一设置尺寸和颜色，按钮提供读屏名称。

上述模块已由 `nsh.lock` 锁定。首次添加或需要重新解析依赖时使用以下命令。

```sh
nsh add github:aningdev/shadcn-nsh
nsh add nsh-icon
nsh add nsh-icon-tabler
```

从 NSH 0.9 升级的工作区如遇到两个不同版本的 `Registry`，可移走生成文件 `.nsh/rust/Cargo.lock` 和 `.nsh/rust-describe/Cargo.lock`，再运行 `make check` 和 `make test`。保留项目的 `nsh.lock` 和 `ext/noxus-native/Cargo.lock`。

静态布局、间距及部分过渡使用 NSH 自带的 Tailwind `class` 和 `classList`，动态主题色与原生动画使用信号和 `style`。无需单独启动 CSS 编译器。标题栏任务按钮可以横向拖动，播放栏音质按钮与设置页共用音质选项，下次加载歌曲时应用。播放栏图标悬停变色并缩放。首页推荐和侧栏排序共用拖动逻辑，拖动中相邻行让位，松开落位后保存顺序。

| Next 对照文件（相对 modules/EchoMusic） | Noxus 实现 |
| --- | --- |
| App/Main.qml、Theme/Theme.qml、Theme/ThemeStore.cpp | App.tsx、src/ui/theme.ts |
| Controls 下的按钮、字段、标签、封面、滑条、弹层、排序行 | src/ui/controls.tsx、src/ui/OrderEditor.tsx、src/ui/reorder.ts、src/ui/motion.ts |
| Shell/Sidebar.qml、SidebarLayoutModel.cpp、TitleBar.qml | src/shell/Sidebar.tsx、TitleBar.tsx、src/layout.ts |
| Shell/PlayerBar.qml、Playback/PlaybackQueueDrawer.qml | src/shell/PlayerBar.tsx |
| Discovery/HomePage.qml、RecommendationCards.cpp、RecommendationConfigPopup.qml | src/discovery/Home.tsx、src/layout.ts、src/ui/OrderEditor.tsx |
| Discovery/RecommendationSongRow.qml | src/ui/SongRow.tsx |

首页右上角的加号打开“管理推荐”。支持拖动、增删、恢复默认和至少保留一项。侧栏的常用功能和我的音乐采用双列编辑，常用功能第一项是下次启动时打开的页面。左下角可以折叠侧栏、编辑分组顺序和显隐、打开设置或主题中心。默认歌单的显隐只影响本地侧栏。顶部更多菜单可以添加本地音乐，点击正在播放的封面查看歌词。

主播放页根据 Rust 解析的 LRC/KRC 时间轴跟随播放。KRC 当前行按字词起点着色，简繁转换保留可对齐的时间；字数变化时回退为整行高亮。小窗样式和逐字渐进填色仍待对齐。

## 验证

- `make check` 检查 Rust、TSX 和 Rust 格式。
- `make test` 运行 Rust 单元测试和 NSH 无窗口测试。
- `make test-macos` 在原生窗口验证布局和交互。启动首页会请求线上推荐。
- `make test-audio` 使用临时静音 WAV 和系统输出设备验证传输控制及结束事件，随后在 macOS 原生窗口以零音量验证内嵌歌词、OpenCC，以及独立的 24 秒静音样本配合 22 行本地 LRC 的滚动和双击跳转。
- `make test-catalog` 使用访客身份检查在线搜索，并打印歌词、授权和发现接口的结果。内容授权受账号和曲目限制。

## 当前边界

- 主题、布局、队列、进度、喜欢和历史由 Noxus 独立保存。扫码授权仅保留在 Rust 进程内。喜欢和历史目前只在本机生效。
- 已接入推荐、搜索、排行、歌单与专辑等浏览入口。首页部分特殊卡片仍共用普通歌曲行，完整的分组轮播、VIP 卡片及 FM 反馈未对齐。
- 提供文件选取、播放控制、队列、音效、Mini 和歌词窗口。播放页动画、逐字渐进填色、全局快捷键、扩展插件、识曲、一起听、投放以及云端歌单和云盘写操作尚未完整移植。未接通的入口禁用或不显示。
- 图标相关许可见 [nsh-icon Apache 2.0](docs/licenses/nsh-icon-APACHE.txt) 和 [Tabler Icons MIT](docs/licenses/tabler-icons-MIT.txt)。项目许可证见 [LICENSE](LICENSE)。
