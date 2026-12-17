window.__ModuleLoader__.load({
  id: 'agents3-resource-keys-ui',
  factory: require => {
    const { createElement: h, Fragment, useEffect, useId, useRef, useState, useSyncExternalStore } = require('react')
    const title = 'Ключи'
    const credentialName = /^[A-Za-z_][A-Za-z0-9_]*$/
    const historyKey = 'agents3.resource-key-names'
    const endpoint = 'api/agents3/key-providers'

    function Provider({ provider, run, disabled, operation }) {
      function buttons(ref, name) {
        const actions = provider.actions.filter(a => a.resource === ref)
        if (!actions.length) return null
        return h('div', { className: 'agents3-key-actions' }, actions.map(({ key, label }) =>
          h('button', { type: 'button', key, disabled, 'data-action': key,
            'aria-label': name ? label + ' · ' + name : label, onClick: () => run(provider.id, key, ref) }, label)))
      }
      return h('section', { className: 'agents3-key-provider', 'data-provider': provider.id },
        h('h3', null, provider.title),
        h('ul', null, provider.resources.map(({ ref, label, state }) => h('li', { key: ref },
          h('div', null, h('strong', null, label), h('span', { role: 'status' },
            operation?.id === provider.id && operation.resource === ref ? 'Выполняется…' : state)), buttons(ref, label)))),
        h('p', { role: 'status' }, provider.message), buttons())
    }

    function savedNames() {
      try {
        const stored = JSON.parse(localStorage.getItem(historyKey) ?? '[]')
        return Array.isArray(stored) ? stored.filter(name => typeof name === 'string' && credentialName.test(name)) : []
      } catch { return [] }
    }

    function ResourceKeys({ readWorkspace, subscribe, credentials }) {
      const workspace = useSyncExternalStore(subscribe, readWorkspace)
      const [connections, setConnections] = useState([])
      const [names, setNames] = useState(savedNames)
      const [name, setName] = useState('')
      const [check, setCheck] = useState(null)
      const [operation, setOperation] = useState(null)
      const [confirmRemove, setConfirmRemove] = useState(false)
      const [revision, setRevision] = useState(0)
      const [message, setMessage] = useState(null)
      const [directory, setDirectory] = useState()
      const [actionError, setActionError] = useState('')
      const [project, setProject] = useState('')
      const providers = directory?.providers ?? []
      const owners = new Map(providers.flatMap(p => p.resources.map(row => [row.ref.toUpperCase(), p.title])))
      const input = useRef(null)
      const nameId = useId()
      const valueId = useId()
      const prefix = project.trim().toUpperCase()
      const ref = (prefix ? prefix + '_' : '') + name.trim()
      const valid = credentialName.test(name.trim()) && (!prefix || credentialName.test(prefix))
      const owner = owners.get(ref.toUpperCase()) || owners.get(name.trim().toUpperCase())
      const brokerManaged = !!owner
      const info = check?.ref === ref ? check.info : undefined
      const busy = operation !== null

      useEffect(() => {
        setConnections([])
        if (!workspace) return
        const request = new AbortController()
        fetch('api/agents3/workspace-connections?' + new URLSearchParams({ workspace }), {
          cache: 'no-store', signal: request.signal,
        }).then(response => response.ok ? response.json() : null).then(result => {
          if (!request.signal.aborted && Array.isArray(result?.connections)) setConnections(result.connections)
        }).catch(() => {})
        return () => request.abort()
      }, [workspace, revision])

      useEffect(() => {
        if (brokerManaged) {
          setCheck(null)
          return
        }
        if (!valid || busy) return
        let current = true
        const timer = setTimeout(async () => {
          try {
            const result = await credentials.describe([ref])
            if (!result.ok || !Object.hasOwn(result.value, ref)) throw new Error()
            if (current) setCheck({ ref, info: result.value[ref] })
          } catch {
            if (current) setCheck({ ref, info: null })
          }
        }, 200)
        return () => {
          current = false
          clearTimeout(timer)
        }
      }, [busy, credentials, ref, valid, revision, brokerManaged])

      useEffect(() => {
        const request = new AbortController()
        let timer
        async function poll() {
          try {
            const response = await fetch(endpoint, { cache: 'no-store', signal: request.signal })
            if (!response.ok) throw new Error()
            const data = await response.json()
            if (request.signal.aborted) return
            setDirectory(data)
            timer = setTimeout(poll, data.providers.some(p => p.pending) ? 750 : 8000)
          } catch {
            if (request.signal.aborted) return
            setDirectory(null)
            timer = setTimeout(poll, 5000)
          }
        }
        void poll()
        return () => { request.abort(); clearTimeout(timer) }
      }, [revision])

      async function run(id, action, resource) {
        if (busy) return
        setOperation({ id, resource })
        setActionError('')
        try {
          const response = await fetch(endpoint, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Agents3-Keys': '1' },
            body: JSON.stringify({ id, action }),
          })
          if (!response.ok) throw new Error()
        } catch { setActionError('Не удалось выполнить действие. Проверьте состояние хранилища и повторите попытку.') }
        finally { setOperation(null); setRevision(value => value + 1) }
      }

      function select(next) {
        if (input.current) input.current.value = ''
        setName(next)
        setMessage(null)
        setConfirmRemove(false)
      }

      function choose(next) {
        setProject('')
        select(next)
        const field = input.current
        if (field) {
          field.value = ''
          field.focus()
        }
      }

      async function save(event) {
        event.preventDefault()
        if (brokerManaged || !directory?.local || !info || info.writable === false) return
        const field = input.current
        if (!valid || busy || !field?.value) return
        setOperation('save')
        setMessage(null)
        try {
          const response = await credentials.set(ref, field.value)
          if (!response.ok) throw new Error()
          field.value = ''
          const next = [ref, ...names.filter(item => item !== ref)]
          try { localStorage.setItem(historyKey, JSON.stringify(next)) } catch {}
          setNames(next)
          setCheck({ ref, info: { configured: true, writable: true, source: 'file' } })
          setRevision(value => value + 1)
          setMessage({ text: 'Ключ сохранён.' })
        } catch {
          setMessage({ text: 'Не удалось сохранить ключ. Попробуйте ещё раз.', error: true })
        } finally {
          setOperation(null)
        }
      }

      async function remove() {
        if (brokerManaged || busy || info?.source !== 'file' || info.writable === false) return
        setOperation('remove')
        setMessage(null)
        try {
          const response = await credentials.unset(ref)
          if (!response.ok) throw new Error()
          if (input.current) input.current.value = ''
          setCheck(null)
          const next = names.filter(item => item !== ref)
          setNames(next)
          try { localStorage.setItem(historyKey, JSON.stringify(next)) } catch {}
          setConfirmRemove(false)
          setRevision(value => value + 1)
          setMessage({ text: 'Ключ удалён из хранилища.' })
        } catch {
          setMessage({ text: 'Не удалось удалить ключ. Попробуйте ещё раз.', error: true })
        } finally {
          setOperation(null)
        }
      }

      const connectionsHere = connections.filter(row => !owners.has(row.credential.toUpperCase()) && !row.credentialSource)
      const projectNames = new Set(connectionsHere.map(row => row.credential))
      const knownNames = names.filter(item => !projectNames.has(item) && !owners.has(item.toUpperCase()))
      const canRemove = !brokerManaged && info?.source === 'file' && info.writable !== false
      const status = brokerManaged ? '' : info === null ? 'Статус ключа недоступен.'
        : info?.writable === false ? 'Хранилище доступно только для чтения.'
        : info?.configured ? (info.source === 'file' ? 'Ключ сохранён в хранилище.' : 'Ключ поступает из внешней настройки.')
          : info ? 'Ключ пока не задан.' : ''

      return h('section', { 'aria-labelledby': nameId + '-title', 'data-agents3-resource-keys': '' },
        h('h2', { id: nameId + '-title' }, title),
        h('div', { className: 'agents3-key-heading' },
          h('p', null, 'Здесь подключаются сервисы проектов. В чат передавайте только имя ключа.'),
          h('button', { type: 'button', disabled: busy, onClick: () => { setActionError(''); setRevision(n => n + 1) } }, 'Обновить статус')),
        directory === undefined && h('p', { role: 'status' }, 'Загрузка…'),
        directory === null && h('p', { role: 'alert' }, 'Не удалось получить список хранилищ.'),
        actionError && h('p', { role: 'alert' }, actionError),
        providers.map(provider => h(Provider, { key: provider.id, provider, run, disabled: busy, operation })),
        directory?.local && h('section', { className: 'agents3-local-keys' },
        h('div', { className: 'agents3-key-heading' },
          h('h3', null, 'Ключи сервисов'),
          h('button', { type: 'button', disabled: busy, onClick: () => {
            choose('')
            document.getElementById(nameId)?.focus()
          } }, 'Новый ключ')),
        h('div', { className: 'agents3-key-layout' },
        h('div', { className: 'agents3-key-list' },
          h('p', null, 'При сохранении значение проходит через Harness. На диске ключ шифруется Windows DPAPI для вашей учётной записи. Подключённый сервис может получить его через Harness.'),
          connectionsHere.length > 0 && h('div', null,
            h('h3', null, 'Подключения текущего проекта'),
            h('ul', null, connectionsHere.map(row => h('li', { key: row.id },
              h('button', { type: 'button', disabled: busy, 'aria-pressed': ref === row.credential, onClick: () => choose(row.credential) },
                h('span', null, row.id), h('code', null, row.credential),
                h('small', null, row.credentialPresent ? 'Ключ задан' : 'Ключ не задан')))))),
        knownNames.length > 0 && h('div', null,
          h('h3', null, 'Сохранённые в этом браузере имена'),
          h('ul', null, knownNames.map(item => h('li', { key: item },
            h('button', { type: 'button', disabled: busy, 'aria-pressed': ref === item, onClick: () => choose(item) }, h('code', null, item)))))),
        h('small', null, 'Для разных проектов можно использовать префиксы, например SHOP и CRM. Префикс помогает различать ключи и не ограничивает доступ к ним.')),
        h('form', { onSubmit: save, autoComplete: 'off' },
          h('label', { htmlFor: nameId + '-project' }, 'Префикс проекта · необязательно'),
          h('input', { id: nameId + '-project', value: project, placeholder: 'SHOP', disabled: busy,
            onChange: event => { select(name); setProject(event.currentTarget.value) }, autoComplete: 'off', spellCheck: false }),
          h('label', { htmlFor: nameId }, 'Имя ключа'),
          h('input', {
            id: nameId, value: name, onChange: event => select(event.currentTarget.value), disabled: busy,
            placeholder: 'SERVICE_TOKEN', autoComplete: 'off', spellCheck: false, required: true,
            'aria-describedby': nameId + '-help',
          }),
          h('small', { id: nameId + '-help' }, 'Латинские буквы, цифры и _. Начните с буквы или _.'),
          valid && prefix && h('small', null, 'Полное имя ключа ', h('code', null, ref)),
          brokerManaged || info?.writable === false
            ? h('p', { role: 'status' }, owner ? 'Управление через хранилище «' + owner + '».' : 'Это имя недоступно для обычных ключей.')
            : h(Fragment, null,
              h('label', { htmlFor: valueId }, 'Значение ключа'),
              h('input', { id: valueId, type: 'password', ref: input, disabled: busy || !valid || !info,
                autoComplete: 'new-password', spellCheck: false, required: true }),
              h('div', { className: 'agents3-key-actions' },
                h('button', { type: 'submit', disabled: !valid || !info || busy || confirmRemove },
                  operation === 'save' ? 'Сохранение…' : info?.configured ? 'Заменить ключ' : 'Сохранить ключ'),
                canRemove && !confirmRemove && h('button', { type: 'button', className: 'agents3-key-danger', disabled: busy,
                  onClick: () => setConfirmRemove(true) }, 'Удалить ключ')),
              confirmRemove && h('div', { className: 'agents3-key-confirm' },
                h('p', null, 'Удалить сохранённое значение ключа ', h('code', null, ref), '?'),
                h('div', { className: 'agents3-key-actions' },
                  h('button', { type: 'button', disabled: busy, onClick: () => setConfirmRemove(false) }, 'Отмена'),
                  h('button', { type: 'button', className: 'agents3-key-danger', disabled: busy, onClick: remove },
                    operation === 'remove' ? 'Удаление…' : 'Подтвердить удаление'))),
              h('p', { role: message?.error ? 'alert' : 'status' }, message?.text ?? status))))),
      )
    }

    const styles = `
      [data-agents3-resource-keys] { padding: clamp(12px, 3vw, 24px); max-width: 66rem; color: var(--dsw-alias-label-primary); }
      [data-agents3-resource-keys] h2 { margin: 0; font-size: 20px; }
      [data-agents3-resource-keys] h3 { margin: 0 0 8px; font-size: 14px; }
      [data-agents3-resource-keys] p, [data-agents3-resource-keys] small { color: var(--dsw-alias-label-secondary); }
      .agents3-key-heading, .agents3-key-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
      .agents3-key-heading { justify-content: space-between; margin: 6px 0 16px; }
      .agents3-key-provider, .agents3-local-keys { margin: 16px 0; padding: 18px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; }
      .agents3-key-provider h3, .agents3-local-keys h3 { font-size: 16px; }
      .agents3-key-provider ul { grid-template-columns: repeat(auto-fit,minmax(min(100%,14rem),1fr)); }
      .agents3-key-provider li { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; background:var(--dsw-alias-bg-layer-2); padding:12px; border-radius:8px; }
      .agents3-key-provider li span { display:block; margin-top:4px; color:var(--dsw-alias-label-secondary); font-size:13px; }
      .agents3-key-provider button:first-child { border-color:var(--dsw-alias-border-selected); }
      .agents3-key-list p { margin: 0; line-height: 1.5; }
      [data-agents3-resource-keys] code { overflow-wrap:anywhere; }
      .agents3-key-layout { display: grid; gap: 20px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); }
      .agents3-key-list { display: grid; align-content: start; gap: 16px; min-width: 0; }
      [data-agents3-resource-keys] ul { display: grid; gap: 6px; list-style: none; padding: 0; margin: 0; }
      .agents3-key-list button { width: 100%; overflow-wrap: anywhere; }
      .agents3-key-list button[aria-pressed="true"] { border-color: var(--dsw-alias-border-selected); }
      .agents3-key-list small { display: block; }
      [data-agents3-resource-keys] form { display: grid; align-content: start; gap: 8px; min-width: 0; }
      [data-agents3-resource-keys] label { font-weight: 600; }
      [data-agents3-resource-keys] input, [data-agents3-resource-keys] button {
        padding: 8px 12px; font: inherit; color: inherit; border-radius: 8px;
        border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2);
      }
      [data-agents3-resource-keys] button { cursor: pointer; text-align: left; }
      [data-agents3-resource-keys] button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-3); }
      [data-agents3-resource-keys] button:disabled { opacity: .55; cursor: default; }
      [data-agents3-resource-keys] button[type="submit"] {
        justify-self: start; margin-top: 4px; border-color: var(--dsw-alias-border-selected);
      }
      [data-agents3-resource-keys] .agents3-key-danger { color: var(--dsw-alias-state-error-primary); }
      .agents3-key-confirm { display: grid; gap: 8px; }
      [data-agents3-resource-keys] button span { display: block; margin-bottom: 3px; }
      [data-agents3-resource-keys] form p { min-height: 1.4em; margin: 0; }
    `

    function apply(ctx) {
      ctx.effect(() => {
        const sheet = document.createElement('style')
        sheet.dataset.plugin = 'agents3-resource-keys-ui'
        sheet.textContent = styles
        document.head.append(sheet)
        return () => sheet.remove()
      })

      const list = ctx.sessions.list
      const readWorkspace = () => {
        try {
          const id = JSON.parse(localStorage.getItem('dsh.sessions.current') ?? '{}').sessionId
          return list.getSnapshot().byId[id]?.cwd ?? ''
        } catch { return '' }
      }
      const slot = 'settings.section'
      ctx.slots.inject(slot, () => ctx.slots.register({
        name: slot, id: 'resource-keys', order: 15, label: title,
      }, () => h(ResourceKeys, { readWorkspace, subscribe: list.subscribe, credentials: ctx.remote.credentials,
      })))
    }

    return { name: 'agents3-resource-keys-ui', inject: ['slots', 'sessions', 'remote', 'remote.credentials'], apply }
  },
})
