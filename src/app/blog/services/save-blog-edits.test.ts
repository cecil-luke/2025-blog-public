import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAuthToken } from '@/lib/auth'
import { createCommit, createTree, getRef, GitFastForwardError, listRepoFilesRecursive, readTextFileFromRepo, updateRef } from '@/lib/github-client'
import type { BlogEdits } from './blog-edits'
import { saveBlogEdits } from './save-blog-edits'

vi.mock('@/hooks/use-auth', () => ({ useAuthStore: {} }))
vi.mock('@/lib/auth', () => ({ getAuthToken: vi.fn() }))
vi.mock('sonner', () => ({ toast: { info: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/github-client', async importOriginal => ({
	...(await importOriginal<typeof import('@/lib/github-client')>()),
	getRef: vi.fn(),
	readTextFileFromRepo: vi.fn(),
	listRepoFilesRecursive: vi.fn(),
	createTree: vi.fn(),
	createCommit: vi.fn(),
	updateRef: vi.fn()
}))

const index = 'public/blogs/index.json'
const categories = 'public/blogs/categories.json'
const config = 'public/blogs/a/config.json'
const markdown = 'public/blogs/a/index.md'
const article = { slug: 'a', title: '旧文', date: '2025-03-01', tags: [], category: '旧' }
const hidden = { ...article, slug: 'private', title: '隐藏', hidden: true }
const added = { ...article, slug: 'new', date: '2025-03-01T00:15+08:00' }
const original = { items: [article], categories: ['旧', '新'] }
const deletion = { slug: 'a', config: { title: article.title }, markdown: '正文' }
const confirm = vi.fn()
let files: Record<string, unknown>

const edits = (overrides: Partial<BlogEdits> = {}): BlogEdits => ({ original, ...original, deleted: new Map(), ...overrides })
const remove = () => edits({ items: [], deleted: new Map([['a', deletion]]) })
const assign = () => edits({ items: [{ ...article, category: '新' }] })
const tree = () => vi.mocked(createTree).mock.calls.at(-1)![3]
const written = (path: string) => JSON.parse(tree().find(item => item.path === path)!.content!)

beforeEach(() => {
	vi.resetAllMocks()
	vi.stubGlobal('window', { confirm: confirm.mockReturnValue(true) })
	vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected network request')))
	files = {
		[index]: [article, hidden, added],
		[categories]: { categories: ['旧', '新', '远端'], extra: true },
		[config]: deletion.config,
		[markdown]: deletion.markdown
	}
	vi.mocked(getAuthToken).mockResolvedValue('token')
	vi.mocked(getRef).mockResolvedValue({ sha: 'head' })
	vi.mocked(readTextFileFromRepo).mockImplementation(async (_token, _owner, _repo, path) => {
		const value = files[path]
		if (value == null) return null
		return typeof value === 'string' ? value : JSON.stringify(value)
	})
	vi.mocked(listRepoFilesRecursive).mockResolvedValue([config, markdown, 'public/blogs/a/cover.jpg'])
	vi.mocked(createTree).mockResolvedValue({ sha: 'tree' })
	vi.mocked(createCommit).mockResolvedValue({ sha: 'commit' })
})

afterEach(() => vi.unstubAllGlobals())

describe('explicit deletion', () => {
	it('never treats a missing entry or auth visibility change as a deletion', async () => {
		await expect(saveBlogEdits(edits({ items: [] }))).resolves.toBe(false)
		await expect(saveBlogEdits(edits({ items: [article, hidden] }))).resolves.toBe(false)
		expect(confirm).not.toHaveBeenCalled()
		expect(getAuthToken).not.toHaveBeenCalled()
	})

	it('requires a matching snapshot and confirms names and count before authentication or writes', async () => {
		const deleted = new Map([
			['a', deletion],
			['private', { ...deletion, slug: 'private' }]
		])
		await expect(saveBlogEdits(edits({ deleted }))).rejects.toThrow('快照')
		confirm.mockReturnValue(false)
		await expect(saveBlogEdits(edits({ deleted, original: { ...original, items: [article, hidden] }, items: [] }))).resolves.toBe(false)
		expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/2 篇.*\n.*旧文.*（a）\n.*隐藏.*（private）/))
		expect(getAuthToken).not.toHaveBeenCalled()
	})

	it('reads every file and the directory at the commit used as the base, deleting only the confirmed slug', async () => {
		await expect(saveBlogEdits(remove())).resolves.toBe(true)
		expect(vi.mocked(readTextFileFromRepo).mock.calls.map(call => call.slice(3))).toEqual([
			[index, 'head'],
			[categories, 'head'],
			[markdown, 'head'],
			[config, 'head']
		])
		expect(vi.mocked(listRepoFilesRecursive).mock.calls[0].slice(3)).toEqual(['public/blogs/a', 'head'])
		expect(
			tree()
				.filter(item => item.sha === null)
				.map(item => item.path)
		).toEqual([config, markdown, 'public/blogs/a/cover.jpg'])
		expect(tree().some(item => item.path === categories)).toBe(false)
		expect(written(index)).toEqual([added, hidden])
		expect(vi.mocked(createTree).mock.calls[0][4]).toBe('head')
		expect(vi.mocked(createCommit).mock.calls[0].slice(4)).toEqual(['tree', ['head']])
		expect(vi.mocked(updateRef).mock.calls[0][4]).toBe('commit')
	})

	it.each([
		{ path: index, value: [{ ...article, title: '修订' }] },
		{ path: index, value: [hidden] },
		{ path: markdown, value: '仅更新正文' },
		{ path: config, value: { title: '仅更新配置' } }
	])('refuses to delete when $path changed', async ({ path, value }) => {
		files[path] = value
		await expect(saveBlogEdits(remove())).rejects.toThrow('已变更')
		expect(createTree).not.toHaveBeenCalled()
	})

	it('stops if the directory listing is incomplete', async () => {
		vi.mocked(listRepoFilesRecursive).mockResolvedValue([])
		await expect(saveBlogEdits(remove())).rejects.toThrow('目录异常')
		expect(createTree).not.toHaveBeenCalled()
	})

	it('rechecks conflicts at a fresh SHA on non-fast-forward without requesting confirmation twice', async () => {
		vi.mocked(getRef).mockResolvedValueOnce({ sha: 'first' })
		vi.mocked(updateRef).mockImplementationOnce(async () => {
			files[index] = [{ ...article, summary: '并发更新' }]
			throw new GitFastForwardError()
		})
		await expect(saveBlogEdits(remove())).rejects.toThrow('已变更')
		expect(confirm).toHaveBeenCalledOnce()
		expect(updateRef).toHaveBeenCalledOnce()
		expect(
			vi
				.mocked(readTextFileFromRepo)
				.mock.calls.filter(call => call[3] === index)
				.map(call => call[4])
		).toEqual(['first', 'head'])
	})
})

describe('category edits', () => {
	it('merges only category into the latest index and historical config, retaining hidden and new posts', async () => {
		const remote = { ...article, title: '最新标题', tags: ['并发更新'], extra: 42 }
		files[index] = [remote, hidden, added]
		files[config] = { title: '最新标题', extra: true }
		await saveBlogEdits(assign())
		expect(written(index)).toEqual([added, { ...remote, category: '新' }, hidden])
		expect(written(config)).toEqual({ title: '最新标题', extra: true, category: '新' })
		expect(tree().map(item => item.path)).toEqual([config, index])
		expect(listRepoFilesRecursive).not.toHaveBeenCalled()
		expect(confirm).not.toHaveBeenCalled()
	})

	it('preserves remote category additions and metadata without rewriting the index', async () => {
		await saveBlogEdits(edits({ categories: [...original.categories, '本地'] }))
		expect(tree().map(item => item.path)).toEqual([categories])
		expect(written(categories)).toEqual({ categories: ['旧', '新', '远端', '本地'], extra: true })
	})

	it('applies local reordering and insertion without resurrecting a remotely removed category', async () => {
		files[categories] = ['远端', '旧', '新']
		const snapshot = { ...original, categories: ['旧', '被移除', '新'] }
		await saveBlogEdits(edits({ original: snapshot, categories: ['新', '本地', '旧', '被移除'] }))
		expect(written(categories)).toEqual(['远端', '新', '本地', '旧'])
	})

	it('rejects conflicting category order changes', async () => {
		files[categories] = ['乙', '甲', '丙']
		const snapshot = { ...original, categories: ['甲', '乙', '丙'] }
		await expect(saveBlogEdits(edits({ original: snapshot, categories: ['甲', '丙', '乙'] }))).rejects.toThrow('分类顺序')
		expect(createTree).not.toHaveBeenCalled()
	})

	it('clears the category in both places, preserving legacy array format and remote order', async () => {
		files[index] = [article]
		files[config] = { category: '旧' }
		files[categories] = ['远端', '旧', '新']
		await saveBlogEdits(edits({ items: [{ ...article, category: undefined }], categories: ['新'] }))
		expect(written(categories)).toEqual(['远端', '新'])
		expect(written(config)).toEqual({ category: '' })
		expect(written(index)).toEqual([{ ...article, category: '' }])
	})

	it('does not strip a hidden or newly added article of a category', async () => {
		await expect(saveBlogEdits(edits({ items: [{ ...article, category: '' }], categories: ['新'] }))).rejects.toThrow('仍有文章使用')
		expect(createTree).not.toHaveBeenCalled()
	})

	it.each([
		{ path: index, value: null },
		{ path: index, value: [added] },
		{ path: index, value: [{ ...article, category: '远端' }] },
		{ path: categories, value: null },
		{ path: categories, value: ['旧'] },
		{ path: categories, value: ['旧', 123] },
		{ path: categories, value: { categories: ['新', '新'] } },
		{ path: config, value: null },
		{ path: config, value: '[' },
		{ path: config, value: [] },
		{ path: config, value: { category: '远端' } }
	])('aborts on a conflicting, missing or malformed $path: $value', async ({ path, value }) => {
		files[path] = value
		await expect(saveBlogEdits(assign())).rejects.toThrow()
		expect(createTree).not.toHaveBeenCalled()
		expect(updateRef).not.toHaveBeenCalled()
	})
})
