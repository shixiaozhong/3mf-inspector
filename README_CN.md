<div align="center">
  <img src="resources/icon.png" alt="3MF Inspector" width="120" />
  <h1>3MF Inspector</h1>
  <p><em>看清、检查、对比 Snapmaker Orca、OrcaSlicer 和 Bambu Studio 3MF 项目的桌面工具</em></p>
  <p><a href="README.md">English</a> · 中文</p>
  <a href="https://github.com/shixiaozhong/3mf-inspector/actions/workflows/ci.yml"><img src="https://github.com/shixiaozhong/3mf-inspector/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/nsh-0.4.0-orange?style=flat-square" alt="nsh 0.4.0">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="License: Apache-2.0"></a>
</div>

<!-- 截图：放到 docs/images/ 后在这里引用，例如一个已切片项目的概览 -->

> 个人维护的非官方工具，与 Snapmaker、OrcaSlicer 项目、Bambu Lab 和 Creality 均无隶属关系，也未获得它们的认可。仓库里没有从这些软件导出或复制的文件：测试用的项目由仓库里的脚本生成，工具只读取你打开的 3MF 文件。

## 为什么

切片软件的 3MF 项目是一个 zip 包，里面是 XML、JSON 和图片：模型网格、几百项参数、各个盘以及盘上的对象、每个对象和零件自己的参数、缩略图，切片后还有切片结果。切片软件把它显示成一个场景，其余的都藏在背后。项目打印出来和预期不一样，或者两个版本不知道差在哪里时，答案就在这些文件里，分散在 `model_settings.config`、`project_settings.config`、`slice_info.config` 和模型文件中。

3MF Inspector 按 Snapmaker Orca 写入的方式读取项目，把内容摆在眼前：项目有什么问题、用什么打印、每一项参数以及哪些和系统预设不同、每个盘上的对象和零件、3MF 文件里的每个文件。两个项目可以逐个页签并排对比。工具从不写入 3MF。

## 快速开始

需要 [Rust](https://rustup.rs)（stable）和 [nsh](https://nsh.dev) 0.4.0 命令行工具（`curl -fsSL https://nsh.dev/install.sh | NSH_VERSION=v0.4.0 sh`）。

```bash
git clone https://github.com/shixiaozhong/3mf-inspector.git
cd 3mf-inspector
nsh run                                                   # 启动后把 .3mf 拖进窗口，或点「Open 3MF…」（⌘O）
INSPECT_3MF=project.3mf nsh run                           # 或者启动时直接打开一个文件
INSPECT_3MF=new.3mf INSPECT_3MF_COMPARE=old.3mf nsh run   # 或者打开 new.3mf 并和 old.3mf 对比
```

打包后的应用改用命令行参数：第一个 `.3mf` 打开，第二个用来对比。

<details>
<summary>不开界面，输出 JSON 报告</summary>

```bash
cargo run --release --example inspect -- project.3mf
```

</details>

<details>
<summary>打包成 macOS 应用</summary>

```bash
scripts/bundle-macos.sh             # 生成 target/release/package/3MF Inspector.app 和它的 zip
scripts/bundle-macos.sh --install   # 同时复制到 ~/Applications/
```

需要 macOS 14 或更高版本。本地使用的 ad-hoc 签名，不做公证：在别的 Mac 上要到「系统设置 › 隐私与安全性」里点「仍要打开」。在 Finder 里双击 `.3mf` 打开还没有做，可以把文件拖进窗口，或者用 `open -a "3MF Inspector" --args project.3mf`。

</details>

<details>
<summary>打包成 Windows 免安装 zip</summary>

在 Windows 上运行（只有 Windows 能把图标嵌进 exe）：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\package-windows.ps1
```

生成 `target\release\package\3mf-inspector-<版本>-windows-x64.zip`，解压到任意位置后运行 `3MF Inspector.exe`，不需要安装。exe 没有签名，SmartScreen 拦截时点「更多信息」→「仍要运行」。在资源管理器里对 `.3mf` 选「打开方式」并选这个 exe，就能直接打开。

</details>

`main` 上的每次 CI 也会打这两个包，作为该次运行的构建产物保留两周。

## 功能

- **先看问题**：概览最上面列出错误、警告和提示：缺少必需文件、`.rels` 和组件引用失效、盘指向不存在的对象或缩略图、耗材丝数量对不上、挤出机编号越界、修复过的网格、切片警告，以及 `different_settings_to_system` 列出了但参数里没有的键
- **概览**：按文件里的键名显示项目的关键元信息（标题、设计者、应用、格式版本、模型站 ID 和区域、来源、许可证）；打印信息（打印机、工艺、喷嘴、层高、对象、切片汇总）和耗材丝并排；然后是各个盘，带缩略图、对象、耗材丝颜色和切片结果，点一下就跳到它的对象
- **对象**：按盘分组的对象表格（耗材丝、零件、面数）；有多个零件的对象可以展开，显示每个零件（普通零件、负零件、修改器、支撑去除器、文字浮雕……）的耗材丝、自己的参数和网格修复
- **参数**：`project_settings.config` 的全部参数，多个词不分顺序搜索并高亮；列表逐项显示，长 G-code 折叠到前几行；和系统预设不同的键，以及在哪里不同（工艺、耗材丝、打印机）
- **文件**：3MF 文件里的每个文件，带类型、大小和压缩后大小，按文件夹排列、数字按数值排序；可以完整预览（图片，或带 XML/JSON 高亮和折叠的文本），支持查找、区分大小写和正则
- **对比两个项目**：对比状态覆盖每个页签，直到你停止。概览统计有差异的盘、对象和参数，并把两边的元信息、打印信息和耗材丝并排；对象页签按编号配对盘、按名字配对对象，列出差异，细到零件自己的参数，或对象换了盘；参数页签逐个键对比
- **最近的文件**：最近 10 个，在首页、File › Open Recent 和按钮旁的 ▾ 里，可以打开也可以用来对比；已被移走或删除的会标为找不到
- **中文和英文**：跟随系统语言，也可以用地球按钮（或 显示 › 语言）手动选择；外观可选浅色、深色、跟随系统；两者重启后都会保留

## 支持的文件

| 写入软件 | 读取内容 |
|---|---|
| Snapmaker Orca | 全部：结构以它的 `bbs_3mf.cpp` 为准 |
| OrcaSlicer、Bambu Studio、Creality Print | 和 Snapmaker Orca 共有的全部内容；会提示 Snapmaker Orca 打开时可能转换它们的参数 |
| 其他软件（PrusaSlicer、Cura……） | 列出 3MF 文件里的文件、读取几何并做 3MF 检查；窗口会说明盘、参数和切片结果不读取 |

## 平台

| 平台 | 桌面应用 | 打包 |
|---|---|---|
| macOS | ✅ | `.app` 和 zip（`scripts/bundle-macos.sh`） |
| Windows | ✅（CI） | 免安装 zip（`scripts/package-windows.ps1`） |
| Linux | — | — |

CI 在 macOS 和 Windows 上做检查、构建并跑全部测试，包括无头 UI 测试；Rust 解析器的检查也在 Linux 上跑。日常使用在 macOS 上。

## 使用

| 操作 | macOS | Windows |
|---|---|---|
| 打开 3MF | `⌘O` | `Ctrl+O` |
| 在文件预览里查找 | `⌘F` | `Ctrl+F` |
| 下一个 / 上一个匹配 | `⌘G` / `⇧⌘G`（或 Enter） | `Ctrl+G` / `Ctrl+Shift+G`（或 Enter） |

| 想对比 | 做法 |
|---|---|
| 同时打开两个文件对比 | 一起拖进窗口，或在首页点「Compare two files…」：修改时间较新的作为本文件，和较旧的对比 |
| 已打开的文件和另一个 | 「Compare with…」，或点它旁边的 ▾ 选最近的文件 |
| 某个最近的文件和另一个 | 在首页右键它 › Compare With |

## 设计原则

- **只读，不写**：3MF 只读打开，不修复、不保存
- **Snapmaker Orca 优先**：以它的 3MF 结构（`src/libslic3r/Format/bbs_3mf.cpp`）为准；Orca 系共用这套结构，其他切片软件按 3MF 标准读取，并明确告知
- **只报告，不猜**：每条检查都指出问题出在哪个文件、哪个键；文件没有设置的值就显示为未设置
- **用文件里的键名**：参数和元信息按文件里的键名显示，看到的就是能在切片软件或 3MF 文件里搜到的

## 常见问题

- **会修改我的 3MF 吗？** 不会，文件只被读取。
- **对比两个文件时，哪个是「本文件」？** 先打开的那个；一起拖入或一起选择的两个文件，修改时间较新的那个。它的那一列排在前面。
- **为什么 PrusaSlicer 项目不显示参数？** PrusaSlicer 用自己的格式保存参数，目前不读取；几何照样读取，3MF 文件里的文件也照样列出，它的配置文件可以在「文件」页签里预览。
- **会读取已切片项目的 G-code 吗？** 在「文件」页签里能看到并预览，切片结果来自 `slice_info.config`；读取 G-code 本身在计划中。
- **能打开多大的项目？** 36 MB 的模型解析约 0.4 秒。

## 开发

```bash
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
nsh check        # cargo check，然后 TSX 类型检查
nsh build        # 不应有警告
nsh test         # Rust 单元测试，然后无头 UI 测试（App.test.tsx）
python3 -I fixtures/generate.py --check   # 测试项目的内容和脚本生成的一致
```

```
src/
├── parser.rs        # 把 3MF 读成 Report（zip + 流式 XML）并做健康检查；不含界面代码
└── lib.rs           # TSX 引入的 Inspector 模块：打开、预览、图片、选择文件、最近文件的检查
ui/
├── types.ts         # 报告的 TypeScript 类型（与 parser.rs 保持一致）
├── controls.tsx     # 应用自己的控件，样式来自主题 token（nsh.json）
├── compare.ts       # 两个项目的差异
├── Recent.tsx       # 最近的文件：存储、首页列表和菜单
└── *.tsx            # 各页签：概览、对象、参数、文件，以及它们的对比视图
App.tsx              # 窗口、首页、标题栏和菜单栏
App.test.tsx         # 无头 UI 测试和单元测试
fixtures/            # 测试项目，全部由 generate.py 生成（每次生成的内容都相同）
examples/inspect.rs  # 输出 JSON 报告
scripts/             # macOS 和 Windows 打包，以及图标的绘制脚本
resources/icon.png   # 应用图标，由 scripts/icon.swift 绘制（swift scripts/icon.swift resources/icon.png）
```

测试项目由 `fixtures/generate.py` 用它自己的网格、参数和缩略图生成，脚本开头的说明写了每个文件的用途。[CI](.github/workflows/ci.yml) 在 Linux 上跑格式、clippy 和 Rust 测试，并检查测试项目的内容和脚本生成的一致（`--check` 逐个条目比较内容，不比较压缩后的字节，因为各平台的 zlib 压缩结果可能不同）；在 macOS 和 Windows 上跑 `nsh check`、`nsh build` 和 `nsh test`（Windows 上按 Git 的默认设置以 CRLF 检出）。

## 致谢

- [Snapmaker Orca](https://github.com/Snapmaker/OrcaSlicer) 和 [OrcaSlicer](https://github.com/SoftFever/OrcaSlicer)：本工具读取的 3MF 结构来自它们
- [nsh](https://nsh.dev)：应用所用的框架，以及它的 Coding Guides 和 Design Guides

## 许可证

Apache License 2.0，见 [LICENSE](LICENSE)。
