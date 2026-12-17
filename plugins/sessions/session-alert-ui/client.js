// Красная подсветка всей строки сессии, которая ждёт пользователя.
//
// Источник - штатный useSessionStatus (стандартный проп слота): Harness уже
// считает pendingInteraction для каждой сессии, включая открытые в другой
// вкладке. Компонент выводит в хвост строки невидимый маркер, а CSS `:has()`
// красит строку целиком - она видна и выбранной, и под курсором, когда хвост
// строки штатно скрыт.
window.__ModuleLoader__.load({
  id: 'agents3-session-alert-ui',
  factory: require => {
    const { createElement: h } = require('react')

    const labels = {
      question: 'Ждёт ответа на вопрос',
      approval: 'Ждёт подтверждения действия',
      'plan-review': 'Ждёт проверки плана',
    }

    const styleText = `
@keyframes a2-pending-row-glow {
  0%, 100% { box-shadow: inset 2px 0 0 var(--a2-pending-red); }
  50% { box-shadow: inset 2px 0 0 var(--a2-pending-red), inset 0 0 18px rgba(229, 72, 77, 0.35); }
}
[data-row-key^="session:"]:has([data-agents3-pending]) {
  --a2-pending-red: var(--dsw-alias-state-error-primary, #e5484d);
  background-color: rgba(229, 72, 77, 0.14) !important;
  background-color: color-mix(in srgb, var(--a2-pending-red) 16%, transparent) !important;
  box-shadow: inset 2px 0 0 var(--a2-pending-red);
  animation: a2-pending-row-glow 2.4s ease-in-out infinite;
}
@media (hover: hover) {
  [data-row-key^="session:"]:has([data-agents3-pending]):hover {
    background-color: rgba(229, 72, 77, 0.22) !important;
    background-color: color-mix(in srgb, var(--a2-pending-red) 24%, transparent) !important;
  }
}
@media (prefers-reduced-motion: reduce) {
  [data-row-key^="session:"]:has([data-agents3-pending]) { animation: none; }
}
.agents3-pending-mark { display: none; }
`

    /**
     * One invisible marker per Session row. Its presence is the only input to
     * the row rule above; reading the status keeps it in step with the Session,
     * including a change made in another tab.
     */
    function PendingAlert(props) {
      const useStatus = props.useSessionStatus
      if (typeof useStatus !== 'function') return null
      const statuses = useStatus(snapshot => snapshot)
      const pending = statuses?.get?.(props.sessionId)?.pendingInteraction
      const kind = pending?.kind
      if (typeof kind !== 'string' || kind === '') return null
      return h('span', {
        className: 'agents3-pending-mark',
        'data-agents3-pending': kind,
        title: labels[kind] ?? 'Ждёт действия пользователя',
        'aria-hidden': 'true',
      })
    }

    return {
      name: 'agents3-session-alert-ui',
      inject: ['slots', 'uiSession', 'uiSession.sessionStatus'],
      apply(ctx) {
        const style = document.createElement('style')
        style.setAttribute('data-agents3-session-alert', '')
        style.textContent = styleText
        document.head.append(style)
        if (typeof ctx.effect === 'function') ctx.effect(() => () => style.remove())
        ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register(
          { name: 'sidebar.session.row.trailing', id: 'agents3-pending-alert', order: 10 },
          PendingAlert,
        ))
      },
    }
  },
})
