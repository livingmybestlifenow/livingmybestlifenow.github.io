import { useNav } from '../App'
import { BRAKE_TIPS, GAS_TIPS, LEARN_INTRO, LEARN_NOTE, LEARN_SOURCES, LEARN_TITLE, type LearnTip } from '../learn'

export function LearnScreen() {
  const nav = useNav()
  return (
    <article className="mx-auto grid max-w-xl gap-4" data-testid="learn-screen">
      <button type="button" data-testid="screen-back" className="min-h-12 justify-self-start font-semibold text-accenttext" onClick={nav.back}>
        Back
      </button>
      <h1 className="text-3xl font-semibold tracking-tight">{LEARN_TITLE}</h1>
      {LEARN_INTRO.map((paragraph) => (
        <p key={paragraph.slice(0, 24)} className="leading-relaxed">
          {paragraph}
        </p>
      ))}
      <TipList title="Keeping the gas healthy" tips={GAS_TIPS} />
      <TipList title="Keeping the brakes healthy" tips={BRAKE_TIPS} />
      <h2 className="text-xl font-semibold">A note from Joe</h2>
      <p className="leading-relaxed" data-testid="learn-note">
        {noteBefore()}
        <a href="tel:988">988</a>
        {noteAfter()}
      </p>
      <h2 className="text-xl font-semibold">Sources</h2>
      <ol className="grid list-decimal gap-3 pl-5 leading-relaxed">
        {LEARN_SOURCES.map((source) => (
          <li key={source.href}>
            {source.citation}{' '}
            <a data-testid="learn-source" href={source.href} target="_blank" rel="noreferrer">
              {source.href}
            </a>
          </li>
        ))}
      </ol>
    </article>
  )
}

function TipList({ title, tips }: { title: string; tips: LearnTip[] }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      <ul className="grid gap-3">
        {tips.map((tip) => (
          <li key={tip.lead} className="leading-relaxed">
            <strong>{tip.lead}</strong> {tip.text}
          </li>
        ))}
      </ul>
    </section>
  )
}

function noteBefore(): string {
  const mark = LEARN_NOTE.indexOf('988')
  return LEARN_NOTE.slice(0, mark)
}

function noteAfter(): string {
  const mark = LEARN_NOTE.indexOf('988')
  return LEARN_NOTE.slice(mark + 3)
}
