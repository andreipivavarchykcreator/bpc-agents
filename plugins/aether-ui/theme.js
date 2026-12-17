window.__ModuleLoader__.load({
  id: 'agents3-aether',
  factory: (require) => {
    // Tokens and shared CSS for the custom shell, navigation, models and usage.
    // Navigation and usage behavior live in their own client plugins.

    const colors = {
      'bg-base': { light: '#f4f0e7', dark: '#090c0e' },
      'bg-layer-1': { light: '#fbf8f0', dark: '#0d1214' },
      'bg-layer-2': { light: '#eee8db', dark: '#11191b' },
      'bg-layer-3': { light: '#e8e0d0', dark: '#1b2728' },
      'bg-overlay': { light: '#e4dccb', dark: '#263133' },
      'bg-module-platform': { light: '#eee8db', dark: '#131b1d' },
      'border-l1': { light: '#ded5c2', dark: '#2d3834' },
      'border-l2': { light: '#c9bea7', dark: '#39443f' },
      'border-l3': { light: '#afa287', dark: '#4c574e' },
      'border-l4': { light: '#b7a889', dark: '#514737' },
      'border-selected': { light: '#8b622d', dark: '#a88656' },
      'brand-primary': { light: '#65471e', dark: '#dcc397' },
      'brand-primary-invert': { light: '#65471e', dark: '#dcc397' },
      'brand-text': { light: '#30291e', dark: '#e1e1d8' },
      'button-elevated-fill': { light: '#ede3d1', dark: '#242119' },
      'button-floating-hover': { light: '#e7d8bc', dark: '#33291a' },
      'button-info-fill': { light: '#29594f', dark: '#3b6e64' },
      'button-info-hover': { light: '#20493f', dark: '#42796e' },
      'button-primary-hover': { light: '#765527', dark: '#ead1a3' },
      'card-fill': { light: '#eee8db', dark: '#131b1d' },
      'card-fill-hover': { light: '#e8e0d0', dark: '#202b2d' },
      'interactive-bg-active': { light: '#e7d8bc', dark: '#2a2a20' },
      'interactive-bg-hover-solid': { light: '#e8e0d0', dark: '#202b2d' },
      'interactive-bg-hover': { light: '#526a5414', dark: '#8ac0ba16' },
      'label-primary': { light: '#262a23', dark: '#e1e1d8' },
      'label-primary-bluish': { light: '#262a23', dark: '#e1e1d8' },
      'label-secondary': { light: '#4d584e', dark: '#b6bdb6' },
      'label-tertiary': { light: '#5c675b', dark: '#8f9d96' },
      'label-caption': { light: '#5c675b', dark: '#8f9d96' },
      'link': { light: '#245f5a', dark: '#8ac0ba' },
      'markdown-code-block': { light: '#eee8db', dark: '#0d1214' },
      'markdown-code-block-banner': { light: '#e8e0d0', dark: '#131b1d' },
      'state-business-primary': { light: '#245f5a', dark: '#8ac0ba' },
      'state-business-tertiary': { light: '#d6e9df', dark: '#182e2a' },
      'state-error-primary': { light: '#982d25', dark: '#e78c7b' },
      'state-success-primary': { light: '#396044', dark: '#9bc29b' },
      'state-warn-primary': { light: '#765527', dark: '#dcc397' },
    }

    const overrides = {
      ...Object.fromEntries(Object.entries(colors).map(([alias, modes]) => [`--dsw-alias-${alias}`, modes])),
      '--dsw-specific-sidebar-fill': { light: '#eee8db', dark: '#0b1012' },
      '--dsw-specific-sidebar-tint': { light: '#eee8db', dark: '#0b1012' },
      '--dsw-specific-input-major': { light: '#fbf8f0', dark: '#131d1d' },
      '--agents3-frame': { light: '#b7a889', dark: '#584b35' },
      '--agents3-copper': { light: '#8f4f33', dark: '#c47b58' },
      '--agents3-line': { light: '#73623c13', dark: '#81958b0b' },
      // Instrument panel palette: a paper-toned panel in the light theme and
      // the original phosphor panel in the dark theme.
      '--agents3-instrument': { light: '#fbf8f0', dark: '#191810' },
      '--agents3-instrument-edge': { light: '#c9bea7', dark: '#625439' },
      '--agents3-instrument-text': { light: '#262a23', dark: '#f1e4c6' },
      '--agents3-instrument-muted': { light: '#5c675b', dark: '#c3b18c' },
      '--agents3-amber': { light: '#8b622d', dark: '#ffd06a' },
      '--agents3-mint': { light: '#396044', dark: '#a8e7a6' },
      '--agents3-series-lightness': { light: '42%', dark: '72%' },
      '--agents3-meter-off': { light: '#ded5c2', dark: '#403a29' },
      '--agents3-on-accent': { light: '#fbf8f0', dark: '#181a12' },
      '--dsw-radius-xs': { light: '1px', dark: '1px' },
      '--dsw-radius-sm': { light: '2px', dark: '2px' },
      '--dsw-radius-md': { light: '2px', dark: '2px' },
      '--dsw-radius-lg': { light: '2px', dark: '2px' },
      '--dsw-radius-xl': { light: '2px', dark: '2px' },
      '--dsw-radius-panel': { light: '2px', dark: '2px' },
    }

    const styles = `
      body { --agents3-menu-height: 56px; }

      div:has(> [data-slot="settings.models.footer"]):has([data-agents3-usage-dashboard]) {
        max-width: none;
        gap: 14px;
      }

      [data-slot="settings.models.footer"]:has(> [data-agents3-usage-dashboard]) { display: contents; }
      div:has(> [data-slot="settings.models.footer"]):has([data-agents3-usage-dashboard]) > h2 {
        order: -5;
        font: 750 clamp(22px, 3.5vw, 38px)/1.05 var(--ds-font-family-code);
      }
      div:has(> [data-slot="settings.models.footer"]) > p { order: -4; }
      [data-agents3-usage-dashboard] {
        order: -3;
        display: block;
        border: 1px solid var(--dsw-alias-border-l1, #38433e);
        border-radius: 6px;
      }
      [data-agents3-usage-dashboard] > summary,
      .agents3-usage-details-table > summary {
        cursor: pointer;
        padding: 9px 12px;
        font: 600 13px/1.3 var(--ds-font-family-code);
        color: var(--dsw-alias-label-primary, #f2ede2);
      }
      [data-agents3-usage-dashboard] > summary:focus-visible,
      .agents3-usage-details-table > summary:focus-visible {
        outline: 2px solid var(--dsw-alias-link, #d1a953);
        outline-offset: 2px;
      }
      .agents3-usage-body {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(15rem, 1fr);
        gap: 10px;
        padding: 2px 12px 12px;
      }
      .agents3-usage-details-table {
        display: block;
        margin-block-start: 8px;
        border: 1px solid var(--dsw-alias-border-l1, #38433e);
        border-radius: 6px;
      }
      .agents3-usage-details-table > section { padding: 0 12px 12px; }
      .agents3-providers-title {
        order: -2;
        margin: 3px 0 -8px;
        font: 650 17px var(--ds-font-family-code);
      }
      div:has(> [data-slot="settings.models.footer"]):has([data-agents3-usage-dashboard]) > ul[class*="_rows"] {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
        margin-block-start: 0;
        align-items: stretch;
      }
      div:has(> [data-slot="settings.models.footer"]):has([data-agents3-usage-dashboard]) > ul[class*="_rows"] > li {
        min-width: 0;
        border: 1px solid var(--agents3-instrument-edge);
        border-radius: 3px;
      }
      div:has(> [data-slot="settings.models.footer"]) > ul[class*="_rows"] [class*="_rowHead"] { flex-wrap: wrap; }
      div:has(> [data-slot="settings.models.footer"]) > ul[class*="_rows"] [class*="_rowIdentity"] { flex-wrap: wrap; }
      div:has(> [data-slot="settings.models.footer"]) > ul[class*="_rows"] [class*="_rowName"] {
        font: 650 14px var(--ds-font-family-code);
        overflow-wrap: anywhere;
      }
      div:has(> [data-slot="settings.models.footer"]) > ul[class*="_rows"] > li[class*="_rowCard"]:has(> [class*="_editor"], .agents3-provider-picker) {
        grid-column: 1 / -1;
      }
      div:has(> [data-slot="settings.models.footer"]) > ul[class*="_rows"] [class*="_credentialDot"] {
        order: -1;
        box-shadow: 0 0 9px currentColor;
      }
      div:has(> [data-slot="settings.models.footer"]) > ul[class*="_rows"] [class*="_credentialDotConfigured"] {
        color: var(--agents3-mint); background-color: currentColor;
      }
      div:has(> [data-slot="settings.models.footer"]) > ul[class*="_rows"] [class*="_credentialDotMissing"] {
        color: var(--dsw-alias-state-error-primary); background-color: currentColor;
      }

      :is(.agents3-usage-chart, .agents3-usage-summary, [data-agents3-model-usage]) {
        min-width: 0;
        border: 1px solid var(--agents3-instrument-edge);
        border-radius: 3px;
        color: var(--agents3-instrument-text);
        background: var(--agents3-instrument);
        font-family: var(--ds-font-family-code);
        font-variant-numeric: tabular-nums;
      }
      [data-agents3-model-usage] { order: 1; }
      :is([data-agents3-usage-dashboard], [data-agents3-model-usage]) header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 12px;
        border-bottom: 1px solid var(--agents3-instrument-edge);
      }

      :is([data-agents3-usage-dashboard], [data-agents3-model-usage]) h3 {
        margin: 0;
        color: var(--agents3-instrument-text);
        font: 650 14px var(--ds-font-family-code);
      }

      .agents3-usage-actions { display: flex; flex-wrap: wrap; gap: 4px; }
      .agents3-usage-summary { padding: 12px; display: grid; align-content: safe center; gap: 10px; overflow: auto; contain: size; }
      .agents3-usage-summary dl { display: grid; grid-template-columns: 1fr auto; gap: 6px 10px; margin: 0 0 2px; }
      .agents3-usage-summary dd { margin: 0; text-align: right; font-weight: 700; }
      .agents3-ascii-whale {
        font: 10px/1.05 var(--ds-font-family-code);
        color: var(--agents3-amber);
        margin: 0 0 4px;
        justify-self: center;
        max-width: 100%;
        animation: agents3-whale-swim 7s ease-in-out infinite;
      }
      @keyframes agents3-whale-swim { 50% { transform: translate(6px, -4px); } }
      @media (prefers-reduced-motion: reduce) { .agents3-ascii-whale { animation: none; } }
      @media (max-width: 800px) {
        [data-agents3-usage-dashboard] { grid-template-columns: minmax(0, 1fr); }
        .agents3-usage-summary { block-size: 13rem; }
      }
      .agents3-usage-meter { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 8px; font-size: 12px; }
      .agents3-meter-segments { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(20, 1fr); gap: 3px; }
      .agents3-meter-segments i { height: 8px; background: var(--agents3-meter-off); }
      .agents3-meter-segments i[data-on="true"] { background: var(--series); }
      .agents3-usage-meter strong { color: var(--series); }
      .agents3-series-in { --series: var(--agents3-amber); }
      .agents3-series-out { --series: var(--agents3-mint); }
      .agents3-chart-body {
        --agents3-legend-height: 2.75rem;
        position: relative;
        display: grid;
        grid-template-rows: var(--agents3-legend-height) minmax(0, 1fr);
        block-size: calc(var(--agents3-legend-height) + clamp(10rem, 20vw, 14rem));
        min-inline-size: 0;
      }
      .agents3-chart-legend {
        display: flex;
        flex-wrap: wrap;
        align-content: flex-start;
        gap: 4px 14px;
        padding: 6px 12px 0;
        font-size: 12px;
        overflow: auto;
      }
      .agents3-chart-legend span { display: inline-flex; align-items: center; gap: 6px; max-inline-size: 100%; overflow-wrap: anywhere; }
      .agents3-chart-legend span::before { content: ''; flex: 0 0 15px; height: 2px; background: var(--series); }
      .agents3-chart-body svg { display: block; width: 100%; height: 100%; }
      .agents3-usage-chart svg line { stroke: var(--agents3-instrument-edge); stroke-width: 0.6; opacity: .7; }
      .agents3-usage-chart svg text { fill: var(--agents3-instrument-muted); font-size: 11px; }
      .agents3-usage-chart svg polyline { fill: none; stroke: var(--series); stroke-width: 1.7; stroke-linejoin: round; }
      .agents3-usage-chart svg circle { fill: var(--series); }
      .agents3-chart-body p { grid-row: 1 / -1; place-self: center; margin: 0; padding: 20px 12px; color: var(--agents3-instrument-muted); }
      .agents3-chart-body .agents3-chart-error {
        position: absolute;
        inset: auto 8px 8px;
        padding: 6px 8px;
        background: var(--agents3-instrument);
        color: var(--dsw-alias-state-error-primary);
      }

      .agents3-usage-actions button {
        padding: 4px 8px;
        border: 1px solid var(--dsw-alias-border-l2);
        background: var(--dsw-alias-bg-base);
        color: var(--dsw-alias-label-secondary);
        font: 12px var(--ds-font-family-code);
      }

      .agents3-usage-actions button[aria-pressed="true"] {
        border-color: var(--agents3-mint);
        color: var(--agents3-on-accent);
        background: var(--agents3-mint);
      }

      .agents3-usage-actions button:disabled { opacity: 0.65; }
      .agents3-provider-model-summary {
        flex-basis: 100%;
        margin: 0;
        color: var(--dsw-alias-label-primary);
        font: 12px var(--ds-font-family-code);
        overflow-wrap: anywhere;
      }
      [data-catalog-loading="true"]::before {
        content: '';
        display: inline-block;
        width: 6px;
        height: 6px;
        margin-inline-end: 5px;
        border-radius: 50%;
        color: var(--agents3-amber);
        background: currentColor;
        box-shadow: 0 0 7px currentColor;
      }
      .agents3-usage-scroll { overflow-x: auto; }

      [data-agents3-model-usage] table {
        width: 100%;
        border-collapse: collapse;
        font: 12px var(--ds-font-family-code);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      [data-agents3-model-usage] :is(th, td) {
        padding: 8px 12px;
        border-bottom: 1px solid var(--agents3-instrument-edge);
        text-align: end;
      }

      [data-agents3-model-usage] th:first-child { text-align: start; }
      [data-agents3-model-usage] th[scope="col"] { color: var(--agents3-instrument-muted); }
      [data-agents3-model-usage] small { display: block; color: var(--agents3-instrument-muted); }
      [data-agents3-model-usage] p { margin: 0; padding: 10px 12px; }
      [data-agents3-model-usage] [role="alert"] { color: var(--dsw-alias-state-error-primary); }
      .agents3-usage-note { color: var(--dsw-alias-label-secondary); font-size: 12px; }

      :has(> [data-shell-overlay] [data-agents3-nav="main"]) {
        padding-block-start: var(--agents3-menu-height);
      }

      :has(> [data-shell-overlay] [data-agents3-nav="main"]) > [data-shell-leading] {
        margin-block-start: var(--agents3-menu-height);
      }

      [data-agents3-nav] {
        box-sizing: border-box;
        display: flex;
        flex: 1;
        align-items: center;
        gap: 4px;
        min-width: 0;
        height: var(--agents3-menu-height);
        padding: 5px clamp(8px, 2vw, 24px);
        overflow-x: auto;
        scroll-padding-inline: 8px;
        scrollbar-width: thin;
        border-block-start: 2px solid var(--agents3-copper);
        border-block-end: 1px solid var(--agents3-frame);
        color: var(--dsw-alias-label-secondary);
        background: repeating-linear-gradient(0deg, transparent 0 3px, var(--agents3-line) 3px 4px),
          var(--dsw-specific-sidebar-fill);
        font-family: var(--ds-font-family-code);
      }

      [data-agents3-nav="main"] {
        position: absolute;
        inset: 0 0 auto;
        inset-inline-end: calc(clamp(8px, 2vw, 24px) + var(--bpc-actions-width, 194px));
        padding-inline-end: 8px;
      }

      body:has([data-agents3-nav="settings"]) [data-agents3-nav="main"] { visibility: hidden; }

      .agents3-wordmark {
        flex: none;
        margin-inline-end: 12px;
        padding-inline-end: 14px;
        border-inline-end: 1px solid var(--agents3-frame);
        color: var(--dsw-alias-brand-primary);
        font-size: 14px;
        font-weight: 650;
        letter-spacing: 0.045em;
        white-space: nowrap;
      }

      [data-agents3-nav] button {
        display: flex;
        flex: none;
        align-items: center;
        gap: 7px;
        min-height: 36px;
        padding: 4px 9px;
        border: 1px solid transparent;
        border-radius: 1px;
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: 12px;
        white-space: nowrap;
        cursor: pointer;
      }

      [data-agents3-nav] button svg { color: var(--dsw-alias-link); }

      [data-agents3-nav] [data-agents3-settings-button] { justify-content: center; min-inline-size: 36px; }

      body:has([data-agents3-nav="main"] [data-agents3-settings-button]) [data-slot="sidebar"]
        :has(> div > [data-slot="sidebar.settings"]) { display: none; }

      [data-shortcut-modal="settings"] > nav button:has([data-agents3-top-destination]) { display: none; }

      [data-agents3-nav] button:hover {
        background: var(--dsw-alias-interactive-bg-hover-solid);
        border-color: var(--dsw-alias-border-l2);
      }

      [data-agents3-nav] button[aria-current="page"] {
        border-color: var(--agents3-frame);
        color: var(--dsw-alias-brand-primary);
        background: var(--dsw-alias-interactive-bg-active);
        box-shadow: inset 0 -2px var(--agents3-copper);
      }

      [data-agents3-nav] button[aria-current="page"] svg { color: inherit; }

      /* The stock Buttons for these two pages now live in the top navigation.
         The rest of the sidebar remains available to plugins and workspaces. */
      body:has([data-agents3-nav="main"]) [data-slot="sidebar"] nav > div:has(
        > button [data-icon="dsw-icon-plugin-pinwheel-outline-regular"],
        > button [data-icon="dsw-icon-clock-outline-regular"]
      ) { display: none; }

      [data-slot="sidebar"] [data-sidebar-scrollport] {
        background: linear-gradient(130deg, var(--agents3-line), transparent 70%);
      }

      [data-slot="sidebar"] [data-sidebar-workspace-header] {
        background: linear-gradient(90deg, var(--dsw-alias-interactive-bg-active), transparent 82%);
        color: var(--dsw-alias-brand-primary);
        font-family: var(--ds-font-family-code);
        letter-spacing: 0.045em;
      }

      [data-slot="sidebar"] [role="treeitem"][aria-selected="true"] {
        background: var(--dsw-alias-interactive-bg-active);
        box-shadow: inset 2px 0 var(--agents3-copper);
      }

      [data-global-panel],
      [data-conversation-content] {
        background-image:
          linear-gradient(90deg, var(--agents3-line) 1px, transparent 1px),
          linear-gradient(var(--agents3-line) 1px, transparent 1px);
        background-size: 32px 32px;
      }

      [data-message-bubble] {
        outline: 1px solid var(--agents3-frame);
        box-shadow: inset 2px 0 var(--agents3-copper);
        background: var(--dsw-alias-interactive-bg-active);
      }

      [data-conversation-tabs] {
        border-block-end: 1px solid var(--agents3-frame);
      }

      [data-global-panel] h1,
      [data-shortcut-modal="settings"] h2 {
        color: var(--dsw-alias-brand-primary);
        font-family: var(--ds-font-family-code);
        letter-spacing: 0.035em;
      }

      [data-global-panel] :is([data-plugin-package], [data-plugin-item]),
      [data-agent-preset-id] {
        border: 1px solid var(--agents3-frame);
        background-color: var(--dsw-alias-bg-layer-1);
      }

      [role="dialog"][aria-modal="true"][data-shortcut-modal="settings"]:has([data-agents3-nav="settings"]) {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: var(--agents3-menu-height) minmax(0, 1fr);
        grid-template-areas: none;
        width: 100%;
        max-width: none;
        height: 100%;
        max-height: none;
        border-radius: 0;
        box-shadow: none;
        background: var(--dsw-alias-bg-base);
      }

      [data-shortcut-modal="settings"]:has([data-agents3-nav="settings"]) > [id] {
        position: absolute;
        inline-size: 1px;
        block-size: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }

      [data-shortcut-modal="settings"]:has([data-agents3-nav="settings"]) > nav { display: none; }

      [role="dialog"][aria-modal="true"][data-shortcut-modal="settings"]:has([data-agents3-nav="settings"])
        > :has(> * [data-agents3-nav="settings"]) {
        grid-area: 1 / 1;
        align-items: center;
        height: var(--agents3-menu-height);
        padding: 0 12px 0 0;
        border-block-start: 2px solid var(--agents3-copper);
        border-block-end: 1px solid var(--agents3-frame);
        background: var(--dsw-specific-sidebar-fill);
      }

      [data-shortcut-modal="settings"] :has(> [data-slot="settings.action"] [data-agents3-nav="settings"]) {
        flex: 1;
        min-width: 0;
        justify-content: flex-start;
      }

      [data-agents3-nav="settings"] {
        height: calc(var(--agents3-menu-height) - 3px);
        border: 0;
      }

      [role="dialog"][aria-modal="true"][data-shortcut-modal="settings"]:has([data-agents3-nav="settings"])
        > :has([data-slot="settings.section"]) {
        grid-area: 2 / 1;
        box-sizing: border-box;
        width: 100%;
        max-width: 1280px;
        margin-inline: auto;
        padding: clamp(14px, 3vw, 36px) clamp(12px, 4vw, 48px);
      }

      @media (max-width: 800px) {
        [data-agents3-nav] .agents3-wordmark { display: none; }
        [data-agents3-nav] button { padding-inline: 7px; }
      }

      @media (max-width: 560px) {
        [data-agents3-nav] button { font-size: 11px; }
        [data-agents3-nav] button:not([data-agents3-settings-button]) svg { display: none; }
      }

      [data-sidebar-scrollport] > nav {
        font-family: var(--ds-font-family-code);
      }

      [data-sidebar-workspace-header] {
        border-block-start: 1px solid var(--dsw-alias-border-l2);
      }

      [data-sidebar-scrollport] > nav button[aria-current="page"],
      [data-shortcut-modal="settings"] > nav button[aria-current="true"] {
        background-color: var(--dsw-alias-interactive-bg-active);
        color: var(--dsw-alias-brand-primary);
        box-shadow: inset 2px 0 var(--dsw-alias-border-selected);
      }

      body [data-composer-card] {
        --dsw-elevation-stroke-color: var(--dsw-alias-border-l4);
        border-block-start: 1px solid var(--agents3-frame);
      }

      [data-composer-card] button[aria-busy] {
        border-radius: 2px;
      }

      [data-global-panel] [role="tab"][aria-selected="true"] {
        box-shadow: inset 0 -2px var(--dsw-alias-border-selected);
      }

      [data-agent-preset-id] button[data-tip] {
        gap: 6px;
        color: var(--dsw-alias-link);
      }

      [data-agent-preset-id] > button > span:first-child > span:first-child {
        flex-wrap: wrap;
      }

      [data-agent-preset-id] > button > span:first-child > span:first-child > span[title] {
        white-space: normal;
        overflow-wrap: anywhere;
      }

      /* DSH supplies the localized label and the button's accessible name. */
      [data-agent-preset-id] button[data-tip]::after {
        position: static;
        transform: none;
        padding: 0;
        background: none;
        color: inherit;
        font-size: 12px;
        white-space: normal;
        opacity: 1;
      }
    `

    function apply(ctx) {
      ctx.effect(() => ctx.theme.overrideTokens('agents3-aether', overrides))
      ctx.effect(() => {
        const sheet = document.createElement('style')
        sheet.dataset.plugin = 'agents3-aether'
        sheet.textContent = styles
        document.head.append(sheet)
        return () => sheet.remove()
      })
    }

    return { name: 'agents3-aether-theme', inject: ['theme'], apply }
  },
})
