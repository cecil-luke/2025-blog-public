import type { BlogConfig } from '@/app/blog/types'

export type { BlogConfig } from '@/app/blog/types'

export type LoadedBlog = {
	slug: string
	config: BlogConfig
	markdown: string
	cover?: string
}

/**
 * Load blog data from public/blogs/{slug}
 * Used by both view page and edit page
 */
export async function loadBlog(slug: string, signal?: AbortSignal): Promise<LoadedBlog> {
	if (!slug) {
		throw new Error('Slug is required')
	}

	// 并行加载 config.json 与 index.md，减少串行等待
	const base = `/blogs/${encodeURIComponent(slug)}`
	const [configRes, mdRes] = await Promise.all([fetch(`${base}/config.json`, { signal }), fetch(`${base}/index.md`, { signal })])

	// Load config.json
	let config: BlogConfig = {}
	if (configRes.ok) {
		try {
			config = await configRes.json()
		} catch {
			signal?.throwIfAborted()
			config = {}
		}
	}

	// Load index.md
	if (!mdRes.ok) {
		throw new Error('Blog not found')
	}
	const markdown = await mdRes.text()
	signal?.throwIfAborted()

	return {
		slug,
		config,
		markdown,
		cover: config.cover
	}
}

/** 旧文的分类可能只写在索引里。配置里没有时补上，避免编辑器显示成未分类。 */
export function categoryFromIndex(slug: string, items: unknown): string | undefined {
	if (!Array.isArray(items)) return
	const match = items.find(item => item && typeof item === 'object' && 'slug' in item && item.slug === slug)
	const category = match && 'category' in match && typeof match.category === 'string' ? match.category.trim() : ''
	return category || undefined
}
