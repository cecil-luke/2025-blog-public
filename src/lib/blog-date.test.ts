import { expect, it } from 'vitest'
import { blogDate, blogDateMs, formatDateTimeLocal, toBlogDateTime } from './blog-date'

it('interprets historical dates and editor inputs in Shanghai, preserving explicit offsets', () => {
	const midnight = Date.UTC(2026, 11, 13, 16)
	for (const value of ['2026-12-14', '2026-12-14T00:00', '2026-12-14T00:00:00+08:00', '2026-12-13T16:00:00Z']) {
		expect(blogDateMs(value)).toBe(midnight)
		expect(blogDate(value).format('YYYY-MM-DD')).toBe('2026-12-14')
		expect(toBlogDateTime(value)).toBe('2026-12-14T00:00:00+08:00')
	}
	expect(formatDateTimeLocal(new Date(midnight))).toBe('2026-12-14T00:00')
})

it.each(['2026-02-29', '2026-11-31T11:07', '2026-10-05T24:01', '', 'not a date'])('rejects invalid date %s', value => {
	expect(blogDateMs(value)).toBeNaN()
	expect(() => toBlogDateTime(value)).toThrow('日期无效')
})
