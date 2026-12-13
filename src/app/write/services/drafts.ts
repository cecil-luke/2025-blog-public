import type { ImageItem, PublishForm } from '../types'

const DB_NAME = 'blog-write'
const DB_VERSION = 1
const STORE_NAME = 'drafts'

/** IndexedDB 能直接存 File，本地图片不用转 base64；previewUrl 是会话级的，恢复时重新生成 */
export type StoredImage = { id: string; type: 'url'; url: string } | { id: string; type: 'file'; file: File; filename: string; hash?: string }

export type WriteDraft = {
	form: PublishForm
	images: StoredImage[]
	cover: StoredImage | null
	savedAt: number
}

export type Publication = { snapshot: WriteDraft; fromCreate: boolean }

export function publishedKey(slug: string): string {
	return `published:${slug}`
}

export function draftKey(mode: 'create' | 'edit', originalSlug: string | null): string {
	return mode === 'edit' && originalSlug ? `edit:${originalSlug}` : 'create'
}

/** 日期、分类、隐藏开关都有默认值，不算写了内容。新建页没有「取消」按钮，清空表单就等于丢弃草稿 */
export function isBlankDraft(form: PublishForm, images: readonly unknown[], cover: unknown): boolean {
	return !form.slug.trim() && !form.title.trim() && !form.md.trim() && !form.summary.trim() && form.tags.length === 0 && images.length === 0 && !cover
}

export function toStoredImage(item: ImageItem): StoredImage {
	if (item.type === 'url') return { id: item.id, type: 'url', url: item.url }
	return { id: item.id, type: 'file', file: item.file, filename: item.filename, hash: item.hash }
}

export function fromStoredImage(item: StoredImage): ImageItem {
	if (item.type === 'url') return { ...item }
	return { ...item, previewUrl: URL.createObjectURL(item.file) }
}

function openDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, DB_VERSION)
		request.onupgradeneeded = () => {
			if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME)
		}
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

// 连打开数据库也要排队：切换路由时，下一次读取必须等上一次卸载时的保存提交。
let queue = Promise.resolve()

function runInStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => Promise<T>): Promise<T> {
	const task = queue.then(async () => {
		if (typeof indexedDB === 'undefined') throw new Error('IndexedDB unavailable')
		const db = await openDb()
		try {
			const tx = db.transaction(STORE_NAME, mode)
			const committed = new Promise<void>((resolve, reject) => {
				tx.oncomplete = () => resolve()
				tx.onabort = () => reject(tx.error || new Error('草稿事务中止'))
			})
			const result = run(tx.objectStore(STORE_NAME)).catch(error => {
				// 包括 put 同步抛出的异常，不能让事务只提交一半。
				try {
					tx.abort()
				} catch {
					// 请求出错时浏览器可能已中止事务。
				}
				throw error
			})
			const [value] = await Promise.all([result, committed])
			return value
		} finally {
			db.close()
		}
	})
	queue = task.then(
		() => {},
		() => {}
	)
	return task
}

function read<T>(store: IDBObjectStore, key: IDBValidKey): Promise<T | undefined> {
	return new Promise((resolve, reject) => {
		const request = store.get(key)
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

type Media = Pick<WriteDraft, 'images' | 'cover'>
type DraftRecord = Omit<WriteDraft, keyof Media> & { mediaId: string }

export function loadDraft(key: string): Promise<WriteDraft | null> {
	return runInStore('readonly', async store => {
		const record = await read<DraftRecord | WriteDraft>(store, key)
		if (!record) return null
		if ('images' in record) return record // 旧版图片和正文放在同一条记录中
		const media = await read<Media>(store, [key, 'media'])
		if (!media) throw new Error('草稿图片记录缺失')
		return { form: record.form, savedAt: record.savedAt, ...media }
	})
}

function remove(store: IDBObjectStore, key: string) {
	store.delete(key)
	store.delete([key, 'media'])
}

async function put(store: IDBObjectStore, key: string, draft: WriteDraft) {
	const { images, cover, form, savedAt } = draft
	// 图片添加时即分配不可变 id；正文输入不会改变图片顺序、内容或封面。
	const mediaId = JSON.stringify([images.map(img => img.id), cover?.id])
	const previous = await read<DraftRecord>(store, key)
	if (previous?.mediaId !== mediaId) store.put({ images, cover }, [key, 'media'])
	store.put({ form, savedAt, mediaId }, key)
}

/** 已发布快照、新编辑和旧 key 的清理一次提交。配额不足时仍可从原草稿恢复。 */
export function saveDraft(key: string, draft: WriteDraft | null, publication?: Publication): Promise<void> {
	return runInStore('readwrite', async store => {
		if (draft) await put(store, key, draft)
		else remove(store, key)
		if (publication) {
			await put(store, publishedKey(publication.snapshot.form.slug), publication.snapshot)
			if (publication.fromCreate) remove(store, 'create')
		}
	})
}

export function deleteDraft(...keys: string[]): Promise<void> {
	return runInStore('readwrite', async store => {
		for (const key of keys) remove(store, key)
	})
}
