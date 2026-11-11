/**
 * dsh-path-tool 的沙盒放宽逻辑：为 `workspace-write` 模式追加额外可写目录。
 *
 * 背景：DSH 的 workspace-write 只放行「会话工作区 + /tmp + os.tmpdir()」。
 * Go 必须写 GOCACHE（Linux `~/.cache/go-build` / macOS `~/Library/Caches/go-build`）
 * 与 GOMODCACHE（`~/go/pkg/mod`），否则每条 go 命令都会触发一次沙箱升级审批。
 *
 * 做法：包装沙盒提供者（`ctx.sandbox`）的 `confine()`，在其返回值的基础上改写
 * argv，把额外目录追加进对应后端的 profile —— 沙箱本体仍是原后端，只是可写集合
 * 变大。`read-only` 与 `danger-full-access` 不受影响。
 *
 * 各后端在 `confine()` 结果里的形状（分隔符 `--` 之后才是真正的命令）：
 *
 * - Seatbelt（macOS）：`[sandbox-exec, '-p', <SBPL>, '--', ...]`，往 SBPL 文本末尾
 *   追加 `(allow file-write* (subpath "..."))`。
 * - bwrap（Linux 首选）：`[bwrap, ...profile参数, '--', ...]`，在 `--` 之前插入
 *   `--bind <dir> <dir>`；必须位于 `--ro-bind / /` 之后，靠后的挂载覆盖只读根。
 * - Landlock（Linux 回退）：`[landlock-run, '--ro', ..., '--rw', ..., '--', ...]`，
 *   在 `--` 之前插入 `--rw <dir>`。
 * - Windows ACL runner 不是 argv-profile 形态，本模块不改动它。
 *
 * 三个后端都要求被授予的路径**存在**（bwrap 的 bind 源缺失会直接让整条命令失败，
 * Landlock 打不开 grant root 同样失败），因此不存在的目录会被跳过；插件在保存
 * 偏好时会先创建它们（见 `ensureRoots`）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 已包装标记，避免同一实例被重复包装。 */
export const PATCHED = Symbol.for('dsh.dsh-path-tool.sandbox-patched')

/** 包装状态（原始 confine + 最新读取器）；再次包装时只替换读取器。 */
const STATE = Symbol.for('dsh.dsh-path-tool.sandbox-state')

/** bwrap profile 的参数特征；同时用于识别自定义的 bwrap 兼容 runner。 */
const BWRAP_FLAGS = new Set([
  '--ro-bind',
  '--bind',
  '--dev-bind',
  '--dev',
  '--proc',
  '--tmpfs',
  '--unshare-pid',
  '--die-with-parent'
])

/**
 * 转义 SBPL 字符串字面量。
 * @param value - 目录路径。
 * @returns 可直接嵌入 profile 的带引号字面量。
 */
export function sbplString(value) {
  return '"' + String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"'
}

/**
 * 解析成可授予的真实绝对路径。
 *
 * 解析符号链接是必需的：Seatbelt 与 Landlock 都按真实路径匹配，bwrap 绑定
 * 符号链接的源则可能指向宿主上不存在的目标。不存在的路径返回 undefined
 * ——授予一个不存在的目录只会让整个沙箱启动失败。
 * @param value - 用户配置的路径。
 * @returns 规范化后的绝对路径，或 undefined。
 */
export function canonicalRoot(value) {
  const raw = String(value ?? '').trim()
  if (raw === '' || !raw.startsWith('/')) return undefined
  try {
    return fs.realpathSync(raw)
  } catch {
    return undefined
  }
}

/**
 * 判断某个目录是否已被 workspace-write 默认放行，避免重复挂载。
 * @param root - 已规范化的目录。
 * @param policy - 本次执行的沙盒策略。
 * @returns 已放行时为 true。
 */
function alreadyWritable(root, policy) {
  // /tmp 与 os.tmpdir() 是 workspace-write 自带的临时区（bwrap 下 /tmp 是 tmpfs）。
  if (root === '/tmp' || root.startsWith('/tmp/')) return true
  const temp = canonicalRoot(os.tmpdir())
  if (temp !== undefined && (root === temp || root.startsWith(`${temp}${path.sep}`))) return true
  const workspace = canonicalRoot(policy?.workspaceRoot ?? '')
  if (workspace === undefined) return false
  return root === workspace || root.startsWith(`${workspace}${path.sep}`)
}

/**
 * 把配置目录收敛成「存在、绝对、已去重、未被默认放行」的授予列表。
 * @param roots - 配置里的目录列表。
 * @param policy - 本次执行的沙盒策略。
 * @returns 可安全追加进 profile 的目录。
 */
export function grantRoots(roots, policy) {
  if (!Array.isArray(roots)) return []
  const seen = new Set()
  const out = []
  for (const raw of roots) {
    const root = canonicalRoot(raw)
    if (root === undefined || seen.has(root) || alreadyWritable(root, policy)) continue
    seen.add(root)
    out.push(root)
  }
  return out
}

/**
 * 找到 profile 参数与真实命令之间的 `--` 分隔符。
 * @param argv - confine 返回的完整 argv。
 * @returns 分隔符下标；没有分隔符时为 -1。
 */
function separatorIndex(argv) {
  for (let index = 1; index < argv.length; index += 1) {
    if (argv[index] === '--') return index
  }
  return -1
}

/**
 * 给 `confine()` 的结果追加额外可写目录；不适用时**原样返回同一对象**。
 *
 * 返回值里的 `enforcement` / `denialSignatures` / `runnerFailureRules` 通过
 * 浅拷贝原样保留——本模块只改 argv，不改变后端对自身能力的声明。
 * @param confined - 原始 confine 返回值。
 * @param policy - 本次执行的沙盒策略。
 * @param roots - 要追加的可写目录。
 * @returns 放宽后的结果，或原值。
 */
export function widen(confined, policy, roots) {
  if (confined == null || policy?.mode !== 'workspace-write') return confined
  const argv = confined.argv
  if (!Array.isArray(argv) || argv.length < 3) return confined
  const granted = grantRoots(roots, policy)
  if (granted.length === 0) return confined

  // 1. Seatbelt：profile 是 SBPL 文本，直接拼接 allow 规则
  if (argv[1] === '-p' && typeof argv[2] === 'string') {
    const extra = granted.map((root) => `(allow file-write* (subpath ${sbplString(root)}))`).join(' ')
    return { ...confined, argv: [argv[0], '-p', `${argv[2]} ${extra}`, ...argv.slice(3)] }
  }

  const separator = separatorIndex(argv)
  if (separator === -1) return confined
  const profile = argv.slice(1, separator)

  // 2. bwrap：profile 之后追加 bind，靠后的挂载覆盖前面的只读根
  if (profile.some((arg) => BWRAP_FLAGS.has(arg))) {
    const injected = granted.flatMap((root) => ['--bind', root, root])
    return { ...confined, argv: [...argv.slice(0, separator), ...injected, ...argv.slice(separator)] }
  }

  // 3. Landlock：launcher 的 `--rw <dir>` 授予读写
  if (path.basename(String(argv[0] ?? '')) === 'landlock-run') {
    const injected = granted.flatMap((root) => ['--rw', root])
    return { ...confined, argv: [...argv.slice(0, separator), ...injected, ...argv.slice(separator)] }
  }

  return confined
}

/**
 * 包装沙盒提供者的 `confine`，让 workspace-write 额外放行配置里的目录。
 *
 * 包装只做一次：再次调用（插件热重载）只替换读取器，不叠加包装层。
 * @param provider - 沙盒提供者（`ctx.sandbox`）。
 * @param readRoots - 读取当前目录列表的闭包，保证每次调用都取最新值。
 * @returns 还原函数；提供者不可用或由旧版本包装时返回 undefined。
 */
export function patchSandboxWrites(provider, readRoots) {
  if (provider == null || typeof provider.confine !== 'function') return undefined

  const existing = provider[STATE]
  if (existing !== undefined) {
    existing.readRoots = readRoots
    return () => {}
  }

  const original = provider.confine
  const state = { original, readRoots, patched: undefined }
  state.patched = async function patchedConfine(argv, policy, signal) {
    const confined = await state.original.call(this, argv, policy, signal)
    return widen(confined, policy, state.readRoots())
  }

  provider.confine = state.patched
  Object.defineProperty(provider, STATE, { value: state, configurable: true })
  Object.defineProperty(provider, PATCHED, { value: true, configurable: true })
  return () => {
    // 通过 cordis 的 traceable 代理读取 `confine` 会得到一层新包装，不能用 === 判断；
    // STATE 是 Symbol，代理对 Symbol 直接透传，因此身份比较是可靠的。
    if (provider[STATE] !== state) return
    provider.confine = original
    delete provider[STATE]
    delete provider[PATCHED]
  }
}
