/**
 * dsh-path-tool 的偏好设置：读写 `$DSH_HOME/dsh-path-tool/prefs.json`。
 *
 * 为什么不用插件自身的 `Config` 作为持久层：DSH 0.1.7 起 settings 命名空间注册表
 * 已被移除，官方推荐自带页面的插件用 `configure({ auto: false })` 声明并由自己
 * 的 Host 路由持久化。本模块即那条路径的数据层。
 *
 * 默认值按平台生成：插件的两个能力（Homebrew PATH、Go 构建缓存）在 macOS 与
 * Linux 上的路径不同，写死任一平台的路径都会让另一平台上的「恢复默认」按钮
 * 填入一堆不存在的目录。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parsePathEntries } from './path.mjs'

/** Harness 主目录；与 dsh-home-paths 的解析顺序一致（环境变量优先）。 */
const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
/** 本插件的数据目录。 */
const DATA_DIR = path.join(DSH_HOME, 'dsh-path-tool')
/** 偏好文件路径。 */
const PREFS_FILE = path.join(DATA_DIR, 'prefs.json')
/** 当前用户主目录。 */
const HOME = os.homedir()
/** 是否 macOS：决定 Homebrew 前缀与 GOCACHE 位置。 */
const IS_MAC = process.platform === 'darwin'
/** 是否 Windows：本插件不支持该平台的 shell PATH 与沙盒 argv 形态。 */
const IS_WIN = process.platform === 'win32'

/** 默认追加的 PATH 目录；已是清洗后的绝对路径列表。 */
const DEFAULT_ENTRIES = IS_MAC
  ? ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/opt/homebrew/opt/mysql-client/bin']
  : IS_WIN
    ? []
    : ['/usr/local/bin', '/usr/local/sbin', path.join(HOME, '.local/bin')]

/** 默认放行的沙盒可写目录（workspace-write 模式下额外允许写入）。 */
const DEFAULT_SANDBOX_ROOTS = IS_WIN
  ? []
  : [
      IS_MAC ? path.join(HOME, 'Library/Caches/go-build') : path.join(HOME, '.cache/go-build'), // Go 构建缓存 (GOCACHE)
      path.join(HOME, 'go/pkg/mod') // Go 模块缓存 (GOMODCACHE)
    ]

/** 默认偏好。 */
export const DEFAULT_PREFS = {
  /** 追加进 PATH 的绝对目录，按优先级从高到低。 */
  pathEntries: [...DEFAULT_ENTRIES],
  mode: 'prepend',
  /** workspace-write 模式下额外允许写入的绝对目录。 */
  sandboxRoots: [...DEFAULT_SANDBOX_ROOTS]
}

/**
 * 把任意输入收敛成合法偏好；非法字段回落到默认值。
 *
 * `pathEntries` 兼容两种历史形态：新的绝对路径**数组**，以及早期版本写入的
 * 换行分隔**字符串**（含 `#` 注释行）。两者都经 {@link parsePathEntries}
 * 归一化成去重后的绝对路径数组——因此旧 `prefs.json` 无需手工迁移。
 * @param value - 待校验的值，通常来自请求体或磁盘。
 * @returns 完整且合法的偏好对象。
 */
export function sanitizePrefs(value) {
  const source = value !== null && typeof value === 'object' ? value : {}
  const pick = (raw, fallback) =>
    typeof raw === 'string' || Array.isArray(raw) ? parsePathEntries(raw) : [...fallback]
  return {
    pathEntries: pick(source.pathEntries, DEFAULT_PREFS.pathEntries),
    mode: source.mode === 'append' ? 'append' : 'prepend',
    sandboxRoots: pick(source.sandboxRoots, DEFAULT_PREFS.sandboxRoots)
  }
}

/**
 * 创建配置里尚不存在的可写目录。
 *
 * 沙盒后端要求授予的路径存在（bwrap 的 bind 源、Landlock 的 grant root 都不
 * 接受缺失路径），而 GOCACHE 这类目录可能在第一次 go 构建前并不存在。这里
 * 按用户明确配置的路径建目录；失败（比如没有权限）留给沙盒侧跳过并告警。
 * @param roots - 配置里的沙盒可写目录。
 * @returns 实际新建的目录，供日志记录。
 */
export function ensureRoots(roots) {
  if (IS_WIN || !Array.isArray(roots)) return []
  const created = []
  for (const root of roots) {
    if (typeof root !== 'string' || !root.startsWith('/')) continue
    try {
      if (fs.existsSync(root)) continue
      fs.mkdirSync(root, { recursive: true })
      created.push(root)
    } catch {
      /* 建不出来时只在沙盒侧跳过该目录，不影响其余配置 */
    }
  }
  return created
}

/**
 * 读取偏好；文件缺失或损坏时返回默认值而不是抛错。
 * @returns 完整且合法的偏好对象。
 */
export function loadPrefs() {
  try {
    return sanitizePrefs(JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8')))
  } catch {
    return sanitizePrefs(DEFAULT_PREFS)
  }
}

/**
 * 写回偏好；失败只告警，不影响插件其余功能。
 * @param prefs - 待写入的偏好。
 */
export function savePrefs(prefs) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(PREFS_FILE, JSON.stringify(sanitizePrefs(prefs), null, 2))
  } catch (error) {
    console.error('[dsh-path-tool] prefs 写入失败:', error)
  }
}

/** 偏好文件路径，供诊断使用。 */
export const prefsFile = PREFS_FILE
