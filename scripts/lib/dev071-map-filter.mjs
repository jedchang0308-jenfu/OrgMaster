// Exercise the same category buttons and pressed choices as a map reader.
export async function mapFilter(graph, name, selection) {
  const filters = graph.locator('details.duty-mind-map__filters')
  const opened = !await filters.evaluate(element => element.open)
  if (opened) await filters.locator('summary').click()
  const trigger = filters.getByRole('button', { name, exact: true })
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click()
  const choices = filters.locator('.duty-mind-map__choices')
  await choices.locator('button[value=""]').click()
  const values = name === '職掌顯示層級' && selection === 'details' ? ['groups', 'duties']
    : Array.isArray(selection) ? selection : selection ? [selection] : []
  for (const value of values) {
    const option = typeof value === 'string' ? choices.locator('button[value="' + value + '"]')
      : choices.getByRole('button', { name: value.label, exact: true })
    await option.click()
  }
  await trigger.click()
  if (opened && await graph.evaluate(element => element.classList.contains('is-compact')) && await filters.evaluate(element => element.open)) await filters.locator('summary').click()
}
