import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BlogIndexItem } from '@/app/blog/types'
import published from '../../public/blogs/index.json'

const mocks = vi.hoisted(() => ({ readTextFileFromRepo: vi.fn() }))
vi.mock('@/lib/github-client', () => ({ readTextFileFromRepo: mocks.readTextFileFromRepo }))

import { findSlugConflict, readBlogsIndex, removeBlogsFromIndex, upsertBlogIndexItem } from './blog-index'

const item = (slug: string, date: string, title = slug): BlogIndexItem => ({ slug, title, tags: [], date })

beforeEach(() => {
	mocks.readTextFileFromRepo.mockReset()
})

describe('upsertBlogIndexItem', () => {
	it('replaces an existing entry by slug and keeps newest first', () => {
		const list = [item('b', '2025-02-01'), item('a', '2025-01-01')]
		const result = upsertBlogIndexItem(list, item('a', '2025-03-01', 'A v2'))
		expect(result.map(i => [i.slug, i.title])).toEqual([
			['a', 'A v2'],
			['b', 'b']
		])
	})

	it('orders dates by instant across old local dates and explicit offsets', () => {
		const list = [item('old', '2025-03-01'), item('utc', '2025-02-28T16:31:00Z')]
		const result = upsertBlogIndexItem(list, item('new', '2025-03-01T00:30:00+08:00'))
		expect(result.map(i => i.slug)).toEqual(['utc', 'new', 'old'])
		expect(list.map(i => i.slug)).toEqual(['old', 'utc'])
	})
})

describe('findSlugConflict', () => {
	it('matches case-insensitively', () => {
		const list = [item('Test', '2025-01-01', '测试')]
		expect(findSlugConflict(list, 'test')?.title).toBe('测试')
		expect(findSlugConflict(list, 'test-2')).toBeUndefined()
	})
})

describe('readBlogsIndex', () => {
	it('requires an explicit empty array; a missing index or blank content is not an empty blog', async () => {
		mocks.readTextFileFromRepo.mockResolvedValue(null)
		await expect(readBlogsIndex('t', 'o', 'r', 'main')).rejects.toThrow('404')
		mocks.readTextFileFromRepo.mockResolvedValue('  \n')
		await expect(readBlogsIndex('t', 'o', 'r', 'main')).rejects.toThrow('为空')
		mocks.readTextFileFromRepo.mockResolvedValue('[]')
		await expect(readBlogsIndex('t', 'o', 'r', 'main')).resolves.toEqual([])
	})

	it('accepts every published entry without rewriting historical fields', async () => {
		mocks.readTextFileFromRepo.mockResolvedValue(JSON.stringify(published))
		await expect(readBlogsIndex('t', 'o', 'r', 'snapshot')).resolves.toEqual(published)
		expect(mocks.readTextFileFromRepo).toHaveBeenCalledWith('t', 'o', 'r', 'public/blogs/index.json', 'snapshot')
	})

	it.each([null, {}, { slug: '../bad' }, { title: ' ' }, { tags: [1] }, { hidden: 'false' }, { category: 1 }, { cover: null }, { summary: {} }])(
		'rejects malformed entries: %j',
		async invalid => {
			const entry = invalid && Object.keys(invalid).length ? { ...item('a', '2024-02-29'), ...invalid } : invalid
			mocks.readTextFileFromRepo.mockResolvedValue(JSON.stringify([entry]))
			await expect(readBlogsIndex('t', 'o', 'r', 'main')).rejects.toThrow('index.json')
		}
	)

	it.each(['', '2025-02-29', '2026-02-31T01:30+08:00', '2026-01-01T25:05', 'not-a-date'])('rejects invalid date %j', async date => {
		mocks.readTextFileFromRepo.mockResolvedValue(JSON.stringify([item('bad', date)]))
		await expect(readBlogsIndex('t', 'o', 'r', 'main')).rejects.toThrow('日期无效')
	})

	it.each(['Test', 'test'])('rejects duplicated slugs including %s', async slug => {
		mocks.readTextFileFromRepo.mockResolvedValue(JSON.stringify([item('Test', '2025-02-01'), item(slug, '2025-01-02')]))
		await expect(readBlogsIndex('t', 'o', 'r', 'main')).rejects.toThrow('slug 重复')
	})

	it('refuses to continue when the index cannot be trusted', async () => {
		mocks.readTextFileFromRepo.mockResolvedValue('{ broken')
		await expect(readBlogsIndex('t', 'o', 'r', 'main')).rejects.toThrow('格式损坏')

		mocks.readTextFileFromRepo.mockResolvedValue('{"slug":"a"}')
		await expect(readBlogsIndex('t', 'o', 'r', 'main')).rejects.toThrow('不是数组')

		mocks.readTextFileFromRepo.mockRejectedValue(new Error('read file failed: 502'))
		await expect(readBlogsIndex('t', 'o', 'r', 'main')).rejects.toThrow('502')
	})
})

describe('removeBlogsFromIndex', () => {
	it('removes only the given slugs', async () => {
		mocks.readTextFileFromRepo.mockResolvedValue(JSON.stringify([item('a', '2025-01-01'), item('b', '2025-01-02'), item('c', '2025-01-03')]))
		const json = await removeBlogsFromIndex('t', 'o', 'r', ['a', 'c'], 'main')
		expect(JSON.parse(json).map((i: BlogIndexItem) => i.slug)).toEqual(['b'])
	})

	it('does not produce an emptied index when the read fails', async () => {
		mocks.readTextFileFromRepo.mockRejectedValue(new Error('network down'))
		await expect(removeBlogsFromIndex('t', 'o', 'r', ['a'], 'main')).rejects.toThrow('network down')
	})
})
