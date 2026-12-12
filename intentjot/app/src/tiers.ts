/** Free includes this many statements in each life area. Pro removes the cap. */
export const FREE_STATEMENTS_PER_AREA = 3

/**
 * What the Pro flag unlocks. One local switch turns all of these on for the sandbox test.
 * Payments are not wired up.
 */
export const PRO_FLAGS = {
  recordVoice: 'Record statements in your own voice',
  importMusic: 'Import your own music',
  audioExport: 'Export the rendered session',
  unlimitedStatements: 'Unlimited statements',
} as const

export type ProFlag = keyof typeof PRO_FLAGS

export const PRO_PRICES = {
  status: 'coming soon',
  monthly: '$2.99/mo',
  yearly: '$24.99/yr',
  lifetime: 'Lifetime',
} as const

export function allows(pro: boolean, flag: ProFlag): boolean {
  return pro && Object.prototype.hasOwnProperty.call(PRO_FLAGS, flag)
}

export function canAddStatement(pro: boolean, countInArea: number): boolean {
  return allows(pro, 'unlimitedStatements') || countInArea < FREE_STATEMENTS_PER_AREA
}

export function proPriceLine(): string {
  return `Pro is coming soon — about ${PRO_PRICES.monthly}, ${PRO_PRICES.yearly}, or a lifetime option.`
}
