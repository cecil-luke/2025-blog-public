import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { toast } from 'sonner'
import { categoryFromIndex, loadBlog, type LoadedBlog } from '@/lib/load-blog'
import { deleteDraft, draftKey, loadDraft, publishedKey } from '../services/drafts'
import { blogToDraft, isCurrent, useWriteStore } from '../stores/write-store'
import { usePreviewStore } from '../stores/preview-store'
import { discardCurrentDraft, snapshotDraft, watchDraft } from './use-write-draft'

type LoadStatus = 'loading' | 'ready' | 'error'

async function readLocal(key: string, session: AbortController) {
	try {
		return await loadDraft(key)
	} catch {
		if (isCurrent(session)) toast.warning('无法读取本地草稿，请检查浏览器存储设置', { id: 'draft-read-error' })
		return null
	}
}

async function withIndexCategory(blog: LoadedBlog, signal: AbortSignal): Promise<LoadedBlog> {
	if (blog.config.category?.trim()) return blog
	try {
		const response = await fetch('/blogs/index.json', { signal })
		signal.throwIfAborted()
		if (!response.ok) return blog
		const category = categoryFromIndex(blog.slug, await response.json())
		return category ? { ...blog, config: { ...blog.config, category } } : blog
	} catch (error) {
		if (signal.aborted) throw error
		return blog
	}
}

async function loadBase(slug: string, session: AbortController) {
	const key = publishedKey(slug)
	const published = await readLocal(key, session)
	session.signal.throwIfAborted()
	// 重新部署期间旧文章也可能返回 200，不能只在 404 时才使用刚发布的版本。
	if (published && Date.now() - published.savedAt < 15 * 60 * 1000) return published
	try {
		const blog = await loadBlog(slug, session.signal)
		session.signal.throwIfAborted()
		if (published) void deleteDraft(key).catch(error => console.error('Failed to expire snapshot:', error))
		return blogToDraft(await withIndexCategory(blog, session.signal))
	} catch (error) {
		if (!published || session.signal.aborted) throw error
		toast.warning('文章暂时无法加载，已使用本地发布快照')
		return published
	}
}

export async function loadSession(session: AbortController) {
	const initial = useWriteStore.getState()
	const { originalSlug: slug, mode } = initial
	const draft = await readLocal(draftKey(mode, slug), session)
	if (!isCurrent(session) || useWriteStore.getState().revision !== initial.revision) return
	if (draft) {
		initial.restoreDraft(draft, true)
		const restored = useWriteStore.getState()
		const id = toast.info(`已恢复 ${dayjs(draft.savedAt).format('M月D日 HH:mm')} 未发布的草稿`, {
			duration: 10000,
			action: {
				label: '丢弃草稿',
				onClick: () => {
					void discardCurrentDraft(restored, async () => (slug ? loadBase(slug, session) : snapshotDraft(initial)))
				}
			}
		})
		session.signal.addEventListener('abort', () => toast.dismiss(id))
	} else if (slug) {
		const base = await loadBase(slug, session)
		if (isCurrent(session) && useWriteStore.getState().revision === initial.revision) initial.restoreDraft(base, false)
	}
}

export function useLoadBlog(slug?: string) {
	const [result, setResult] = useState<{ slug?: string; status: LoadStatus } | null>(null)
	useEffect(() => {
		const session = useWriteStore.getState().beginSession(slug)
		usePreviewStore.getState().closePreview()
		watchDraft(session)
		setResult(null)
		void loadSession(session)
			.then(() => {
				if (isCurrent(session)) setResult({ slug, status: 'ready' })
			})
			.catch(err => {
				if (!isCurrent(session)) return
				console.error('Failed to load blog:', err)
				setResult({ slug, status: 'error' })
			})
		return () => session.abort()
	}, [slug])

	const status: LoadStatus = result && result.slug === slug ? result.status : 'loading'
	return { status }
}
