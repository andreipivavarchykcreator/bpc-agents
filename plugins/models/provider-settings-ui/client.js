window.__ModuleLoader__.load({
  id: 'agents3-provider-settings-ui',
  factory: require => {
    const { createElement: h, useEffect, useRef, useState } = require('react')
    async function api(path, body, method = 'POST', signal) {
      const response = await fetch('api/agents3/' + path, body === undefined ? { cache: 'no-store', signal } : {
        method, signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Запрос не выполнен.')
      return result
    }
    const query = (name, value) => new URLSearchParams({ [name]: value }).toString()
    const feedback = (status, error) => error ? h('p', { role: 'alert' }, error) : status ? h('p', { role: 'status' }, status) : null
    const button = (label, onClick, disabled = false) => h('button', { type: 'button', onClick, disabled }, label)

    const discoveryLabels = {
      'authenticated-list': 'API ответил с указанным ключом',
      'public-list': 'Публичный каталог доступен. Для запросов нужен API-ключ',
      'needs-key': 'Добавьте API-ключ, чтобы загрузить каталог',
      'not-configured': 'Для этого адреса каталог не настроен',
      'auth-rejected': 'API отклонил ключ',
      unavailable: 'API каталога не ответил',
    }

    /**
     * A settings write and the account refresh can overlap; keep the models a
     * just-saved catalog already reported when the older response arrives
     * without them. The card has no removal action, so a stale empty list only
     * means the write has not reached the settings document yet.
     */
    function mergeCatalog(previous, next) {
      if (!previous?.configuredModels?.length || next.configuredModels?.length) return next
      const enabled = new Set(previous.configuredModels.map(model => model.id))
      return {
        ...next,
        configuredModels: previous.configuredModels,
        models: (next.models ?? []).map(model => enabled.has(model.model) ? { ...model, enabled: true } : model),
      }
    }

    function ProviderCatalog({ provider, keyConfigured }) {
      const id = provider.provider
      const label = provider.displayName ?? id
      const path = 'model-catalog?' + query('provider', id)
      const [catalog, setCatalog] = useState(null)
      const [defaultModel, setDefaultModel] = useState(null)
      const [refresh, setRefresh] = useState(0)
      const [loading, setLoading] = useState(true)
      const [saving, setSaving] = useState(false)
      const [open, setOpen] = useState(false)
      const [search, setSearch] = useState('')
      const [picked, setPicked] = useState([])
      const [visible, setVisible] = useState(50)
      const [message, setMessage] = useState('')
      const [error, setError] = useState('')
      const [check, setCheck] = useState(null)
      const [checking, setChecking] = useState(false)
      const card = useRef(null)

      useEffect(() => { setCheck(null) }, [keyConfigured, refresh])

      useEffect(() => {
        const request = new AbortController()
        void api('default-model', undefined, 'GET', request.signal)
          .then(result => { if (!request.signal.aborted) setDefaultModel(result) })
          .catch(() => { if (!request.signal.aborted) setDefaultModel(null) })
        return () => request.abort()
      }, [refresh, keyConfigured])

      useEffect(() => {
        const request = new AbortController()
        setLoading(true)
        setError('')
        void api(path + '&account=1', undefined, undefined, request.signal).then(result => {
          if (request.signal.aborted) return
          setCatalog(previous => mergeCatalog(previous, result))
          card.current?.dispatchEvent(new CustomEvent('agents3:provider-account', {
            bubbles: true, detail: { provider: id, account: result.account ?? null },
          }))
          const addable = new Set(result.models.filter(model => !model.enabled).map(model => model.model))
          setPicked(previous => previous.filter(id => addable.has(id)))
        }, error => {
          if (!request.signal.aborted) {
            setCatalog(null)
            setError(error.message)
            card.current?.dispatchEvent(new CustomEvent('agents3:provider-account', {
              bubbles: true, detail: { provider: id, account: null },
            }))
          }
        }).finally(() => { if (!request.signal.aborted) setLoading(false) })
        return () => request.abort()
      }, [id, path, keyConfigured, refresh])

      async function addSelected() {
        setSaving(true)
        setMessage('')
        setError('')
        try {
          const updated = await api(path, { models: picked })
          setCatalog(previous => ({ ...updated, account: previous?.account }))
          setPicked([])
          setMessage('Модели добавлены. Теперь их можно выбрать в чате и пресетах.')
        } catch (error) { setError(error.message) }
        finally { setSaving(false) }
      }

      const models = catalog?.models ?? []
      const needle = search.trim().toLowerCase()
      const matches = models.filter(model => !model.enabled && (model.name + ' ' + model.model).toLowerCase().includes(needle))
      const busy = loading || saving
      const count = models.length ? ' · Доступно моделей: ' + models.length : ''
      const configured = catalog?.configuredModels ?? []
      const isDefault = model => defaultModel?.provider === id && defaultModel?.model === model.id
      const defaultName = defaultModel?.provider === id
        ? configured.find(model => model.id === defaultModel.model)?.name ?? defaultModel.model
        : null
      const defaultLine = defaultName === null ? null
        : 'По умолчанию для новых чатов: ' + defaultName
          + (defaultModel.reasoningEffort ? ' · усилие ' + defaultModel.reasoningEffort : '')
      const keyLabels = { present: 'есть', missing: 'нет' }
      const authLabels = {
        'manual-list': 'проверяется запросом к модели',
        'authenticated-list': 'ключ принят', 'public-list': 'публичный каталог', 'needs-key': 'нужен ключ',
        'auth-rejected': 'ключ отклонён', unavailable: 'каталог недоступен',
        'not-configured': 'каталог не настроен', unknown: 'неизвестно',
      }
      const probeLabels = {
        ok: 'модель ответила', 'auth-rejected': 'ключ отклонён', 'rate-limited': 'лимит запросов',
        'model-unavailable': 'модель недоступна', timeout: 'тайм-аут', network: 'сеть недоступна',
        'provider-error': 'ошибка провайдера', 'no-key': 'ключ не задан', 'no-model': 'нет модели',
        unsupported: 'не поддерживается', unknown: 'неизвестно',
      }
      async function runCheck() {
        setChecking(true)
        setError('')
        try {
          setCheck(await api('provider-check', { provider: id, model: configured[0]?.id, probe: true }))
        } catch (failure) {
          setError(failure.message)
        } finally {
          setChecking(false)
        }
      }
      const account = catalog?.account
      const formatMoney = ({ total, currency }) => new Intl.NumberFormat(undefined, {
        style: 'currency', currency, maximumFractionDigits: 6,
      }).format(Number(total))
      return h('section', { ref: card, className: 'agents3-provider-settings-ui agents3-provider-catalog', 'data-agents3-model-provider': id,
        'aria-label': 'Каталог ' + label },
        configured.length > 0 && h('p', { className: 'agents3-provider-model-summary', title: configured.map(model => model.name).join(', ') },
          configured[0].name, configured.length > 1 ? ` +${configured.length - 1}` : ''),
        defaultLine ? h('small', { className: 'agents3-default-model' }, defaultLine) : null,
        h('small', { role: 'status', 'data-catalog-loading': loading },
          loading ? 'Обновляем данные…' : (catalog?.discovery === 'manual-list'
            ? 'Модели добавлены вручную'
            : (discoveryLabels[catalog?.discovery] ?? 'Статус API неизвестен') + count)),
        check && !check.error ? h('small', { 'data-provider-check': id },
          'Ключ: ' + (keyLabels[check.key] ?? check.key)
          + ' · Авторизация: ' + (authLabels[check.catalog?.status] ?? check.catalog?.status ?? 'неизвестно')
          + ' · Каталог: ' + (check.catalog?.models ?? 0) + ' моделей'
          + (check.probe ? ' · Проверка модели: ' + (probeLabels[check.probe.state] ?? check.probe.state)
            + ' (' + check.probe.latencyMs + ' мс)' : '')) : null,
        h('p', { className: 'agents3-account-summary' },
            `Баланс: ${account?.balances?.map(formatMoney).join(' · ') ?? '-'}`),
        h('div', { className: 'agents3-provider-row' },
          button('Обновить', () => setRefresh(value => value + 1), busy),
          button(checking ? 'Проверяем…' : 'Проверить', () => void runCheck(), busy || checking),
          h('button', { type: 'button', 'aria-expanded': open, onClick: () => setOpen(value => !value) }, 'Модели')),
        open && h('div', { className: 'agents3-provider-picker' },
          h('h4', null, 'Выбранные модели'),
          configured.length ? h('ul', { className: 'agents3-provider-list agents3-provider-models' },
            configured.map(model => h('li', { key: model.id }, model.name,
              isDefault(model) ? h('small', { className: 'agents3-default-model' }, 'По умолчанию для новых чатов') : null,
              h('small', null, 'Уже добавлена')))) : h('p', null, 'Выбранных моделей нет.'),
          h('div', { className: 'agents3-provider-picker' },
          h('h4', null, 'Доступные модели'),
          h('input', { type: 'search', 'aria-label': 'Поиск в каталоге ' + label, placeholder: 'Название или ID, например deepseek-flash',
            value: search, onChange: event => { setSearch(event.target.value); setVisible(50) } }),
          matches.length ? h('ul', { className: 'agents3-provider-list agents3-provider-models', 'aria-label': 'Модели ' + label },
            matches.slice(0, visible).map(model => h('li', { key: model.id },
              h('label', null, h('input', { type: 'checkbox', checked: picked.includes(model.model),
                disabled: busy || picked.length >= 100 && !picked.includes(model.model),
                onChange: event => {
                  const checked = event.currentTarget.checked
                  setPicked(previous => checked ? [...previous, model.model] : previous.filter(id => id !== model.model))
                },
              }), h('span', null, h('strong', null, model.name),
                model.name === model.model ? null : h('small', null, model.model),
                model.capabilities?.tools === false ? h('small', null, 'Провайдер не указал поддержку инструментов для этой модели') : null)))))
            : h('p', { role: 'status' }, 'Модели не найдены.'),
          matches.length > visible && button('Показать ещё', () => setVisible(value => value + 50)),
          button(saving ? 'Добавляем…' : 'Добавить выбранные (' + picked.length + ')', () => void addSelected(), busy || !picked.length))),
        feedback(message, error))
    }

    const styles = `
      .agents3-provider-settings-ui { display: grid; gap: 10px; min-width: 0; }
      .agents3-provider-settings-ui :is(h2,h3,h4,p,pre) { margin: 0; }
      .agents3-provider-settings-ui :is(input:not([type="checkbox"]),select,textarea,button) {
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 4px; padding: 5px 8px;
        background: var(--dsw-specific-input-major, var(--dsw-alias-bg-layer-1));
        color: var(--dsw-alias-label-primary); min-width: 0; font: inherit;
      }
      .agents3-provider-settings-ui :is(button,summary):not(:disabled) { cursor: pointer; }
      .agents3-provider-settings-ui button:disabled { opacity: .55; }
      .agents3-provider-settings-ui :is(button,input,select,textarea):focus-visible { outline: 2px solid var(--dsw-alias-link); outline-offset: 2px; }
      .agents3-provider-settings-ui form, .agents3-provider-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .agents3-provider-settings-ui form label { display: grid; gap: 4px; }
      .agents3-provider-list { display: grid; gap: 6px; padding: 0; margin: 0; list-style: none; }
      .agents3-provider-list li { padding: 8px; border: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
      .agents3-provider-picker { display: grid; justify-items: start; gap: 8px; }
      .agents3-provider-picker > input { width: min(100%, 28rem); }
      .agents3-provider-models { width: 100%; max-height: 20rem; overflow: auto; overflow-wrap: anywhere; }
      li:has(.agents3-provider-catalog) [class*="_editor"] > details section[class*="_modelCatalog"] { display: none; }
      li:has([data-agents3-model-provider]) { cursor: pointer; }
      li[aria-current="true"]:has([data-agents3-model-provider]) { outline: 1px solid var(--dsw-alias-border-selected); outline-offset: -1px; }
      li:has([data-agents3-model-provider]):focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; }
      .agents3-account-summary { font: 12px var(--ds-font-family-code); }
      .agents3-provider-list li { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .agents3-provider-settings-ui small { display: block; color: var(--dsw-alias-label-secondary); }
      .agents3-provider-settings-ui [role="alert"] { color: var(--dsw-alias-state-error-primary); }
      .agents3-provider-list label:has(input[type="checkbox"]) { display: flex; align-items: center; gap: 7px; }
      .agents3-provider-list input[type="checkbox"] { accent-color: var(--dsw-alias-link); }
      .agents3-provider-models li { flex-wrap: wrap; justify-content: flex-start; gap: 2px 8px; }
      .agents3-provider-settings-ui .agents3-default-model { color: var(--dsw-alias-state-warn-primary); }
    `
    function apply(ctx) {
      ctx.effect(() => {
        const sheet = document.createElement('style')
        sheet.textContent = styles
        document.head.append(sheet)
        return () => sheet.remove()
      })
      ctx.slots.inject('settings.models.provider-card', () => ctx.slots.register({
        name: 'settings.models.provider-card', key: 'llm-deepseek',
      }, props => props.configured && props.provider.provider === 'deepseek-official' ? h(ProviderCatalog, props) : null))
      ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
        name: 'settings.models.footer', id: 'agents3-refresh-models',
      }, function RefreshModels() {
        useEffect(() => {
          const native = ctx.slots.entries('settings.section').find(entry => entry.options.id === 'models')
          void native?.inject?.()?.controller?.load().catch(() => {})
        }, [])
        return null
      }))
    }
    return { name: 'agents3-provider-settings-ui', inject: ['slots'], apply }
  },
})
