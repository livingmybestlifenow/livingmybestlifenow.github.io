import { describe, expect, it } from 'vitest'
import { BRAKE_TIPS, GAS_TIPS, LEARN_INTRO, LEARN_NOTE, LEARN_SOURCES, LEARN_TITLE } from './learn'

describe('gas and brakes copy', () => {
  it('keeps the supplied wording, the 988 note, and the eight sources', () => {
    expect(LEARN_TITLE).toBe('Dopamine and Serotonin: The Gas and the Brakes')
    expect(LEARN_INTRO[0]).toContain('dopamine is the gas pedal and serotonin is the brakes')
    expect(GAS_TIPS.map((tip) => tip.lead)).toEqual([
      'Find the reward in the effort.',
      'Be careful with quick, easy hits.',
      'Get morning daylight.',
      'Protect your sleep.',
      'Keep lights dim late at night.',
    ])
    expect(BRAKE_TIPS[3]?.text).toContain('Your daily Notes are a good place for a line or two.')
    expect(BRAKE_TIPS[3]?.text).toContain('When you have the weekly review')
    expect(BRAKE_TIPS[3]?.text).not.toContain('in the weekly review can help too.')
    expect(LEARN_NOTE).toContain('988')
    expect(LEARN_NOTE).toContain('not medical advice')
    expect(LEARN_SOURCES).toHaveLength(8)
    expect(LEARN_SOURCES.map((source) => source.href)).toEqual([
      'https://doi.org/10.1016/S0893-6080(02)00052-7',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC3055512/',
      'https://www.hubermanlab.com/episode/controlling-your-dopamine-for-motivation-focus-and-satisfaction',
      'https://www.hubermanlab.com/episode/optimize-and-control-your-brain-chemistry-to-improve-health-and-performance',
      'https://www.hubermanlab.com/episode/master-your-sleep-and-be-more-alert-when-awake',
      'https://www.addiction-ssa.org/features/book-excerpt/dopamine-and-the-pleasure-pain-balance/',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC2077351/',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC3433285/',
    ])
    const joined = [LEARN_TITLE, ...LEARN_INTRO, LEARN_NOTE, ...GAS_TIPS.flatMap((tip) => [tip.lead, tip.text]), ...BRAKE_TIPS.flatMap((tip) => [tip.lead, tip.text])].join('\n')
    for (const banned of ['Atomic Habits', 'FranklinCovey', 'Franklin Planner', 'Franklin', '7 Habits']) {
      expect(joined).not.toContain(banned)
    }
  })
})
