import { create } from 'zustand'
import { toast } from 'sonner'
import { hashFileSHA256 } from '@/lib/file-utils'
import { blogDateMs, formatDateTimeLocal } from '@/lib/blog-date'
import type { LoadedBlog } from '@/lib/load-blog'
import { fromStoredImage, type Publication, type WriteDraft } from '../services/drafts'
import type { PublishForm, ImageItem } from '../types'

export type WriteStore = {
	session: AbortController
	beginSession: (slug?: string) => AbortController
	mode: 'create' | 'edit'
	originalSlug: string | null

	// Form state
	form: PublishForm
	updateForm: (updates: Partial<PublishForm>) => void

	// Image state
	images: ImageItem[]
	addUrlImage: (url: string) => void
	addFiles: (files: FileList | File[]) => Promise<ImageItem[]>
	deleteImage: (id: string) => void

	// Cover state
	cover: ImageItem | null
	setCover: (cover: ImageItem | null) => void

	operation: 'publish' | 'delete' | 'discard' | 'redirect' | null
	publication?: Publication
	/** 有尚未发布的改动（表单、图片、封面） */
	dirty: boolean
	revision: number
	saveStatus: 'idle' | 'pending' | 'saving' | 'saved' | 'error'
	savedAt?: number
	restoreDraft: (draft: WriteDraft, dirty: boolean) => void
}

export function isCurrent(session: AbortController) {
	return !session.signal.aborted && useWriteStore.getState().session === session
}

function changed(state: WriteStore) {
	return { revision: state.revision + 1, dirty: true, saveStatus: 'pending' as const }
}

function revokePreviewUrls(images: ImageItem[], cover: ImageItem | null) {
	for (const img of images) {
		if (img.type === 'file') URL.revokeObjectURL(img.previewUrl)
	}
	if (cover?.type === 'file') URL.revokeObjectURL(cover.previewUrl)
}

const initialForm: PublishForm = {
	slug: '',
	title: '',
	md: '',
	tags: [],
	date: formatDateTimeLocal(),
	summary: '',
	hidden: false,
	category: ''
}

export const useWriteStore = create<WriteStore>((set, get) => ({
	session: new AbortController(),
	beginSession: slug => {
		const previous = get()
		previous.session.abort()
		const session = new AbortController()
		session.signal.addEventListener('abort', () => {
			const { images, cover } = get()
			revokePreviewUrls(images, cover)
		})
		set({
			session,
			mode: slug ? 'edit' : 'create',
			originalSlug: slug || null,
			form: { ...initialForm, slug: slug || '', date: formatDateTimeLocal() },
			images: [],
			cover: null,
			operation: null,
			publication: undefined,
			revision: 0,
			dirty: false,
			saveStatus: 'idle',
			savedAt: undefined
		})
		return session
	},
	mode: 'create',
	originalSlug: null,

	// Form state
	form: { ...initialForm },
	updateForm: updates =>
		set(state => {
			if (state.operation && state.operation !== 'publish') return state
			const form = { ...state.form, ...updates }
			if (state.operation || state.mode === 'edit') form.slug = state.form.slug
			if ((Object.keys(updates) as (keyof PublishForm)[]).every(key => form[key] === state.form[key])) return state
			return { form, ...changed(state) }
		}),

	// Image state
	images: [],
	addUrlImage: url => {
		const { images } = get()
		const exists = images.some(it => it.type === 'url' && it.url === url)
		if (exists) {
			toast.info('该图片已在列表中')
			return
		}
		const id = Math.random().toString(36).slice(2, 10)
		set(state => ({ images: [{ id, type: 'url', url }, ...state.images], ...changed(state) }))
	},
	addFiles: async (files: FileList | File[]) => {
		const { session } = get()
		const arr = Array.from(files).filter(f => f.type.startsWith('image/'))
		if (arr.length === 0) return []

		const computed = await Promise.all(
			arr.map(async file => {
				const hash = await hashFileSHA256(file)
				return { file, hash }
			})
		)
		const { images, operation } = get()
		if (!isCurrent(session) || (operation && operation !== 'publish')) return []
		const existingHashes = new Map<string, ImageItem>()
		for (const image of images) {
			if (image.type === 'file' && image.hash) existingHashes.set(image.hash, image)
		}

		const seen = new Set<string>()
		const unique = computed.filter(({ hash }) => {
			if (existingHashes.has(hash)) return false
			if (seen.has(hash)) return false
			seen.add(hash)
			return true
		})

		const resultImages: ImageItem[] = []

		// 处理已存在的图片
		for (const { hash } of computed) {
			if (existingHashes.has(hash)) {
				resultImages.push(existingHashes.get(hash)!)
			}
		}

		// 处理新图片
		if (unique.length > 0) {
			const newItems: ImageItem[] = unique.map(({ file, hash }) => {
				const id = Math.random().toString(36).slice(2, 10)
				const previewUrl = URL.createObjectURL(file)
				const filename = file.name
				return { id, type: 'file', file, previewUrl, filename, hash }
			})

			set(state => ({ images: [...newItems, ...state.images], ...changed(state) }))
			resultImages.push(...newItems)
		} else if (resultImages.length === 0) {
			toast.info('图片已存在，不重复添加')
		}

		return resultImages
	},
	deleteImage: id =>
		set(state => {
			const image = state.images.find(it => it.id === id)
			if (image?.type === 'file') URL.revokeObjectURL(image.previewUrl)
			return { images: state.images.filter(it => it.id !== id), cover: state.cover?.id === id ? null : state.cover, ...changed(state) }
		}),

	// Cover state
	cover: null,
	setCover: cover => set(state => ({ cover, ...changed(state) })),

	operation: null,
	dirty: false,
	revision: 0,
	saveStatus: 'idle',
	restoreDraft: (draft, dirty) => {
		const { images, cover } = get()
		revokePreviewUrls(images, cover)
		const restoredImages = draft.images.map(fromStoredImage)
		// 封面通常就是图片列表里的某一项，保持同一个对象，删除图片时才能连带清掉封面
		const restoredCover = draft.cover ? restoredImages.find(img => img.id === draft.cover!.id) || fromStoredImage(draft.cover) : null
		set({
			form: { ...initialForm, ...draft.form },
			images: restoredImages,
			cover: restoredCover,
			revision: get().revision + 1,
			dirty,
			saveStatus: dirty ? 'saved' : 'idle',
			savedAt: dirty ? draft.savedAt : undefined
		})
	}
}))

export function blogToDraft(blog: LoadedBlog): WriteDraft {
	const urls = new Set<string>()
	for (const [, url] of blog.markdown.matchAll(/!\[.*?\]\((.*?)\)/g)) {
		if (url && url !== blog.cover && !url.startsWith('local-image:')) urls.add(url)
	}
	const image = (url: string) => ({ id: Math.random().toString(36).slice(2, 10), type: 'url' as const, url })
	const { config } = blog
	return {
		form: {
			slug: blog.slug,
			title: config.title || '',
			md: blog.markdown,
			tags: config.tags || [],
			date: formatDateTimeLocal(config.date ? new Date(blogDateMs(config.date)) : undefined),
			summary: config.summary || '',
			hidden: config.hidden || false,
			category: config.category || ''
		},
		images: Array.from(urls, image),
		cover: blog.cover ? image(blog.cover) : null,
		savedAt: 0
	}
}
