import { expect, type Page, test } from '@playwright/test'

const analyticsConsentKey = 'zona-ai:analytics-consent:v1'

async function getPageViews(page: Page): Promise<unknown[]> {
  return page.evaluate(() => {
    const queue = Reflect.get(window, 'dataLayer')
    if (!Array.isArray(queue)) return []
    const entries: unknown[] = queue
    return entries
      .filter(
        (entry) =>
          Array.isArray(entry) &&
          entry[0] === 'event' &&
          entry[1] === 'page_view',
      )
      .map((entry) => (Array.isArray(entry) ? entry[2] : null))
  })
}

test('consent enables one tag and withdrawal stops later page views', async ({
  page,
}) => {
  const googleRequests: string[] = []
  const pageErrors: string[] = []
  await page.addInitScript((key) => {
    window.localStorage.removeItem(key)
  }, analyticsConsentKey)
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.route('https://www.googletagmanager.com/**', async (route) => {
    googleRequests.push(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: '',
    })
  })

  await page.goto('/')
  expect(googleRequests).toEqual([])
  expect(
    await page.evaluate(() => Reflect.get(window, 'dataLayer')),
  ).toBeUndefined()
  await page.getByRole('button', { name: 'Izinkan analytics' }).click()
  await expect.poll(() => googleRequests.length).toBe(1)
  expect(googleRequests[0]).toContain('id=G-TEST123')

  await page.getByRole('link', { name: 'FAQ', exact: true }).first().click()
  await expect(page).toHaveURL(/\/faq$/)
  await expect.poll(async () => (await getPageViews(page)).length).toBe(2)

  await page
    .getByRole('link', { name: 'Kebijakan Privasi', exact: true })
    .click()
  await expect(page).toHaveURL(/\/privasi$/)
  await expect.poll(async () => (await getPageViews(page)).length).toBe(3)

  await page
    .getByRole('button', { name: 'Tolak atau tarik persetujuan' })
    .click()
  await page.getByRole('link', { name: 'Kembali ke chat' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect.poll(async () => (await getPageViews(page)).length).toBe(3)
  expect(googleRequests).toHaveLength(1)

  const pageViews = await getPageViews(page)
  expect(JSON.stringify(pageViews)).not.toContain('conversation-secret')
  expect(JSON.stringify(pageViews)).not.toContain('prompt=')
  expect(pageErrors).toEqual([])
})
