# AGENTS.md

本文件记录了维护 `dsh-path-tool` 时**必须知道**的约束。这些约束多半是踩过的坑，
违反其中任何一条都会让插件失效或让用户数据出问题。

## 项目定位

DSH（DeepSeek Harness）的插件，同时有 Host 半边（`index.mjs`）与浏览器半边
（`client.js`）。零依赖、零构建：`client.js` 直接是 `window.__ModuleLoader__.load`
的懒加载工厂，**不存在打包步骤**，改完即生效（重启 dsh 或等 HMR）。

| 路径 | 职责 |
| --- | --- |
| `index.mjs` | 插件入口：注册路由、注入偏好、包装 shell 与 sandbox |
| `lib/path.mjs` | 纯逻辑：PATH 解析/合并 + 执行器包装（不依赖 cordis，可独立测试） |
| `lib/sandbox.mjs` | 纯逻辑：三种沙盒后端的 argv 改写 + 包装 |
| `lib/prefs.mjs` | 偏好读写与默认值（按平台生成） |
| `client.js` | 浏览器半边：Plugins 页的配置表单 |
| `test/` | `node --test` 单元测试 |

## 硬约束

1. **不要试图用 `provide` 同名 service 的方式替换 `ctx.shell`。** cordis 会抛
   `service "shell" has been registered`；`ctx.isolate` 只在当前子树生效，而
   `tool-bash` 挂在 agent preset 子树里，必然看不到。唯一可行的做法是包装
   service **实例**上的方法（`patchExecutor` 已按此实现）。
2. **包装必须幂等。** 热重载会再次调用 `patchExecutor` / `patchSandboxWrites`。
   二者用 `Symbol.for()` 记录的 state 判断是否已包装，重复调用只替换配置读取器
   而不叠加包装层。不要改用 `===` 比较方法身份：经过 cordis traceable 代理读取
   方法会得到一层**新包装**，身份永远不相等。Symbol 会被代理透传，因此可靠。
3. **还原时要区分原型方法与实例自有属性。** 用 `hasOwnProperty` 记录原始归属，
   否则会把一个原型方法留成实例上的覆盖属性。
4. **沙盒是可选能力。** `inject` 里只放 `webServer` 与 `shell`；`sandbox` 必须走
   `ctx.get('sandbox')` + `ctx.inject(['sandbox'], …)` 可选接入。把 `sandbox` 写进
   硬依赖会让整行在沙盒服务缺席时永不激活，连 PATH 注入一起失效。
5. **`lib/prefs.mjs` 在模块求值时就固化 `$DSH_HOME`。** 测试必须先设好
   `DSH_HOME` 再用 `await import()` 加载它，否则 `savePrefs` 用例会覆盖运行者真实
   的 `prefs.json`（`test/path-tool.test.mjs` 顶部已有此保护，勿改回静态 import）。
6. **默认值必须按平台生成**，不能写死任一平台的路径：macOS 是
   `/opt/homebrew/*` 与 `~/Library/Caches/go-build`，Linux 是 `/usr/local/*` 与
   `~/.cache/go-build`。浏览器半边拿不到宿主平台，所以「恢复默认」的取值必须
   由 Host 随 `GET /dsh-path-tool/prefs` 一起返回。
7. **路径一律只接受绝对路径。** 相对路径会破坏 PATH 语义，`parsePathEntries`
   与 `grantRoots` 都直接丢弃；`composePath` 还要剔除空段（POSIX 下空段等于
   当前目录）。
8. **沙盒后端只接受存在的路径。** bwrap 的 bind 源缺失会让整条命令失败，
   Landlock 打不开 grant root 同样失败。所以 `ensureRoots` 在保存偏好时先建目录，
   `canonicalRoot` 解析符号链接并对不存在的路径返回 `undefined`。
9. **只放宽 shell，不放宽文件工具。** 本插件只改 `ctx.sandbox.confine()` 的 argv；
   `dsh-fs-sandbox` 的可写集合仍按原规则计算。这是有意为之，README 里有说明。

## 偏好与路由契约

- 偏好存 `$DSH_HOME/dsh-path-tool/prefs.json`，字段：`pathEntries`（绝对目录数组）、
  `mode`（`prepend` | `append`）、`sandboxRoots`（绝对目录数组）。
- 路由 `GET/PUT /dsh-path-tool/prefs`。`GET` 额外返回 `defaults`（Host 按平台生成）
  与 `status`（`platform`、`sandboxAttached`）。请求体上限 256 KiB。
- 插件自带配置页面：Host 侧已 `configure({ auto: false })`，所以
  **`cordis.patch.yml` 里不要写 `config:`**，写了也不会被读取。

## 插件页的显示名与图标

这两样都由 `dsh-app-boot` 的 `readPluginMeta` 在**不执行插件代码**的前提下读取，
格式写错不会报错，只会静默回落到包名——排查时先看这里。

- **显示名必须嵌套在 `meta` 里**：`locale/{en,zh}.json` 的合法形状是
  `{"meta": {"title": "...", "description": "..."}}`。写在顶层的 `{"title": ...}`
  会被当成没有 title，界面上直接显示包名 `dsh-path-tool`。
- 语言文件名即语言 id，`zh.json` 供中文界面、`en.json` 是必需的基准文件：
  Host 先解析 `locale/en.json` 来定位语言目录，再读取同目录下的其余 `*.json`。
- `title` 缺失时回落顺序是：该语言的 title → `en` 的 title → `package.json` 的 `name`。
- **图标**由 `package.json` 的 `icon` 字段声明，值为**相对路径**且必须留在包目录内；
  也支持导出 `<包名>/icon` 子路径，但 manifest 的 `icon` 优先。
- 图标格式限 SVG / PNG / JPEG / WebP，**上限 256 KiB**，超出或路径非法时整条
  metadata 记一条 `error` 而**不回退**到别的图标——所以图标坏了要立刻修。
- `icon.svg` 与 `locale/` 都必须列进 `package.json` 的 `files`，否则发布后图标丢失。


## 浏览器半边的约定

- 不 require 任何 Harness Client 包（含 `ui-primitives`、`locale`）：它们会无预警
  变更，而普通 JS 插件没有类型检查。控件自绘，样式只用 `--dsw-alias-*` 主题 token，
  不要写字面色值。
- `plugins.bundle.config` 的 key 是 **npm 包名**；`plugins.row.config` 的 key 是
  `<包名>#<行 id>`，行 id 带 `include:` 前缀。
- `useSyncExternalStore` 要求快照**整体替换**（`update()` 已按此实现）。原地改字段
  会让通知发出去而界面不动，表现为一直停在 loading。
- 列表数据只从 `entriesIn()` 派生，且缓存按**字段**分桶。两个列表若共用一个缓存，
  后读的会覆盖先读的，保存时把空列表写盘。

## 发布前检查

公开发布前逐项确认：

```bash
npm test                                    # 15 个用例必须全绿
node --check index.mjs && node --check client.js
jq -e '.meta.title and .meta.description' locale/zh.json locale/en.json   # 显示名格式
test "$(stat -c%s icon.svg)" -le 262144      # 图标体积上限
grep -rniE "zetako|/home/|/Users/|api[_-]?key|secret|token" --include="*.mjs" --include="*.js" --include="*.json" --include="*.yml" .
```

最后一条应当**只**命中 `lib/path.mjs` 里 `#` 作为路径字符的示例。发现任何本机
绝对路径、内部主机名、密钥或 profile 内部插件名，先清掉再发布。

`docs/banner.png` 是 README 头图，刻意用**相对路径**并在 `files` 之外：GitHub
能解析仓库内相对路径，而 npmjs 的 README 渲染解析不了它。若日后发布到 npm 并
希望包页面上也显示头图，需要在该次发布时临时换成 `raw.githubusercontent.com`
的绝对地址。

头图刻意做成宽幅（1552×392 左右并排），**不要**改回竖排再试图用
`<img align="right">` 悬浮：`align` 属于被 GitHub 保留的 HTML 属性，但不被
Typora 等本地 Markdown 渲染器支持，同一个文件在不同阅读器里表现不一致。

## 约定

- 代码注释用中文；Go 风格约束不适用，但「注释陈述现状、不叙述历史」同样适用。
- `package.json` 的 `files` 决定安装内容，新增运行期文件必须同步加进去。
