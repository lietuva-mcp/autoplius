import type { Search } from '#autoplius/args'
import { LISTING_PATH, parsedUrl } from '#autoplius/site'
import { UnreadableError } from '#errors/unreadable-error'
import { unescaped } from '#site/html'

/** One search result, in the site's own words. */
export type Listing = {
  id: string
  /**
   * The site's one line on the car, in Lithuanian, passed on as written: make and model, first registration, body,
   * fuel, gearbox, engine and power when given, mileage, then the town.
   */
  summary: string
  price: string
  reserved: boolean
  url: string
}

const RESULT_LINK = /<a\s+href="([^"]*)"\s+class="announcement-item[ "]/g
const SUMMARY_ROW = /data-hidden-id="(\d+)">\s*<span class="hidden-announcement-summary">([^<]*)</g
/**
 * The asking price: the first text inside <strong>, which a discounted car nests in tags of its own. It stops at the
 * struck-through one, so a discount this cannot read is an error, never the old price.
 */
const RESULT_PRICE =
  /announcement-pricing-info">\s*(?:<[^>]+>\s*)*?<strong[^>]*>\s*(?:<(?!\/strong|[^>]*\bstrike\b)[^>]+>\s*)*([^<]*)</

/** The search's own "nothing found": only it proves a search found no cars. */
const NO_RESULTS =
  '<div class="msg-subject">Pagal šiuos paieškos kriterijus skelbimų nerasta.</div>'

/** The site's search page for search. */
export function searchUrl(site: URL, search: Search): URL {
  const url = new URL('/skelbimai/naudoti-automobiliai', site)
  url.search = search.query.toString()
  return url
}

/** The first limit results of a search page, each once, in the page's order. */
export function readResults(page: string, site: URL, limit: number): Listing[] {
  if (page.includes(NO_RESULTS)) return []
  const summaries = summariesById(page)
  const listings: Listing[] = []
  const seen = new Set<string>()
  for (const found of page.matchAll(RESULT_LINK)) {
    const link = listingLink(found[1] ?? '', site)
    if (link === null) throw new UnreadableError()
    if (seen.has(link.id)) continue
    seen.add(link.id)
    const result = resultMarkup(page, found)
    const price = plain(RESULT_PRICE.exec(result)?.[1] ?? '')
    const summary = summaries.get(link.id) ?? ''
    if (price === '' || summary === '') throw new UnreadableError()
    listings.push({
      id: link.id,
      summary,
      price,
      reserved: result.includes('badge-reservation'),
      url: link.url,
    })
    if (listings.length === limit) break
  }
  if (listings.length === 0) throw new UnreadableError()
  return listings
}

/** Each result's summary by its listing id, the first one given for it. */
function summariesById(page: string): Map<string, string> {
  const summaries = new Map<string, string>()
  for (const [, id, summary] of page.matchAll(SUMMARY_ROW)) {
    if (id !== undefined && !summaries.has(id)) summaries.set(id, plain(summary ?? ''))
  }
  return summaries
}

/** A result is its link's element: past its </a> is the next result's, or the page's, markup. */
function resultMarkup(page: string, link: RegExpExecArray): string {
  const rest = page.slice(link.index + link[0].length)
  const end = rest.indexOf('</a>')
  return end < 0 ? rest : rest.slice(0, end)
}

/**
 * A result's listing page on the site, without tracking, or null for a link anywhere else: a page that links off the
 * site would otherwise have its link answered as an Autoplius listing.
 */
function listingLink(href: string, site: URL): { id: string; url: string } | null {
  const link = parsedUrl(unescaped(href), site)
  if (link === null || link.origin !== site.origin) return null
  const id = LISTING_PATH.exec(link.pathname)?.[1]
  return id === undefined ? null : { id, url: `${site.origin}${link.pathname}` }
}

/** Markup's text as one line: entities read, a no-break space a space, runs of space one. */
export function plain(markup: string): string {
  return unescaped(markup).replace(/\s+/g, ' ').trim()
}
