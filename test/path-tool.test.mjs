/**
 * dsh-path-tool 的单元测试：覆盖三种后端的 argv 改写、偏好持久化，以及包装器的重入行为。
 *
 * 运行：`npm test`（即 `node --test test/`）
 *
 * 两条与运行环境相关的约定：
 *
 * - 固定目录必须位于 `/tmp` 之外——`/tmp` 本身已由 workspace-write 放行，
 *   `grantRoots` 会把它滤掉，测试就看不出改写是否发生。
 * - `lib/prefs.mjs` 在**导入时**就解析 `$DSH_HOME`，且 `savePrefs` 的写入失败只
 *   打日志不抛错。因此本文件必须在 import 之前把 `DSH_HOME` 指向临时目录，
 *   否则 {@link savePrefs} 用例会覆盖运行者真实的 `prefs.json`。ES 模块的 import
 *   会被提升到文件顶部，所以这里用 `await import()` 延迟加载。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 测试夹具的根目录；`$DSH_HOME` 也落在它下面。 */
const SANDBOX_HOME = fs.mkdtempSync(path.join(os.homedir(), '.dsh-path-tool-test-'))
process.env.DSH_HOME = path.join(SANDBOX_HOME, 'dsh-home')

// 延迟导入：保证上面的 DSH_HOME 在模块求值时已经生效。
const { composePath, parsePathEntries, patchExecutor } = await import('../lib/path.mjs')
const { grantRoots, patchSandboxWrites, widen } = await import('../lib/sandbox.mjs')
const { DEFAULT_PREFS, ensureRoots, loadPrefs, prefsFile, sanitizePrefs, savePrefs } = await import(
  '../lib/prefs.mjs'
)

// 整个测试文件结束后清理夹具根目录。
test.after(() => {
  fs.rmSync(SANDBOX_HOME, { recursive: true, force: true })
})

/** 每个用例独享的临时目录，避免相互影响。 */
function fixture() {
  const base = fs.mkdtempSync(path.join(SANDBOX_HOME, 'case-'))
  const workspace = path.join(base, 'workspace')
  const cache = path.join(base, 'cache')
  fs.mkdirSync(workspace, { recursive: true })
  fs.mkdirSync(cache, { recursive: true })
  return {
    base,
    workspace,
    cache,
    cleanup: () => fs.rmSync(base, { recursive: true, force: true })
  }
}

/** bwrap 形态的 confine 结果（profile 参数后面是 `--` 与真实命令）。 */
function bwrapConfined(workspace) {
  return {
    argv: [
      'bwrap',
      '--ro-bind',
      '/',
      '/',
      '--dev',
      '/dev',
      '--unshare-pid',
      '--proc',
      '/proc',
      '--die-with-parent',
      '--tmpfs',
      '/tmp',
      '--bind',
      workspace,
      workspace,
      '--',
      'bash',
      '-c',
      'true'
    ],
    enforcement: 'full',
    denialSignatures: ['read-only file system'],
    runnerFailureRules: [{ fatalSignatures: ['bwrap: '] }]
  }
}

test('widen 在 bwrap 的 -- 之前插入 --bind', () => {
  const f = fixture()
  try {
    const policy = { mode: 'workspace-write', workspaceRoot: f.workspace }
    const original = bwrapConfined(f.workspace)
    const widened = widen(original, policy, [f.cache])
    assert.notEqual(widened, original)
    const separator = widened.argv.indexOf('--')
    assert.deepEqual(widened.argv.slice(separator - 3, separator), ['--bind', f.cache, f.cache])
    assert.deepEqual(widened.argv.slice(separator), original.argv.slice(original.argv.indexOf('--')))
    // 后端能力声明原样保留
    assert.equal(widened.enforcement, 'full')
    assert.deepEqual(widened.denialSignatures, ['read-only file system'])
  } finally {
    f.cleanup()
  }
})

test('widen 按 Seatbelt 形态追加 SBPL 规则', () => {
  const f = fixture()
  try {
    const policy = { mode: 'workspace-write', workspaceRoot: f.workspace }
    const confined = {
      argv: ['sandbox-exec', '-p', '(version 1) (deny file-write*)', '--', 'bash', '-c', 'true'],
      enforcement: 'full',
      denialSignatures: ['Operation not permitted'],
      runnerFailureRules: []
    }
    const widened = widen(confined, policy, [f.cache])
    assert.match(widened.argv[2], /\(allow file-write\* \(subpath ".*"\)\)$/)
    assert.ok(widened.argv[2].includes(f.cache))
    assert.deepEqual(widened.argv.slice(3), confined.argv.slice(3))
  } finally {
    f.cleanup()
  }
})

test('widen 按 Landlock 形态插入 --rw', () => {
  const f = fixture()
  try {
    const policy = { mode: 'workspace-write', workspaceRoot: f.workspace }
    const confined = {
      argv: ['/opt/bin/landlock-run', '--ro', '/', '--rw', '/dev/null', '--rw', '/tmp', '--', 'bash', '-c', 'true'],
      enforcement: 'full',
      denialSignatures: ['permission denied'],
      runnerFailureRules: []
    }
    const widened = widen(confined, policy, [f.cache])
    const separator = widened.argv.indexOf('--')
    assert.deepEqual(widened.argv.slice(separator - 2, separator), ['--rw', f.cache])
  } finally {
    f.cleanup()
  }
})

test('widen 只放宽 workspace-write，且跳过默认已放行的目录', () => {
  const f = fixture()
  try {
    const confined = bwrapConfined(f.workspace)
    assert.equal(widen(confined, { mode: 'read-only', workspaceRoot: f.workspace }, [f.cache]), confined)
    // 工作区内部与不存在的目录都不追加
    const inside = path.join(f.workspace, 'sub')
    fs.mkdirSync(inside)
    const widened = widen(confined, { mode: 'workspace-write', workspaceRoot: f.workspace }, [
      inside,
      path.join(f.base, 'missing')
    ])
    assert.equal(widened, confined)
  } finally {
    f.cleanup()
  }
})

test('patchSandboxWrites 只包装一层，重复调用替换读取器', async () => {
  const f = fixture()
  try {
    let calls = 0
    const provider = {
      async confine() {
        calls += 1
        return bwrapConfined(f.workspace)
      }
    }
    const restoreFirst = patchSandboxWrites(provider, () => [])
    const restoreSecond = patchSandboxWrites(provider, () => [f.cache])
    const policy = { mode: 'workspace-write', workspaceRoot: f.workspace }
    const widened = await provider.confine(['bash', '-c', 'true'], policy)
    assert.equal(calls, 1)
    assert.ok(widened.argv.includes(f.cache))
    restoreSecond()
    restoreFirst()
    assert.equal(Object.getOwnPropertySymbols(provider).length, 0)
    const plain = await provider.confine(['bash', '-c', 'true'], policy)
    assert.ok(!plain.argv.includes(f.cache))
  } finally {
    f.cleanup()
  }
})

test('patchExecutor 只包装一层并读取最新偏好', () => {
  class Executor {
    resolve(request) {
      return { command: request.command, workdir: '/', timeoutMs: 1, onExpiry: 'kill', stdoutMaxBytes: 1, env: {} }
    }
    execute(spec) {
      return spec
    }
  }
  const executor = new Executor()
  let entries = ['/opt/a']
  const restoreFirst = patchExecutor(executor, () => ({ pathEntries: entries, mode: 'prepend' }))
  entries = ['/opt/b']
  const restoreSecond = patchExecutor(executor, () => ({ pathEntries: entries, mode: 'prepend' }))
  const resolved = executor.resolve({ command: 'true' })
  assert.equal(resolved.env.PATH.split(':')[0], '/opt/b')
  assert.equal(Object.getOwnPropertySymbols(executor).length, 2)
  restoreSecond()
  restoreFirst()
  // 原型方法仍在，不属于实例自身属性
  assert.equal(Object.prototype.hasOwnProperty.call(executor, 'execute'), false)
  assert.equal(Object.getOwnPropertySymbols(executor).length, 0)
})

test('parsePathEntries / composePath 的基本契约', () => {
  assert.deepEqual(parsePathEntries([' /a ', '', 'relative', '/a', '#x', '/b']), ['/a', '/b'])
  assert.equal(composePath('/usr/bin::/a', ['/a', '/b'], 'append'), '/usr/bin:/a:/b')
  assert.equal(composePath('/usr/bin', ['/a'], 'prepend'), '/a:/usr/bin')
})

test('parsePathEntries 支持换行分隔的字符串，且不在行尾 # 处截断', () => {
  // 早期版本把目录存成换行分隔的字符串，含 # 注释行
  const text = '# Homebrew\n/opt/homebrew/bin\n\n   \n/opt/homebrew/sbin\n/opt/homebrew/bin\n'
  assert.deepEqual(parsePathEntries(text), ['/opt/homebrew/bin', '/opt/homebrew/sbin'])
  // # 是路径的合法字符，行尾截断会静默改坏用户填的路径
  assert.deepEqual(parsePathEntries(['/Users/me/a#b']), ['/Users/me/a#b'])
  // 非字符串、空输入都不应抛错
  assert.deepEqual(parsePathEntries(undefined), [])
  assert.deepEqual(parsePathEntries(null), [])
  assert.deepEqual(parsePathEntries([]), [])
})

test('composePath 剔除属于当前目录的空段', () => {
  // POSIX 下空段等价于当前目录，属于安全隐患，不能顺着拼回去
  assert.equal(composePath(':/usr/bin:', ['/opt/a'], 'append'), '/usr/bin:/opt/a')
  assert.equal(composePath(undefined, ['/opt/a'], 'append'), '/opt/a')
  // append 模式下已在 PATH 中的目录不重复追加
  assert.equal(composePath('/opt/a:/usr/bin', ['/opt/a', '/opt/b'], 'append'), '/opt/a:/usr/bin:/opt/b')
})

test('sanitizePrefs 收敛非法输入并归一化历史形态', () => {
  // 非法 mode 回落到 prepend；字段缺失时补默认值
  const prefs = sanitizePrefs({ mode: 'sideways' })
  assert.equal(prefs.mode, 'prepend')
  assert.deepEqual(prefs.pathEntries, DEFAULT_PREFS.pathEntries)
  assert.deepEqual(prefs.sandboxRoots, DEFAULT_PREFS.sandboxRoots)
  // 历史字符串形态与相对路径一并归一化
  const merged = sanitizePrefs({ mode: 'append', pathEntries: '/a\nrelative\n/a\n', sandboxRoots: null })
  assert.equal(merged.mode, 'append')
  assert.deepEqual(merged.pathEntries, ['/a'])
  assert.deepEqual(merged.sandboxRoots, DEFAULT_PREFS.sandboxRoots)
  // 非对象输入不抛错
  for (const value of [null, undefined, 42, 'x', []]) {
    assert.doesNotThrow(() => sanitizePrefs(value))
  }
})

test('loadPrefs / savePrefs 在 $DSH_HOME 下往返，损坏文件回落默认值', () => {
  // 确认隔离生效：prefs.json 必须落在测试自己的 DSH_HOME 里
  assert.equal(prefsFile, path.join(process.env.DSH_HOME, 'dsh-path-tool', 'prefs.json'))

  // 文件不存在时返回默认值
  assert.deepEqual(loadPrefs(), sanitizePrefs(DEFAULT_PREFS))

  // 写入后读回同样的值
  const written = { pathEntries: ['/opt/x', '/opt/y'], mode: 'append', sandboxRoots: ['/opt/cache'] }
  savePrefs(written)
  assert.deepEqual(loadPrefs(), written)
  assert.deepEqual(JSON.parse(fs.readFileSync(prefsFile, 'utf8')), written)

  // 文件损坏时也回落默认值，而不是抛错
  fs.writeFileSync(prefsFile, '{ not json')
  assert.deepEqual(loadPrefs(), sanitizePrefs(DEFAULT_PREFS))
})

test('ensureRoots 只创建缺失的绝对目录', () => {
  const f = fixture()
  try {
    const missing = path.join(f.base, 'nested', 'cache')
    const created = ensureRoots([missing, f.cache, 'relative/path', 42])
    // 已存在的 f.cache、相对路径与非字符串都不新建
    assert.deepEqual(created, [missing])
    assert.ok(fs.statSync(missing).isDirectory())
    // 再跑一次不应重复报告
    assert.deepEqual(ensureRoots([missing]), [])
    // 非法输入不抛错
    assert.deepEqual(ensureRoots(undefined), [])
  } finally {
    f.cleanup()
  }
})

test('grantRoots 对不存在的路径返回空', () => {
  assert.deepEqual(grantRoots([path.join(os.homedir(), '.dsh-path-tool-missing-xyz')], {}), [])
})

/**
 * 模拟 cordis traceable 代理的关键行为：读取方法会返回一层新包装，
 * 因此实现里不能用 === 比较方法身份来判断是否由自己包装。
 */
function traceable(target) {
  return new Proxy(target, {
    get(object, property, receiver) {
      const value = Reflect.get(object, property, receiver)
      if (typeof property === 'symbol' || typeof value !== 'function') return value
      return new Proxy(value, { apply: (fn, thisArg, args) => Reflect.apply(fn, thisArg, args) })
    },
    set: (object, property, value, receiver) => Reflect.set(object, property, value, receiver)
  })
}

test('经过 traceable 代理的包装可以被正确还原', async () => {
  const f = fixture()
  try {
    const raw = {
      async confine() {
        return bwrapConfined(f.workspace)
      }
    }
    const provider = traceable(raw)
    const restore = patchSandboxWrites(provider, () => [f.cache])
    const policy = { mode: 'workspace-write', workspaceRoot: f.workspace }
    assert.ok((await provider.confine([], policy)).argv.includes(f.cache))
    restore()
    assert.equal(Object.getOwnPropertySymbols(raw).length, 0)
    assert.ok(!(await provider.confine([], policy)).argv.includes(f.cache))
  } finally {
    f.cleanup()
  }
})

test('经过 traceable 代理的执行器包装可以被正确还原', () => {
  class Executor {
    resolve(request) {
      return { command: request.command, workdir: '/', timeoutMs: 1, onExpiry: 'kill', stdoutMaxBytes: 1, env: {} }
    }
    execute(spec) {
      return spec
    }
  }
  const raw = new Executor()
  const executor = traceable(raw)
  const restore = patchExecutor(executor, () => ({ pathEntries: ['/opt/a'], mode: 'prepend' }))
  assert.equal(executor.resolve({ command: 'true' }).env.PATH.split(':')[0], '/opt/a')
  restore()
  assert.equal(Object.getOwnPropertySymbols(raw).length, 0)
  assert.equal(Object.prototype.hasOwnProperty.call(raw, 'execute'), false)
  assert.equal(raw.resolve({ command: 'true' }).env.PATH, undefined)
})
