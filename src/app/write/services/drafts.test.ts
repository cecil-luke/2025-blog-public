import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PublishForm } from '../types'
import { deleteDraft, draftKey, isBlankDraft, loadDraft, saveDraft, toStoredImage, type WriteDraft } from './drafts'

describe('draftKey', () => {
	it('keeps one draft for new posts and one per edited post', () => {
		expect(draftKey('create', null)).toBe('create')
		expect(draftKey('edit', 'plan-b')).toBe('edit:plan-b')
		expect(draftKey('edit', null)).toBe('create')
	})
})

describe('isBlankDraft', () => {
	const empty: PublishForm = { slug: '', title: '', md: '', tags: [], date: '2026-11-15T00:00', summary: '', hidden: true, category: '技术' }

	it('ignores fields that have defaults', () => {
		expect(isBlankDraft(empty, [], null)).toBe(true)
		expect(isBlankDraft({ ...empty, title: '  ', md: '\n' }, [], null)).toBe(true)
	})

	it('counts anything the author wrote or attached', () => {
		expect(isBlankDraft({ ...empty, md: 'x' }, [], null)).toBe(false)
		expect(isBlankDraft({ ...empty, slug: 'a' }, [], null)).toBe(false)
		expect(isBlankDraft({ ...empty, tags: ['t'] }, [], null)).toBe(false)
		expect(isBlankDraft(empty, [{ id: '1' }], null)).toBe(false)
		expect(isBlankDraft(empty, [], { id: '1' })).toBe(false)
	})
})

describe('toStoredImage', () => {
	it('drops the session-only preview URL', () => {
		const file = new File(['x'], 'a.png', { type: 'image/png' })
		expect(toStoredImage({ id: '1', type: 'file', file, previewUrl: 'blob:abc', filename: 'a.png', hash: 'h' })).toEqual({
			id: '1',
			type: 'file',
			file,
			filename: 'a.png',
			hash: 'h'
		})
		expect(toStoredImage({ id: '2', type: 'url', url: '/a.png' })).toEqual({ id: '2', type: 'url', url: '/a.png' })
	})
})

// 只模拟本模块使用的事务接口。提交前的写入对后续事务不可见。
function mockDatabase() {
	let records = new Map<string, unknown>()
	const writes = vi.fn()
	const transaction = () => {
		const pending = new Map(records)
		const tx = {
			objectStore: () => ({
				get: (key: IDBValidKey) => {
					const request = { result: pending.get(JSON.stringify(key)), onsuccess: () => {} }
					queueMicrotask(() => request.onsuccess())
					return request
				},
				put: (value: unknown, key: IDBValidKey) => {
					writes(key)
					pending.set(JSON.stringify(key), value)
				},
				delete: (key: IDBValidKey) => pending.delete(JSON.stringify(key))
			}),
			abort: () => {
				clearTimeout(commit)
				tx.onabort()
			},
			onabort: () => {},
			oncomplete: () => {}
		}
		const commit = setTimeout(() => {
			records = pending
			tx.oncomplete()
		}, 0)
		return tx
	}
	const open = vi.fn(() => {
		const request = { result: { transaction, close: vi.fn() }, onsuccess: () => {} }
		queueMicrotask(() => request.onsuccess())
		return request
	})
	vi.stubGlobal('indexedDB', { open })
	return { writes, seed: (key: string, value: WriteDraft) => records.set(JSON.stringify(key), value) }
}

describe('draft transactions', () => {
	const draft: WriteDraft = {
		form: { slug: 'test', title: 'post', md: 'first', tags: [], date: '2026-11-15T00:00', summary: '' },
		images: [{ id: 'file', type: 'file', file: new File(['x'], 'a.png'), filename: 'a.png' }],
		cover: null,
		savedAt: 1
	}
	const newer = { ...draft, form: { ...draft.form, md: 'second' }, savedAt: 2 }

	afterEach(() => vi.unstubAllGlobals())

	it('reads legacy inline files, then writes media only once across text edits', async () => {
		const { seed, writes } = mockDatabase()
		seed('create', draft)
		expect(await loadDraft('create')).toEqual(draft)
		await saveDraft('create', draft)
		await saveDraft('create', newer)
		expect(writes.mock.calls).toEqual([[['create', 'media']], ['create'], ['create']])
		expect(await loadDraft('create')).toEqual(newer)
	})

	it('serializes concurrent writes, deletes and restores in invocation order', async () => {
		mockDatabase()
		const [, , removed, , latest] = await Promise.all([
			saveDraft('create', draft),
			deleteDraft('create'),
			loadDraft('create'),
			saveDraft('create', newer),
			loadDraft('create')
		])
		expect(removed).toBeNull()
		expect(latest).toEqual(newer)
	})

	it('rolls back a failed migration and can retry without losing the original draft', async () => {
		const { seed, writes } = mockDatabase()
		seed('create', newer)
		writes.mockImplementation(key => {
			if (key === 'published:test') throw new Error('quota')
		})
		const publication = { snapshot: draft, fromCreate: true }
		await expect(saveDraft('edit:test', newer, publication)).rejects.toThrow()
		expect(await loadDraft('create')).toEqual(newer)
		expect(await loadDraft('edit:test')).toBeNull()
		writes.mockReset()
		await saveDraft('edit:test', newer, publication)
		expect(await loadDraft('edit:test')).toEqual(newer)
		expect(await loadDraft('published:test')).toEqual(draft)
		expect(await loadDraft('create')).toBeNull()
	})
})
