/**
 * dsh-path-tool 的纯逻辑：PATH 文本解析、PATH 合并，以及 shell 执行器
 * `execute` 的实例级包装。此模块刻意不依赖 cordis / schemastery，
 * 以便独立测试。
 */

/** 已包装标记，避免热重载时重复包装。 */
export const PATCHED = Symbol.for('dsh.dsh-path-tool.patched')

/** 包装状态（原始方法 + 最新配置读取器）；再次包装时只替换读取器。 */
const STATE = Symbol.for('dsh.dsh-path-tool.executor-state')

/**
 * 把配置文本或数组解析成去重后的绝对目录列表。
 *
 * 输入兼容数组与字符串两种形态（历史 `prefs.json` 存的是换行分隔字符串）：
 * 数组逐项处理，字符串按行处理。每一项去掉两端空白；跳过空行，只保留绝对路径
 * ——相对路径会破坏 PATH 语义，故直接丢弃。
 *
 * 注释只在整行以 `#` 开头时整行丢弃；**不做**行尾 `#` 截断，因为 `#` 是路径的
 * 合法字符（例如 `/Users/me/a#b`），截断会静默改坏用户填的路径。
 * @param input - 字符串（每行一个）或字符串数组。
 * @returns 保序去重的绝对目录列表。
 */
export function parsePathEntries(input) {
  const items = Array.isArray(input) ? input : String(input ?? '').split('\n')
  const seen = new Set()
  const out = []
  for (const rawItem of items) {
    const item = String(rawItem ?? '').trim()
    if (item === '' || item.startsWith('#') || !item.startsWith('/')) continue
    if (seen.has(item)) continue
    seen.add(item)
    out.push(item)
  }
  return out
}

/**
 * 按配置把额外目录并入继承的 PATH。
 *
 * 继承 PATH 先按 `:` 切分并剔除空段——空段在 POSIX 下等价于当前目录，
 * 属于安全隐患，不能顺着拼回去。合并后再整体去重，保证顺序稳定。
 * @param currentPath - 当前 PATH，可能为空。
 * @param entries - 要追加的绝对目录，按优先级排列。
 * @param mode - `prepend` 或 `append`。
 * @returns 合并后的 PATH。
 */
export function composePath(currentPath, entries, mode) {
  const base = String(currentPath ?? '')
    .split(':')
    .filter((part) => part !== '')
  const merged = mode === 'append' ? [...base, ...entries] : [...entries, ...base]
  const seen = new Set()
  const unique = merged.filter((part) => (seen.has(part) ? false : (seen.add(part), true)))
  return unique.join(':')
}

/**
 * 给一个 shell 执行器的 `execute` 打包装，为每次执行注入 PATH。
 *
 * `execute(spec)` 是每个执行请求的唯一收口：前台、超时转后台与
 * `run_in_background` 三条路径都由 `dsh-tool-bash` 经 `ctx.shell.resolve()`
 * 得到 spec 后再调用它，因此只包装这一个方法即可全覆盖，且不会重复合并 PATH。
 *
 * 包装写在 `ctx.shell` 实例上（cordis 的 traceable 代理会把赋值落到真实
 * service 实例的自身属性），因此 root、各 agent preset 子树与 `ctx.get('shell')`
 * 都能看到同一份包装。
 *
 * 包装只做一次：再次调用（插件热重载）只替换配置读取器，不叠加包装层——
 * 否则旧闭包里的旧偏好会继续生效，直到重启进程。
 * @param executor - `ctx.shell` service 实例。
 * @param readConfig - 读取当前配置的闭包，保证每次执行都取最新值。
 * @returns 还原函数；执行器不支持该形状或由旧版本包装时返回 undefined。
 */
export function patchExecutor(executor, readConfig) {
  if (executor == null || typeof executor.execute !== 'function') return undefined

  const existing = executor[STATE]
  if (existing !== undefined) {
    existing.readConfig = readConfig
    return () => {}
  }

  // 记录方法原本是否属于实例自身：还原时把原型方法还原为原型方法，而不是留一个覆盖属性。
  const ownResolve = Object.prototype.hasOwnProperty.call(executor, 'resolve')
  const ownExecute = Object.prototype.hasOwnProperty.call(executor, 'execute')
  // 1. 解析阶段：让 spec.env 自带正确的 PATH，使 resolve 的产物本身即自洽
  const originalResolve = typeof executor.resolve === 'function' ? executor.resolve : undefined
  // 2. 执行阶段：唯一收口，保证无论 spec 从哪来都会被注入
  const originalExecute = executor.execute

  const state = {
    readConfig,
    originalResolve,
    originalExecute,
    patchedResolve: undefined,
    patchedExecute: undefined
  }

  /**
   * 计算注入后的 env；无需改动时返回 undefined。
   * @param spec - 已解析的执行规格。
   */
  const injectEnv = (spec) => {
    const { pathEntries, mode } = state.readConfig()
    const entries = parsePathEntries(pathEntries)
    if (entries.length === 0 || spec == null) return undefined
    const existing = spec.env?.PATH
    const inherited = existing ?? process.env.PATH
    const PATH = composePath(inherited, entries, mode)
    if (PATH === existing) return undefined
    return { ...spec.env, PATH }
  }

  if (originalResolve !== undefined) {
    state.patchedResolve = function patchedResolve(request, ...rest) {
      const spec = originalResolve.call(this, request, ...rest)
      const env = injectEnv(spec)
      // 绝不改动执行器持有的 spec 对象；仅在确有变化时浅拷贝。
      return env === undefined ? spec : { ...spec, env }
    }
    executor.resolve = state.patchedResolve
  }

  state.patchedExecute = function patchedExecute(spec, ...rest) {
    const env = injectEnv(spec)
    return originalExecute.call(this, env === undefined ? spec : { ...spec, env }, ...rest)
  }
  executor.execute = state.patchedExecute

  Object.defineProperty(executor, STATE, { value: state, configurable: true })
  Object.defineProperty(executor, PATCHED, { value: true, configurable: true })
  return () => {
    // 通过 cordis 的 traceable 代理读取方法会得到一层新包装，不能用 === 判断；
    // STATE 是 Symbol，代理对 Symbol 直接透传，因此身份比较是可靠的。
    if (executor[STATE] !== state) return
    if (state.patchedResolve !== undefined) {
      if (ownResolve) executor.resolve = originalResolve
      else delete executor.resolve
    }
    if (ownExecute) executor.execute = originalExecute
    else delete executor.execute
    delete executor[STATE]
    delete executor[PATCHED]
  }
}
