import { ALL_DAYS, type Routine, type TemplateId } from './types'

function step(label: string, twoMinute: string, cue: string, tracked: boolean, minutes: number | null = 2) {
  return { id: crypto.randomUUID(), label, minutes, twoMinute, cue, tracked }
}

export function routineFromTemplate(id: TemplateId, order: number, now = Date.now()): Routine {
  if (id === 'evening') {
    return {
      id: crypto.randomUUID(),
      name: 'Evening',
      time: '21:00',
      cue: 'After the day winds down',
      days: [...ALL_DAYS],
      pillarId: null,
      goalId: null,
      order,
      createdAt: now,
      updatedAt: now,
      steps: [
        step('Write one sentence about the day', 'Write a single line.', '', true),
        step('Set out tomorrow’s first step', 'Name one thing for the morning.', 'After I write one sentence about the day, I will set out tomorrow’s first step', true),
        step('Dim the lights', 'Turn one light down.', 'After I set out tomorrow’s first step, I will dim the lights', false, 1),
      ],
    }
  }
  if (id === 'weekly') {
    return {
      id: crypto.randomUUID(),
      name: 'Weekly Review',
      time: '16:00',
      cue: 'On the weekly review day',
      days: [0],
      pillarId: null,
      goalId: null,
      order,
      createdAt: now,
      updatedAt: now,
      steps: [
        step('Read last week’s notes', 'Skim one day.', '', true, 5),
        step('Choose one focus for the week', 'Write one line.', 'After I read last week’s notes, I will choose one focus for the week', true, 5),
        step('Put the first task on Monday', 'Write one A task.', 'After I choose one focus for the week, I will put the first task on Monday', false, 2),
      ],
    }
  }
  return {
    id: crypto.randomUUID(),
    name: 'Morning',
    time: '07:00',
    cue: 'After I get up',
    days: [...ALL_DAYS],
    pillarId: null,
    goalId: null,
    order,
    createdAt: now,
    updatedAt: now,
    steps: [
      step('Make the bed', 'Straighten the blanket and the pillow.', '', true),
      step('A quiet minute', 'Sit and take three slow breaths.', 'After I make the bed, I will sit for a quiet minute', true),
      step('Name the day’s first task', 'Write one A task.', 'After I sit for a quiet minute, I will name the day’s first task', false),
    ],
  }
}

export const TEMPLATE_CHOICES: { id: TemplateId; name: string; detail: string }[] = [
  { id: 'morning', name: 'Morning', detail: 'Make the bed, a quiet minute, then the first task.' },
  { id: 'evening', name: 'Evening', detail: 'A sentence about the day, then tomorrow’s first step.' },
  { id: 'weekly', name: 'Weekly Review', detail: 'A short look back, one focus, and Monday’s first task.' },
]
