import { ConfigError } from '#errors/config-error'

/** A car's listing page: its slug, then its id. */
export const LISTING_PATH = /^\/skelbimai\/[^/]+-([1-9]\d{0,11})\.html$/

/** Where Autoplius answers: its own origin, or a test's in its place. */
export class Site {
  readonly origin: URL

  /** Refuses what is no origin at start, where otherwise every call would be "unreachable". */
  constructor(origin: string) {
    const parsed = parsedUrl(origin, null)
    if (parsed === null || parsed.host === '' || parsed.origin === 'null') {
      throw new ConfigError(
        `the site must be an origin such as https://autoplius.lt, not "${origin}"`,
      )
    }
    this.origin = new URL(parsed.origin)
  }

  /**
   * The page path of a listing on the site as someone copied it: with or without its scheme, www or m, its slug kept
   * and its tracking dropped. Its host must be the site's, in any case, so a lookalike domain is no listing.
   */
  listingAt(link: string): string | null {
    const trimmed = link.trim()
    const parsed = parsedUrl(trimmed.includes('://') ? trimmed : `https://${trimmed}`, null)
    if (
      parsed === null ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      !LISTING_PATH.test(parsed.pathname)
    ) {
      return null
    }
    const host = this.origin.host.toLowerCase()
    const asked = parsed.host.toLowerCase()
    return [host, `www.${host}`, `m.${host}`].includes(asked) ? parsed.pathname : null
  }
}

/** The address text names, relative to base where there is one, or null for none. */
export function parsedUrl(text: string, base: URL | null): URL | null {
  try {
    return new URL(text, base ?? undefined)
  } catch {
    return null
  }
}

/** Autoplius itself. */
export const PRODUCTION = new Site('https://autoplius.lt')
