# Ichinose Miku · Personal Editorial Site (`hayNeko`)

一份关于**代码、物理与二次元（初音未来）**的个人杂志风静态站点与交互实验合集。

站点采用**纯原生前端实现**（无打包构建、无框架依赖，仅本地内置 Three.js 与 KaTeX），外观以**日式编辑排版 × 瑞士 12 栏网格 × 四色叠印油墨**为核心语言，内部承载了可交互 Shell 终端、65 个 HKDSE 物理虚拟实验、自研 32 位虚拟机与完整 i486DX 个人电脑模拟器、两款 3D 游戏、三台街机小游戏、SVG 矢量重绘工坊以及多市场模拟交易平台等模块。

> 历史版本完整归档于 [`archive/`](./archive/README.md)：包含最早的 `dsh://terminal` 原型（`archive/dsh-terminal/`）以及 2026 杂志改版前的 ASCII 字符网格终端风快照（`archive/web-v5-terminal-20260128-01/`）。

---

## 本地运行

主站路由片段（`views/*.html`）、多语言包（`i18n/*.json`）与汇编示例（`asmdemo/*.asm`）均依赖 `fetch`，**必须通过本地 HTTP 服务器打开**，直接双击 `index.html`（`file://`）会被浏览器拦截。

**方式一：双击仓库根目录的 `serve.cmd`**（自动启动本地服务并打开浏览器）：

```text
http://127.0.0.1:8123/
```

**方式二：命令行手动启动**（若 Windows 机器上 `8123` 处于系统保留端口段，可换用 `8124` 或 `8137` 等任意空闲端口）：

```bash
python -m http.server 8123 --bind 127.0.0.1
# 或
npx serve .
```

> 运行期间请保持服务器窗口开启；关闭后点击未缓存的新路由或独立实验页会报 `ERR_CONNECTION_REFUSED`。
> 部分完全自包含的独立子应用（如 `i486/index.html`、`stock-sim/index.html`、`money-tracker/index.html`）不依赖运行时 `fetch`，也可直接通过 `file://` 离线打开。

历史原型仍可单独预览：

```bash
python -m http.server 8125 --directory archive/dsh-terminal
```

---

## 站点地图

### 主站 SPA 路由（`scripts/router.js`）

主站入口为 [`index.html`](./index.html)，采用 Hash 路由与无刷新片段切换：

| 路由 | 虚拟路径 | 视图文件 | 内容说明 |
| --- | --- | --- | --- |
| `#/home` | `~/home` | `views/home.html` | 杂志扉页跨页（6 幅主视觉切换）、零偏移分类目次、10 幅初音精选图版架、版面实时调谐台与版权页 |
| `#/terminal` | `~/terminal` | `views/terminal.html` | `itnsmk-sh 1.0` 交互终端（命令补全、历史记录、内置工具链与快捷命令条） |
| `#/storage` | `~/storage` | `views/storage.html` | 资源档案馆（含可用下载项与保留记录的失效条目；旧路径 `pages/storage-list.html` 自动重定向至此） |
| `#/labs` | `~/labs` | `views/labs.html` | 实验室总目录：Arch32S 虚拟机、4 个基础物理模拟、DSE 物理五章实验、i486DX 模拟器、林间小屋 3D 与参考文档 |
| `#/labs-vm` | `~/labs/vm` | `views/labs-vm.html` | Hayneko_Arch32S 网页端图形调试器（反汇编、寄存器、栈、内存转储、256×256 屏幕与内置 `vm` 终端） |
| `#/games` | `~/games` | `views/games.html` | 游戏厅：3D 入口卡片 + 内置三款机台（俄罗斯方块 / Block Blast / 函数球打砖块） |
| `#/range` | `~/range` | `views/cs-range/index.html` | **Dust Range**：CS2 风格 3D 单人 5v5 爆破与靶场（`de_dust2` 布局） |
| `#/horizon` | `~/horizon` | `views/horizon/index.html` | **Ichinose Horizon — Nagisa Coast**：黄金时刻日式海岸 3D 开放世界赛车 |
| `#/links` | `~/links` | `views/links.html` | 友情链接与个人外部入口（GitHub / Instagram / 邮箱） |

### 独立页面与仓库子项目

以下页面在主站目次/实验室以新标签页打开，或作为独立工程存放于仓库中：

| 路径 | 名称 | 说明 | 详细文档 |
| --- | --- | --- | --- |
| `pages/labs/dse-physics/` | DSE 物理虚拟实验室 | HKDSE 物理必修全五章，**65 个互动实验**（含 **8 个 3D 场景**）与 **28 组 KaTeX 公式表** | [`docs/dse-physics-defects.md`](./docs/dse-physics-defects.md) |
| `pages/labs/phy-default/` | 力与运动模拟 | 受力、速度与加速度实时可视化 | — |
| `pages/labs/phy-ntlaw2/` | 牛顿第二定律模拟 | 质量、合力与 `F = ma` 动态演示 | — |
| `pages/labs/phy-lens/` | 透镜成像模拟 | 拖动光源与焦点，实时追踪光路与虚实像 | — |
| `pages/labs/phy-wave/` | 水波实验 | 点/条状波源、障碍物与折射介质，实时计算 λ / f / v | — |
| `pages/forest-cabin.html` | 林间小屋（3D） | 手工构建的 WebGL 松林木屋场景，支持暮色/夜晚/清晨切换、雾气与萤火虫 | — |
| `i486/index.html`<br>`i486/dos.html` | i486DX 个人电脑模拟器 | 完整 80486DX 硬件模型、自写 64 KB BIOS 2.00、HYFS 磁盘、16 位 HY486 Shell、**HYN32 32 位微内核**、NASM 风格汇编 IDE 与 CP437 DOS 控制台 | [`i486/README.md`](./i486/README.md) |
| `views/miku-svg.html` | Miku SVG 重绘工坊 | 以共享边界平面拓扑重绘 `image_mk.jpg`（8 层 / 69 步 / 602 条三次贝塞尔 / 5 组渐变），支持分步播放、2.8× 同步放大、叠图对比与代码检视 | — |
| `stock-sim/index.html` | STX 全球多市场模拟交易平台 | 离线多市场金融终端：10 股指 + 27 个股、11 外汇、5 加密货币，20 年合成历史、新闻催化、最高 100× 全仓杠杆与逐 tick 爆仓 | [`stock-sim/README.md`](./stock-sim/README.md) |
| `money-tracker/index.html` | 财产簿 | 本地优先个人资产与收支记账应用，支持 CNY / HKD 双币折算、手写 SVG 走势图与 JSON / CSV 导入导出 | [`money-tracker/README.md`](./money-tracker/README.md) |
| `HaynekoArch32VM_python/`<br>`asmdemo/` | Arch32S Python 参考实现与汇编集 | `vm.py` 模拟器、`as.py` 汇编器、`dbg.py` PyQt5 调试器，以及与网页版共用的 10 份 `.asm` 示例 | [`HaynekoArch32VM_python/README.md`](./HaynekoArch32VM_python/README.md)<br>[`asmdemo/README.md`](./asmdemo/README.md) |
| `mv/`<br>`world_execute_me_delivery/` | *world.execute(me);* 音乐动画 CG | 纯代码生成的 3 分 28 秒 1080p 84 镜头动画管线（Node + `@napi-rs/canvas` + ffmpeg）与逐帧解析页 | [`mv/README.md`](./mv/README.md) |
| `editorial-ui-demo/` | Editorial UI 样本页 | 杂志视觉系统、动效曲线与交互控件的独立展示样刊 | — |
| `song/` | 音频与歌词素材 | `新しい朝へ.mp3`（138 BPM）与对应歌词 `lyrics.txt` | — |

---

## 视觉与交互设计系统

主站于 2026 年 12 月重构为**编辑出版物风格**（`styles/tokens.css`、`base.css`、`components.css`、`dock.css`、`pages.css`、`motion.css`）：

### 版次、油墨与排版

- **双版次主题（`data-theme`）**：
  - **日读象牙暖纸版（`light`，默认）**：纸底 `#faf8f3` / `#f4f0e8`，墨字 `#12100e`；
  - **夜读墨底版（`dark`）**：深炭纸底 `#13161d` / `#171a22`，暖白墨字 `#f4f1ea`。
  - 切换时触发全屏四色斜带擦除转场（`Motion.themeWipe`），状态持久化于 `localStorage`（`hayneko.theme.v6`）。
- **四大主题油墨色（`data-accent`）**：通过顶部索引坞色票选单、全屏目录页或终端 `accent <name>` 切换（持久化于 `hayneko.accent.v6`）：

| 令牌 | 名称 | 日读版色值 | 夜读版色值 | 兼容别名 |
| --- | --- | --- | --- | --- |
| `bordeaux` | 勃艮第红（默认） | `#800020` | `#d95b72` | `red` |
| `miku` | 初音青 | `#137a77` / `#0abab5` | `#2cc7c2` / `#4ce3de` | `racing`, `green` |
| `prussian` | 普鲁士蓝 | `#003153` | `#62a3db` | `blue` |
| `ochre` | 暖赭金 | `#966b1b` | `#d8af5f` | `yellow` |

- **纯粹双字体体系**：西文衬线 `Libre Bodoni` + 按 `html[lang]` 自动切换的 CJK 衬线（`Noto Serif SC` / `Noto Serif TC` / `Kuro Hana Mincho` / `Noto Serif KR`）+ 等宽 `Cascadia Mono`。
- **背景与首页装置**：
  - 全站底层的瑞士 12 栏细线网格 + 六条四色叠印斜带 + 精密平面几何圆规 SVG（随滚动与鼠标指针微视差移动）；
  - 首页「版面动态调谐台」提供 3 组实时游标滑块，可直接调节斜带倾角（`--ribbon-angle`）、油墨浓度（`--ribbon-opacity`）与涂抹增益（`--smear-gain`）；
  - 全站收录 **13 幅初音未来精选图版**（`medias/editorial/plate-01..13`），任意图版均可点击唤起全站高清灯箱 `#ed-lightbox`（支持 `←`/`→` 切换与 `Esc` 关闭）。

### 顶部索引坞与动效引擎

- **顶部杂志索引坞（`scripts/dock.js`）**：
  - 主导航底部配备 FLIP + Smear 滑动油墨激活条（`#dock-active-bar`）；
  - 点击头像触发四色油墨碎点粒子并折叠/展开索引坞，折叠态显示实时时钟与当前虚拟路径；
  - 内置**全局搜索**（统一检索页面、小游戏、终端命令、物理模拟、档案文件与外部链接）、联系菜单、四色油墨选单与五语切换；
  - **全屏目录页（`#dock-index`，`Ctrl+K` 开关）**：左侧列出 6 大主栏目，右侧悬停实时联动预览对应主题图版且全程零布局偏移（Zero Layout Shift）。
- **动态涂抹引擎（`scripts/smear.js`）**：采用核心爆发长尾曲线 `cubic-bezier(0, 1, 0.15, 1)`，结合 SVG `feGaussianBlur` 方向模糊滤镜池与全屏 Canvas 双色叠印油墨拖尾；静止态保证 100% 清除内联 `filter`/`transform`。
- **动效偏好与性能分级**：
  - `scripts/perf-tier.js` 在 `<head>` 同步探测设备能力（UA / 核数 / 内存 / 省流 / 网络 / DPR）并划分 `high` / `mid` / `low` 三档预算；
  - `scripts/motion-pref.js` 遵循系统 `prefers-reduced-motion`，仅关闭大幅/循环动效而保留微交互反馈；可通过 URL 参数 `?motion=full|reduce|auto` 手动覆盖并记住偏好。

### 全局快捷键

| 快捷键 | 作用 |
| --- | --- |
| `Ctrl + K` / `Cmd + K` | 打开 / 收起全屏目录页 |
| `g` 后按 `h` / `t` / `s` / `l` / `g` / `k` | 快速跳转至首页 / 终端 / 资源 / 实验室 / 游戏 / 友链 |
| `Esc` | 关闭当前弹出的索引菜单、全屏目录页或高清灯箱 |
| `←` / `→` | 灯箱打开时切换上一幅 / 下一幅图版 |

> 在 3D 靶场、赛车或运行中的小游戏机台内，上述快捷键会自动让渡给游戏输入。

---

## 核心功能模块

### 1. 交互终端（`#/terminal`，`scripts/terminal.js`）

内置 `itnsmk-sh 1.0` 命令行解释器，支持 `Tab` 补全、`↑`/`↓` 历史回溯、虚拟文件系统（`about.md`、`contact.txt`、`sims.txt`、`games.txt`、`.help`）及外部模块命令扩展（`Terminal.register`）：

- **文件与导航**：`help`、`man <cmd>`、`ls`、`tree`、`cat <file>`、`open <page>`、`sim [n]`、`clear`
- **游戏启动**：`games`、`play <tetris|blockblast|funcball> [flags]`
- **编码与哈希**：`b64` / `b64d`、`hex` / `unhex`、`url` / `urldecode`、`hash [sha1|sha256|sha384|sha512] <text>`、`json <text>`
- **数值、位运算与时间**：`calc <expr>`（支持数学表达式、32 位 `NOT/AND/NAND/OR/NOR/XOR/XNOR` 位运算与比较测试）、`base <val>`（二/八/十/十六进制互转）、`ts [val]`、`uuid [n]`、`pass [len] [-s]`、`color <hex|rgb|hsl>`
- **文本与调度**：`text <upper|lower|title|rev|trim|slug>`、`count <text>`、`lorem [n]`、`cron <expr>`（解析表达式并推算后续触发时间）
- **系统与视觉控制**：`whoami`、`date`、`history`、`env`、`theme <light|dark>`、`accent <bordeaux|miku|prussian|ochre>`、`neofetch`、`matrix`
- **虚拟机扩展（由 `scripts/labs-vm.js` 注册）**：`vm new|ls|step|run|inst|regs|mem|dis|bp|demo ...`，与 `#/labs-vm` 图形界面共享同一套状态。

### 2. 实验室（`#/labs`）

- **DSE 物理虚拟实验室（`pages/labs/dse-physics/`，v2.1）**：覆盖香港 HKDSE 物理必修全部五章与延伸课题，共 **65 个交互实验**、**8 个可拖拽 Three.js 3D 场景**、实时参数代入的 **KaTeX** 公式与 **28 组公式表**：
  - **I. 热和气体**（8 个实验）：比热容量、热平衡混合、热转移、物态变化、蒸发、气体定律、3D 分子运动论、布朗运动；
  - **II. 力和运动**（22 个实验）：运动图像、纸带打点、受力分析、天平与杠杆、跷跷板、滑轮组、电梯磅秤、刹车与安全气囊、末端速度、平抛与斜抛、能量过山车、功率与碰撞、简谐振动、3D 圆周运动/过山车环/洗衣机滚筒/行星与卫星轨道、开普勒与逃逸速度等；
  - **III. 波动**（16 个实验）：波动基础、横波与纵波、驻波、水波折射与干涉、折射与全内反射、薄透镜、单缝衍射、杨氏双缝、光栅、偏振、电磁波谱与棱镜、声波 CRO 与拍频、管柱驻波、回声测距、多普勒效应；
  - **IV. 电和磁**（12 个实验）：库仑定律、电场线、平行板电容器、欧姆定律与 I-V 曲线、电动势与电路、家居用电、3D 磁场分布、电动机力、带电粒子在磁场中的运动、电磁感应、交流发电机、高压输电；
  - **V. 放射现象和核能**（7 个实验）：辐射性质、核素图、半衰期、辐射安全、3D 卢瑟福散射、结合能、核裂变链式反应。
- **基础物理独立模拟（`pages/labs/phy-*/`）**：`phy-default`（力与运动）、`phy-ntlaw2`（牛顿第二定律）、`phy-lens`（透镜成像）、`phy-wave`（正方形水槽水波传播/干涉/衍射/折射）。
- **Hayneko_Arch32S 虚拟机（`#/labs-vm`）**：将 [`HaynekoArch32VM_python`](./HaynekoArch32VM_python/README.md) 中的 `vm.py` 与 `as.py` 完整移植到浏览器（`scripts/hayneko-arch32.js` + `scripts/labs-vm.js`），直接读取 `hayneko_arch32S-v1.json` ISA 定义。支持 `F7` 单步 / `F8` 步过 / `Ctrl+F8` 步出 / `F9` 自动运行（最高 100,000 ips）、单击反汇编设断点、在线编辑寄存器、256×256 端口显示屏（`0x04`/`0x05`）、拖拽上传 ROM/磁盘/`.asm` 文件，并内置 10 份共享汇编示例（见 [`asmdemo/README.md`](./asmdemo/README.md)）。
- **i486DX 个人电脑模拟器（`i486/`，v2.0）**：在浏览器标签页内运行一台完整的 80486DX PC，支持实模式 / 16·32 位保护模式 / 4 KB 分页与 387 FPU 子集，内置自写 64 KB BIOS 2.00、32 MB 内存、VGA/PIC/PIT/ATA/CMOS/串口硬件模型、HYFS 文件系统、16 位 HY486 Shell 与 **HYN32 32 位微内核**（含 4 个 Ring-3 服务进程），并配备 NASM 风格汇编 IDE 与独立 CP437 DOS 控制台（详见 [`i486/README.md`](./i486/README.md)）。

### 3. 游戏厅（`#/games`、`#/range`、`#/horizon`）

- **Dust Range（`#/range`）**：CS2 风格 3D 5v5 爆破与射击靶场。按真实 `de_dust2` 雷达以 1 m 精度还原 75×80 m 地图，支持反恐/恐怖/纯机器人 5v5 自由视角观战及靶场模式，包含完整经济系统、CS2 全枪械与投掷物库、C4 下包/拆包和第一人称观战（详见 [`views/cs-range/README.md`](./views/cs-range/README.md)）。
- **Ichinose Horizon — Nagisa Coast（`#/horizon`）**：全程序化生成的黄金时刻日式海岸 3D 开放世界赛车。3.0 km × 3.0 km 地形与 11 km 路网、3 场赛事、3 处特技跳台、漂移/测速技能连锁、手柄与触屏支持以及 Web Audio 合成的 ICHINOSE FM 电台（详见 [`views/horizon/README.md`](./views/horizon/README.md)）。
- **三款内置街机机台（`#/games`，`scripts/games.js`）**：均支持桌面键盘与移动端触控，切出页面自动暂停，**重新开始按钮需长按防误触**：
  - **俄罗斯方块（Tetris v2.0）**：支持幽灵块、暂存与 4 枚命令行标志位 —— `--easy-mode`（固定 800 ms 速率、偏置 I/T 块）、`--with-roll-back`（按 `U` 撤销上一步）、`--hard-mode`（1/3 极速恒定下落 + 初始随机垃圾层，互斥简单/撤销）、`--free-mode`（支持 `--seed=<n>` 固定方块序列与 `T1...` 存档码导入导出）。
  - **Block Blast**：8×8 棋盘，每轮三块无计时，内置 4 步连击色彩衰减提示，支持 `--easy-mode` 与 `--with-roll-back`。
  - **函数球打砖块（Function Ball Breaker）**：双球隔墙对决，两侧分别设定伤害函数 `f(x)`（阶乘 `x!`、指数增长 `a*(1+r)^x`、幂函数 `x^n`、斐波那契 `F_n` 或自定义表达式）、初始 `x₀` 与步长，每弹一次结算一次伤害，率先击穿全部砖层落地者获胜；支持 `--easy-mode`（每层等血量）与 `--slow-motion`（双倍弹跳高度减速观察）。

### 4. 其他交互作品

- **Miku SVG 重绘工坊（`views/miku-svg.html`）**：以共享边界平面拓扑和三次贝塞尔曲线（`C`）重构 `image_mk.jpg`（1024×1536），总计 8 层、69 步（2 个 `<rect>`、12 个 `<polygon>`、55 个 `<path>`，602 条 `C` 曲线与 5 组 `<linearGradient>`），支持倍速分步播放、笔触描边动画、线框透视、原图透明叠图、点击 2.8× 同步放大检缝、色板筛选与当前/累计 SVG 代码一键复制。
- **STX 全球多市场模拟交易平台（`stock-sim/`）**：零依赖离线模拟交易终端，涵盖 10 大全球股指 + 27 只成分股、11 个外汇品种与 5 个加密货币，开盘前生成默认 20 年合成历史行情，内置马尔可夫宏观周期、`GARCH(1,1)` 波动聚集、71 条虚构新闻与财经日历冲击、15 档时间倍速、多周期 K 线（支持对数坐标）及全仓高杠杆爆仓机制（详见 [`stock-sim/README.md`](./stock-sim/README.md)）。
- **财产簿（`money-tracker/`）**：纯静态本地个人资产记账本，支持支出/收入/余额校准三种记账方式、人民币与港币双币折算（支持手动或联网拉取实时汇率）、SVG 资产曲线/柱状图/分类环形图及 JSON/CSV 备份恢复（详见 [`money-tracker/README.md`](./money-tracker/README.md)）。

---

## 国际化（i18n）

主站内置零依赖 i18n 引擎（`scripts/i18n.js`），在 `index.html` 的 `window.I18N_CONFIG` 中配置，完整支持 **5 种语言**：

- `en`（默认） · `zh-CN` · `zh-TW` · `ja` · `ko`

语言解析优先级：`?lang=<code>` 查询参数 > `localStorage`（`i18n.locale`） > `navigator.languages` 自动检测 > `en`。

运行静态语言包校验（检查 HTML 与 JS 引用的 `i18n-key` 及 5 份 JSON 一致性）：

```bash
node scripts/check-i18n.mjs
```

---

## 目录结构

```text
.
├── index.html                  单页应用外壳（背景几何层、路由容器、灯箱、启动屏）
├── manifest.json               Web App Manifest
├── offline.html                离线回退页
├── service-worker.js           历史 Service Worker（当前 index.html 启动时会自动注销旧 SW 以防缓存滞留）
├── serve.cmd                   Windows 一键本地预览脚本（127.0.0.1:8123）
├── deploy.py / deploy.cmd      Arch Linux + nginx 自动化部署与回滚脚本
├── views/                      主站路由视图与独立视觉页
│   ├── home.html / terminal.html / storage.html / labs.html / labs-vm.html / games.html / links.html
│   ├── miku-svg.html           初音未来几何 SVG 重绘工坊
│   ├── cs-range/               Dust Range 3D 射击游戏（含独立 Three.js vendor）
│   └── horizon/                Ichinose Horizon 3D 开放世界赛车（含独立 Three.js r158）
├── styles/                     全站样式表（tokens / base / components / dock / pages / games / lab / labs-vm / motion；header.css 已停用保留）
│   └── labs/                   DSE 物理虚拟实验室五章分模块样式
├── scripts/                    主站核心脚本
│   ├── perf-tier.js / motion-pref.js / i18n.js / smear.js / motion.js
│   ├── router.js / dock.js / app.js / terminal.js / games.js
│   ├── hayneko-arch32.js / labs-vm.js
│   ├── check-i18n.mjs          i18n 键一致性检查工具
│   ├── labs/dse/               65 个 DSE 物理实验脚本 + 绘图/3D 工具库
│   └── (geometry-bg.js / header-nav.js 为历史改版保留文件，当前 index.html 不加载)
├── i18n/                       en / zh-CN / zh-TW / ja / ko 五语语言包
├── pages/
│   ├── labs/                   独立物理实验页（dse-physics/ 与 phy-{default,ntlaw2,lens,wave}/）
│   ├── forest-cabin.html       林间小屋 3D WebGL 场景
│   ├── storage-list.html       旧资源列表地址重定向至 #/storage
│   └── selfpag/                历史独立单页
├── i486/                       i486DX 完整 PC 模拟器、HYN32 微内核与 DOS 控制台
├── stock-sim/                  STX 全球多市场模拟交易平台（含 tests/sim.test.js 自动化测试）
├── money-tracker/              财产簿（本地优先个人资产记录应用）
├── HaynekoArch32VM_python/     Arch32S 虚拟机 Python 参考实现与 PyQt5 调试器
├── asmdemo/                    Arch32S 汇编示例集（网页与 Python 版共用）
├── mv/                         world.execute(me); 代码生成音乐动画工程
├── world_execute_me_delivery/  音乐动画交付物（海报、逐帧解析页等；mp4 忽略不入库）
├── editorial-ui-demo/          杂志排版 UI 样本页
├── song/                       音频与歌词素材
├── medias/                     图片（pictures/）、13 幅杂志图版（editorial/）、可下载文件（files/）与历史资源
├── docs/                       研发记录（DSE 物理实验室缺陷与修复登记簿）
├── katex-0.16.11/              本地 KaTeX（DSE 物理公式渲染）
├── three-0.149.0/              本地 Three.js（DSE 3D 物理实验）
├── prism-1.30.0/               历史代码高亮 vendor（部署时自动排除）
└── archive/                    不参与部署的历史版本快照
```

---

## 部署与验证

### 线上部署（Arch Linux + nginx）

线上静态站点根目录为 `/usr/share/nginx/html`。**仓库为公开仓库，严禁将服务器地址或密码写入任何受版本控制的文件**；主机地址在运行时通过 `--host` 或环境变量 `DEPLOY_HOST` 传入，密码交互输入或通过 `DEPLOY_PASS` 传入。依赖 Python 3.8+ 与 `paramiko`（`python -m pip install paramiko`）。

```bash
# 打包并部署（自动排除 archive/、.git/、prism-1.30.0/、README.md、.tmp-* 等）
python deploy.py --host <服务器地址>
# 或在 Windows 下使用 deploy.cmd

# 仅打包并预览部署清单（不连服务器）
python deploy.py --dry-run

# 跳过交互确认
python deploy.py --host <服务器地址> --yes

# 回滚至上一次部署（服务端 html.prev）
python deploy.py --rollback --host <服务器地址>
```

`deploy.py` 完整流程：本地确定性打包 `tar.gz` → SFTP 上传并校验 SHA256 → 解包至 `html.new` 并修正权限 → 备份当前线上目录至 `/var/backups/` → 原子切换目录（旧版保留为 `html.prev`）→ `nginx -t` 并 `reload` → 双端 HTTP 探活关键资源；任意一步失败均自动回滚。

### 本地检查命令

```bash
# 校验主站 5 份语言包与 HTML/JS 中的 i18n-key
node scripts/check-i18n.mjs

# 运行 STX 模拟交易平台的统计模型、确定性与爆仓单元测试
node stock-sim/tests/sim.test.js
```

---

## 致谢与版权

- 站内引用的开源库：Three.js（MIT）、KaTeX（MIT）、`nlohmann/json`（MIT）；
- 站点署名：Ichinose Miku · GitHub [@hayNeko](https://github.com/hayNeko) · Instagram [@hayneko_dword](https://www.instagram.com/hayneko_dword/)。
