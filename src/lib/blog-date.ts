import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'

dayjs.extend(utc)

// 本站文章使用北京时间。旧数据的日期和 datetime-local 没有时区，不能交给构建机的本地时区解析。
const SITE_OFFSET = '+08:00'
const DATE_PATTERN = /^(\d{4}-\d{2}-\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?$/

export function blogDateMs(value: string): number {
	const match = DATE_PATTERN.exec(value)
	if (!match) return NaN
	const [, date, hours, , offset] = match
	const midnight = new Date(`${date}T00:00:00Z`)
	if (!Number.isFinite(midnight.getTime()) || !midnight.toISOString().startsWith(date)) return NaN
	return Date.parse(offset ? value : `${hours ? value : `${date}T00:00`}${SITE_OFFSET}`)
}

export function blogDate(value: string) {
	return dayjs.utc(blogDateMs(value)).utcOffset(480)
}

export function formatDateTimeLocal(date = new Date()): string {
	return dayjs.utc(date).utcOffset(480).format('YYYY-MM-DDTHH:mm')
}

export function toBlogDateTime(value: string): string {
	const date = blogDate(value)
	if (!date.isValid()) throw new Error('文章日期无效，请重新选择')
	return date.format('YYYY-MM-DDTHH:mm:ssZ')
}
