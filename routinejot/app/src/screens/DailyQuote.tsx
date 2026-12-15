import { dayOfYear, quoteForDay, reflectionForDay } from '../quotes'
import { useStore } from '../store'

export function DailyQuote({ date }: { date: string }) {
  const includeBible = useStore().settings.bibleVerses
  const day = dayOfYear(date)
  const quote = quoteForDay(day, includeBible)
  const reflection = reflectionForDay(day)
  const label = quote.mode === 'gas' ? 'Gas · a push' : 'Brakes · a pause'

  return (
    <article className="page grid gap-2 p-4" data-testid="daily-quote" data-mode={quote.mode} data-day={day}>
      <p className="text-xs font-semibold uppercase tracking-wide text-mist" data-testid="quote-mode">
        {label}
      </p>
      <p className="text-lg leading-snug" data-testid="quote-text">
        {quote.text}
      </p>
      <p className="text-sm leading-relaxed text-mist">
        {quote.author}
        {quote.work ? ` · ${quote.work}` : ''}
      </p>
      {quote.url ? (
        <a className="justify-self-start text-sm font-semibold text-accenttext" href={quote.url} target="_blank" rel="noreferrer">
          Source
        </a>
      ) : null}
      {reflection ? (
        <p className="text-sm leading-relaxed text-mist" data-testid="quote-prompt">
          {reflection}
        </p>
      ) : null}
    </article>
  )
}
