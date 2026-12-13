/** 站点正式域名（不带结尾斜杠），可用环境变量 NEXT_PUBLIC_SITE_URL 覆盖 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://lukias-blog.cc.cd').replace(/\/$/, '')

export const RSS_PATH = '/rss.xml'

export function absoluteUrl(pathOrUrl: string): string {
	return /^https?:\/\//.test(pathOrUrl) ? pathOrUrl : `${SITE_URL}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`
}
