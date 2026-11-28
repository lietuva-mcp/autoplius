import { ArgumentError } from '#errors/argument-error'

export const DEFAULT_LISTINGS = 10
export const MAX_LISTINGS = 20
export const MAX_QUERY = 200

/** The search's own orders, as its order_by and order_direction say them; relevance, its default, first. */
export const ORDERINGS = {
  relevance: { by: '0', direction: 'DESC' },
  newest_first: { by: '3', direction: 'DESC' },
  price_low_to_high: { by: '4', direction: 'ASC' },
  price_high_to_low: { by: '4', direction: 'DESC' },
} as const
export type Order = keyof typeof ORDERINGS
export const ORDERS = Object.keys(ORDERINGS) as Order[]

/** The bounds autoplius_search takes, each by its argument's name and the search page's own. */
const BOUNDS = {
  min_price: 'sell_price_from',
  max_price: 'sell_price_to',
  year_from: 'make_date_from',
  year_to: 'make_date_to',
  max_mileage: 'kilometrage_to',
} as const
type Bound = keyof typeof BOUNDS
const BOUND_NAMES = Object.keys(BOUNDS) as Bound[]
export type Bounds = Record<Bound, number | null>

/**
 * An autoplius_search call, believed: the search page's query, in the site's own names, and the limit; then what was
 * asked, in the call's own terms, for the answer to name.
 */
export type Search = {
  query: URLSearchParams
  limit: number
  asked: { words: string; bounds: Bounds; order: Order }
}

/**
 * An autoplius_search call's arguments, checked against what the tool lists: a client does not hold a call to the
 * schema, and a bound nobody could mean would otherwise be asked of the site.
 */
export function searchFrom(args: Record<string, unknown>): Search {
  const query = text('query', args.query).trim()
  const order = text('order', args.order)
  const bounds: Bounds = {
    min_price: whole('min_price', args.min_price),
    max_price: whole('max_price', args.max_price),
    year_from: whole('year_from', args.year_from),
    year_to: whole('year_to', args.year_to),
    max_mileage: whole('max_mileage', args.max_mileage),
  }
  const limit = whole('limit', args.limit) ?? DEFAULT_LISTINGS
  if (query === '' || [...query].length > MAX_QUERY) {
    throw new ArgumentError(`query must be 1 to ${MAX_QUERY} characters`)
  }
  if (Object.values(bounds).some((bound) => bound !== null && bound < 0)) {
    throw new ArgumentError('a price, year or mileage must not be negative')
  }
  if (exceeds(bounds.min_price, bounds.max_price)) {
    throw new ArgumentError('min_price must not exceed max_price')
  }
  if (exceeds(bounds.year_from, bounds.year_to)) {
    throw new ArgumentError('year_from must not be after year_to')
  }
  if (order !== '' && !isOrder(order)) {
    throw new ArgumentError(`order must be one of ${ORDERS.join(', ')}`)
  }
  if (limit < 1 || limit > MAX_LISTINGS) {
    throw new ArgumentError(`limit must be 1 to ${MAX_LISTINGS}`)
  }
  const ordered = isOrder(order) ? order : 'relevance'
  const ordering = ORDERINGS[ordered]
  const values = new URLSearchParams({
    qt: query,
    order_by: ordering.by,
    order_direction: ordering.direction,
  })
  for (const name of BOUND_NAMES) {
    const bound = bounds[name]
    if (bound !== null) values.set(BOUNDS[name], String(bound))
  }
  values.sort()
  return { query: values, limit, asked: { words: query, bounds, order: ordered } }
}

/** An argument that is not the type the tool lists: said as the call's shape being wrong. */
function misshapen(problem: string): ArgumentError {
  return new ArgumentError(`the arguments are not the shape autoplius_search takes: ${problem}`)
}

/** A string argument, or "" where it is left out. */
function text(name: string, value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw misshapen(`${name} must be a string`)
  return value
}

/** A whole-number argument, or null where it is left out. */
function whole(name: string, value: unknown): number | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw misshapen(`${name} must be a whole number`)
  }
  return value
}

function exceeds(low: number | null, high: number | null): boolean {
  return low !== null && high !== null && low > high
}

function isOrder(value: unknown): value is Order {
  return ORDERS.some((o) => o === value)
}
