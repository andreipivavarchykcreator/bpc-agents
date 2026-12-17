window.__ModuleLoader__.load({
  id: 'agents3-provider-settings-ui',
  factory: require => {
    const { createElement: h, Fragment, useEffect, useRef, useState } = require('react')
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

    // OpenCode Go exposes one shared subscription allowance; the plan changes
    // the dollar value of 100%, so the choice is a local UI preference.
    const goPlans = [['go', 'Go'], ['go-plus', 'Go Plus'], ['go-teams', 'Go Teams']]
    const goPlanKey = 'agents3.opencode-go.plan'
    const readGoPlan = () => {
      try {
        const stored = localStorage.getItem(goPlanKey)
        return goPlans.some(([id]) => id === stored) ? stored : 'go'
      } catch { return 'go' }
    }
    const goWindows = [['rolling', '5 часов'], ['weekly', 'Неделя'], ['monthly', 'Месяц']]
    const usd = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
    const resetLabel = value => {
      const time = Date.parse(value)
      return Number.isFinite(time)
        ? new Date(time).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
        : null
    }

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

    function GoLimits({ account, configured, loading, plan, onPlan }) {
      if (loading && !account) return h('p', { className: 'agents3-account-summary' }, 'Квоты: загрузка…')
      if (!account) return h('p', { className: 'agents3-account-summary' }, 'Квоты: недоступны')
      if (account.status === 'no-key') return h('p', { className: 'agents3-account-summary' }, 'Квоты: нужен API-ключ')
      if (account.status !== 'ready') return h('p', { className: 'agents3-account-summary' }, 'Квоты: провайдер не ответил')
      const limits = account.limits ?? {}
      const monthly = limits.monthly
      const windows = goWindows.filter(([id]) => limits[id])
      return h('div', { className: 'agents3-limit-summary' },
        h('div', { className: 'agents3-limit-head' },
          h('strong', null, 'Лимиты OpenCode Go'),
          h('label', null, 'План',
            h('select', {
              value: plan,
              'aria-label': 'План OpenCode Go',
              onChange: event => onPlan(event.currentTarget.value),
            }, goPlans.map(([id, label]) => h('option', { key: id, value: id }, label))))),
        windows.length
          ? h('ul', { className: 'agents3-limit-windows' }, windows.map(([id, label]) => {
            const meter = limits[id]
            const percent = Math.max(0, Math.min(100, Number(meter.percent)))
            const left = 100 - percent
            const exhausted = meter.status === 'rate-limited' || left === 0
            const reset = resetLabel(meter.resetsAt)
            return h('li', {
              key: id, className: 'agents3-limit-window',
              'data-state': exhausted ? 'rate-limited' : 'ok',
            },
            h('span', null, label),
            h('strong', null, exhausted ? 'лимит исчерпан' : 'осталось ' + left + '%'),
            h('span', { className: 'agents3-limit-bar', 'aria-hidden': true },
              h('i', { style: { width: percent + '%' } })),
            reset ? h('small', null, 'Сброс ' + reset) : null)
          }))
          : h('p', null, 'Провайдер не сообщил квоты.'),
        configured.length
          ? h(Fragment, null,
            h('ul', { className: 'agents3-limit-models', 'aria-label': 'Остаток по моделям' },
              configured.map(model => {
                const allowance = model.monthlyAllowance?.[plan]
                const remaining = monthly && Number.isInteger(monthly.percent) && Number.isFinite(allowance)
                  ? Math.max(0, (100 - monthly.percent) / 100 * allowance) : null
                let value
                if (!Number.isFinite(allowance)) value = model.monthlyAllowance ? 'нет данных для выбранного плана' : 'нет данных о лимите'
                else if (remaining === null) value = 'остаток неизвестен'
                else value = 'осталось ≈ ' + usd.format(remaining) + ' из ' + usd.format(allowance)
                return h('li', { key: model.id, className: 'agents3-limit-model' },
                  h('strong', null, model.name), h('small', null, value))
              })),
            h('p', { className: 'agents3-limit-note' },
              'Остаток - доля месячной квоты, если расходовать её только на этой модели.'))
          : null)
    }

    function ProviderUsageMarker({ provider }) {
      const marker = useRef(null)
      useEffect(() => {
        // Let the usage dashboard attach its listener before announcing the card.
        queueMicrotask(() => marker.current?.dispatchEvent(new CustomEvent('agents3:provider-account', {
          bubbles: true, detail: { provider, account: null },
        })))
      }, [provider])
      return h('span', { ref: marker, hidden: true, 'data-agents3-model-provider': provider })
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
      const [plan, setPlan] = useState(readGoPlan)
      const card = useRef(null)

      const changePlan = value => {
        setPlan(value)
        try { localStorage.setItem(goPlanKey, value) } catch { /* a blocked storage keeps the default plan */ }
      }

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
        id === 'qwencloud' ? h('div', { className: 'agents3-account-summary' },
          h('p', null, 'Баланс Alibaba Cloud: ' + (account?.balances?.length
            ? account.balances.map(formatMoney).join(' · ')
            : account?.status === 'no-billing-key' ? 'нужен ключ биллинга' : loading ? 'загрузка…' : 'недоступен')),
          h('p', null, 'Расходы Qwen за месяц (без налога): ' + (account?.monthlySpend?.length
            ? account.monthlySpend.map(formatMoney).join(' · ')
            : account?.spendStatus === 'no-product-code' ? 'нужен код продукта из счёта' : '-')),
          account?.updatedAt && h('small', null, 'Обновлено ' + new Date(account.updatedAt).toLocaleString()))
        : id === 'opencode-go'
          ? h(GoLimits, { account, configured, loading, plan, onPlan: changePlan })
          : h('p', { className: 'agents3-account-summary' },
            `Баланс: ${account?.balances?.map(formatMoney).join(' · ') ?? '-'}`),
        id === 'routerai' && account?.spend
          ? h('p', { className: 'agents3-account-summary' }, 'Расход аккаунта за всё время: ' + formatMoney(account.spend)) : null,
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
          id !== 'qwencloud' && h('div', { className: 'agents3-provider-picker' },
          h('h4', null, 'Доступные модели'),
          h('input', { type: 'search', 'aria-label': 'Поиск в каталоге ' + label, placeholder: 'Название или ID, например Opus',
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
      .agents3-limit-summary {
        display: grid; gap: 7px; padding: 8px 9px;
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px;
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 60%, transparent);
      }
      .agents3-limit-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; }
      .agents3-limit-head strong { font: 600 12px var(--ds-font-family-code); }
      .agents3-limit-head label { display: flex; align-items: center; gap: 5px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .agents3-limit-windows { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr)); gap: 6px 10px; margin: 0; padding: 0; list-style: none; }
      .agents3-limit-window { display: grid; gap: 2px; min-width: 0; font-size: 12px; }
      .agents3-limit-window > span:first-child { color: var(--dsw-alias-label-secondary); }
      .agents3-limit-window > strong { font-weight: 600; }
      .agents3-limit-window[data-state="rate-limited"] > strong { color: var(--dsw-alias-state-error-primary); }
      .agents3-limit-bar { display: block; height: 5px; border-radius: 2px; overflow: hidden; background: var(--agents3-meter-off, var(--dsw-alias-border-l1)); }
      .agents3-limit-bar i { display: block; height: 100%; background: var(--dsw-alias-link); }
      .agents3-limit-window[data-state="rate-limited"] .agents3-limit-bar i { background: var(--dsw-alias-state-error-primary); }
      .agents3-limit-window small { font-size: 11px; }
      .agents3-limit-models { display: grid; gap: 3px; margin: 0; padding: 0; list-style: none; }
      .agents3-limit-model { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 10px; font-size: 12px; }
      .agents3-limit-model strong { font-weight: 600; }
      .agents3-limit-model small { color: var(--dsw-alias-label-secondary); }
      .agents3-limit-note { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
    `
    function apply(ctx) {
      ctx.effect(() => {
        const sheet = document.createElement('style')
        sheet.textContent = styles
        document.head.append(sheet)
        return () => sheet.remove()
      })
      ctx.slots.inject('settings.models.provider-card', () => ctx.slots.register({
        name: 'settings.models.provider-card', key: 'llm-pi-ai',
      }, props => {
        if (!props.configured) return null
        const id = props.provider.provider
        if (id === 'qwen-token-plan') return h(ProviderUsageMarker, { provider: id })
        return ['routerai', 'moonshotai', 'opencode-go', 'qwencloud'].includes(id)
          ? h(ProviderCatalog, { ...props, key: id }) : null
      }))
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
