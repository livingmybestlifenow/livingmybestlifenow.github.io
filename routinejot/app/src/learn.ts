export const LEARN_LINK = 'Gas and brakes: dopamine and serotonin'

export const LEARN_HEADING = 'Dopamine and Serotonin: The Gas and the Brakes'

export const LEARN_INTRO = [
  "You may have heard it said that dopamine is the gas pedal and serotonin is the brakes. It's a handy picture. Dopamine is tied to motivation, drive and wanting: it helps push us toward goals and rewards. Serotonin is tied more to contentment, feeling that we have enough, and holding back impulses. When the two work together, we can move toward what matters and still feel satisfied along the way.",
  "It's a simplification, though. Real brain chemistry is far more complex, and the two systems interact in ways scientists are still working out. Still, researchers have studied the idea that dopamine and serotonin can act as partial opposites (see sources 1 and 2), so the picture is a useful starting point, not the whole story.",
]

export const LEARN_GAS = {
  heading: 'Keeping the gas healthy',
  items: [
    'Find the reward in the effort. Try to enjoy the doing, not only the prize at the end. Checking off each step of a routine or task is a small way to notice your progress as you go.',
    'Be careful with quick, easy hits. Repeated big spikes of pleasure can leave us wanting more and enjoying ordinary things less, and layering phone use onto other activities can dull them over time. Give scrolling a time limit.',
    'Get morning daylight. Daylight soon after waking helps set your daily rhythm, and early-day sunlight has been linked to dopamine signaling.',
    'Protect your sleep. After a night without sleep, dopamine receptors in a key reward area of the brain were found to be reduced.',
    "Keep lights dim late at night. Bright light in the middle of the night may lower dopamine, so keep screens and lights low if you're up.",
  ],
}

export const LEARN_BRAKES = {
  heading: 'Keeping the brakes healthy',
  items: [
    'Spend time in daylight. Bright light exposure is one of the non-drug ways researchers have linked to serotonin.',
    'Move your body. Regular aerobic exercise can lift mood, and research suggests it may support serotonin.',
    'Connect with people you care about. Hugs, holding hands and other warm contact with loved ones, friends or pets are linked with serotonin.',
    'Practice gratitude, give and take. Giving thanks, receiving thanks and seeing others share gratitude are all linked with feelings of well-being. Your daily Notes are a good place for a line or two. If the weekly review is part of your plan, "What went well this week?" can help too.',
    "Be gentle on hard days. A routine's two-minute version keeps the habit going without pressure.",
  ],
}

export const LEARN_NOTE =
  "I'm not a neuroscientist or a doctor. This page is general education, not medical advice, and it doesn't promise any health result. Please talk to your doctor before changing any medication or supplement. If you're struggling with your mood or mental health, please reach out to a professional. In the US, you can call or text 988 any time."

export const LEARN_TIP = LEARN_INTRO[0]

export type LearnSource = {
  authors: string
  title: string
  detail: string
  url: string
}

export const LEARN_SOURCES: LearnSource[] = [
  {
    authors: 'Nathaniel D. Daw, Sham Kakade & Peter Dayan (computational neuroscientists).',
    title: 'Opponent interactions between serotonin and dopamine.',
    detail: 'Neural Networks, 2002.',
    url: 'https://doi.org/10.1016/S0893-6080(02)00052-7',
  },
  {
    authors: 'Roshan Cools, Kae Nakamura & Nathaniel D. Daw (neuroscientists).',
    title: 'Serotonin and dopamine: unifying affective, activational, and decision functions.',
    detail: 'Neuropsychopharmacology, 2011.',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3055512/',
  },
  {
    authors: 'Andrew Huberman, PhD (Professor of Neurobiology, Stanford School of Medicine).',
    title: 'Controlling Your Dopamine for Motivation, Focus & Satisfaction.',
    detail: 'Huberman Lab podcast, 2021.',
    url: 'https://www.hubermanlab.com/episode/controlling-your-dopamine-for-motivation-focus-and-satisfaction',
  },
  {
    authors: 'Andrew Huberman, PhD (Professor of Neurobiology, Stanford School of Medicine).',
    title: 'Optimize & Control Your Brain Chemistry to Improve Health & Performance.',
    detail: 'Huberman Lab podcast, 2022.',
    url: 'https://www.hubermanlab.com/episode/optimize-and-control-your-brain-chemistry-to-improve-health-and-performance',
  },
  {
    authors: 'Andrew Huberman, PhD (Professor of Neurobiology, Stanford School of Medicine).',
    title: 'Master Your Sleep & Be More Alert When Awake.',
    detail: 'Huberman Lab podcast, 2021.',
    url: 'https://www.hubermanlab.com/episode/master-your-sleep-and-be-more-alert-when-awake',
  },
  {
    authors: 'Anna Lembke, MD (Professor of Psychiatry, Stanford University School of Medicine).',
    title: 'Dopamine and the pleasure–pain balance.',
    detail: 'Excerpt from Dopamine Nation. Society for the Study of Addiction, 2023.',
    url: 'https://www.addiction-ssa.org/features/book-excerpt/dopamine-and-the-pleasure-pain-balance/',
  },
  {
    authors: 'Simon N. Young, PhD (Department of Psychiatry, McGill University).',
    title: 'How to increase serotonin in the human brain without drugs.',
    detail: 'Journal of Psychiatry & Neuroscience, 2007.',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2077351/',
  },
  {
    authors: 'Nora D. Volkow et al. (National Institute on Drug Abuse).',
    title: 'Evidence that sleep deprivation downregulates dopamine D2R in ventral striatum in the human brain.',
    detail: 'Journal of Neuroscience, 2012.',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3433285/',
  },
]

export const LEARN_DISMISS_KEY = 'routinejot-learn-dismissed'
