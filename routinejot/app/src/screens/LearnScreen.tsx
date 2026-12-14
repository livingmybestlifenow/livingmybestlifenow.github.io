import { useNav } from '../App'
import { LEARN_BRAKES, LEARN_GAS, LEARN_HEADING, LEARN_INTRO, LEARN_NOTE, LEARN_SOURCES } from '../learn'

export function LearnNote() {
  return (
    <p data-testid="learn-disclaimer" className="text-sm leading-relaxed text-mist">
      {LEARN_NOTE.split('988')[0]}
      <a className="font-semibold text-accenttext" href="tel:988">
        988
      </a>
      {LEARN_NOTE.split('988')[1]}
    </p>
  )
}

export function LearnScreen() {
  const nav = useNav()
  return (
    <div className="mx-auto grid max-w-xl gap-4" data-testid="learn-page">
      <button type="button" data-testid="screen-back" className="min-h-12 justify-self-start font-semibold text-accenttext" onClick={nav.back}>
        Back
      </button>
      <p className="text-sm font-semibold text-mist">Learn</p>
      <h1 className="text-3xl font-semibold tracking-tight">{LEARN_HEADING}</h1>
      {LEARN_INTRO.map((paragraph) => (
        <p key={paragraph.slice(0, 24)} className="leading-relaxed">
          {paragraph}
        </p>
      ))}
      <Section heading={LEARN_GAS.heading} items={LEARN_GAS.items} />
      <Section heading={LEARN_BRAKES.heading} items={LEARN_BRAKES.items} />
      <section className="page grid gap-2 p-4">
        <h2 className="text-xl font-semibold">A note from Joe</h2>
        <LearnNote />
      </section>
      <section className="grid gap-3">
        <h2 className="text-xl font-semibold">Sources</h2>
        <ol className="grid list-decimal gap-3 pl-5">
          {LEARN_SOURCES.map((source) => (
            <li key={source.url} className="leading-relaxed">
              {source.authors}{' '}
              <a className="font-semibold text-accenttext" href={source.url} target="_blank" rel="noreferrer">
                {source.title}
              </a>{' '}
              <em>{source.detail}</em>{' '}
              <a className="break-all text-accenttext" href={source.url} target="_blank" rel="noreferrer">
                {source.url}
              </a>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}

function Section({ heading, items }: { heading: string; items: string[] }) {
  return (
    <section className="grid gap-2">
      <h2 className="text-xl font-semibold">{heading}</h2>
      <ul className="grid list-disc gap-2 pl-5">
        {items.map((item) => (
          <li key={item.slice(0, 32)} className="leading-relaxed">
            {item}
          </li>
        ))}
      </ul>
    </section>
  )
}
