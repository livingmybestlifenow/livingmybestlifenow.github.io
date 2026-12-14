import { useState } from 'react'
import { useStore } from './store'
import { applyTheme } from './theme'
import { canUseTheme } from './tiers'
import { THEME_FAMILIES, themesInFamily, type ThemeSpec } from './themes'
import { ProMark } from './ui'

export function ThemePicker() {
  const { settings, updateSettings } = useStore()
  const [notice, setNotice] = useState<string | null>(null)
  const current = settings.theme

  function choose(spec: ThemeSpec) {
    if (!canUseTheme(settings.pro, spec.id)) {
      setNotice(`${spec.label} is part of Pro. Turn Pro on above to try it. Nothing is charged.`)
      return
    }
    setNotice(null)
    applyTheme(spec.id)
    void updateSettings({ theme: spec.id })
  }

  return (
    <section className="page grid gap-4 p-4" data-testid="theme-picker">
      <div className="grid gap-2">
        <h2 className="text-xl font-semibold">Appearance</h2>
        <p className="text-sm leading-relaxed text-mist">
          Paper stays the default. Free includes one theme from each family. Night versions, and the other soft themes, are part of Pro. Choosing an included theme updates this page immediately.
        </p>
      </div>
      <div className="page grid gap-2 p-3" data-testid="theme-live" aria-live="polite">
        <p className="text-sm font-semibold text-mist">Live preview</p>
        <p className="text-lg font-semibold leading-snug">Today, on this theme.</p>
        <p className="text-sm leading-relaxed text-mist">A short note under the heading stays readable.</p>
        <p className="text-sm text-faint">A quieter line, still easy to see.</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="check" aria-hidden="true">
            ✓
          </span>
          <span className="rounded-2xl bg-accent px-3 py-2 text-sm font-semibold text-ink">Button</span>
          <span className="text-sm font-semibold text-accenttext">Link</span>
          <span className="text-sm font-semibold text-sage">Done</span>
        </div>
      </div>
      <div className="grid gap-4" role="radiogroup" aria-label="Color theme">
      {THEME_FAMILIES.map((family) => (
        <div key={family.id} className="grid gap-2">
          <div>
            <h3 className="font-semibold">{family.label}</h3>
            <p className="text-sm leading-relaxed text-mist">{family.blurb}</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {themesInFamily(family.id).map((spec) => {
              const selected = current === spec.id
              const locked = !canUseTheme(settings.pro, spec.id)
              const { tokens } = spec
              return (
                <button
                  key={spec.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-disabled={locked}
                  data-testid={spec.id === 'dark' ? 'theme-toggle' : `theme-${spec.id}`}
                  className={
                    selected
                      ? 'grid min-h-12 gap-2 rounded-2xl border-2 border-accent bg-paper p-2 text-left'
                      : 'grid min-h-12 gap-2 rounded-2xl border border-line bg-paper p-2 text-left'
                  }
                  onClick={() => choose(spec)}
                >
                  <span
                    aria-hidden="true"
                    className="block rounded-xl p-2"
                    style={{ background: tokens.canvas, color: tokens.cream }}
                  >
                    <span
                      className="block rounded-lg px-2 py-1.5"
                      style={{
                        background: tokens.paper,
                        borderLeft: `3px solid ${tokens.margin}`,
                        boxShadow: tokens.shadow,
                      }}
                    >
                      <span className="block text-[0.7rem] font-semibold" style={{ color: tokens.mist }}>
                        {spec.mode === 'dark' ? 'Night' : 'Day'}
                      </span>
                      <span className="block text-sm font-semibold leading-tight" style={{ color: tokens.cream }}>
                        A1
                      </span>
                      <span className="mt-1 block h-2 w-8 rounded-full" style={{ background: tokens.accent }} />
                    </span>
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold leading-tight">{spec.label}</span>
                    {locked ? <ProMark /> : null}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      ))}
      </div>
      {notice ? (
        <p role="status" className="text-sm leading-relaxed text-mist" data-testid="theme-locked">
          {notice}
        </p>
      ) : null}
    </section>
  )
}
