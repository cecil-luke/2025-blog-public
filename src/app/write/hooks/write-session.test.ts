import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { loadBlog, type LoadedBlog } from '@/lib/load-blog'
import { deleteDraft, loadDraft, saveDraft } from '../services/drafts'
import { pushBlog } from '../services/push-blog'
import { deleteBlog } from '../services/delete-blog'
import { useWriteStore } from '../stores/write-store'
import { loadSession } from './use-load-blog'
import { deleteCurrent, publishCurrent } from './use-publish'
import { discardCurrentDraft, saveCurrentDraft, snapshotDraft, watchDraft } from './use-write-draft'

vi.mock('sonner', () => ({
	toast: { info: vi.fn(), warning: vi.fn(), loading: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }
}))
vi.mock('next/navigation', () => ({ useRouter: vi.fn() }))
vi.mock('@/hooks/use-auth', () => ({ useAuthStore: vi.fn() }))
vi.mock('@/lib/load-blog', async importOriginal => ({
	...(await importOriginal<typeof import('@/lib/load-blog')>()),
	loadBlog: vi.fn()
}))
vi.mock('../services/push-blog', () => ({ pushBlog: vi.fn() }))
vi.mock('../services/delete-blog', () => ({ deleteBlog: vi.fn() }))
vi.mock('../services/drafts', async importOriginal => ({
	...(await importOriginal<typeof import('../services/drafts')>()),
	loadDraft: vi.fn(),
	saveDraft: vi.fn(),
	deleteDraft: vi.fn()
}))

const get = useWriteStore.getState

function deferred<T>() {
	let resolve!: (value: T) => void
	const promise = new Promise<T>(done => (resolve = done))
	return { promise, resolve }
}

beforeEach(() => {
	vi.resetAllMocks()
	vi.mocked(loadDraft).mockResolvedValue(null)
	vi.mocked(saveDraft).mockResolvedValue()
	vi.mocked(deleteDraft).mockResolvedValue()
})

afterEach(() => {
	get().session.abort()
	vi.useRealTimers()
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
})

describe('write session', () => {
	it('aborts both loads and ignores an old response even when switching back to the same slug', async () => {
		const request = deferred<LoadedBlog>()
		vi.mocked(loadBlog).mockReturnValueOnce(request.promise)
		const old = get().beginSession('post')
		const loading = loadSession(old)
		await vi.waitFor(() => expect(loadBlog).toHaveBeenCalledWith('post', old.signal))
		get().beginSession('post')
		get().updateForm({ md: 'new session' })
		expect(old.signal.aborted).toBe(true)
		request.resolve({ slug: 'post', config: {}, markdown: 'stale' })
		await expect(loading).rejects.toMatchObject({ name: 'AbortError' })
		expect(get().form.md).toBe('new session')
	})

	it('does not let an old restore action discard a later revision or another session', async () => {
		const session = get().beginSession()
		const draft = snapshotDraft(get())
		vi.mocked(loadDraft).mockResolvedValueOnce(draft)
		await loadSession(session)
		const restored = get()
		get().updateForm({ md: 'changed' })
		await expect(discardCurrentDraft(restored)).resolves.toBe(false)
		get().beginSession()
		get().updateForm({ md: 'another session' })
		await expect(discardCurrentDraft(restored)).resolves.toBe(false)
		expect(deleteDraft).not.toHaveBeenCalled()
		expect(get().form.md).toBe('another session')
	})

	it('does not delete a restored draft when fetching the original outlives its session', async () => {
		get().beginSession('post')
		const base = snapshotDraft(get())
		get().restoreDraft({ ...base, form: { ...base.form, md: 'restored' } }, true)
		const original = deferred<typeof base>()
		const discarding = discardCurrentDraft(get(), () => original.promise)
		get().beginSession('post')
		get().updateForm({ md: 'new' })
		original.resolve(base)
		await expect(discarding).resolves.toBe(false)
		expect(deleteDraft).not.toHaveBeenCalled()
		expect(get().form.md).toBe('new')
	})

	it('preserves unload protection while an older save finishes and flushes the latest version on route change', async () => {
		vi.useFakeTimers()
		const target = new EventTarget()
		vi.stubGlobal('window', target)
		const session = get().beginSession('post')
		watchDraft(session)
		const write = deferred<void>()
		vi.mocked(saveDraft).mockReturnValueOnce(write.promise)
		get().updateForm({ md: 'first' })
		vi.advanceTimersByTime(800)
		expect(get().saveStatus).toBe('saving')
		get().updateForm({ md: 'last' })
		write.resolve()
		await write.promise
		expect(get().saveStatus).toBe('pending')
		const event = new Event('beforeunload', { cancelable: true })
		Object.defineProperty(event, 'returnValue', { writable: true })
		target.dispatchEvent(event)
		expect(event.defaultPrevented).toBe(true)
		get().beginSession('next')
		expect(saveDraft).toHaveBeenLastCalledWith('edit:post', expect.objectContaining({ form: expect.objectContaining({ md: 'last' }) }), undefined)
		await vi.runAllTimersAsync()
		expect(saveDraft).toHaveBeenCalledTimes(2)
		expect(get().saveStatus).toBe('idle')
	})

	it('retains both versions during publication and only redirects after local storage succeeds', async () => {
		const session = get().beginSession()
		get().updateForm({ slug: 'post', md: 'published' })
		const push = deferred<void>()
		vi.mocked(pushBlog).mockReturnValueOnce(push.promise)
		const storage = deferred<void>()
		vi.mocked(saveDraft).mockReturnValueOnce(storage.promise)
		const publishing = publishCurrent(session)
		get().updateForm({ slug: 'not-allowed', md: 'new text' })
		expect(get().form.slug).toBe('post')
		await expect(discardCurrentDraft(get())).resolves.toBe(false)
		push.resolve()
		await push.promise
		expect(get().operation).toBe('publish')
		expect(saveDraft).toHaveBeenCalledWith(
			'edit:post',
			expect.objectContaining({ form: expect.objectContaining({ md: 'new text' }) }),
			expect.objectContaining({ fromCreate: true, snapshot: expect.objectContaining({ form: expect.objectContaining({ md: 'published' }) }) })
		)
		get().updateForm({ md: 'even newer' })
		storage.resolve()
		await publishing
		expect(get()).toMatchObject({ saveStatus: 'pending', operation: null, dirty: true })
		await saveCurrentDraft()
		expect(get()).toMatchObject({ saveStatus: 'saved', operation: 'redirect', originalSlug: 'post', dirty: true })
		expect(vi.mocked(saveDraft).mock.calls[1][1]?.form.md).toBe('even newer')
	})

	it('fills a missing config category from the public index', async () => {
		vi.mocked(loadBlog).mockResolvedValue({ slug: 'texture-format', config: { title: '纹理' }, markdown: 'body' })
		const fetch = vi.fn(async () => Response.json([{ slug: 'texture-format', category: '总结' }]))
		vi.stubGlobal('fetch', fetch)
		await loadSession(get().beginSession('texture-format'))
		expect(fetch).toHaveBeenCalledWith('/blogs/index.json', expect.objectContaining({ signal: expect.any(AbortSignal) }))
		expect(get().form.category).toBe('总结')
	})

	it('recovers a clean post during deployment without requesting the missing public page', async () => {
		const session = get().beginSession()
		get().updateForm({ slug: 'post', md: 'published' })
		const publishing = publishCurrent(session)
		get().updateForm({ slug: 'ignored-during-publish' })
		await publishing
		const [key, changes, publication] = vi.mocked(saveDraft).mock.calls[0]
		expect(key).toBe('edit:post')
		expect(changes).toBeNull()
		vi.mocked(loadDraft).mockImplementation(async key => (key === 'published:post' ? publication!.snapshot : null))
		await loadSession(get().beginSession('post'))
		expect(get()).toMatchObject({ dirty: false, mode: 'edit', form: { slug: 'post', md: 'published' } })
		expect(loadBlog).not.toHaveBeenCalled()
		expect(toast.info).not.toHaveBeenCalled()
	})

	it('shows local failure and retries the migration without publishing twice', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		const session = get().beginSession()
		get().updateForm({ slug: 'post', md: 'body' })
		vi.mocked(saveDraft).mockRejectedValueOnce(new Error('quota'))
		await publishCurrent(session)
		expect(get()).toMatchObject({ saveStatus: 'error', operation: null, publication: { fromCreate: true } })
		expect(toast.error).toHaveBeenCalled()
		expect(deleteDraft).not.toHaveBeenCalled()
		await saveCurrentDraft()
		expect(pushBlog).toHaveBeenCalledTimes(1)
		expect(get()).toMatchObject({ operation: 'redirect', saveStatus: 'idle', publication: undefined })
	})

	it('ignores late publish and delete completions after leaving', async () => {
		const push = deferred<void>()
		vi.mocked(pushBlog).mockReturnValueOnce(push.promise)
		const publishing = publishCurrent(get().beginSession('a'))
		const deletion = deferred<void>()
		vi.mocked(deleteBlog).mockReturnValueOnce(deletion.promise)
		const exit = vi.fn()
		const deleting = deleteCurrent(get().beginSession('b'), exit)
		get().beginSession('c')
		get().updateForm({ md: 'keep' })
		push.resolve()
		deletion.resolve()
		await Promise.all([publishing, deleting])
		expect(exit).not.toHaveBeenCalled()
		expect(saveDraft).not.toHaveBeenCalled()
		expect(deleteDraft).not.toHaveBeenCalled()
		expect(get()).toMatchObject({ originalSlug: 'c', dirty: true, form: { md: 'keep' } })
	})

	it('clears both local records and exits after remote deletion', async () => {
		const exit = vi.fn()
		await deleteCurrent(get().beginSession('post'), exit)
		expect(deleteDraft).toHaveBeenCalledWith('edit:post', 'published:post')
		expect(exit).toHaveBeenCalledOnce()
		expect(get()).toMatchObject({ operation: 'redirect', dirty: false })
	})
})
