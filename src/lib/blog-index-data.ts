import type { BlogIndexItem } from '@/app/blog/types'
import { blogDateMs } from './blog-date'
import { validateSlug } from './slug'

export const INDEX_PATH = 'public/blogs/index.json'

/** 公共列表和仓库写入使用相同的校验，不过滤坏条目，也不丢弃旧数据中的扩展字段。 */
export function validateBlogsIndex(data: unknown): BlogIndexItem[] {
	if (!Array.isArray(data)) throw new Error(`${INDEX_PATH} 不是数组`)
	const seen = new Set<string>()
	for (const [index, item] of data.entries()) {
		if (typeof item?.slug !== 'string' || validateSlug(item.slug)) throw new Error(`${INDEX_PATH} 第 ${index + 1} 篇 slug 无效`)
		const key = item.slug.toLowerCase()
		if (seen.has(key)) throw new Error(`${INDEX_PATH} slug 重复：${item.slug}`)
		seen.add(key)

		if (typeof item.date !== 'string' || !Number.isFinite(blogDateMs(item.date))) {
			throw new Error(`${INDEX_PATH} 文章「${item.slug}」日期无效`)
		}
		if (
			typeof item.title !== 'string' ||
			!item.title.trim() ||
			!Array.isArray(item.tags) ||
			!item.tags.every((tag: unknown) => typeof tag === 'string') ||
			(item.hidden !== undefined && typeof item.hidden !== 'boolean') ||
			['summary', 'cover', 'category'].some(field => item[field] !== undefined && typeof item[field] !== 'string')
		) {
			throw new Error(`${INDEX_PATH} 文章「${item.slug}」字段格式错误`)
		}
	}
	return data
}

export function newestFirst(a: BlogIndexItem, b: BlogIndexItem): number {
	return blogDateMs(b.date) - blogDateMs(a.date)
}
