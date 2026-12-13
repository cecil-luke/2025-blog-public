'use client'

import { readTextFileFromRepo } from '@/lib/github-client'
import { INDEX_PATH, newestFirst, validateBlogsIndex } from './blog-index-data'

import type { BlogIndexItem } from '@/app/blog/types'

export type { BlogIndexItem } from '@/app/blog/types'

/** 已有博客必须有索引。只有文件内容明确为 [] 时才是空列表。 */
export async function readBlogsIndex(token: string, owner: string, repo: string, ref: string): Promise<BlogIndexItem[]> {
	const txt = await readTextFileFromRepo(token, owner, repo, INDEX_PATH, ref)
	if (txt === null) throw new Error(`${INDEX_PATH} 不存在或无权读取（404），已停止保存`)
	if (!txt.trim()) throw new Error(`${INDEX_PATH} 内容为空，已停止保存`)
	let list: unknown
	try {
		list = JSON.parse(txt)
	} catch {
		throw new Error(`${INDEX_PATH} 格式损坏，已停止保存，请先修复该文件`)
	}
	return validateBlogsIndex(list)
}

export function upsertBlogIndexItem(list: BlogIndexItem[], item: BlogIndexItem): BlogIndexItem[] {
	const next = [...list]
	const index = next.findIndex(entry => entry.slug === item.slug)
	if (index === -1) next.push(item)
	else next[index] = { ...next[index], ...item }
	return validateBlogsIndex(next).sort(newestFirst)
}

/** 大小写不敏感：macOS 等文件系统上 Test 和 test 是同一个目录 */
export function findSlugConflict(list: BlogIndexItem[], slug: string): BlogIndexItem | undefined {
	const target = slug.toLowerCase()
	return list.find(item => item.slug.toLowerCase() === target)
}

export function serializeBlogsIndex(list: BlogIndexItem[]): string {
	return JSON.stringify([...validateBlogsIndex(list)].sort(newestFirst), null, 2)
}

export async function removeBlogsFromIndex(token: string, owner: string, repo: string, slugs: string[], ref: string): Promise<string> {
	const list = await readBlogsIndex(token, owner, repo, ref)
	const slugSet = new Set(slugs.filter(Boolean))
	if (slugSet.size === 0) {
		return serializeBlogsIndex(list)
	}
	return serializeBlogsIndex(list.filter(item => !slugSet.has(item.slug)))
}

export async function removeBlogFromIndex(token: string, owner: string, repo: string, slug: string, ref: string): Promise<string> {
	return removeBlogsFromIndex(token, owner, repo, [slug], ref)
}
