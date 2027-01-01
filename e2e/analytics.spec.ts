import { expect, test } from "@playwright/test"

import { recordAnalytics } from "./support/analytics"
import { SEEDED_POST_SLUG } from "./support/constants"
import { whenHydrated } from "./support/hydration"

const EMAIL = "indracahyae@gmail.com"

// A plain desktop Chrome string. Playwright's own user agent announces
// "HeadlessChrome", which PostHog treats as a bot and silently drops - see the note
// in `support/analytics.ts`.
test.use({
  userAgent:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
})

// The PDF is drawn in the browser by a renderer that is only fetched when the
// button is pressed, and it is a large one: 5-9s on an idle machine, and rather
// more with every worker in the suite doing something else at the time. The
// default 30s is close enough to that to fail on load rather than on a defect,
// so the tests that wait for the file get room. It buys nothing anywhere else.
const DOWNLOAD_TIMEOUT_MS = 90_000

test.describe("analytics", () => {
  test("routes /analytics to the built Worker gateway and retires its old API path", async ({
    request,
  }) => {
    const gateway = await request.get("/analytics/unsupported")
    expect(gateway.status()).toBe(404)
    expect(gateway.headers()["content-type"]).toContain("application/json")
    expect(await gateway.json()).toEqual({ ok: false })

    const retired = await request.get("/api/analytics/e/")
    expect(retired.status()).toBe(404)
    expect(retired.headers()["content-type"]).toContain("text/html")
  })

  test("forwards native heatmaps and normal events with remote capture enabled", async ({
    page,
  }) => {
    const analytics = await recordAnalytics(page, { heatmaps: true, validateGateway: true })
    const rejected: string[] = []
    page.on("response", (response) => {
      if (response.url().includes("/analytics/") && response.status() >= 400)
        rejected.push(`${response.status()} ${new URL(response.url()).pathname}`)
    })
    await page.goto("/?preview=heatmap-preview-secret&code=heatmap-oauth-secret")
    await whenHydrated(page)
    await expect
      .poll(() => analytics.forwarded.join("\n"), { timeout: 20_000 })
      .toContain("$pageview")
    await page.getByRole("button", { name: "Open about me" }).click()
    await expect
      .poll(() => analytics.forwarded.join("\n"), { timeout: 20_000 })
      .toContain("$autocapture")
    await page.mouse.move(100, 150)
    await expect
      .poll(() => analytics.forwarded.join("\n"), { timeout: 20_000 })
      .toContain("$$heatmap")
    expect(analytics.everything()).toContain("/analytics/i/v0/e/")
    expect(rejected).toEqual([])
    expect(analytics.everything()).not.toMatch(/heatmap-preview-secret|heatmap-oauth-secret/)
    const envelopes = analytics.forwarded.flatMap((body) => {
      const data = JSON.parse(body)
      return data.batch ?? [data]
    })
    const maps = envelopes
      .filter((event) => event.event === "$$heatmap")
      .map((event) => event.properties.$heatmap_data)
    expect(maps.length).toBeGreaterThan(0)
    expect(maps.flatMap((map) => Object.keys(map))).toContain(
      `${page.url().split("?")[0]}?preview=redacted&code=redacted`
    )
    expect(maps.flatMap((map) => Object.values(map)).flat()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "click",
          x: expect.any(Number),
          y: expect.any(Number),
          target_fixed: expect.any(Boolean),
        }),
      ])
    )
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Cookie preferences" }).click()
    await expect(page.getByRole("region", { name: /analytics consent/i })).toBeVisible()
    const beforeWithdrawal = analytics.sent.filter((body) => body.includes("$$heatmap")).length
    await page.mouse.move(150, 180)
    // Observe a full five-second heatmap flush window after withdrawing consent.
    await page.waitForTimeout(6000)
    expect(analytics.sent.filter((body) => body.includes("$$heatmap"))).toHaveLength(
      beforeWithdrawal
    )
  })

  test("forwards heatmaps, session replay and web vitals together through the native ingestion routes", async ({
    page,
  }) => {
    test.setTimeout(60_000)
    const analytics = await recordAnalytics(page, {
      heatmaps: true,
      replay: true,
      performance: true,
      validateGateway: true,
    })
    const rejected: number[] = []
    page.on("response", (response) => {
      if (response.url().includes("/analytics/") && response.status() >= 400)
        rejected.push(response.status())
    })
    await page.goto("/")
    await whenHydrated(page)
    await page.getByRole("button", { name: "Open about me" }).click()
    await page.mouse.move(100, 150)
    for (const event of ["$pageview", "$autocapture", "$$heatmap", "$snapshot", "$web_vitals"])
      await expect.poll(() => analytics.forwarded.join("\n"), { timeout: 20_000 }).toContain(event)
    expect(analytics.everything()).toContain("/analytics/i/v0/e/")
    expect(analytics.everything()).toContain("/analytics/s/")
    expect(rejected).toEqual([])
  })

  test("respects remote heatmap opt-out while continuing pageviews and clicks", async ({
    page,
  }) => {
    const analytics = await recordAnalytics(page, { heatmaps: false, validateGateway: true })
    await page.goto("/")
    await whenHydrated(page)
    await page.getByRole("button", { name: "Open about me" }).click()
    await expect
      .poll(() => analytics.forwarded.join("\n"), { timeout: 20_000 })
      .toContain("$autocapture")
    await page.waitForTimeout(6000)
    expect(analytics.captured("$$heatmap")).toBe(false)
    expect(analytics.forwarded.join("\n")).toContain("$pageview")
  })

  test("forwards touch dead-swipe events emitted by the installed detector", async ({ page }) => {
    const analytics = await recordAnalytics(page, { performance: true, validateGateway: true })
    const rejected: number[] = []
    page.on("response", (response) => {
      if (response.url().includes("/analytics/") && response.status() >= 400)
        rejected.push(response.status())
    })
    await page.goto("/")
    await whenHydrated(page)
    await page.waitForFunction(
      () =>
        typeof (
          window as Window & { __PosthogExtensions__?: { initDeadClicksAutocapture?: unknown } }
        ).__PosthogExtensions__?.initDeadClicksAutocapture === "function"
    )
    await page.waitForLoadState("networkidle")
    // Feed the installed SDK's native touch handlers a swipe on a static heading.
    // Synthetic touch events keep the viewport fixed so this is a dead gesture.
    await page.getByRole("heading", { level: 1 }).evaluate((element) => {
      const box = element.getBoundingClientRect()
      const start = new Touch({
        identifier: 1,
        target: element,
        clientX: box.left + 10,
        clientY: box.top + 10,
      })
      const end = new Touch({
        identifier: 1,
        target: element,
        clientX: box.left + 140,
        clientY: box.top + 10,
      })
      element.dispatchEvent(
        new TouchEvent("touchstart", {
          bubbles: true,
          touches: [start],
          targetTouches: [start],
          changedTouches: [start],
        })
      )
      element.dispatchEvent(
        new TouchEvent("touchend", {
          bubbles: true,
          touches: [],
          targetTouches: [],
          changedTouches: [end],
        })
      )
    })
    await expect
      .poll(() => analytics.forwarded.join("\n"), { timeout: 20_000 })
      .toContain("$dead_swipe")
    expect(rejected).toEqual([])
  })

  test("loads remote-enabled web vitals and dead-click scripts through the gateway", async ({
    page,
  }) => {
    const analytics = await recordAnalytics(page, { performance: true, validateGateway: true })
    const assets = ["web-vitals-with-attribution.js", "dead-clicks-autocapture.js"]
    const responses = assets.map((asset) =>
      page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(`/${asset}`))
    )
    await page.goto("/")
    for (const response of await Promise.all(responses)) {
      expect(response.status()).toBe(200)
      expect(response.headers()["content-type"]).toContain("text/javascript")
    }
    await page.waitForFunction(() => {
      const extensions = (
        window as Window & {
          __PosthogExtensions__?: {
            initDeadClicksAutocapture?: unknown
            postHogWebVitalsCallbacksByFlavor?: Record<string, unknown>
          }
        }
      ).__PosthogExtensions__
      return (
        typeof extensions?.initDeadClicksAutocapture === "function" &&
        !!extensions?.postHogWebVitalsCallbacksByFlavor?.["web-vitals-with-attribution"]
      )
    })
    await expect.poll(() => analytics.captured("$pageview"), { timeout: 20_000 }).toBe(true)
    expect(analytics.sent.join("\n")).not.toMatch(/\/surveys(?:\.js|\/)/)
    expect(analytics.everything()).not.toContain("phc_e2e_server_private")
  })

  test("serves the favicon referenced by the public layout", async ({ page, request }) => {
    await recordAnalytics(page, { consent: "denied" })
    await page.goto("/")
    const href = await page.locator('link[rel="icon"]').getAttribute("href")
    expect(href).toBe("/favicon.svg")
    const response = await request.get(href!)
    expect(response.status()).toBe(200)
    expect(response.headers()["content-type"]).toContain("image/svg+xml")
  })

  test("records a pageview on arrival", async ({ page }) => {
    const analytics = await recordAnalytics(page)
    await page.goto("/")

    await expect.poll(() => analytics.captured("$pageview"), { timeout: 20_000 }).toBe(true)
  })

  test("records the CV download", async ({ page }) => {
    test.setTimeout(DOWNLOAD_TIMEOUT_MS)

    const analytics = await recordAnalytics(page)
    await page.goto("/")

    await whenHydrated(page)
    await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download resume as PDF" }).click(),
    ])

    await expect
      .poll(() => analytics.captured("resume_pdf_downloaded"), { timeout: 20_000 })
      .toBe(true)
  })

  test("records which contact channel was used", async ({ page }) => {
    const analytics = await recordAnalytics(page)
    await page.goto("/")

    await page.getByRole("button", { name: "Open about me" }).click()
    await page.getByRole("link", { name: EMAIL }).click()

    await expect.poll(() => analytics.captured("contact_clicked"), { timeout: 20_000 }).toBe(true)
    expect(analytics.sent.join("\n")).toContain("email")
  })

  test("retains automatic click capture through the same-origin gateway", async ({ page }) => {
    const analytics = await recordAnalytics(page, { validateGateway: true })
    await page.goto("/")
    await expect.poll(() => analytics.captured("$pageview"), { timeout: 20_000 }).toBe(true)
    await page.getByRole("button", { name: "Open about me" }).click()
    await expect.poll(() => analytics.captured("$autocapture"), { timeout: 20_000 }).toBe(true)
    expect(analytics.everything()).toContain("/analytics/")
    expect(analytics.everything()).not.toContain("https://us.i.posthog.com")
    await expect
      .poll(() => analytics.forwarded.join("\n"), { timeout: 20_000 })
      .toContain("$autocapture")
    expect(analytics.forwarded.join("\n")).toContain("phc_e2e_server_private")
    expect(analytics.everything()).not.toContain("phc_e2e_server_private")
  })

  test("retains session replay and downloads a PDF without console failures", async ({ page }) => {
    test.setTimeout(DOWNLOAD_TIMEOUT_MS)
    const consoleFailures: string[] = []
    page.on("console", (message) => {
      if (message.type() === "warning" || message.type() === "error")
        consoleFailures.push(message.text())
    })
    page.on("pageerror", (error) => consoleFailures.push(error.message))
    const analytics = await recordAnalytics(page, { replay: true, validateGateway: true })
    await page.goto("/")
    await expect.poll(() => analytics.captured("$pageview"), { timeout: 20_000 }).toBe(true)
    await page.waitForFunction(() => {
      const extensions = (
        window as Window & {
          __PosthogExtensions__?: { rrweb?: { record?: unknown } }
        }
      ).__PosthogExtensions__
      return typeof extensions?.rrweb?.record === "function"
    })
    await page.mouse.move(100, 100)
    await page.getByRole("button", { name: "Open about me" }).click()
    await expect.poll(() => analytics.captured("$snapshot"), { timeout: 30_000 }).toBe(true)
    // Snapshot-related events can arrive before the recorder flushes its batch.
    await expect.poll(() => analytics.everything(), { timeout: 30_000 }).toContain("/analytics/s/")
    expect(analytics.everything()).toContain("phc_indrax_gateway")
    await expect
      .poll(() => analytics.forwarded.join("\n"), { timeout: 20_000 })
      .toContain("$snapshot")
    expect(analytics.everything()).not.toContain("phc_e2e_server_private")
    await page.keyboard.press("Escape")
    await whenHydrated(page)
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download resume as PDF" }).click(),
    ])
    expect(await download.failure()).toBeNull()
    await expect
      .poll(() => analytics.captured("resume_pdf_downloaded"), { timeout: 20_000 })
      .toBe(true)
    expect(consoleFailures).toEqual([])
  })

  test("sends nothing when the visitor has asked not to be tracked", async ({ page }) => {
    test.setTimeout(DOWNLOAD_TIMEOUT_MS)

    const analytics = await recordAnalytics(page)

    // `respect_dnt: true` is the guard being exercised. The sibling guard - no
    // analytics disabled at build time - cannot be covered here, because public
    // values are inlined at build time and this suite runs one build.
    await page.addInitScript(() => {
      Object.defineProperty(window.navigator, "doNotTrack", { get: () => "1" })
    })

    await page.goto("/")
    await whenHydrated(page)
    await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download resume as PDF" }).click(),
    ])

    expect(analytics.captured("resume_pdf_downloaded")).toBe(false)
  })

  test("a failing tracker does not break the page or the download", async ({ page }) => {
    test.setTimeout(DOWNLOAD_TIMEOUT_MS)

    // Every analytics request errors; the page still has to work.
    await page.route("**/analytics/**", (route) => route.abort())
    await page.goto("/")

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Software Engineer")

    await whenHydrated(page)
    const download = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download resume as PDF" }).click(),
    ]).then(([event]) => event)

    expect(download.suggestedFilename()).toBe("Indra-Cahya-Edytya-Resume.pdf")
  })

  test("never sends a draft preview token to the tracker", async ({ page }) => {
    const analytics = await recordAnalytics(page)

    // PostHog's automatic pageview capture records the whole URL. A draft preview
    // carries its access token there, so without redaction every preview would
    // ship a live bearer credential to a third party and park it in an event store
    // - where anyone with read access could replay it inside its window and read
    // unpublished work. That is the outcome the token's signing and expiry exist to
    // prevent (threat T-4).
    const token = "a-token-that-must-not-be-transmitted"
    await page.goto(`/writing/${SEEDED_POST_SLUG}/preview?token=${token}`)

    await expect.poll(() => analytics.captured("$pageview"), { timeout: 20_000 }).toBe(true)

    // Remote config/flags can arrive after the pageview and bypass before_send.
    await expect.poll(() => analytics.everything(), { timeout: 20_000 }).toContain("/flags/")
    const payloads = analytics.everything()
    expect(payloads).not.toContain(token)
    // Redacted rather than dropped, so the page is still countable.
    expect(payloads).toContain("redacted")
  })

  test.describe("consent", () => {
    test("sends nothing at all before a decision is made", async ({ page }) => {
      const analytics = await recordAnalytics(page, { consent: null })

      await page.goto("/")
      await expect(page.getByRole("region", { name: /analytics consent/i })).toBeVisible()

      // Not opted out after starting - never started. Nothing requested, and no
      // PostHog cookie written.
      await page.waitForTimeout(3000)
      expect(analytics.sent).toEqual([])
      expect((await page.context().cookies()).filter((c) => c.name.startsWith("ph_"))).toEqual([])
    })

    test("still sends nothing after declining", async ({ page }) => {
      const analytics = await recordAnalytics(page, { consent: null })

      await page.goto("/")
      await page.getByRole("button", { name: "Decline" }).click()

      await expect(page.getByRole("region", { name: /analytics consent/i })).toHaveCount(0)
      await page.waitForTimeout(3000)
      expect(analytics.sent).toEqual([])
    })

    test("starts measuring as soon as consent is given, without a reload", async ({ page }) => {
      const analytics = await recordAnalytics(page, { consent: null })

      await page.goto("/")
      expect(analytics.sent).toEqual([])

      await page.getByRole("button", { name: "Accept" }).click()

      await expect.poll(() => analytics.captured("$pageview"), { timeout: 20_000 }).toBe(true)
      // Either transport: SDK versions that do not need site apps read the JSON
      // endpoint and never load the executable `config.js`.
      await expect
        .poll(
          () => analytics.sent.some((request) => /\/config(?:\.js)?(?:\?|\n|$)/.test(request)),
          {
            timeout: 20_000,
          }
        )
        .toBe(true)
    })

    test("resumes pageviews after consent is withdrawn and granted again", async ({ page }) => {
      const analytics = await recordAnalytics(page, { consent: null })

      await page.goto("/")
      await page.getByRole("button", { name: "Accept" }).click()
      await expect.poll(() => analytics.captured("$pageview"), { timeout: 20_000 }).toBe(true)

      await page.getByRole("button", { name: "Cookie preferences" }).click()
      await expect(page.getByRole("region", { name: /analytics consent/i })).toBeVisible()
      expect(
        (await page.context().cookies()).filter((cookie) => cookie.name.startsWith("ph_"))
      ).toEqual([])
      const sentBeforeRegrant = analytics.sent.length

      await page.getByRole("button", { name: "Accept" }).click()
      await page
        .getByRole("link", { name: /writing/i })
        .first()
        .click()
      await expect
        .poll(() => analytics.sent.slice(sentBeforeRegrant).join("\n"), { timeout: 20_000 })
        .toContain("$pageview")
    })

    test("resumes capture when consent is granted after a reload", async ({ page }) => {
      const analytics = await recordAnalytics(page, { consent: null })

      await page.goto("/")
      await page.getByRole("button", { name: "Accept" }).click()
      await expect.poll(() => analytics.captured("$pageview"), { timeout: 20_000 }).toBe(true)

      await page.getByRole("button", { name: "Cookie preferences" }).click()
      await page.reload()
      await expect(page.getByRole("region", { name: /analytics consent/i })).toBeVisible()

      const sentBeforeRegrant = analytics.sent.length
      await page.getByRole("button", { name: "Accept" }).click()
      await page
        .getByRole("link", { name: /writing/i })
        .first()
        .click()

      await expect
        .poll(() => analytics.sent.slice(sentBeforeRegrant).join("\n"), { timeout: 20_000 })
        .toContain("$pageview")
    })

    test("remembers the answer, so it is asked once", async ({ page }) => {
      await recordAnalytics(page, { consent: null })

      await page.goto("/")
      await page.getByRole("button", { name: "Decline" }).click()
      await page.reload()

      await expect(page.getByRole("region", { name: /analytics consent/i })).toHaveCount(0)
    })

    test("keeps the hero download usable while the consent bar is visible", async ({ page }) => {
      test.setTimeout(DOWNLOAD_TIMEOUT_MS)

      // The download now sits beside the hero title. It remains available while
      // the fixed consent bar is visible, including after scrolling into view.
      await recordAnalytics(page, { consent: null })
      await page.goto("/")

      await expect(page.getByRole("region", { name: /analytics consent/i })).toBeVisible()

      const button = page.getByRole("button", { name: "Download resume as PDF" })
      await button.scrollIntoViewIfNeeded()

      // Asked of the browser rather than of the coordinates: whatever is on top
      // at the middle of the button has to be the button.
      await expect
        .poll(() =>
          button.evaluate((element) => {
            const box = element.getBoundingClientRect()
            const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)

            return top !== null && element.contains(top)
          })
        )
        .toBe(true)

      // And it really is clickable, not merely uncovered.
      const [download] = await Promise.all([page.waitForEvent("download"), button.click()])
      expect(download.suggestedFilename()).toBe("Indra-Cahya-Edytya-Resume.pdf")
    })

    test("can be withdrawn from the footer, on any page", async ({ page }) => {
      await recordAnalytics(page, { consent: "granted" })

      for (const path of ["/", "/writing"]) {
        await test.step(path, async () => {
          await page.goto(path)

          if (path === "/") {
            await expect(page.locator("footer")).toContainText(/© \d{4} by Indra/)
            await expect(
              page.locator('footer button[aria-label="Cookie preferences"] svg')
            ).toBeVisible()
            await expect(page.locator("footer")).not.toContainText("indrax.uk")
          }

          // Withdrawing has to be as reachable as granting was.
          await page.getByRole("button", { name: "Cookie preferences" }).click()
          await expect(page.getByRole("region", { name: /analytics consent/i })).toBeVisible()

          // Put it back for the next iteration.
          await page.getByRole("button", { name: "Accept" }).click()
        })
      }
    })
  })
})
