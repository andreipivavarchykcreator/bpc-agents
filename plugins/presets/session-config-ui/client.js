// Фактический маршрут чата у композера: провайдер, модель и пресет до
// отправки. Данные берутся из состояния, которое Harness применит к сессии
// (проекции `modelSelection` и `agentPreset`), а не из догадок по DOM.
window.__ModuleLoader__.load({
  id: 'agents3-session-config-ui',
  factory: require => {
    const { createElement: h, Fragment, useEffect, useId, useRef, useState, useSyncExternalStore } = require('react')
    const { IconListPenOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives/client')

    const builtinNames = {
      bpc: 'BPC', ptc: 'PTC', minimal: 'Minimal', cordis: 'Creator',
    }
    const toolNames = {
      read_file: 'чтение файлов', write_file: 'запись файлов', edit_file: 'правка файлов',
      apply_patch: 'патчи', glob: 'поиск по путям', grep: 'поиск по тексту',
      list_directory: 'список папки', pwsh: 'терминал PowerShell', bash: 'терминал bash',
      present: 'выдача файлов', ask_user: 'вопросы пользователю', skill: 'навыки',
      subagent: 'субагенты', office: 'документы Office',
      atlassian_connections: 'подключения Jira/Confluence', jira_get_issue: 'чтение Jira',
      confluence_get_page: 'чтение Confluence', jira_write_issue: 'запись Jira',
    }
    const displayTool = name => toolNames[name] ?? name

    function restrictionsOf(preset) {
      const rows = preset?.config?.plugins
      if (!Array.isArray(rows)) return []
      const row = id => rows.find(item => item?.id === id)
      const fs = row('tool-fs')?.config ?? {}
      const result = []
      const shell = ['tool-pwsh', 'tool-bash', 'tool-pwsh-persistent', 'tool-bash-persistent']
        .some(id => row(id) && row(id).disabled !== true)
      if (shell && fs.write === false) result.push('Запись доступна через терминал')
      else if (fs.write === false && fs.edit === false && fs.applyPatch === false) result.push('Только чтение файлов')
      else {
        if (fs.write === false) result.push('Без создания файлов')
        if (fs.edit === false) result.push('Без правки файлов')
      }
      if (!shell) result.push('Без терминала')
      if (!row('tool-subagent') && !row('tool-subagent-fork')) {
        result.push('Без делегирования субагентам')
      }
      const atlassian = row('atlassian-tools')
      if (atlassian) {
        result.push(atlassian.config?.readOnly === true
          ? 'Jira и Confluence - только чтение'
          : 'Запись во внешние системы - с подтверждением')
      }
      return result
    }

    function presetNameOf(presetId, preset) {
      if (preset?.config?.name) return preset.config.name
      return builtinNames[presetId] ?? presetId ?? 'не выбран'
    }

    function ComposerControls({ sessionId, store, routeProps }) {
      const list = useSyncExternalStore(
        listener => store.subscribe(listener),
        () => store.getSnapshot(),
      )
      const session = list.byId?.[sessionId]
      const running = session?.running === true
      return h('div', { 'data-agents3-composer-controls': '' },
        h('span', { className: 'agents3-composer-controls' },
          routeProps && h(RouteChip, { ...routeProps, running })))
    }

    const memoryScopes = [
      ['general', 'Весь проект'],
      ['task-description', 'Описание задач'],
      ['code-review', 'Код-ревью'],
    ]

    function ProjectMemory({ sessionId }) {
      const [open, setOpen] = useState(false)
      const [record, setRecord] = useState(null)
      const [draft, setDraft] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [saved, setSaved] = useState(false)
      const [scope, setScope] = useState('general')
      const anchor = useRef(null)
      const trigger = useRef(null)
      const inputId = useId()
      const url = 'api/agents3/project-memory?sessionId=' + encodeURIComponent(sessionId)

      async function request(body, selected = scope) {
        setBusy(true)
        setError('')
        setSaved(false)
        try {
          const response = await fetch(url + '&scope=' + encodeURIComponent(selected), body ? {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
          } : { cache: 'no-store' })
          const data = await response.json()
          if (!response.ok) throw new Error(data.error)
          setRecord(data)
          setDraft(data.text)
          setSaved(typeof body?.text === 'string')
        } catch (cause) {
          setError(cause.message || 'Не удалось открыть правила проекта.')
        } finally {
          setBusy(false)
        }
      }
      const dirty = record?.scope === scope && draft.trim() !== record.text

      useEffect(() => {
        if (!open) return
        const closeOutside = event => {
          if (!anchor.current?.contains(event.target)) setOpen(false)
        }
        document.addEventListener('pointerdown', closeOutside)
        return () => document.removeEventListener('pointerdown', closeOutside)
      }, [open])

      function insert() {
        const editor = anchor.current?.closest('[data-composer-card]')?.querySelector('[data-composer-input][contenteditable="true"]')
        if (!editor || !record?.text) {
          setError('Черновик сейчас недоступен.')
          return
        }
        const hasDraft = Boolean(editor.innerText.trim())
        editor.focus()
        window.getSelection()?.collapse(editor, editor.childNodes.length)
        document.execCommand('insertText', false, (hasDraft ? '\n\n' : '') + 'Правила проекта:\n' + record.text)
        setOpen(false)
      }

      return h('div', { ref: anchor, className: 'agents3-project-memory', onKeyDown: event => {
        if (!open || event.key !== 'Escape') return
        event.stopPropagation()
        setOpen(false)
        trigger.current?.focus()
      } }, h('button', {
        ref: trigger, type: 'button', className: 'agents3-icon-button', 'aria-label': 'Память проекта',
        'aria-expanded': open, title: 'Память проекта', onClick: () => {
          setOpen(!open)
          if (!open && !dirty && !busy) void request()
        },
      }, h(IconListPenOutlineRegular, { size: 17, 'aria-hidden': true })),
      open && h('section', { 'aria-label': 'Память проекта', className: 'agents3-project-memory-panel' },
        h('strong', null, 'Память проекта'),
        h('label', null, 'Область применения',
          h('select', { value: scope, disabled: busy || dirty, onChange: event => {
            const selected = event.currentTarget.value
            setScope(selected)
            void request(undefined, selected)
          } }, memoryScopes.map(([value, label]) => h('option', { key: value, value }, label)))),
        record?.scope === scope && h(Fragment, null,
          h('small', { title: record.workspace }, record.workspace),
          h('label', { htmlFor: inputId }, 'Правила и исправления'),
          h('textarea', { id: inputId, value: draft, maxLength: 8000, rows: 5, disabled: busy,
            onChange: event => { setDraft(event.currentTarget.value); setSaved(false) },
            placeholder: 'Например, для отчётов используем формат из согласованного примера.' }),
          h('label', { className: 'agents3-project-memory-opt-in' },
            h('input', { type: 'checkbox', checked: record.automatic, disabled: busy || dirty,
              onChange: event => request({ workspace: record.workspace, automaticRevision: record.automaticRevision,
                automatic: event.currentTarget.checked }) }),
            'Добавлять подходящие правила в запросы к модели DeepSeek Harness'),
          h('div', { className: 'agents3-project-memory-actions' },
            h('button', { type: 'button', disabled: busy || !dirty,
              onClick: () => request({ workspace: record.workspace, revision: record.revision, text: draft }) }, 'Сохранить правила'),
            dirty
              ? h('button', { type: 'button', disabled: busy, onClick: () => { setDraft(record.text); setError('') } }, 'Отменить правки')
              : h('button', { type: 'button', disabled: busy || !record.text, onClick: insert }, 'Вставить в черновик'))),
        (error || saved || busy) && h('p', { role: error ? 'alert' : 'status' }, error || (busy ? 'Загрузка…' : 'Правила сохранены.')),
        error && h('button', { type: 'button', disabled: busy, onClick: () => request() }, 'Загрузить правила'),
        h('small', { className: 'agents3-project-memory-tip' },
          'В чате можно написать «Запомни для описания задач: …» или «Запомни для код-ревью: …».')))
    }

    function Recovery(props) {
      const list = useSyncExternalStore(
        listener => props.store.subscribe(listener),
        () => props.store.getSnapshot(),
      )
      const summary = list.byId?.[props.sessionId]
      const running = summary?.running === true
      const [progress, setProgress] = useState(null)
      const [hidden, setHidden] = useState(false)

      // Пока ход идёт, незакрытый ход в журнале - это работа, а не прерывание.
      // Перезапрашиваем на смене сессии, первом сообщении и по завершении хода,
      // чтобы баннер не висел на экране после того, как сессия продолжилась.
      useEffect(() => {
        setHidden(false)
        if (!summary || summary.blank) { setProgress(null); return }
        const request = new AbortController()
        fetch('api/agents3/session-progress?sessionId=' + encodeURIComponent(props.sessionId), {
          cache: 'no-store', signal: request.signal,
        }).then(response => response.ok ? response.json() : null)
          .then(result => {
            if (!request.signal.aborted) setProgress(result ? { ...result, sessionId: props.sessionId } : null)
          })
          .catch(() => { if (!request.signal.aborted) setProgress(null) })
        return () => request.abort()
      }, [props.sessionId, summary?.blank, running])

      const stale = progress?.sessionId !== props.sessionId
      if (hidden || running || stale || !progress?.interrupted) return null
      const files = progress.files ?? []
      const unknown = progress.unknown ?? []
      const continuePrompt = 'Продолжи прерванную задачу с последнего шага. Уже выполнено шагов: '
        + progress.steps + ', вызовов инструментов: ' + progress.toolCalls
        + '. Не повторяй подтверждённые действия; для незавершённых внешних операций сначала проверь состояние.'
      const insert = () => {
        const composer = document.querySelector(
          `[data-conversation-session="${props.sessionId}"] [data-composer-input][contenteditable="true"]`,
        )
        if (!composer) return
        composer.focus()
        document.execCommand('insertText', false, continuePrompt)
        composer.dispatchEvent(new InputEvent('input', { bubbles: true }))
        setHidden(true)
      }
      return h('section', { className: 'agents3-recovery', 'data-agents3-recovery': '', 'aria-label': 'Прерванная сессия' },
        h('h3', null, 'Сессия прервана'),
        h('p', { className: 'agents3-recovery-meta' },
          'Шагов: ' + progress.steps + ' · вызовов: ' + progress.toolCalls
          + (progress.failed ? ' · ошибок: ' + progress.failed : '')
          + (progress.pending ? ' · без результата: ' + progress.pending : '')),
        files.length
          ? h('p', null, h('strong', null, 'Созданные и изменённые файлы: '),
            files.map(path => path.split(/[\\/]/).at(-1)).join(', '))
          : null,
        unknown.length
          ? h('p', { className: 'agents3-recovery-warning' }, h('strong', null, 'Неизвестный исход: '),
            unknown.map(item => item.name + (item.object ? ' (' + item.object + ')' : '')).join('; ')
            + ' - проверьте результат перед повтором.')
          : null,
        h('div', { className: 'agents3-recovery-actions' },
          h('button', { type: 'button', onClick: insert }, 'Продолжить'),
          h('span', { className: 'agents3-recovery-hint' },
            'Контекст и подтверждённые результаты сохраняются; запись автоматически не повторяется.')))
    }

    function FirstRun(props) {
      const list = useSyncExternalStore(
        listener => props.store.subscribe(listener),
        () => props.store.getSnapshot(),
      )
      const [model, setModel] = useState(null)
      const [catalog, setCatalog] = useState(null)
      const summary = list.byId?.[props.sessionId]
      useEffect(() => {
        const request = new AbortController()
        fetch('api/agents3/default-model', { cache: 'no-store', signal: request.signal })
          .then(response => response.ok ? response.json() : null)
          .then(result => { if (!request.signal.aborted) setModel(result) })
          .catch(() => {})
        fetch('api/agents3/model-catalog', { cache: 'no-store', signal: request.signal })
          .then(response => response.ok ? response.json() : null)
          .then(result => { if (!request.signal.aborted) setCatalog(result) })
          .catch(() => {})
        return () => request.abort()
      }, [])
      if (!summary?.blank) return null
      const available = (catalog?.groups ?? catalog ?? [])
        .some(group => group.models?.some(item => item.available !== false))
      const folder = summary.cwd ? summary.cwd.split(/[\\/]/).filter(Boolean).at(-1) : ''
      const steps = [
        { key: 'key', label: model || available ? 'Ключ провайдера добавлен' : 'Добавьте ключ провайдера в Models', ok: Boolean(model) || available, action: 'Models' },
        { key: 'model', label: model ? 'Модель: ' + model.provider + ' / ' + model.model : 'Модель не выбрана', ok: Boolean(model), action: 'Models' },
        { key: 'folder', label: folder ? 'Рабочая папка: ' + folder : 'Выберите рабочую папку', ok: Boolean(folder) },
        { key: 'message', label: 'Напишите первую задачу в поле ввода', ok: false },
      ]
      return h('section', { className: 'agents3-first-run', 'data-agents3-first-run': '', 'aria-label': 'Первый запуск' },
        h('h3', null, 'Первый запуск'),
        h('ol', null, ...steps.map(step => h('li', { key: step.key, 'data-state': step.ok ? 'ok' : 'todo' },
          h('span', { className: 'agents3-first-run-mark', 'aria-hidden': true }, step.ok ? '✓' : '○'),
          h('span', null, step.label),
          step.action === 'Models' && !step.ok
            ? h('button', { type: 'button', className: 'agents3-first-run-link', onClick: () => props.openSection('Models') }, 'Открыть Models')
            : null))))
    }

    function SessionSkills({ sessionId, running, available }) {
      const [state, setState] = useState(null)
      useEffect(() => {
        const request = new AbortController()
        fetch('api/agents3/session-answers?view=skills&sessionId=' + encodeURIComponent(sessionId), {
          cache: 'no-store', signal: request.signal,
        }).then(response => {
          if (!response.ok) throw new Error()
          return response.json()
        }).then(result => { if (!request.signal.aborted) setState(result) })
          .catch(() => { if (!request.signal.aborted) setState({ error: true }) })
        return () => request.abort()
      }, [sessionId, running])
      if (!state || state.error) return h('p', { className: 'agents3-route-line' },
        state ? 'Журнал навыков недоступен' : 'Загружаются навыки сессии…')
      return h('details', { className: 'agents3-route-line' },
        h('summary', null, 'Навыки сессии · загружено ' + state.loaded.length),
        h('p', null, state.catalog
          ? (state.catalog.incomplete ? 'Частичный каталог' : 'Каталог последнего запроса') + ' · ' + (state.catalog.names.join(', ') || 'пуст')
          : available?.length ? 'Навыки пресета в этой папке · ' + available.map(skill => skill.name).join(', ')
            : 'В журнале пока нет каталога.'),
        state.loaded.length > 0 && h('ul', null, state.loaded.map(skill => h('li', { key: skill.name },
          skill.name, skill.turn != null && ' · ход ' + skill.turn,
          skill.directory && h('div', { style: { overflowWrap: 'anywhere' } }, skill.directory)))))
    }

    function RouteChip(props) {
      const state = useSyncExternalStore(
        listener => props.store.subscribe(listener),
        () => props.store.getSnapshot(),
      )
      const selection = useSyncExternalStore(
        listener => props.modelFace.subscribe(listener),
        () => props.modelFace.getSnapshot(),
      )
      const presetId = useSyncExternalStore(
        listener => props.presetFace.subscribe(listener),
        () => props.presetFace.getSnapshot(),
      )
      const [preset, setPreset] = useState(null)
      const [routes, setRoutes] = useState(null)
      const [connections, setConnections] = useState(null)
      const [routesRevision, setRoutesRevision] = useState(0)
      const [routeOpen, setRouteOpen] = useState(false)
      const answers = useRef(new Map())
      const decorateRef = useRef(() => {})

      useEffect(() => { props.load() }, [props])

      useEffect(() => {
        const request = new AbortController()
        fetch('api/agents3/routes-info', { cache: 'no-store', signal: request.signal })
          .then(response => response.ok ? response.json() : null)
          .then(result => { if (!request.signal.aborted) setRoutes(result) })
          .catch(() => { if (!request.signal.aborted) setRoutes(null) })
        return () => request.abort()
      }, [props.sessionId, routesRevision])

      // Модель каждого сохранённого ответа: журнал сессии, не текущий выбор.
      useEffect(() => {
        let timer
        let lastFetch = 0
        let attempts = 0
        const refresh = () => {
          if (attempts > 40) return
          const now = Date.now()
          if (now - lastFetch < 600) { timer = setTimeout(refresh, 600); return }
          lastFetch = now
          attempts++
          fetch('api/agents3/session-answers?sessionId=' + encodeURIComponent(props.sessionId), {
            cache: 'no-store',
          }).then(response => response.ok ? response.json() : null)
            .then(result => {
              const next = new Map()
              for (const answer of result?.answers ?? []) {
                if (answer.turn === null || answer.step === null) continue
                next.set(answer.turn + ':' + answer.step, answer)
              }
              answers.current = next
              decorateRef.current()
            })
            .catch(() => { /* подпись останется «Модель неизвестна» */ })
        }
        const paint = () => {
          const root = document.querySelector(`[data-conversation-session="${props.sessionId}"]`)
          if (!root) return
          const last = new Map()
          for (const item of root.querySelectorAll('[data-chat-flow-kind="assistant-step"]')) {
            const match = /assistant-step(\d+):(\d+)/.exec(item.dataset.chatNodeKey ?? '')
            if (match) last.set(match[1] + ':' + match[2], item)
          }
          for (const [step, item] of last) {
            let caption = item.querySelector(':scope > .agents3-answer-model')
            if (!caption) {
              caption = document.createElement('div')
              caption.className = 'agents3-answer-model'
              item.append(caption)
            }
            const answer = answers.current.get(step)
            const text = answer?.model
              ? 'Модель: ' + answer.model + (answer.provider ? ' · ' + answer.provider : '')
              : 'Модель неизвестна'
            if (caption.textContent !== text) caption.textContent = text
          }
        }
        decorateRef.current = paint
        paint()
        refresh()
        const root = document.querySelector(`[data-conversation-session="${props.sessionId}"]`)
        const observer = new MutationObserver(() => {
          paint()
          // Новый шаг или ещё не опознанная модель - повод перечитать журнал.
          const currentRoot = document.querySelector(`[data-conversation-session="${props.sessionId}"]`)
          const unknown = currentRoot !== null && [...currentRoot.querySelectorAll('.agents3-answer-model')]
            .some(caption => caption.textContent === 'Модель неизвестна')
          if (unknown || currentRoot?.querySelector('[data-chat-flow-kind="assistant-step"]:not(:has(.agents3-answer-model))')) {
            refresh()
          }
        })
        observer.observe(root ?? document.body, { childList: true, subtree: true })
        return () => {
          observer.disconnect()
          if (timer !== undefined) clearTimeout(timer)
        }
      }, [props.sessionId])

      useEffect(() => {
        if (!props.cwd) { setConnections(null); return }
        const request = new AbortController()
        fetch('api/agents3/workspace-connections?workspace=' + encodeURIComponent(props.cwd), {
          cache: 'no-store', signal: request.signal,
        }).then(response => response.ok ? response.json() : response.json().then(body => Promise.reject(new Error(body.error))))
          .then(result => { if (!request.signal.aborted) setConnections(result) })
          .catch(error => { if (!request.signal.aborted) setConnections({ error: error.message }) })
        return () => request.abort()
      }, [props.cwd, routesRevision])

      useEffect(() => {
        if (typeof presetId !== 'string' || !presetId) { setPreset(null); return }
        const request = new AbortController()
        fetch('api/agents3/preset-settings?id=' + encodeURIComponent(presetId) + '&sessionId=' + encodeURIComponent(props.sessionId), {
          cache: 'no-store', signal: request.signal,
        }).then(response => response.ok ? response.json() : null)
          .then(result => { if (!request.signal.aborted) setPreset(result) })
          .catch(() => { if (!request.signal.aborted) setPreset(null) })
        return () => request.abort()
      }, [presetId, props.sessionId, props.cwd])

      // `directory.current` уже сводит проекцию сессии с моделью по умолчанию
      // каталога, поэтому строка не расходится с тем, что применит Harness.
      const current = state.current ?? selection?.next ?? selection?.lastUsed ?? null
      const effort = current?.reasoningEffort ?? state.retainedEffort
      const group = current === null ? undefined : state.groups.find(item => item.id === current.provider)
      const model = group?.models.find(item => item.id === current.model)
      const providerName = group?.name ?? current?.provider ?? 'провайдер не выбран'
      const modelName = model?.name ?? current?.model ?? 'модель не выбрана'
      const presetLabel = presetNameOf(presetId, preset)
      const tools = preset?.capabilities?.tools ?? []
      const limits = restrictionsOf(preset)
      const routable = state.routable
      const routeLink = routes?.links?.find(link =>
        link.provider === current?.provider && link.model === current?.model)
      const linkLabels = {
        ok: 'маршрут подтверждён каталогом провайдера',
        missing: 'маршрута нет в каталоге - выберите доступную модель в Models',
        unknown: 'каталог недоступен: ' + (routeLink?.reason ?? 'состояние неизвестно'),
        unconfigured: 'модель не добавлена в профиль - добавьте её в Models',
      }
      const linkText = routes === null ? null
        : routeLink ? linkLabels[routeLink.state] ?? linkLabels.unknown : 'каталог для этого провайдера не настроен'
      const delegation = routes?.subagent
      const unavailableAllowed = (delegation?.allowed ?? []).filter(item => item.state !== 'ok').slice(0, 3)
      const connectionRows = connections?.connections ?? []

      if (current === null && presetId == null && state.status !== 'loading') return null

      const route = [providerName, modelName, effort, presetLabel].filter(Boolean).join(' · ')
      return h('details', { className: 'agents3-route', 'data-agents3-route': '',
        onToggle: event => {
          if (event.target !== event.currentTarget) return
          setRouteOpen(event.currentTarget.open)
          if (event.currentTarget.open) setRoutesRevision(value => value + 1)
        } },
        h('summary', {
          className: 'agents3-route-summary',
          title: 'Настройки следующего запроса: провайдер, модель, усилие, пресет',
          'aria-label': 'Настройки следующего запроса: ' + route,
        },
        h('span', { className: 'agents3-route-dot', 'data-state': routable === false ? 'error' : 'ok', 'aria-hidden': true }),
        h('span', { className: 'agents3-route-text' }, route),
        h('span', { className: 'agents3-route-caret', 'aria-hidden': true }, '▾')),
        h('div', { className: 'agents3-route-panel', role: 'group', 'aria-label': 'Детали конфигурации чата' },
          h('p', { className: 'agents3-route-line' },
            h('strong', null, 'Провайдер и модель: '), providerName + ' / ' + modelName,
            effort ? ' · усилие следующего запроса ' + effort : ''),
          routable === false
            ? h('p', { className: 'agents3-route-warning', role: 'status' },
              'Маршрут отсутствует в каталоге провайдера. Откройте Models и выберите доступную модель.')
            : null,
          h('p', { className: 'agents3-route-line' },
            h('strong', null, 'Пресет: '), presetLabel,
            preset?.config?.description ? ' - ' + preset.config.description : ''),
          h('p', { className: 'agents3-route-line' }, h('strong', null, 'Инструменты: '),
            tools.length ? tools.length + ' - ' + tools.slice(0, 10).map(displayTool).join(', ')
              + (tools.length > 10 ? ' и ещё ' + (tools.length - 10) : '')
              : state.status === 'loading' ? 'загружаются…' : 'пресет не сообщил список'),
          routeOpen && h(SessionSkills, { key: props.sessionId, sessionId: props.sessionId, running: props.running,
            available: preset?.capabilities?.skills }),
          h('p', { className: 'agents3-route-line' }, h('strong', null, 'Ограничения: '),
            limits.length ? limits.join('; ') : 'не заданы'),
          linkText ? h('p', { className: 'agents3-route-line' }, h('strong', null, 'Сверка с каталогом: '), linkText) : null,
          delegation ? h('p', { className: 'agents3-route-line' }, h('strong', null, 'Делегирование: '),
            delegation.enabled
              ? 'модели - ' + delegation.models + ' (подтверждено ' + delegation.modelsOk + ')'
              : 'выбор моделей субагентам не разрешён',
            ', пресеты - ' + (delegation.presets?.join(', ') ?? 'не заданы'),
            '. Изменить: Плагины → Субагент → Выбор модели',
            delegation.presets ? '; Agent presets → BPC → subagent' : '') : null,
          unavailableAllowed.length
            ? h('p', { className: 'agents3-route-warning' }, 'Недоступные маршруты субагентов: '
              + unavailableAllowed.map(item => item.provider + '/' + item.model + ' - ' + (item.reason ?? 'нет в каталоге')).join('; '))
            : null,
          connections?.error
            ? h('p', { className: 'agents3-route-warning' }, 'Подключения папки: ' + connections.error)
            : connectionRows.length
              ? h('div', { className: 'agents3-route-line' }, h('strong', null, 'Подключения папки: '),
                connectionRows.map((row, index) => h('span', { key: row.id },
                  (index > 0 ? '; ' : '') + row.kind + ' (' + row.id + '): '
                  + (row.credentialPresent ? 'ключ есть' : row.credentialInstruction ?? ('ключа нет - ' + row.credential))
                  + (row.operations.length ? ' · ' + row.operations.join('+') : '')
                  + (row.status === 'write-disabled' ? ' · запись отключена' : ''))))
              : connections === null ? null
                : h('p', { className: 'agents3-route-line' }, h('strong', null, 'Подключения папки: '),
                  connections.status === 'outside-workspace' ? 'настроены для других папок' : 'не настроены')))
    }

    const styles = `
      .agents3-route { position: relative; min-width: 0; max-width: 34rem; font: 12px/1.35 var(--ds-font-family-code, monospace); }
      .agents3-route-summary {
        display: flex; align-items: center; gap: 6px; min-width: 0; cursor: pointer;
        list-style: none; padding: 4px 8px; border: 1px solid var(--dsw-alias-border-l1, #38433e);
        border-radius: 999px; color: var(--dsw-alias-label-secondary, #c2bba8); background: transparent;
      }
      .agents3-route-summary::-webkit-details-marker { display: none; }
      .agents3-route-summary:hover { color: var(--dsw-alias-label-primary, #f2ede2); }
      .agents3-route-summary:focus-visible { outline: 2px solid var(--dsw-alias-link, #d1a953); outline-offset: 2px; }
      .agents3-route-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-success-primary, #7fbf8f); flex: none; }
      .agents3-route-dot[data-state="error"] { background: var(--dsw-alias-state-error-primary, #f5a083); }
      .agents3-route-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
      .agents3-route-caret { flex: none; opacity: .7; font-size: 10px; }
      .agents3-route-panel {
        position: absolute; bottom: calc(100% + 8px); left: 0; z-index: 60;
        display: grid; gap: 6px; width: min(30rem, 82vw); padding: 10px 12px;
        border: 1px solid var(--dsw-alias-border-l1, #38433e); border-radius: 8px;
        background: var(--dsw-alias-bg-layer-2, #1c211f); color: var(--dsw-alias-label-primary, #f2ede2);
        box-shadow: 0 10px 28px rgb(0 0 0 / 35%);
      }
      .agents3-route-panel p { margin: 0; overflow-wrap: anywhere; }
      .agents3-route-panel strong { color: var(--dsw-alias-label-tertiary, #a49d8c); font-weight: 600; }
      .agents3-route-warning { color: var(--dsw-alias-state-warn-primary, #f4bd56); }
      .agents3-answer-model {
        margin-top: 4px; font: 11px/1.4 var(--ds-font-family-code, monospace);
        color: var(--dsw-alias-label-tertiary, #a49d8c); opacity: .85;
      }
      /* Оба блока живут в слоте conversation.input.dock, который шире карточки
         ввода. Держим их в геометрии карточки: ширина колонки минус её
         боковые отступы, но не шире --dsh-composer-card-max-width. */
      .agents3-first-run,
      .agents3-recovery {
        box-sizing: border-box;
        width: calc(100% - 2 * var(--dsh-composer-side-clearance, 16px));
        max-width: var(--dsh-composer-card-max-width, 46rem);
        margin: 0 auto 8px;
      }
      .agents3-first-run {
        display: grid; gap: 6px; padding: 10px 12px;
        border: 1px solid var(--dsw-alias-border-l1, #38433e); border-radius: 8px;
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, #1c211f) 82%, transparent);
        font: 12px/1.45 var(--ds-font-family-code, monospace); color: var(--dsw-alias-label-secondary, #c2bba8);
      }
      .agents3-first-run h3 { margin: 0; font-size: 12px; color: var(--dsw-alias-label-primary, #f2ede2); }
      .agents3-first-run ol { display: grid; gap: 3px; margin: 0; padding: 0; list-style: none; }
      .agents3-first-run li { display: flex; align-items: baseline; gap: 7px; min-width: 0; }
      .agents3-first-run li[data-state="ok"] { color: var(--dsw-alias-label-primary, #f2ede2); }
      .agents3-first-run-mark { flex: none; width: 12px; color: var(--dsw-alias-link, #d1a953); }
      .agents3-first-run-link {
        margin-inline-start: auto; border: 1px solid var(--dsw-alias-border-l1, #38433e); border-radius: 4px;
        padding: 1px 7px; background: transparent; color: inherit; cursor: pointer; font: inherit;
      }
      .agents3-first-run-link:focus-visible { outline: 2px solid var(--dsw-alias-link, #d1a953); outline-offset: 2px; }
      .agents3-recovery {
        display: grid; gap: 6px; padding: 10px 12px;
        border: 1px solid var(--dsw-alias-state-warn-primary, #f4bd56); border-radius: 8px;
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, #1c211f) 88%, transparent);
        font: 12px/1.45 var(--ds-font-family-code, monospace); color: var(--dsw-alias-label-secondary, #c2bba8);
      }
      .agents3-recovery h3 { margin: 0; font-size: 12px; color: var(--dsw-alias-state-warn-primary, #f4bd56); }
      .agents3-recovery p { margin: 0; overflow-wrap: anywhere; }
      .agents3-recovery strong { color: var(--dsw-alias-label-primary, #f2ede2); }
      .agents3-recovery-warning { color: var(--dsw-alias-state-warn-primary, #f4bd56); }
      .agents3-recovery-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .agents3-recovery-actions button {
        border: 1px solid var(--dsw-alias-link, #d1a953); border-radius: 4px; padding: 2px 10px;
        background: transparent; color: var(--dsw-alias-label-primary, #f2ede2); cursor: pointer; font: inherit;
      }
      .agents3-recovery-actions button:focus-visible { outline: 2px solid var(--dsw-alias-link, #d1a953); outline-offset: 2px; }
      .agents3-recovery-hint { opacity: .8; }
      [data-composer-card]:has([data-agents3-composer-controls]) { gap: 6px; }
      [data-composer-card] > div:has(> div [data-agents3-composer-controls]) { flex-wrap: nowrap; gap: 8px; }
      [data-composer-card] > div:has(> div [data-agents3-composer-controls]) > div:first-child {
        flex: 1 1 auto; min-width: 0; gap: 8px;
      }
      [data-composer-card]:has([data-agents3-composer-controls]) div:has(> [data-slot="conversation.input.permission"]) {
        flex: none;
      }
      [data-agents3-composer-controls], .agents3-composer-controls {
        display: inline-flex; align-items: center; gap: 6px; min-width: 0;
      }
      [data-agents3-composer-controls] { flex: 0 1 auto; }
      [data-agents3-composer-controls] .agents3-route { flex: 0 4 auto; }
      .agents3-icon-button {
        display: grid; place-items: center; flex: none; width: 26px; height: 26px;
        padding: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px;
        background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); cursor: pointer;
      }
      .agents3-icon-button:hover { background: var(--dsw-alias-interactive-bg-hover-solid); }
      .agents3-icon-button:disabled { cursor: progress; opacity: .65; }
      .agents3-project-memory { position: relative; }
      .agents3-project-memory-panel {
        position: absolute; z-index: 62; inset-block-end: calc(100% + 10px); inset-inline-end: -40px;
        width: min(28rem, 78vw); display: grid; gap: 8px; padding: 12px;
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; box-shadow: var(--dsw-elevation-soft);
        background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
      }
      .agents3-project-memory-panel small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-secondary); }
      .agents3-project-memory-panel p { margin: 0; }
      .agents3-project-memory-panel textarea { resize: vertical; min-height: 5rem; }
      .agents3-project-memory-panel textarea, .agents3-project-memory-panel select, .agents3-project-memory-panel button {
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; padding: 6px 8px;
        font: inherit; color: inherit; background: var(--dsw-alias-bg-layer-1);
      }
      .agents3-project-memory-actions { display: flex; flex-wrap: wrap; gap: 6px; }
      .agents3-project-memory-panel label:has(select) { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
      .agents3-project-memory-opt-in { display: flex; align-items: baseline; gap: 8px; line-height: 1.4; }
      .agents3-project-memory-panel .agents3-project-memory-tip { white-space: normal; }
      .agents3-project-memory-panel button:disabled { opacity: .55; }
      @container (max-width: 620px) {
        [data-composer-card]:has([data-agents3-composer-controls]) [data-slot="conversation.input.permission"]
          button:has(> span:first-child[aria-hidden] > svg) > span:not([aria-hidden]) { display: none; }
        [data-agents3-composer-controls] .agents3-route-text { max-width: 46px; }
      }
    `

    function apply(ctx) {
      ctx.effect(() => {
        const sheet = document.createElement('style')
        sheet.textContent = styles
        document.head.append(sheet)
        return () => sheet.remove()
      })
      ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: 'agents3-first-run',
        inject: sessionId => ({
          sessionId,
          store: ctx.sessions.list,
          openSection: label => {
            const nav = document.querySelector('[data-agents3-nav="main"]')
            const entry = [...(nav?.querySelectorAll('button') ?? [])].find(node => node.textContent.trim() === label)
            if (entry) entry.click()
          },
        }),
      }, FirstRun))
      ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: 'agents3-recovery',
        inject: sessionId => ({ sessionId, store: ctx.sessions.list }),
      }, Recovery))
      ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
        name: 'conversation.input.left',
        id: 'agents3-composer-controls',
        inject: sessionId => {
          if (sessionId === undefined) return null
          const controls = { sessionId, store: ctx.sessions.list }
          const binding = ctx.sessions.binding(sessionId)
          if (binding === undefined) return controls
          const projections = binding.session.projections
          const directory = ctx.modelDirectories.directoryFor(sessionId)
          return { ...controls, routeProps: {
            sessionId,
            cwd: ctx.sessions.list.getSnapshot().byId[sessionId]?.cwd ?? null,
            store: directory.store,
            modelFace: projections.faceOf('modelSelection'),
            presetFace: projections.faceOf('agentPreset'),
            load: () => { void directory.load().catch(() => { /* состояние покажет ошибку каталога */ }) },
          } }
        },
      }, props => h(ComposerControls, { ...props, key: props.sessionId })))
      ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
        name: 'conversation.input.right',
        id: 'agents3-project-memory',
        inject: sessionId => sessionId ? { sessionId } : null,
      }, props => h(ProjectMemory, { ...props, key: props.sessionId })))
    }

    return { name: 'agents3-session-config-ui',
      inject: ['slots', 'sessions', 'modelDirectories'], apply }
  },
})
