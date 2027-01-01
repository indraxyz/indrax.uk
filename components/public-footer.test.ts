import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"
import { PublicFooter } from "@/components/public-footer"

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

it.each(["UTC", "Pacific/Honolulu", "Pacific/Kiritimati"])(
  "shows the same year as the UTC server when rendered in %s",
  (timeZone) => {
    vi.stubEnv("TZ", timeZone)
    for (const [now, year] of [
      ["2026-12-31T23:00:00Z", 2026],
      ["2027-01-01T04:00:00Z", 2027],
    ] as const) {
      vi.useFakeTimers({ now: new Date(now) })
      expect(renderToStaticMarkup(createElement(PublicFooter))).toContain(`${year} by`)
    }
  }
)
