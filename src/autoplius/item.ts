import { plain } from '#autoplius/results'
import { LISTING_PATH, parsedUrl } from '#autoplius/site'
import { RedirectedError } from '#errors/redirected-error'
import { UnreadableError } from '#errors/unreadable-error'
import { unescaped } from '#site/html'

/**
 * One car's listing page: what the listing says about the car. The page also carries the seller's name and phone,
 * which nothing here reads: this server contacts nobody, and an agent has no use for them.
 */
export type Item = {
  id: string
  url: string
  title: string
  price: string
  /** The town the listing names, the seller's and so, mostly, the car's. */
  location: string
  reserved: boolean
  parameters: Parameter[]
  description: string
}

/** One row of the listing's parameters, its label and value in Lithuanian. */
export type Parameter = { name: string; value: string }

const CANONICAL = /<meta property="og:url" content="([^"]*)"/
const PAGE_TITLE = /<meta property="og:title" content="([^"]*)"/
const TITLE_ID = /\s*\|\s*A\d+\s*$/
const ITEM_PRICE = /<div class="price">([^<]*)<span class="default-currency">([^<]*)</
const PARAMETER_ROW =
  /<div class="parameter-label">(.*?)<\/div>\s*<div class="parameter-value[^"]*">(.*?)<\/div>/gs
const DESCRIPTION = /<div class="announcement-description js-comment-body">(.*?)<\/div>/s
const LOCATION = /<span class="seller-contact-location">([^<]*)</
const RESERVED = 'class="sidebar-badge reservation"'
const LINE_BREAK = /<br\s*\/?>/gi
const TAG = /<[^>]*>/g

/**
 * A phone is eight digits or more from a "+" (dots allowed), a 370, an 8 or a 0, as Lithuanian numbers start, or a
 * mobile as 8.6XX.XXXXX or bare 6XX XXXXX; a year, a mileage, a price or a dotted date reads otherwise and stays.
 */
const PHONE = new RegExp(
  [
    String.raw`\+\d(?:[\s.()-]{0,2}\d){7,14}\b`,
    String.raw`\(?\b(?:370|[08])(?:[\s()-]{0,2}\d){7,14}\b`,
    String.raw`\b8\.6\d{2}\.\d{5}\b`,
    String.raw`\b6\d{2}[\s-]?\d{5}\b`,
  ].join('|'),
  'g',
)
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g

/**
 * The car on the page read from at, which must still be listing id, and say so itself: a page with no car is an
 * error, never a car with no price.
 */
export function readItem(page: string, id: string, at: URL): Item {
  if (LISTING_PATH.exec(at.pathname)?.[1] !== id) throw new RedirectedError()
  const canonical = CANONICAL.exec(page)
  const title = PAGE_TITLE.exec(page)
  const price = ITEM_PRICE.exec(page)
  if (canonical === null || title === null || price === null) throw new UnreadableError()
  if (canonicalId(canonical[1] ?? '', at) !== id) throw new RedirectedError()
  const item: Item = {
    id,
    url: `${at.origin}${at.pathname}`,
    title: plain(title[1] ?? '')
      .replace(TITLE_ID, '')
      .replace(/[, ]+$/, ''),
    price: `${plain(price[1] ?? '')} ${plain(price[2] ?? '')}`,
    location: plain(LOCATION.exec(page)?.[1] ?? ''),
    reserved: page.includes(RESERVED),
    // Never null: an agent reading "parameters" must not have to tell no rows from a missing field.
    parameters: parameters(page),
    description: withoutContacts(paragraphs(DESCRIPTION.exec(page)?.[1] ?? '')),
  }
  if (item.title === '') throw new UnreadableError()
  return item
}

/** The listing's parameter rows that are about the car, in the page's order. */
function parameters(page: string): Parameter[] {
  const rows: Parameter[] = []
  for (const [, label, value] of page.matchAll(PARAMETER_ROW)) {
    const name = plain((label ?? '').replace(TAG, ''))
    const text = plain((value ?? '').replace(TAG, ''))
    // "»" marks the site's own calls to act (ask the seller, check the history), not the car's.
    if (name !== '' && text !== '' && !`${name}${text}`.includes('»')) {
      rows.push({ name, value: text })
    }
  }
  return rows
}

/** The listing the page says it is, or "" for a page that names none. */
function canonicalId(link: string, at: URL): string {
  const parsed = parsedUrl(unescaped(link), at)
  return (parsed && LISTING_PATH.exec(parsed.pathname)?.[1]) ?? ''
}

/** The seller's description as text, a line for each of their lines, the blank ones dropped. */
function paragraphs(markup: string): string {
  return markup
    .replace(LINE_BREAK, '\n')
    .replace(TAG, '')
    .split('\n')
    .map(plain)
    .filter((line) => line !== '')
    .join('\n')
}

/**
 * A description with the phones and e-mail addresses its seller wrote into it removed: the page's own contacts are
 * never read, and their copy in the text would answer them anyway.
 */
function withoutContacts(text: string): string {
  return text.replace(EMAIL, '[email removed]').replace(PHONE, '[phone removed]')
}
