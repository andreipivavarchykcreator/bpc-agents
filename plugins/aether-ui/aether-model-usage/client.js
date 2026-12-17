window.__ModuleLoader__.load({
  id: 'agents3-aether-model-usage',
  factory: (require) => {
    const { createElement: h, Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } = require('react')

    const usageCopy = {
      en: {
        title: 'Model usage', today: 'Today', recent: '30 days', all: 'All time', refresh: 'Refresh',
        activity: 'Token usage', providers: 'Providers', outputShare: 'Output share', inputShare: 'Uncached input share',
        noActivity: 'No recorded usage in this period.', daily: 'Daily input and output tokens by model',
        loading: 'Reading the Harness session history…', failed: 'Could not load model usage.',
        hostOutdated: 'Model usage is missing from this running instance. Restart Agents 3.0 to load the updated extension.',
        empty: 'Usage will appear after a model reports token counts.',
        partial: 'Some sessions or requests did not provide usable usage data.',
        model: 'Model', cost: 'Est. cost', calls: 'Calls', inputTokens: 'Uncached input',
        cacheReadTokens: 'Cache reads', cacheWriteTokens: 'Cache writes', outputTokens: 'Output',
        reasoningTokens: 'Reasoning', totalTokens: 'Total tokens',
        tariff: 'USD estimates use published rates for supported direct DeepSeek and Kimi models.',
        estimatedSpend: 'Estimated spend for this period', unknownSpend: 'Spend unavailable for this period',
        unknownReason: 'Cost is unknown: no published rate for this model or incomplete counters. Balances and quotas are shown in the provider cards.',
        balancesElsewhere: 'Provider balances and quotas are shown separately in the provider cards above.',
      },
      ru: {
        title: 'Расход по моделям', today: 'Сегодня', recent: '30 дней', all: 'Всё время', refresh: 'Обновить',
        activity: 'Расход токенов', providers: 'Провайдеры', outputShare: 'Доля выхода', inputShare: 'Доля входа без кэша',
        noActivity: 'За этот период расход не записан.', daily: 'Входные и выходные токены по моделям и дням',
        loading: 'Читаем историю сессий Harness…', failed: 'Не удалось загрузить расход по моделям.',
        hostOutdated: 'В запущенном экземпляре нет обработчика расхода. Перезапусти Agents 3.0, чтобы загрузить обновление.',
        empty: 'Расход появится после первого запроса, для которого модель вернёт число токенов.',
        partial: 'Для части сессий или запросов данных о расходе нет.',
        model: 'Модель', cost: 'Оценка стоимости', calls: 'Вызовы', inputTokens: 'Вход без кэша',
        cacheReadTokens: 'Чтение кэша', cacheWriteTokens: 'Запись кэша', outputTokens: 'Выход',
        reasoningTokens: 'Рассуждения', totalTokens: 'Всего токенов',
        tariff: 'Оценка в USD по опубликованным тарифам поддерживаемых моделей прямого DeepSeek и Kimi.',
        estimatedSpend: 'Оценка расхода за период', unknownSpend: 'Расход за период недоступен',
        unknownReason: 'Стоимость неизвестна: для этой модели нет опубликованного тарифа или счётчики неполные. Балансы и квоты показаны в карточках провайдеров.',
        balancesElsewhere: 'Балансы и квоты провайдеров показаны отдельно, в карточках выше.',
      },
    }

    const dayLength = 86_400_000
    function dateOfDay(day) {
      return Date.UTC(Math.floor(day / 10_000), Math.floor(day / 100) % 100 - 1, day % 100)
    }

    function UsageChart({ activity, provider, period, language, t }) {
      const providerDays = activity.days.filter(point => point.provider === provider)
      const firstDay = period === 'today' ? activity.today : period === 'recent' ? activity.cutoff : providerDays[0]?.day
      const daily = providerDays.filter(point => point.day >= firstDay && (period === 'all' || point.day <= activity.today))
      if (!daily.length) return h('p', null, t.noActivity)

      const first = dateOfDay(firstDay)
      const last = dateOfDay(period === 'all' ? daily.at(-1).day : activity.today)
      const modelOrder = [...new Set(providerDays.map(point => point.model))].sort()
      const colors = new Map(modelOrder.map((model, index) => [model, `hsl(${(43 + index * 137.508) % 360} 72% var(--agents3-series-lightness))`]))
      const series = [...Map.groupBy(daily, point => point.model)].sort(([a], [b]) => a.localeCompare(b))
        .map(([model, usage]) => {
          const points = []
          let previous = first - dayLength
          for (const { day, tokens } of usage) {
            const time = dateOfDay(day)
            if (time - previous > dayLength) points.push({ time: previous + dayLength, tokens: 0 })
            if (time - previous > 2 * dayLength) points.push({ time: time - dayLength, tokens: 0 })
            points.push({ time, tokens })
            previous = time
          }
          if (previous < last) points.push({ time: previous + dayLength, tokens: 0 })
          if (previous + dayLength < last) points.push({ time: last, tokens: 0 })
          return { model, points, color: colors.get(model) }
        })

      const left = 58, right = 604, top = 13, bottom = 156
      const peak = daily.reduce((max, point) => Math.max(max, point.tokens), 1)
      const magnitude = 10 ** Math.floor(Math.log10(peak / 4))
      const step = Math.max(1, Math.ceil(peak / 4 / magnitude) * magnitude)
      const xAt = time => first === last ? (left + right) / 2 : left + (time - first) / (last - first) * (right - left)
      const yAt = value => bottom - (bottom - top) * value / (step * 4)
      const ticks = Math.min(5, Math.round((last - first) / dayLength) + 1)
      const number = new Intl.NumberFormat(language, { notation: 'compact', maximumFractionDigits: 1 })
      const date = new Intl.DateTimeFormat(language, {
        day: 'numeric', month: 'short', ...(last - first >= 365 * dayLength ? { year: '2-digit' } : {}), timeZone: 'UTC',
      })
      return h(Fragment, null,
        h('div', { className: 'agents3-chart-legend', tabIndex: 0 },
          series.map(({ model, color }) => h('span', { key: model, style: { '--series': color } }, model))),
        h('svg', { viewBox: '0 0 620 184', role: 'img', 'aria-label': t.daily },
          Array.from({ length: 5 }, (_, i) => {
            const y = yAt(i * step)
            return h('g', { key: i }, h('line', { x1: left, x2: right, y1: y, y2: y }),
              h('text', { x: left - 7, y, dy: '0.32em', textAnchor: 'end' }, number.format(i * step)))
          }),
          Array.from({ length: ticks }, (_, i) => {
            const time = ticks === 1 ? first : first + Math.round(i * (last - first) / (ticks - 1) / dayLength) * dayLength
            const x = xAt(time)
            const anchor = ticks === 1 ? 'middle' : i === 0 ? 'start' : i === ticks - 1 ? 'end' : 'middle'
            return h('g', { key: time }, h('line', { x1: x, x2: x, y1: top, y2: bottom }),
              h('text', { x, y: 176, textAnchor: anchor }, date.format(time)))
          }),
          series.map(({ model, points, color }) => h('g', { key: model, style: { '--series': color } },
            h('polyline', { points: points.map(point => `${xAt(point.time)},${yAt(point.tokens)}`).join(' ') }),
            points.length <= 35 && points.map(point => h('circle', { key: point.time, cx: xAt(point.time), cy: yAt(point.tokens), r: 2.8 }))))))
    }

    function UsageMeter({ label, share, className, format }) {
      return h('div', { className: `agents3-usage-meter ${className}` },
        h('span', null, label), h('strong', null, share === null ? '-' : format(share)),
        h('div', { className: 'agents3-meter-segments', 'aria-hidden': true },
          Array.from({ length: 20 }, (_, i) => h('i', { key: i, 'data-on': share !== null && i < Math.round(share * 20) }))))
    }

    const asciiWhale = [
      '      . : + * * * + : .              ',
      '  . + * @ @ @ @ @ * + :.      .: +',
      ' < * @ @ @ @ @ @ @ @ @ * + : . : + *',
      '  ` : + * * * * * * + : .       `: +',
      '        ` + : +                      ',
    ].join('\n')

    function installModelUsage(ctx) {
      const locale = ctx.locale
      const subscribe = (listener) => locale.subscribe(listener)
      const currentLanguage = () => locale.getSnapshot().active
      const periods = ['today', 'recent', 'all']
      const measures = ['calls', 'inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens', 'reasoningTokens', 'totalTokens']

      function ModelUsage() {
        const language = useSyncExternalStore(subscribe, currentLanguage)
        const t = usageCopy[language] ?? usageCopy.en
        const numbers = useMemo(() => new Intl.NumberFormat(language === 'ru' ? 'ru' : 'en'), [language])
        const dollars = useMemo(() => new Intl.NumberFormat(language === 'ru' ? 'ru' : 'en', {
          style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6,
        }), [language])
        const [period, setPeriod] = useState('recent')
        const [revision, refresh] = useState(0)
        const [data, setData] = useState(null)
        const [error, setError] = useState(null)
        const [pending, setPending] = useState(true)
        const [selected, setSelected] = useState(null)
        const [accounts, setAccounts] = useState({})
        // График расхода раскрыт при открытии Models; пользователь может свернуть его вручную.
        const [chartOpen, setChartOpen] = useState(true)
        const dashboard = useRef(null)

        useEffect(() => {
          const page = dashboard.current?.closest('div:has(> [data-slot="settings.models.footer"])')
          if (!page) return
          const cardSelector = 'li[class*="_rowCard"], li[class*="_setupCard"]'
          const selectCard = card => {
            const provider = card?.querySelector('[data-agents3-model-provider]')?.dataset.agents3ModelProvider
            if (provider) setSelected(provider)
          }
          const select = event => {
            if (event.defaultPrevented || event.target.closest('button, a, input, select, textarea, label, summary, [contenteditable], [role="button"], [role="switch"]')) return
            selectCard(event.target.closest(cardSelector))
          }
          const selectByKey = event => {
            if (!event.target.matches(cardSelector) || (event.key !== 'Enter' && event.key !== ' ')) return
            event.preventDefault()
            selectCard(event.target)
          }
          const receiveAccount = ({ detail: { provider, account } }) => setAccounts(current => ({ ...current, [provider]: account }))
          page.addEventListener('click', select)
          page.addEventListener('keydown', selectByKey)
          page.addEventListener('agents3:provider-account', receiveAccount)
          return () => {
            page.removeEventListener('click', select)
            page.removeEventListener('keydown', selectByKey)
            page.removeEventListener('agents3:provider-account', receiveAccount)
          }
        }, [])

        useEffect(() => {
          const controller = new AbortController()
          const signal = controller.signal
          setPending(true)
          setError(null)
          void fetch('api/agents3/model-usage', { signal, cache: 'no-store' })
            .then(response => {
              if (!response.ok) throw new Error(response.status === 404 ? 'hostOutdated' : 'failed')
              return response.json()
            })
            .then(result => { if (!signal.aborted) setData(result) })
            .catch(error => { if (!signal.aborted) setError(error.message === 'hostOutdated' ? 'hostOutdated' : 'failed') })
            .finally(() => { if (!signal.aborted) setPending(false) })
          return () => controller.abort()
        }, [revision])

        const provider = selected ?? data?.models.find(row => Object.hasOwn(accounts, row.provider))?.provider ?? Object.keys(accounts)[0]
        useLayoutEffect(() => {
          const page = dashboard.current?.closest('div:has(> [data-slot="settings.models.footer"])')
          for (const section of page?.querySelectorAll('[data-agents3-model-provider]') ?? []) {
            const card = section.closest('li[class*="_rowCard"], li[class*="_setupCard"]')
            if (!card) continue
            card.tabIndex = 0
            card.setAttribute('aria-current', String(section.dataset.agents3ModelProvider === provider))
          }
        }, [provider, accounts])
        const rows = (data?.models ?? []).filter(row => row.provider === provider && row[period].calls > 0)
        const format = (value, formatter = numbers) => value == null ? '-' : formatter.format(value)
        const metrics = field => rows.length ? rows.reduce((sum, row) => {
          const value = row[period][field]
          return sum === null || value == null ? null : sum + value
        }, 0) : null
        const input = metrics('inputTokens') ?? 0
        const output = metrics('outputTokens') ?? 0
        const share = value => input + output > 0 ? value / (input + output) : null
        const percent = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 })
        const estimate = metrics('estimatedUsd')
        return h(Fragment, null,
          h('details', { ref: dashboard, className: 'agents3-usage-details', 'data-agents3-usage-dashboard': '',
            open: chartOpen, onToggle: event => setChartOpen(event.currentTarget.open),
            'aria-label': t.activity, 'aria-busy': pending },
            h('summary', { className: 'agents3-usage-summary-line' },
              h('strong', null, t.activity),
              ' · ' + format(metrics('totalTokens')) + ' ' + t.totalTokens.toLowerCase(),
              estimate !== null ? ' · ' + format(estimate, dollars)
                : rows.length ? ' · ' + t.unknownSpend : ''),
            h('div', { className: 'agents3-usage-body' },
            h('div', { className: 'agents3-usage-chart' },
              h('header', null, h('h3', null, t.activity),
                h('div', { className: 'agents3-usage-actions' },
                  ...periods.map(id => h('button', {
                    key: id, type: 'button', 'aria-pressed': period === id, onClick: () => setPeriod(id),
                  }, t[id])),
                  h('button', { type: 'button', disabled: pending, onClick: () => refresh(value => value + 1) }, t.refresh))),
              h('div', { className: 'agents3-chart-body' },
                pending && !data ? h('p', { role: 'status' }, t.loading) : null,
                data?.activity ? h(UsageChart, { activity: data.activity, provider, period, language, t }) : null,
                error ? h('p', { role: 'alert', className: 'agents3-chart-error' }, t[error]) : null)),
            h('div', { className: 'agents3-usage-summary' },
              h('pre', { className: 'agents3-ascii-whale', 'aria-hidden': true }, asciiWhale),
              h('dl', null, h('dt', null, t.totalTokens), h('dd', null, format(metrics('totalTokens'))),
                h('dt', null, t.calls), h('dd', null, format(metrics('calls'))),
                estimate !== null || rows.length ? h(Fragment, null,
                  h('dt', null, estimate === null ? t.unknownSpend : t.estimatedSpend), h('dd', null, format(estimate, dollars))) : null),
              estimate === null && rows.length
                ? h('p', { className: 'agents3-usage-note', role: 'status' }, t.unknownReason)
                : null,
              h('p', { className: 'agents3-usage-note' }, t.balancesElsewhere),
              h(UsageMeter, { label: t.inputShare, className: 'agents3-series-in', share: share(input), format: percent.format }),
              h(UsageMeter, { label: t.outputShare, className: 'agents3-series-out', share: share(output), format: percent.format })))),
          h('h3', { className: 'agents3-providers-title' }, t.providers),
          h('details', { className: 'agents3-usage-details agents3-usage-details-table' },
            h('summary', null, t.title),
            h('section', { 'data-agents3-model-usage': '', 'aria-label': t.title, 'aria-busy': pending },
          h('header', null, h('h3', null, t.title)),
          data && (data.skippedSessions !== 0 || data.omittedCalls !== 0) ? h('p', null, t.partial) : null,
          data && rows.length === 0 ? h('p', null, data.models.length ? t.noActivity : t.empty) : null,
          rows.length > 0 ? h('div', { className: 'agents3-usage-scroll', tabIndex: 0 },
            h('table', null,
              h('thead', null, h('tr', null,
                h('th', { scope: 'col' }, t.model), h('th', { scope: 'col' }, t.cost),
                ...measures.map(id => h('th', { key: id, scope: 'col' }, t[id])))),
              h('tbody', null, ...rows.map(row => {
                const metrics = row[period]
                return h('tr', { key: JSON.stringify([row.provider, row.model]) },
                  h('th', { scope: 'row' }, row.model, h('small', null, row.provider)),
                  h('td', null, format(metrics.estimatedUsd, dollars)),
                  ...measures.map(id => h('td', { key: id }, format(metrics[id]))))
              })))) : null,
          rows.some(row => row[period].estimatedUsd !== null) ? h('p', { className: 'agents3-usage-note' }, t.tariff) : null)))
      }

      ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
        name: 'settings.models.footer', id: 'agents3-model-usage',
      }, ModelUsage))
    }

    function apply(ctx) {
      installModelUsage(ctx)
    }

    return { name: 'agents3-aether-model-usage', inject: ['slots', 'locale'], apply }
  },
})
