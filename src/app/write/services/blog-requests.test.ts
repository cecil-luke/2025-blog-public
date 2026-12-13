import { afterEach, expect, it, vi } from 'vitest'
import { createBlob, createCommit, readTextFileFromRepo, updateRef } from '@/lib/github-client'
import { loadBlog } from '@/lib/load-blog'
import { pushBlog } from './push-blog'
import { deleteBlog } from './delete-blog'

vi.mock('sonner', () => ({ toast: { loading: vi.fn() } }))
vi.mock('@/consts', () => ({ GITHUB_CONFIG: { OWNER: 'owner', REPO: 'blog', BRANCH: 'main' } }))
vi.mock('@/lib/auth', () => ({ getAuthToken: vi.fn() }))
vi.mock('@/lib/github-client', () => ({
	getRef: vi.fn().mockResolvedValue({ sha: 'ref' }),
	readTextFileFromRepo: vi.fn().mockResolvedValue('[]'),
	listRepoFilesRecursive: vi.fn().mockResolvedValue(['public/blogs/post/index.md']),
	toBase64Utf8: (value: string) => value,
	createBlob: vi.fn().mockResolvedValue({ sha: 'blob' }),
	createTree: vi.fn().mockResolvedValue({ sha: 'tree' }),
	createCommit: vi.fn().mockResolvedValue({ sha: 'commit' }),
	updateRef: vi.fn()
}))

const form = { slug: 'post', title: 'title', md: 'body', tags: [], date: '2026-11-15T00:30' }

afterEach(() => {
	vi.clearAllMocks()
	vi.unstubAllGlobals()
})

it('writes the same Shanghai timestamp to the post and the index', async () => {
	await pushBlog({ form })
	const [, config, index] = vi.mocked(createBlob).mock.calls
	expect(JSON.parse(config[3]).date).toBe('2026-11-15T00:30:00+08:00')
	expect(JSON.parse(index[3])[0].date).toBe('2026-11-15T00:30:00+08:00')
})

it('rejects a blank title before contacting GitHub', async () => {
	await expect(pushBlog({ form: { ...form, title: '   ' } })).rejects.toThrow('请填写标题')
	expect(createBlob).not.toHaveBeenCalled()
})

it('keeps an index-only category when the editor category is blank', async () => {
	vi.mocked(readTextFileFromRepo).mockResolvedValueOnce(
		JSON.stringify([{ slug: 'post', title: 'title', tags: [], date: '2026-11-15T00:30:00+08:00', category: '总结' }])
	)
	await pushBlog({ form: { ...form, category: '  ' }, mode: 'edit', originalSlug: 'post' })
	const [, config, index] = vi.mocked(createBlob).mock.calls
	expect(JSON.parse(config[3]).category).toBe('总结')
	expect(JSON.parse(index[3])[0].category).toBe('总结')
})

it('does not update the branch if an edit or deletion was cancelled during commit creation', async () => {
	for (const action of ['publish', 'delete']) {
		const controller = new AbortController()
		const signal = controller.signal
		vi.mocked(createCommit).mockImplementationOnce(async () => {
			controller.abort()
			return { sha: 'commit' }
		})
		await expect(action === 'publish' ? pushBlog({ form, signal }) : deleteBlog('post', undefined, signal)).rejects.toMatchObject({ name: 'AbortError' })
	}
	expect(updateRef).not.toHaveBeenCalled()
})

it('stops before writing files when the index cannot be read', async () => {
	vi.mocked(readTextFileFromRepo).mockRejectedValueOnce(new Error('index unavailable'))
	await expect(pushBlog({ form })).rejects.toThrow('index unavailable')
	expect(createBlob).not.toHaveBeenCalled()
})

it('forwards the same cancellation signal to config and markdown requests', async () => {
	const controller = new AbortController()
	const fetch = vi.fn((_url: string, { signal }: RequestInit) => new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason))))
	vi.stubGlobal('fetch', fetch)
	const loading = loadBlog('post', controller.signal)
	expect(fetch).toHaveBeenCalledWith('/blogs/post/config.json', { signal: controller.signal })
	expect(fetch).toHaveBeenCalledWith('/blogs/post/index.md', { signal: controller.signal })
	controller.abort()
	await expect(loading).rejects.toMatchObject({ name: 'AbortError' })
})
