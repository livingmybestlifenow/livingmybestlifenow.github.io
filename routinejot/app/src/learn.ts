export const LEARN_TITLE = 'Dopamine and Serotonin: The Gas and the Brakes'

export const LEARN_INTRO = [
  "You may have heard it said that dopamine is the gas pedal and serotonin is the brakes. It's a handy picture. Dopamine is tied to motivation, drive and wanting: it helps push us toward goals and rewards. Serotonin is tied more to contentment, feeling that we have enough, and holding back impulses. When the two work together, we can move toward what matters and still feel satisfied along the way.",
  "It's a simplification, though. Real brain chemistry is far more complex, and the two systems interact in ways scientists are still working out. Still, researchers have studied the idea that dopamine and serotonin can act as partial opposites (see sources 1 and 2), so the picture is a useful starting point, not the whole story.",
]

export type LearnTip = { lead: string; text: string }

export const GAS_TIPS: LearnTip[] = [
  {
    lead: 'Find the reward in the effort.',
    text: 'Try to enjoy the doing, not only the prize at the end. Checking off each step of a routine or task is a small way to notice your progress as you go.',
  },
  {
    lead: 'Be careful with quick, easy hits.',
    text: 'Repeated big spikes of pleasure can leave us wanting more and enjoying ordinary things less, and layering phone use onto other activities can dull them over time. Give scrolling a time limit.',
  },
  {
    lead: 'Get morning daylight.',
    text: 'Daylight soon after waking helps set your daily rhythm, and early-day sunlight has been linked to dopamine signaling.',
  },
  {
    lead: 'Protect your sleep.',
    text: 'After a night without sleep, dopamine receptors in a key reward area of the brain were found to be reduced.',
  },
  {
    lead: 'Keep lights dim late at night.',
    text: "Bright light in the middle of the night may lower dopamine, so keep screens and lights low if you're up.",
  },
]

export const BRAKE_TIPS: LearnTip[] = [
  {
    lead: 'Spend time in daylight.',
    text: 'Bright light exposure is one of the non-drug ways researchers have linked to serotonin.',
  },
  {
    lead: 'Move your body.',
    text: 'Regular aerobic exercise can lift mood, and research suggests it may support serotonin.',
  },
  {
    lead: 'Connect with people you care about.',
    text: 'Hugs, holding hands and other warm contact with loved ones, friends or pets are linked with serotonin.',
  },
  {
    lead: 'Practice gratitude, give and take.',
    text: 'Giving thanks, receiving thanks and seeing others share gratitude are all linked with feelings of well-being. Your daily Notes are a good place for a line or two. When you have the weekly review, "What went well this week?" can help too.',
  },
  {
    lead: 'Be gentle on hard days.',
    text: "A routine's two-minute version keeps the habit going without pressure.",
  },
]

export const LEARN_NOTE =
  "I'm not a neuroscientist or a doctor. This page is general education, not medical advice, and it doesn't promise any health result. Please talk to your doctor before changing any medication or supplement. If you're struggling with your mood or mental health, please reach out to a professional. In the US, you can call or text 988 any time."

export type LearnSource = { n: number; citation: string; href: string }

export const LEARN_SOURCES: LearnSource[] = [
  {
    n: 1,
    citation: 'Nathaniel D. Daw, Sham Kakade & Peter Dayan (computational neuroscientists). "Opponent interactions between serotonin and dopamine." Neural Networks, 2002.',
    href: 'https://doi.org/10.1016/S0893-6080(02)00052-7',
  },
  {
    n: 2,
    citation: 'Roshan Cools, Kae Nakamura & Nathaniel D. Daw (neuroscientists). "Serotonin and dopamine: unifying affective, activational, and decision functions." Neuropsychopharmacology, 2011.',
    href: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3055512/',
  },
  {
    n: 3,
    citation: 'Andrew Huberman, PhD (Professor of Neurobiology, Stanford School of Medicine). "Controlling Your Dopamine for Motivation, Focus & Satisfaction." Huberman Lab podcast, 2021.',
    href: 'https://www.hubermanlab.com/episode/controlling-your-dopamine-for-motivation-focus-and-satisfaction',
  },
  {
    n: 4,
    citation: 'Andrew Huberman, PhD (Professor of Neurobiology, Stanford School of Medicine). "Optimize & Control Your Brain Chemistry to Improve Health & Performance." Huberman Lab podcast, 2022.',
    href: 'https://www.hubermanlab.com/episode/optimize-and-control-your-brain-chemistry-to-improve-health-and-performance',
  },
  {
    n: 5,
    citation: 'Andrew Huberman, PhD (Professor of Neurobiology, Stanford School of Medicine). "Master Your Sleep & Be More Alert When Awake." Huberman Lab podcast, 2021.',
    href: 'https://www.hubermanlab.com/episode/master-your-sleep-and-be-more-alert-when-awake',
  },
  {
    n: 6,
    citation: 'Anna Lembke, MD (Professor of Psychiatry, Stanford University School of Medicine). Excerpt from Dopamine Nation: "Dopamine and the pleasure–pain balance." Society for the Study of Addiction, 2023.',
    href: 'https://www.addiction-ssa.org/features/book-excerpt/dopamine-and-the-pleasure-pain-balance/',
  },
  {
    n: 7,
    citation: 'Simon N. Young, PhD (Department of Psychiatry, McGill University). "How to increase serotonin in the human brain without drugs." Journal of Psychiatry & Neuroscience, 2007.',
    href: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2077351/',
  },
  {
    n: 8,
    citation: 'Nora D. Volkow et al. (National Institute on Drug Abuse). "Evidence that sleep deprivation downregulates dopamine D2R in ventral striatum in the human brain." Journal of Neuroscience, 2012.',
    href: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3433285/',
  },
]
