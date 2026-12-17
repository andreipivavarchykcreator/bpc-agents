window.__ModuleLoader__.load({
  id: 'agents3-plugin-catalog',
  factory: require => {
    const { createElement: h, useState, useEffect, useSyncExternalStore } = require('react')
    const { resolveSlotLabel } = require('@deepseek-ai/dsh-client-ui-slots/client')
    // Generated from this release's DSH and local package manifests at setup.
    const catalog = /* release metadata */ { local: [], hidden: [], beta: [] }
    const local = {
      'agents3-aether': ['Внешний вид', 'Тема, навигация и счётчик расхода моделей.'],
      'agents3-atlassian': ['Jira и Confluence', 'Подключения, поиск, снимки и подтверждённая запись в BPC.'],
      'agents3-bpc-credentials': ['Доступ БПЦ', 'Отдельное хранилище и подтверждение изменений для Jira и Confluence БПЦ.'],
      'agents3-resource-keys': ['Ключи сервисов', 'Вкладка «Ключи» для разных проектов и управления подключёнными хранилищами.'],
      'agents3-credentials': ['Шифрование ключей', 'Сохранение и чтение ключей через Windows DPAPI. Отключение нарушит доступ к моделям.'],
      'agents3-lifecycle': ['Управление приложением', 'Остановка и перезапуск Harness из интерфейса.'],
      'agents3-models': ['Модели', 'Настройки провайдеров, каталог моделей и данные о расходах.'],
      'agents3-plugin-catalog': ['Обзор плагинов', 'Эта вкладка. При отключении останется штатный менеджер Harness.'],
      'agents3-presets': ['Настройки пресетов', 'Редактор, подсказки и проверка готовности пресетов.'],
      'agents3-project-memory': ['Память проекта', 'Проектные инструкции и правила работы агента в BPC.'],
      'agents3-sessions': ['Ответы и уведомления', 'Статусы ответов и уведомления о завершении работы.'],
      'agents3-skills': ['Общие скилы', 'Навыки для документов, ревью, Jira и схем draw.io с шаблонами flow и rules.'],
    }
    const groups = [
      ['mine', 'Мои плагины', 'Входят в сборку Agents 3.0. Сохраняйте правки в исходниках plugins, затем запускайте Setup-Agents.ps1.'],
      ['external', 'Установленные отдельно', 'Пакеты, добавленные в этот профиль вне сборки Agents 3.0.'],
      ['core', 'Встроено в Harness', 'Штатные функции. Здесь можно открыть доступные настройки.'],
      ['official', 'Дополнения Harness', 'Официальные расширения. Часть из них выключена или требует установки.'],
    ]
    const css = `
      .a3-catalog { display:grid; gap:18px; width:100%; min-width:0; color:var(--dsw-alias-label-primary); padding:12px 0 32px; align-content:start; }
      .a3-catalog h3,.a3-catalog p {margin:0; line-height:1.55}
      .a3-catalog h3 {font-size:16px}
      .a3-catalog p,.a3-catalog small {color:var(--dsw-alias-label-secondary); font-size:13px}
      .a3-catalog input,.a3-catalog button {color:inherit; font:inherit; padding:10px 12px; background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l2); border-radius:10px; text-align:left; min-width:0}
      .a3-catalog input {flex:1}
      .a3-catalog button {cursor:pointer; display:grid; gap:5px; align-content:start; overflow-wrap:anywhere}
      .a3-catalog button:hover {background:var(--dsw-alias-bg-layer-3);border-color:var(--dsw-alias-border-selected)}
      .a3-catalog .a3-row {display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap}
      .a3-catalog .a3-grid {margin-top:10px; display:grid; gap:10px; grid-template-columns:repeat(auto-fill,minmax(min(100%,255px),1fr))}
      .a3-catalog .a3-status {font-size:12px; font-weight:500; color:var(--dsw-alias-label-secondary)}
      .a3-catalog .a3-status[data-on=true] {color:var(--dsw-alias-state-success-primary,inherit)}
    `
    function apply(ctx) {
      const subscribe = fn => ctx.slots.subscribe('plugins.item', fn)
      const items = () => ctx.slots.entries('plugins.item')
      function Catalog({ openPackage }) {
        const [filter, setFilter] = useState('')
        const [revision, refresh] = useState(0)
        const [packages, setPackages] = useState()
        const builtin = useSyncExternalStore(subscribe, items)
        useEffect(() => {
          let current = true
          setPackages(undefined)
          Promise.all([ctx.remote.pluginManager.listBundles({}), ctx.remote.pluginManager.listPlugins()])
            .then(([bundles, plugins]) => {
              if (!bundles.ok || !plugins.ok) throw new Error()
              const live = new Map(plugins.value.map(p => [p.entryId, p]))
              const result = []
              for (const pkg of bundles.value) {
                if (catalog.hidden.includes(pkg.name)) continue
                const rows = pkg.rows.map(r => live.get(r.entryId)).filter(Boolean)
                if ((!pkg.installed && !pkg.official && !pkg.error) ||
                  (pkg.listedByDefault === false && !pkg.enabled && !pkg.installed && !rows.some(r => r.enabled))) continue
                const group = catalog.local.includes(pkg.name) ? 'mine' : pkg.official ? 'official' : 'external'
                const manual = group === 'mine' && local[pkg.name]
                const label = value => value ? ctx.locale.resolveText(value) : ''
                const title = manual?.[0] || label(pkg.meta?.title) || pkg.name
                const description = manual?.[1] || label(pkg.meta?.description) || pkg.description
                const error = pkg.error || rows.some(r => r.fiberPhase === 'failed')
                const state = error ? 'Ошибка' : pkg.availability === 'missing' ? 'Нет пакета'
                  : !pkg.enabled ? 'Выключен' : rows.length && rows.every(r => !r.enabled) ? 'Компоненты выключены'
                    : rows.some(r => !r.enabled) ? 'Включён частично' : 'Включён'
                result.push({ group, name: pkg.name, title, description, state, beta: catalog.beta.includes(pkg.name) })
              }
              if (current) setPackages(result)
            }).catch(() => { if (current) setPackages(null) })
          return () => { current = false }
        }, [revision])
        const rows = [...(packages ?? []), ...builtin.map(({ options }) => ({
          group: 'core', name: options.id, title: resolveSlotLabel(options.label) || options.id, state: 'Настроить ›',
        }))].filter(r => [r.title, r.name, r.description, r.beta ? 'экспериментальный beta' : '']
          .join(' ').toLowerCase().includes(filter.trim().toLowerCase())).sort((a,b) => a.title.localeCompare(b.title, 'ru'))
        return h('div', { className: 'a3-catalog', lang: 'ru' },
          h('style', null, css),
          h('div', { className: 'a3-row' },
            h('input', { type: 'search', placeholder: 'Поиск по названию или функции', 'aria-label': 'Поиск плагинов',
              value: filter, onChange: e => setFilter(e.target.value) }),
            h('button', { type: 'button', onClick: () => refresh(n => n + 1) }, 'Обновить список')),
          h('p', null, 'Откройте карточку для настройки. Отключение останавливает функции плагина и может затронуть связанные инструменты. ',
            h('strong', null, 'Экспериментальный'), ' — пометка Harness о том, что функция ещё тестируется и может измениться при обновлении.'),
          packages === undefined ? h('p', { role: 'status' }, 'Загружаю список…')
            : packages === null ? h('p', { role: 'alert' }, 'Не удалось прочитать пакеты. Обновите список или откройте штатную вкладку.')
              : !rows.length && h('p', null, 'Ничего не найдено.'),
          groups.map(([id, title, hint]) => {
            const list = rows.filter(r => r.group === id)
            if (!list.length && (filter || id !== 'external' || !packages)) return null
            return h('section', { key: id, 'data-origin': id },
              h('h3', null, title + ' · ' + list.length), h('p', null, list.length ? hint : 'В этом профиле нет сторонних пакетов.'),
              h('div', { className: 'a3-grid' }, list.map(row =>
                h('button', { type: 'button', key: row.name, 'data-package': row.name,
                  onClick: () => id === 'core' ? ctx.pluginNavigation.openItem(row.name) : openPackage(row.name) },
                h('div', { className: 'a3-row' }, h('strong', null, row.title),
                  h('span', { className: 'a3-status', 'data-on': row.state === 'Включён' }, row.state)),
                row.beta && h('small', null, 'Экспериментальный'),
                row.description && h('p', null, row.description),
                id !== 'core' && row.name !== row.title && h('small', null, row.name)))))
          }))
      }
      ctx.slots.inject('plugins.tab', () => ctx.slots.register({
        name: 'plugins.tab', id: 'agents3-overview', label: 'Обзор', order: -10,
      }, Catalog))
    }
    return { name: 'agents3-plugin-catalog', inject: ['slots', 'locale', 'remote', 'remote.pluginManager', 'pluginNavigation'], apply }
  },
})
