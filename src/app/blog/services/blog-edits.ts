import type { BlogIndexItem } from '@/lib/blog-index'
import type { LoadedBlog } from '@/lib/load-blog'

export type BlogSnapshot = {
	items: BlogIndexItem[]
	categories: string[]
}

export type BlogEdits = {
	original: BlogSnapshot
	items: BlogIndexItem[]
	categories: string[]
	// 仅收录点击过删除的 slug，同时记录当时的正文和配置，防止删除索引未变的新版文章。
	deleted: ReadonlyMap<string, LoadedBlog>
}

function sameOrder(a: string[], b: string[]) {
	return a.length === b.length && a.every((name, index) => name === b[index])
}

export function getChanges({ original, items, categories, deleted }: BlogEdits) {
	const bySlug = new Map(original.items.map(item => [item.slug, item]))
	const removals = Array.from(deleted.keys(), slug => {
		const item = bySlug.get(slug)
		if (!item || deleted.get(slug)?.slug !== slug) throw new Error(`未在编辑快照中找到待删除文章「${slug}」`)
		return item
	})
	const assignments = new Map<string, { before: string; category: string }>()
	for (const item of items) {
		const existing = bySlug.get(item.slug)
		if (!existing || deleted.has(item.slug)) continue
		const before = existing.category || ''
		const category = item.category || ''
		if (before !== category) assignments.set(item.slug, { before, category })
	}
	return { removals, assignments, categoriesChanged: !sameOrder(original.categories, categories) }
}

function mergeCategories(before: string[], next: string[], latest: string[]) {
	if (sameOrder(before, next)) return latest
	if (sameOrder(before, latest)) return next

	// 对仍存在于三方的分类比较顺序。只增删分类时沿用远端排序，不能复活已被远端删除的分类。
	const common = before.filter(name => next.includes(name) && latest.includes(name))
	const localOrder = next.filter(name => common.includes(name))
	const remoteOrder = latest.filter(name => common.includes(name))
	if (!sameOrder(common, localOrder) && !sameOrder(common, remoteOrder) && !sameOrder(localOrder, remoteOrder)) {
		throw new Error('分类顺序已变更，请刷新后重试')
	}
	const retained = latest.filter(name => !before.includes(name) || next.includes(name))
	// 远端新增分类保留原位置；本地新增分类按其后第一个仍在的分类定位。
	const merged = sameOrder(common, localOrder) ? retained : retained.map(name => (common.includes(name) ? localOrder.shift()! : name))
	for (const [index, name] of next.entries()) {
		if (before.includes(name) || latest.includes(name)) continue
		const anchor = next.slice(index + 1).find(candidate => merged.includes(candidate))
		merged.splice(anchor ? merged.indexOf(anchor) : merged.length, 0, name)
	}
	return merged
}

export function mergeBlogEdits(edits: BlogEdits, changes: ReturnType<typeof getChanges>, latest: BlogSnapshot): BlogSnapshot {
	const { original, deleted } = edits
	const { removals, assignments } = changes
	const remote = new Map(latest.items.map(item => [item.slug, item]))
	for (const item of removals) {
		if (JSON.stringify(remote.get(item.slug)) !== JSON.stringify(item)) throw new Error(`待删除文章「${item.slug}」已变更或不存在，请刷新后重试`)
	}

	const categories = mergeCategories(original.categories, edits.categories, latest.categories)
	const removedCategories = original.categories.filter(name => !edits.categories.includes(name))
	for (const [slug, { before, category }] of assignments) {
		const current = remote.get(slug)
		if (!current || ((current.category || '') !== before && (current.category || '') !== category)) {
			throw new Error(`文章「${slug}」已被删除或分类已变更，请刷新后重试`)
		}
		if (category && !categories.includes(category)) throw new Error(`分类「${category}」已不存在，请刷新后重试`)
	}

	const items = latest.items
		.filter(item => !deleted.has(item.slug))
		.map(item => {
			const category = assignments.get(item.slug)?.category
			if (category !== undefined) return { ...item, category }
			if (item.category && removedCategories.includes(item.category)) {
				throw new Error(`分类「${item.category}」仍有文章使用，请刷新后重试`)
			}
			return item
		})
	return { items, categories }
}
