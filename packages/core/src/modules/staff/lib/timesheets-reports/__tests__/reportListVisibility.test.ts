import { serializeAdvancedFilter } from '@open-mercato/shared/lib/query/advanced-filter'
import { hasReportMoneySort, isReportMoneyField, omitReportMoneyFilters } from '../reportListVisibility'

describe('reportListVisibility', () => {
  it.each([
    'total_amount',
    'totalAmount',
    'currency_code',
    'currencyCode',
    'report.total_amount',
    'cf_total_amount',
    'cf:total_amount',
    'cf_currency_code',
    'cf:currencyCode',
    'report.cf:total_amount',
  ])('treats %s as a money field', (field) => {
    expect(isReportMoneyField(field)).toBe(true)
  })

  it.each(['title', 'cf_title', 'cf:status', 'amount'])('does not treat %s as a money field', (field) => {
    expect(isReportMoneyField(field)).toBe(false)
  })

  it('detects money sorts behind a custom-field prefix', () => {
    expect(hasReportMoneySort({ sortField: 'cf_total_amount' })).toBe(true)
    expect(hasReportMoneySort({ sort: 'cf:currency_code' })).toBe(true)
    expect(hasReportMoneySort({ sortField: 'cf_title' })).toBe(false)
  })

  it('drops money filters behind a custom-field prefix', () => {
    const query: Record<string, unknown> = serializeAdvancedFilter({
      logic: 'and',
      conditions: [
        { id: 'a', field: 'cf_total_amount', operator: 'gt', value: 100 },
        { id: 'b', field: 'cf:currency_code', operator: 'eq', value: 'EUR' },
        { id: 'c', field: 'title', operator: 'contains', value: 'May' },
      ],
    } as never)
    omitReportMoneyFilters(query)
    const fields = Object.entries(query)
      .filter(([key]) => key.endsWith('[field]'))
      .map(([, value]) => value)
    expect(fields).toEqual(['title'])
  })
})
