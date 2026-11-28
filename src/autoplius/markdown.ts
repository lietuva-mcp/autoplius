import type { Search } from '#autoplius/args'
import type { Item } from '#autoplius/item'
import type { Listing } from '#autoplius/results'
import { fields, heading, link, MISSING, quoted, sourceLine, table } from '#site/markdown'

const SITE = 'autoplius.lt'

/** A search's answer: a heading naming the search, a row per car, and the source; nothing found is a sentence. */
export function searchMarkdown(search: Search, listings: Listing[], read: Date): string {
  const { words, bounds, order } = search.asked
  const filters = [
    range(bounds.min_price, bounds.max_price, { unit: ' €', prefix: '' }),
    range(bounds.year_from, bounds.year_to, { unit: '', prefix: 'registered ' }),
    range(null, bounds.max_mileage, { unit: ' km', prefix: '' }),
  ].filter((filter) => filter !== '')
  const source = sourceLine(`${SITE}, public pages`, read)
  if (listings.length === 0) {
    return [`${[`No cars for "${words}" on ${SITE}`, ...filters].join(', ')}.`, source].join('\n\n')
  }
  const ordered = order === 'relevance' ? [] : [order.replaceAll('_', ' ')]
  const asked = [`"${words}"`, ...filters, ...ordered, `${listings.length} of ${search.limit}`]
  const rows = listings.map((car) => [
    car.id,
    car.summary,
    car.price,
    car.reserved ? 'yes' : 'no',
    link(car.url),
  ])
  return [
    heading(`${SITE}: ${asked.join(', ')}`),
    table(['ID', 'Summary', 'Price', 'Reserved', 'Link'], rows),
    source,
  ].join('\n\n')
}

/** A car's answer: its values as label lines, its parameters as a table, the seller's description quoted, and the source. */
export function itemMarkdown(item: Item, read: Date): string {
  const parameters =
    item.parameters.length === 0
      ? MISSING
      : table(
          ['Parameter', 'Value'],
          item.parameters.map((parameter) => [parameter.name, parameter.value]),
        )
  return [
    heading(`${item.title} (${item.id})`),
    fields([
      ['Price', item.price],
      ['Location', item.location],
      ['Reserved', item.reserved ? 'yes' : 'no'],
      ['Link', link(item.url)],
    ]),
    '### Parameters',
    parameters,
    '### Description',
    quoted(item.description),
    sourceLine(`${SITE}, public pages`, read),
  ].join('\n\n')
}

/** A bound or two as asked, "" for none: 3000 to 8000 €, from 2012, up to 250000 km. */
function range(
  low: number | null,
  high: number | null,
  words: { unit: string; prefix: string },
): string {
  const { unit, prefix } = words
  if (low !== null && high !== null) return `${prefix}${low} to ${high}${unit}`
  if (low !== null) return `${prefix}from ${low}${unit}`
  if (high !== null) return `${prefix}up to ${high}${unit}`
  return ''
}
