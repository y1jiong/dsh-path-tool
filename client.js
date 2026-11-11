/**
 * dsh-path-tool 的浏览器半边：在 Plugins 页「已安装」里本插件的配置页显示表单。
 *
 * 该文件就是运行时契约——`window.__ModuleLoader__.load` 的懒加载 CJS 工厂，
 * 无需打包。React 来自浏览器模块表，因此 **不** 把 react 列进
 * `dsh.client.external`。
 *
 * 按官方插件规范（cordis-plugin-development/references/practices.md），这里
 * 刻意不 require 任何 Harness Client 包（含 ui-primitives、locale）：那些包会
 * 无预警变更，而普通 JS 插件没有类型检查。因此控件自绘，样式只用
 * `--dsw-alias-*` 主题 token，于是 token 改名只会影响观感，不会导致渲染崩溃。
 *
 * 注册的席位是官方 slot `plugins.bundle.config`，**key = npm 包名**；该卡片渲染在
 * 本 bundle 详情页（插件页 → 已安装 → dsh-path-tool）的 `view: 'page'` 位置。
 * 列表里那一行说明由包描述承担，故 `view: 'summary'` 返回 null。
 * 数据源是 Host 路由 `GET/PUT /dsh-path-tool/prefs`（`prefs.json` 为权威）。
 */
window.__ModuleLoader__.load({
	id: 'dsh-path-tool',
	factory: (require) => {
		var module = { exports: {} }
		var exports = module.exports
		Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

		const React = require('react')
		const h = React.createElement

		/** npm 包名；`plugins.bundle.config` 以它派发某个 bundle 的配置。 */
		const PKG_NAME = 'dsh-path-tool'
		/** 本插件 Loader 行 id（bundle 行落在 profile 根 Include 下，带 include: 前缀）。 */
		const ROW_ID = 'include:dsh-path-tool'
		/** Host 偏好路由。 */
		const PREFS_URL = '/dsh-path-tool/prefs'
		/** 本页面拥有的字典命名空间。 */
		const NS = 'settings.dshPathTool'
		/**
		 * 「恢复默认」的兜底值：真正的平台默认值由 Host 随 GET 返回。
		 * 浏览器不知道 Host 跑在哪台机器上，写死 mac/Linux 任一平台的路径都会让
		 * 另一个平台上的「恢复默认」补进一堆不存在的目录。
		 */
		const FALLBACK_DEFAULTS = { pathEntries: [], sandboxRoots: [] }

		/** 中文文案；与 locale/zh.json 保持一致（后者供 Host 侧清单展示）。 */
		const zh = {
			title: '终端路径工具',
			summary: '为模型执行的每条 shell 命令追加 PATH 目录，并放宽 workspace-write 的额外可写目录。',
			pathEntries: '追加的 PATH 目录',
			pathEntriesHint: '按优先级从高到低排列，必须是以 / 开头的绝对路径；非绝对路径会被 Host 忽略。',
			pathEntriesEmpty: '还没有任何目录。点下面的按钮添加。',
			addEntry: '＋ 添加目录',
			removeEntry: '删除该行',
			entryPlaceholder: '/usr/local/bin',
			restoreDefaults: '恢复默认目录',
			restoreConfirm: '确认恢复默认目录？会补回缺失的默认项，不会删除你已填的。',
			restoreConfirmAction: '确认恢复',
			cancel: '取消',
			sandboxRoots: 'workspace-write 额外可写目录',
			sandboxRootsHint: '仅在受限模式（workspace-write）下生效：这些目录会被额外放行写入，避免每条命令都触发沙箱审批；不存在的目录会自动创建。只放宽 shell，文件工具不受影响。',
			sandboxRootsEmpty: '还没有任何目录。点下面的按钮添加。',
			sandboxInactive: '沙盒放宽未接入：Host 侧的 ctx.sandbox 不可用，这里配置的可写目录暂不生效。',
			sandboxEntryPlaceholder: '/absolute/path/to/go-build',
			restoreSandboxConfirm: '确认恢复默认的可写目录？会补回缺失的默认项，不会删除你已填的。',
			mode: '注入位置',
			modeHint: '「前置」让这些目录排在系统 PATH 之前，同名命令优先用这里的；「后置」则只在系统 PATH 里找不到时才生效。',
			prepend: '前置（优先）',
			append: '后置（兜底）',
			prependHint: '这些目录排在系统 PATH 之前，同名命令优先用它。',
			appendHint: '这些目录排在系统 PATH 之后，仅当系统 PATH 里找不到时才生效。',
			save: '保存',
			saving: '保存中…',
			saved: '已保存，下一条命令即生效。',
			loading: '读取设置中…',
			loadFailed: '读取设置失败。',
			retry: '重试',
			saveFailed: '保存失败，草稿已保留。',
			dirty: '有未保存的修改。'
		}
		/** 英文文案。 */
		const en = {
			title: 'Terminal PATH Tool',
			summary: 'Prepend PATH directories for every model shell command and widen extra writable roots under workspace-write.',
			pathEntries: 'Extra PATH directories',
			pathEntriesHint: 'Highest priority first; each must be an absolute path starting with /. Non-absolute entries are ignored by the Host.',
			pathEntriesEmpty: 'No directories yet. Add one below.',
			addEntry: '+ Add directory',
			removeEntry: 'Remove this row',
			entryPlaceholder: '/usr/local/bin',
			restoreDefaults: 'Restore default directories',
			restoreConfirm: 'Restore the default directories? This adds back any missing defaults and never removes what you entered.',
			restoreConfirmAction: 'Restore',
			cancel: 'Cancel',
			sandboxRoots: 'Extra writable directories (workspace-write)',
			sandboxRootsHint: 'Only applies in the restricted workspace-write mode: these directories are additionally allowed for writing, so commands stop asking for sandbox approval. Missing directories are created automatically. Shell only — the file tools are unaffected.',
			sandboxRootsEmpty: 'No directories yet. Add one below.',
			sandboxInactive: 'Sandbox widening is not attached: the host exposes no ctx.sandbox, so these writable directories have no effect.',
			sandboxEntryPlaceholder: '/absolute/path/to/go-build',
			restoreSandboxConfirm: 'Restore the default writable directories? This adds back any missing defaults and never removes what you entered.',
			mode: 'Where to inject',
			modeHint: '“Prepend” puts these directories before the system PATH, so their commands win. “Append” only applies when the system PATH has no match.',
			prepend: 'Prepend (preferred)',
			append: 'Append (fallback)',
			prependHint: 'These directories come before the system PATH, so their commands win.',
			appendHint: 'These directories come after the system PATH and only apply when it has no match.',
			save: 'Save',
			saving: 'Saving…',
			saved: 'Saved; the next command picks it up.',
			loading: 'Loading settings…',
			loadFailed: 'Could not read settings.',
			retry: 'Retry',
			saveFailed: 'Save failed; your draft is kept.',
			dirty: 'Unsaved changes.'
		}

		/** 仅使用主题 token，避免字面色值。 */
		const S = {
			page: { display: 'flex', flexDirection: 'column', gap: '12px' },
			field: { display: 'flex', flexDirection: 'column', gap: '4px' },
			label: { fontSize: '13px', color: 'var(--dsw-alias-label-primary)' },
			hint: { margin: '0', fontSize: '12px', color: 'var(--dsw-alias-label-tertiary)' },
			notice: { margin: '0', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
			invalid: { margin: '0', fontSize: '12px', color: 'var(--dsw-alias-state-error-primary)' },
			textarea: {
				boxSizing: 'border-box',
				width: '100%',
				minHeight: '104px',
				padding: '6px 8px',
				fontFamily: 'inherit',
				fontSize: '13px',
				lineHeight: '1.5',
				resize: 'vertical',
				borderRadius: '6px',
				border: '0.5px solid var(--dsw-alias-border-l4)',
				background: 'var(--dsw-alias-bg-layer-3)',
				color: 'var(--dsw-alias-label-primary)'
			},
			input: {
				boxSizing: 'border-box',
				width: '100%',
				height: '30px',
				padding: '0 8px',
				fontFamily: 'inherit',
				fontSize: '13px',
				borderRadius: '6px',
				border: '0.5px solid var(--dsw-alias-border-l4)',
				background: 'var(--dsw-alias-bg-layer-3)',
				color: 'var(--dsw-alias-label-primary)'
			},
			/** 目录行容器：列向排列，每行「输入框 + 删除」。 */
			rows: { display: 'flex', flexDirection: 'column', gap: '6px' },
			row: { display: 'flex', alignItems: 'center', gap: '6px' },
			/** 行内输入框：占据剩余宽度（flex:1），并允许在窄容器里收缩。 */
			rowInput: {
				boxSizing: 'border-box',
				flex: '1 1 auto',
				minWidth: '0',
				height: '30px',
				padding: '0 8px',
				fontFamily: 'inherit',
				fontSize: '13px',
				borderRadius: '6px',
				border: '0.5px solid var(--dsw-alias-border-l4)',
				background: 'var(--dsw-alias-bg-layer-3)',
				color: 'var(--dsw-alias-label-primary)'
			},
			/** 行内的删除按钮：固定方形，颜色用次级文本色。 */
			rowButton: {
				flex: '0 0 auto',
				width: '30px',
				height: '30px',
				lineHeight: '1',
				fontSize: '12px',
				fontFamily: 'inherit',
				cursor: 'pointer',
				borderRadius: '6px',
				border: '0.5px solid var(--dsw-alias-border-l3)',
				background: 'var(--dsw-alias-bg-layer-2)',
				color: 'var(--dsw-alias-label-secondary)'
			},
			/** 添加行按钮：与行内输入框同高，但不参与拉伸。 */
			addButton: {
				alignSelf: 'flex-start',
				height: '30px',
				padding: '0 10px',
				fontFamily: 'inherit',
				fontSize: '13px',
				cursor: 'pointer',
				borderRadius: '6px',
				border: '0.5px dashed var(--dsw-alias-border-l3)',
				background: 'transparent',
				color: 'var(--dsw-alias-label-secondary)'
			},
			/** 操作行：左「添加目录」、右「恢复默认目录」。 */
			actionRow: { display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'space-between' },
			/** 操作行右侧的一组控件；二次确认时它容纳提示与两个按钮。 */
			actionRowEnd: {
				display: 'flex',
				alignItems: 'center',
				gap: '8px',
				justifyContent: 'flex-end',
				flexWrap: 'wrap'
			},
			/** 危险/确认按钮：表面色 + 危险色描边与文字，避免用彩色的链接色。 */
			dangerButton: {
				height: '30px',
				padding: '0 12px',
				fontFamily: 'inherit',
				fontSize: '13px',
				cursor: 'pointer',
				borderRadius: '6px',
				border: '0.5px solid var(--dsw-alias-state-error-primary)',
				background: 'var(--dsw-alias-bg-layer-2)',
				color: 'var(--dsw-alias-state-error-primary)'
			},
			/** 二次确认时的提示文字；随内容收缩，不抢占整行。 */
			confirmLabel: { margin: '0', flex: '0 1 auto', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
			/** 「有未保存修改」提示：用警示色做成胶囊高亮，避免与普通提示文字混同而被忽略。 */
			dirtyChip: {
				margin: '0',
				padding: '2px 8px',
				borderRadius: '999px',
				fontSize: '12px',
				fontWeight: '600',
				background: 'var(--dsw-alias-state-warn-tertiary)',
				color: 'var(--dsw-alias-state-warn-primary)'
			},
			/**
			 * 分段单选：容器用 selector 底色，选中段用更高一层的表面色。
			 * `alignSelf: flex-start` 是必需的——父级 `S.field` 是列向 flex，
			 * 子项默认在交叉轴 stretch，会被拉成满宽，于是短按钮配一条横贯屏幕的底色。
			 */
			segmented: {
				display: 'inline-flex',
				alignSelf: 'flex-start',
				padding: '2px',
				gap: '2px',
				borderRadius: '6px',
				background: 'var(--dsw-specific-selector)'
			},
			segment: {
				height: '26px',
				padding: '0 10px',
				fontFamily: 'inherit',
				fontSize: '12px',
				cursor: 'pointer',
				border: 'none',
				borderRadius: '4px',
				background: 'transparent',
				color: 'var(--dsw-alias-label-secondary)'
			},
			segmentActive: {
				height: '26px',
				padding: '0 10px',
				fontFamily: 'inherit',
				fontSize: '12px',
				cursor: 'pointer',
				border: 'none',
				borderRadius: '4px',
				background: 'var(--dsw-alias-bg-layer-1)',
				color: 'var(--dsw-alias-label-primary)'
			},
			footer: { display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'flex-end' },
			button: {
				height: '30px',
				padding: '0 12px',
				fontFamily: 'inherit',
				fontSize: '13px',
				cursor: 'pointer',
				borderRadius: '6px',
				border: '0.5px solid var(--dsw-alias-border-l3)',
				background: 'var(--dsw-alias-bg-layer-2)',
				color: 'var(--dsw-alias-label-primary)'
			}
		}

		/** 本页面组件共享的可见性通知集合（同一 bundle 页可能同时挂多个席位）。 */
		const listeners = new Set()
		/** 广播一次变化。 */
		function notify() {
			for (const listener of Array.from(listeners)) {
				try {
					listener()
				} catch {
					/* 组件可能已卸载 */
				}
			}
		}

		/**
		 * 跨席位共享的偏好状态快照。
		 *
		 * 必须是 `let` 并在每次变化时整体替换：React 的 `useSyncExternalStore`
		 * 依赖快照引用变化来判断是否需要重渲染（见 {@link update}）。
		 */
		let state = {
			/** 已保存的偏好；null 表示尚未读到。 */
			saved: null,
			/** Host 按平台生成的默认偏好，供「恢复默认」使用。 */
			defaults: null,
			/** Host 运行状态：平台与沙盒放宽是否已接入。 */
			status: null,
			loading: true,
			failed: false,
			/** 「已保存值」的代号；每次它真正变化时 +1，组件据此重建本地编辑行。 */
			syncKey: 0
		}
		/** 进行中的读取，避免多个组件各拉一次。 */
		let pending = null

		/**
		 * 替换状态快照并广播。
		 *
		 * 必须**整体替换** `state` 对象，不能原地改字段：React 的
		 * `useSyncExternalStore` 用 `Object.is` 比较连续两次快照，引用不变就认为
		 * 没有变化并跳过重渲染——原地改字段会让通知发出去而界面不动
		 * （表现就是首次进入一直停在 loading）。
		 * @param patch - 要合并进快照的字段。
		 */
		function update(patch) {
			// syncKey 只在「已保存值」真正变化时 +1，供组件判断何时该重建本地编辑行。
			const savedChanged = 'saved' in patch && patch.saved !== state.saved
			state = { ...state, ...patch, syncKey: state.syncKey + (savedChanged ? 1 : 0) }
			notify()
		}

		/**
		 * 从 Host 读取偏好；多个组件共享同一次进行中的请求。
		 * @param force - 为 true 时忽略进行中的请求并重新进入 loading（用于「重试」）。
		 * @returns 本次读取的 promise。
		 */
		function load(force) {
			if (pending !== null) return pending
			if (force === true) update({ loading: true, failed: false })
			pending = fetch(PREFS_URL, { headers: { accept: 'application/json' } })
				.then((response) => response.json())
				.then((payload) => {
					const saved = payload?.prefs ?? null
					const defaults = payload?.defaults ?? null
					const status = payload?.status ?? null
					update({ saved, defaults, status, loading: false, failed: saved === null })
				})
				.catch(() => {
					update({ loading: false, failed: true })
				})
				.finally(() => {
					pending = null
				})
			return pending
		}

		/** 把草稿写回 Host。 */
		async function persist(draft) {
			const response = await fetch(PREFS_URL, {
				method: 'PUT',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify(draft)
			})
			const payload = await response.json()
			if (payload?.ok !== true) throw new Error(String(payload?.error ?? 'rejected'))
			update({ saved: payload.prefs ?? draft, failed: false })
			return true
		}

		/** 订阅偏好状态变化；返回取消订阅函数。 */
		function subscribe(listener) {
			listeners.add(listener)
			return () => {
				listeners.delete(listener)
			}
		}

		/** 读取当前快照；每次变化都换新对象，故引用变化即代表内容变化。 */
		function snapshot() {
			return state
		}

		/**
		 * 一个带标签与提示的单行文本框。
		 * @param props - 字段文案、当前值与编辑回调。
		 * @returns 控件元素。
		 */
		function Field(props) {
			return h(
				'div',
				{ style: S.field },
				h('label', { htmlFor: props.id, style: S.label }, props.label),
				h('input', {
					id: props.id,
					type: 'text',
					style: S.input,
					value: props.text,
					disabled: props.disabled,
					spellCheck: false,
					placeholder: props.placeholder,
					onChange: (event) => props.onEdit(event.target.value)
				}),
				h('p', { style: S.hint }, props.hint)
			)
		}

		/**
		 * PATH 目录列表：每个目录一个单行输入框，可逐条增删。
		 *
		 * 用多行增删而不是一个大文本框：目录是**一条条独立的项**，逐条编辑/删除比在
		 * 文本里调换行更直观，也不必让用户关心分隔符。
		 * @param props - 标签、提示、当前目录数组与增删改回调。
		 * @returns 列表编辑器。
		 */
		function EntriesEditor(props) {
			const rows = props.rows
			const removeLabel = props.removeLabel
			return h(
				'div',
				{ style: S.field, 'data-testid': props.testId },
				h('span', { style: S.label }, props.label),
				h(
					'div',
					{ style: S.rows },
					rows.length === 0
						? h('p', { style: S.hint }, props.emptyHint)
						: rows.map((row, index) =>
								h(
									'div',
									{ key: row.key, style: S.row },
									h('input', {
										type: 'text',
										style: S.rowInput,
										value: row.value,
										disabled: props.disabled,
										spellCheck: false,
										placeholder: props.placeholder,
										'aria-label': `${props.label} ${index + 1}`,
										onChange: (event) => props.onChange(row.key, event.target.value)
									}),
									h(
										'button',
										{
											type: 'button',
											style: S.rowButton,
											disabled: props.disabled,
											title: removeLabel,
											'aria-label': `${removeLabel}: ${row.value || index + 1}`,
											onClick: () => props.onRemove(row.key)
										},
										'✕'
									)
								)
							)
				),
				// 「添加目录」与「恢复默认目录」同行：左侧添加，右侧恢复。
				h(
					'div',
					{ style: S.actionRow },
					h(
						'button',
						{ type: 'button', style: S.addButton, disabled: props.disabled, onClick: props.onAdd },
						props.addLabel
					),
					// 「恢复默认」单个按钮时右对齐；二次确认时它变成一组紧凑控件，同样右对齐。
					h('div', { style: S.actionRowEnd }, props.actions)
				),
				h('p', { style: S.hint }, props.hint)
			)
		}

		/**
		 * 管理「恢复默认」的二次确认态：点击后进入确认态，确认才真正生效，
		 * 取消或 8 秒无操作自动收回。每个目录区块各持一份，互不影响。
		 * @returns 当前是否处于确认态，以及进入 / 取消动作。
		 */
		function useRestoreConfirm() {
			const [confirming, setConfirming] = React.useState(false)
			React.useEffect(() => {
				if (!confirming) return undefined
				const timer = setTimeout(() => setConfirming(false), 8000)
				return () => clearTimeout(timer)
			}, [confirming])
			return {
				confirming,
				ask: () => setConfirming(true),
				cancel: () => setConfirming(false)
			}
		}

		/**
		 * 一个目录列表区块：标题 + 逐行输入 + 「添加目录」/「恢复默认目录」。
		 *
		 * PATH 目录与沙盒可写目录都用它，因此两者在界面与交互上完全一致。
		 * @param props - 区块文案、当前行、增删改回调与「恢复默认」动作。
		 * @returns 区块元素。
		 */
		function DirectorySection(props) {
			const t = props.t
			const confirm = useRestoreConfirm()
			const actions = confirm.confirming
				? [
						h('span', { key: 'ask', style: S.confirmLabel, role: 'status' }, props.confirmText),
						h(
							'button',
							{ key: 'cancel', type: 'button', style: S.button, disabled: props.disabled, onClick: confirm.cancel },
							t('cancel')
						),
						h(
							'button',
							{
								key: 'ok',
								type: 'button',
								style: S.dangerButton,
								disabled: props.disabled,
								onClick: () => {
									confirm.cancel()
									props.onRestoreDefaults()
								}
							},
							t('restoreConfirmAction')
						)
					]
				: h(
						'button',
						{ type: 'button', style: S.button, disabled: props.disabled, onClick: confirm.ask },
						t('restoreDefaults')
					)
			return h(EntriesEditor, {
				testId: props.testId,
				label: props.label,
				hint: props.hint,
				emptyHint: props.emptyHint,
				addLabel: t('addEntry'),
				removeLabel: t('removeEntry'),
				placeholder: props.placeholder,
				rows: props.rows,
				disabled: props.disabled,
				onAdd: props.onAdd,
				onChange: props.onChange,
				onRemove: props.onRemove,
				actions
			})
		}

		/**
		 * 二选一的分段单选控件（`role="radiogroup"`）。
		 *
		 * 用真正的单选语义而不是文本框：该字段只有两个合法取值，让用户手打字符串
		 * 既容易写错也没有反馈。左右方向键按 ARIA radiogroup 惯例在选项间移动。
		 * @param props - 标签、提示、当前值与选项列表。
		 * @returns 分段控件。
		 */
		function ModeChoice(props) {
			const options = props.options
			const labelId = React.useId()
			const move = (delta) => {
				if (props.disabled) return
				const at = options.findIndex((option) => option.value === props.value)
				const next = options[(at + delta + options.length) % options.length]
				if (next !== undefined) props.onChange(next.value)
			}
			return h(
				'div',
				{ style: S.field },
				h('span', { id: labelId, style: S.label }, props.label),
				h(
					'div',
					{
						role: 'radiogroup',
						'aria-labelledby': labelId,
						style: S.segmented,
						onKeyDown: (event) => {
							if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
								event.preventDefault()
								move(1)
							} else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
								event.preventDefault()
								move(-1)
							}
						}
					},
					options.map((option) => {
						const selected = option.value === props.value
						return h(
							'button',
							{
								key: option.value,
								type: 'button',
								role: 'radio',
								'aria-checked': selected,
								'data-value': option.value,
								title: option.description,
								disabled: props.disabled,
								tabIndex: selected ? 0 : -1,
								style: selected ? S.segmentActive : S.segment,
								onClick: () => {
									if (!props.disabled) props.onChange(option.value)
								}
							},
							option.label
						)
					})
				),
				h('p', { style: S.hint }, props.hint)
			)
		}

		/**
		 * 配置卡片：`summary` 返回 null（列表一行说明由包描述承担），
		 * `page` 渲染表单。
		 * @param props - 视图、文案与注入的快照 hook。
		 * @returns 表单，或 null。
		 */
		function PathCard(props) {
			const t = props.t
			const useSnapshot = props.usePathCard
			const snap = useSnapshot((value) => value)
			const [draft, setDraft] = React.useState(null)
			const [saving, setSaving] = React.useState(false)
			const [failed, setFailed] = React.useState(false)
			const [savedFlash, setSavedFlash] = React.useState(false)
			/**
			 * 每个列表字段各自的编辑行缓存：字段名 → { syncKey, rows }。
			 *
			 * 必须**按字段分桶**：两个列表区块在同一次渲染里都会调用 `entriesIn`，
			 * 若共用一个 ref，后读的字段会覆盖先读的，导致其中一个列表渲染成空
			 * （且保存时写空）。`syncKey` 记住这份缓存对应哪一代已保存值，换代时重建。
			 */
			const rowsRef = React.useRef(new Map())
			/** 新行 key 的递增计数器，只增不减以保证 key 永不重复。 */
			const nextKey = React.useRef(0)

			// 所有 hook 必须在任何 early return 之前调用，否则 summary/page 两种视图
			// 会走到不同的 hook 数量上（React 直接报错）。

			// 首次进入时拉取偏好。放在 effect 里而不是 subscribe 中：React 挂载阶段
			// 建立订阅，此时发出的通知早于订阅登记。
			React.useEffect(() => {
				load()
			}, [])

			// 「已保存值」换代后清空未保存修改（含保存成功后由 Host 回读的那次）
			React.useEffect(() => {
				setDraft(null)
				setFailed(false)
			}, [snap.syncKey])

			if (props.view === 'summary') return null
			if (snap.loading) return h('p', { style: S.notice, role: 'status' }, t('loading'))
			if (snap.saved === null) {
				return h(
					'div',
					{ style: S.field },
					h('p', { style: S.invalid, role: 'status' }, t('loadFailed')),
					h('button', { type: 'button', style: S.button, onClick: () => load(true) }, t('retry'))
				)
			}

			const saved = snap.saved
			/** 「恢复默认」补回的目录；Host 不可达时用空列表，按钮仍是安全的空操作。 */
			const defaults = snap.defaults ?? FALLBACK_DEFAULTS

			/**
			 * 读取某个列表字段的编辑行；必要时在**渲染期惰性派生**。
			 *
			 * 关键：行数据必须在渲染期就能得到，不能依赖 `useEffect` 去填充 ref
			 * ——effect 在首次渲染之后才跑，而 render 已经先读了 ref，于是首次渲染
			 * 永远拿到空列表（界面显示「还没有任何目录」，保存就把空列表写盘）。
			 * 缓存按「字段 + syncKey」区分，因此两个列表各自独立、互不串行；
			 * 同一代内复用 ref 以保住输入焦点与光标位置。
			 * @param field - 偏好里的字段名（`pathEntries` / `sandboxRoots`）。
			 * @returns 该字段的编辑行数组。
			 */
			const entriesIn = (field) => {
				let bucket = rowsRef.current.get(field)
				if (bucket === undefined || bucket.syncKey !== snap.syncKey) {
					const rows = (saved[field] ?? []).map((value) => {
						nextKey.current += 1
						return { key: `row-${nextKey.current}`, value }
					})
					bucket = { syncKey: snap.syncKey, rows }
					rowsRef.current.set(field, bucket)
				}
				return bucket.rows
			}
			/**
			 * 原地更新某字段的编辑行。
			 * @param field - 字段名。
			 * @param change - 由当前行数组算出新行数组。
			 */
			const mutateEntries = (field, change) => {
				const bucket = rowsRef.current.get(field)
				if (bucket !== undefined) bucket.rows = change(entriesIn(field))
				markDirty()
			}
			const valuesOf = (field) => entriesIn(field).map((entry) => entry.value)

			// —— 草稿：只记录「哪些字段被改过」。列表数据的唯一来源是 entriesIn()，
			//    绝不另存一份：两份会分叉，保存时就会把过期的列表写盘。
			const dirty = draft !== null
			const mode = draft === null ? saved.mode : draft.mode
			const pathRows = entriesIn('pathEntries')
			const sandboxRows = entriesIn('sandboxRoots')
			const markDirty = () => {
				setDraft({ mode })
				setSavedFlash(false)
				setFailed(false)
			}
			const editEntry = (field, key, value) =>
				mutateEntries(field, (rows) => rows.map((row) => (row.key === key ? { key, value } : row)))
			const removeEntry = (field, key) =>
				mutateEntries(field, (rows) => rows.filter((row) => row.key !== key))
			const addEntry = (field) =>
				mutateEntries(field, (rows) => {
					nextKey.current += 1
					return [...rows, { key: `row-${nextKey.current}`, value: '' }]
				})
			const setMode = (nextMode) => {
				setDraft({ mode: nextMode })
				setSavedFlash(false)
				setFailed(false)
			}
			// 恢复默认 = 把缺失的默认项补到列表末尾并去重（不覆盖用户已填的项）。
			const restoreDefaults = (field, defaults) =>
				mutateEntries(field, (rows) => {
					const seen = new Set(rows.map((row) => row.value))
					const added = defaults
						.filter((entry) => !seen.has(entry))
						.map((value) => {
							nextKey.current += 1
							return { key: `row-${nextKey.current}`, value }
						})
					return [...rows, ...added]
				})

			const save = async () => {
				if (saving) return
				setSaving(true)
				try {
					const clean = (field) =>
						valuesOf(field)
							.map((entry) => entry.trim())
							.filter((entry) => entry !== '')
					await persist({
						pathEntries: clean('pathEntries'),
						sandboxRoots: clean('sandboxRoots'),
						mode
					})
					setDraft(null)
					setSavedFlash(true)
				} catch {
					setFailed(true)
				} finally {
					setSaving(false)
				}
			}

			return h(
				'div',
				{ style: S.page },
				h(DirectorySection, {
					t,
					testId: 'path-entries',
					label: t('pathEntries'),
					hint: t('pathEntriesHint'),
					emptyHint: t('pathEntriesEmpty'),
					confirmText: t('restoreConfirm'),
					placeholder: t('entryPlaceholder'),
					rows: pathRows,
					disabled: saving,
					onAdd: () => addEntry('pathEntries'),
					onChange: (key, value) => editEntry('pathEntries', key, value),
					onRemove: (key) => removeEntry('pathEntries', key),
					onRestoreDefaults: () => restoreDefaults('pathEntries', defaults.pathEntries ?? [])
				}),
				h(ModeChoice, {
					label: t('mode'),
					hint: t('modeHint'),
					value: mode,
					disabled: saving,
					options: [
						{ value: 'prepend', label: t('prepend'), description: t('prependHint') },
						{ value: 'append', label: t('append'), description: t('appendHint') }
					],
					onChange: setMode
				}),
				h(DirectorySection, {
					t,
					testId: 'sandbox-roots',
					label: t('sandboxRoots'),
					hint: t('sandboxRootsHint'),
					emptyHint: t('sandboxRootsEmpty'),
					confirmText: t('restoreSandboxConfirm'),
					placeholder: t('sandboxEntryPlaceholder'),
					rows: sandboxRows,
					disabled: saving,
					onAdd: () => addEntry('sandboxRoots'),
					onChange: (key, value) => editEntry('sandboxRoots', key, value),
					onRemove: (key) => removeEntry('sandboxRoots', key),
					onRestoreDefaults: () => restoreDefaults('sandboxRoots', defaults.sandboxRoots ?? [])
				}),
				// 沙盒放宽是可选接入：Host 没有 ctx.sandbox 时配置会静默无效，必须说明。
				snap.status !== null && snap.status.sandboxAttached === false
					? h('p', { style: S.invalid, role: 'status' }, t('sandboxInactive'))
					: null,
				// footer 右对齐：状态文字（保存失败 / 已保存 / 未保存高亮）紧贴保存按钮。
				// 提示与按钮是同一层级的兄弟节点，中间不留占位，二者自然相邻。
				h(
					'div',
					{ style: S.footer },
					failed ? h('p', { style: S.invalid, role: 'status' }, t('saveFailed')) : null,
					!failed && savedFlash ? h('p', { style: S.notice, role: 'status' }, t('saved')) : null,
					!failed && !savedFlash && dirty
						? h('p', { style: S.dirtyChip, role: 'status' }, t('dirty'))
						: null,
					h(
						'button',
						{
							type: 'button',
							style: S.button,
							disabled: saving || !dirty,
							onClick: save
						},
						saving ? t('saving') : t('save')
					)
				)
			)
		}

		/** 浏览器半边需要的 cordis 服务。 */
		const inject = ['slots', 'locale']

		/**
		 * 注册字典与卡片，并把卡片的可见性通知挂到本组件的生命周期上。
		 * @param ctx - 浏览器插件上下文。
		 * @param options - 卡片注册声明：slot 名与 key/rowId。
		 */
		function registerCard(ctx, options) {
			ctx.effect(
				() =>
					ctx.slots.inject(options.slot, () =>
						ctx.slots.register(
							{
								name: options.slot,
								...(options.key !== undefined ? { key: options.key } : {}),
								...(options.rowId !== undefined ? { rowId: options.rowId } : {}),
								locale: NS,
								inject: () => ({
									hooks: { pathCard: { getSnapshot: snapshot, subscribe } }
								})
							},
							PathCard
						)
					),
				`dsh-path-tool: ${options.slot}`
			)
		}

		/**
		 * 注册字典与两处配置席位。
		 * @param ctx - 浏览器插件上下文。
		 */
		function apply(ctx) {
			const t = ctx.locale.bind(NS)
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-path-tool: dictionaries')
			// ① bundle 详情页（插件页 → 已安装 → dsh-path-tool）的配置区
			registerCard(ctx, { slot: 'plugins.bundle.config', key: PKG_NAME })
			// ② 该行自身的 Configure 入口（key = <包名>#<行 id>）
			registerCard(ctx, { slot: 'plugins.row.config', key: `${PKG_NAME}#${ROW_ID}` })
			// 组件拿不到 t 时也要有文案兜底：槽位会按 locale 注入 t
			void t
		}

		exports.apply = apply
		exports.inject = inject
		exports.NS = NS
		return module.exports
	}
})
