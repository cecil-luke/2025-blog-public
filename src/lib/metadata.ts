import type { Metadata } from 'next'
import siteContent from '@/config/site-content.json'

export const TITLE_TEMPLATE = `%s | ${siteContent.meta.title}`

/** 分区 layout 的标题。字符串 title 会清掉上层的 template，子页面（如文章页）就丢了站点名后缀，所以这里显式带上。 */
export function sectionTitle(title: string): Metadata['title'] {
	return { default: title, template: TITLE_TEMPLATE }
}
