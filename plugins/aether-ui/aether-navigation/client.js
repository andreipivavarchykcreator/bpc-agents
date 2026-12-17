window.__ModuleLoader__.load({
  id: 'agents3-aether-navigation',
  factory: (require) => {
    const { createElement: h, useLayoutEffect, useMemo, useRef, useSyncExternalStore } = require('react')
    const {
      IconAgentPresetOutlineRegular, IconClockOutlineRegular, IconDataOutlineRegular,
      IconNewChatOutlineRegular, IconPluginPinwheelOutlineRegular, IconSettingsOutlineRegular, IconShieldOutlineRegular,
    } = require('@deepseek-ai/dsh-client-ui-primitives/client')
    const { resolveSlotLabel } = require('@deepseek-ai/dsh-client-ui-slots/client')

    const destinations = [
      { id: 'conversation', icon: IconNewChatOutlineRegular },
      { id: 'schedules', icon: IconClockOutlineRegular },
      { id: 'agent-presets', section: true, icon: IconAgentPresetOutlineRegular },
      { id: 'models', section: true, icon: IconDataOutlineRegular },
      { id: 'resource-keys', section: true, icon: IconShieldOutlineRegular },
      { id: 'plugins', icon: IconPluginPinwheelOutlineRegular },
    ]
    const topLevelSections = destinations.filter(page => page.section)

    const emptySettings = { open: false, activeId: undefined }
    const emptySettingsSnapshot = () => emptySettings
    const emptySubscription = () => () => {}

    function installNavigation(ctx) {
      const watchSlot = (key) => ({
        subscribe: (listener) => ctx.slots.subscribe(key, listener),
        getSnapshot: () => ctx.slots.entries(key),
      })
      const settingsShell = watchSlot('sidebar.settings')
      const sections = watchSlot('settings.section')
      const panels = watchSlot('sidebar.panellist')
      const layout = ctx.layout
      const chat = ctx.locale.bind('chat')
      const sidebar = ctx.locale.bind('sidebar')
      const settingsLabel = ctx.locale.bind('settings')
      const subscribeLocale = (listener) => ctx.locale.subscribe(listener)
      const localeSnapshot = () => ctx.locale.getSnapshot().revision

      function Navigation({ placement }) {
        const shellEntries = useSyncExternalStore(settingsShell.subscribe, settingsShell.getSnapshot)
        const sectionEntries = useSyncExternalStore(sections.subscribe, sections.getSnapshot)
        const panelEntries = useSyncExternalStore(panels.subscribe, panels.getSnapshot)
        const { activePanelId } = useSyncExternalStore(layout.panelInfo.subscribe, layout.panelInfo.getSnapshot)
        useSyncExternalStore(subscribeLocale, localeSnapshot)

        // The stock Settings shell registers a handle to its shared store. Use the
        // same actions as the account menu, preserving all native section content.
        const handle = shellEntries[0]?.store
        const settings = useMemo(() => {
          const instance = handle?.create?.()
          return typeof instance?.actions?.openSection === 'function' ? instance : undefined
        }, [handle])
        const state = useSyncExternalStore(
          settings?.subscribe ?? emptySubscription,
          settings?.getSnapshot ?? emptySettingsSnapshot,
        )
        const active = state.open
          ? destinations.find((page) => page.section && (page.sectionId ?? page.id) === state.activeId)?.id
          : activePanelId ?? 'conversation'
        const show = placement === 'main' || (state.open && topLevelSections.some(page => page.id === active))
        const nav = useRef(null)
        useLayoutEffect(() => {
          if (placement === 'settings' && show) {
            const selected = nav.current?.querySelector('[aria-current="page"]')
            selected?.focus({ preventScroll: true })
            selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
          }
        }, [placement, show])

        if (!show) return null

        const tabs = destinations.flatMap(({ id, section, sectionId = id, icon }) => {
          const source = section ? sectionEntries : panelEntries
          const label = id === 'conversation' ? chat('view.chat')
            : resolveSlotLabel(source.find((entry) => entry.options.id === sectionId)?.options.label)
          if (!label || (section && !settings)) return []

          return h('button', {
            key: id,
            type: 'button',
            'aria-current': active === id ? 'page' : undefined,
            onClick: () => {
              if (section) {
                settings.actions.openSection(sectionId)
              } else {
                if (id === 'plugins' && ctx.slots.entries('plugins.tab').some(e => e.options.id === 'agents3-overview')) {
                  const panel = ctx.slots.entries('main').find(e => e.options.key === 'plugins')
                  const actions = panel?.store?.create()?.actions
                  actions?.setView?.({ kind: 'list' })
                  actions?.setTab?.('agents3-overview')
                }
                layout.selectPanel(id === 'conversation' ? null : id)
                if (state.open) settings?.actions.close()
              }
            },
          }, h(icon, { size: 16 }), h('span', null, label))
        })

        const gear = settings && sectionEntries.some(entry => entry.options.id === 'general') && h('button', {
          type: 'button',
          'data-agents3-settings-button': '',
          'aria-label': settingsLabel('trigger'),
          title: settingsLabel('trigger'),
          'aria-haspopup': 'dialog',
          'aria-expanded': state.open && active === undefined,
          onClick: () => settings.actions.openSection('general'),
        }, h(IconSettingsOutlineRegular, { size: 16, 'aria-hidden': true }))

        return h('nav', {
          'data-agents3-nav': placement,
          'aria-label': sidebar('navigation.label'),
          ref: nav,
        }, h('span', { className: 'agents3-wordmark', 'aria-hidden': 'true' }, 'DeepSeek Harness'), gear, ...tabs)
      }

      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'agents3-navigation',
      }, () => h(Navigation, { placement: 'main' })))
      ctx.slots.inject('settings.action', () => ctx.slots.register({
        name: 'settings.action',
        id: 'agents3-settings-navigation',
        order: -50,
      }, () => h(Navigation, { placement: 'settings' })))
      for (const { id, icon } of topLevelSections) {
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon', id,
        }, ({ size }) => h('span', { 'data-agents3-top-destination': id }, h(icon, { size }))))
      }
    }

    function apply(ctx) {
      installNavigation(ctx)
      // The profile document action is only meaningful beside the preset YAML
      // now; remove its settings-header button without touching the shared
      // handler the preset page calls.
      ctx.slots.inject('settings.action', () => ctx.slots.register({
        name: 'settings.action', id: 'open-document', priority: -1, order: 0,
      }, () => null))
    }

    return { name: 'agents3-aether-navigation', inject: ['slots', 'layout', 'locale'], apply }
  },
})
