import { useRouter } from 'next/navigation'
import { readFileAsText } from '@/lib/file-utils'
import { toast } from 'sonner'
import { pushBlog } from '../services/push-blog'
import { deleteBlog } from '../services/delete-blog'
import { deleteDraft, draftKey, publishedKey } from '../services/drafts'
import { isCurrent, useWriteStore } from '../stores/write-store'
import { useAuthStore } from '@/hooks/use-auth'
import { saveCurrentDraft, snapshotDraft } from './use-write-draft'

export async function publishCurrent(session: AbortController) {
	const start = useWriteStore.getState()
	if (!isCurrent(session) || start.operation || start.publication) return
	const { form, cover, images, mode, originalSlug } = start
	const toastId = toast.loading(mode === 'edit' ? '正在更新...' : '正在发布...')
	const dismiss = () => toast.dismiss(toastId)
	session.signal.addEventListener('abort', dismiss)
	useWriteStore.setState({ operation: 'publish' })
	try {
		await pushBlog({ form, cover, images, mode, originalSlug, toastId, signal: session.signal })
		if (!isCurrent(session)) return
		toast.success(mode === 'edit' ? '更新成功，部署完成后生效' : '发布成功，部署完成后即可访问', { id: toastId })

		// 远端提交的版本和用户此刻正在编辑的版本不一定相同。迁移失败时保留二者，重试只写本地。
		useWriteStore.setState(latest => ({
			mode: 'edit',
			originalSlug: form.slug,
			publication: { snapshot: snapshotDraft(start), fromCreate: mode === 'create' },
			dirty: latest.revision !== start.revision,
			revision: latest.revision + 1,
			saveStatus: 'pending'
		}))
		await saveCurrentDraft()
	} catch (error) {
		if (isCurrent(session)) toast.error(error instanceof Error ? error.message : '操作失败', { id: toastId })
	} finally {
		session.signal.removeEventListener('abort', dismiss)
		if (isCurrent(session) && useWriteStore.getState().operation === 'publish') useWriteStore.setState({ operation: null })
	}
}

export async function deleteCurrent(session: AbortController, exit: () => void) {
	const { originalSlug: slug, operation, publication } = useWriteStore.getState()
	if (!isCurrent(session) || operation || publication || !slug) return
	const toastId = toast.loading('正在删除...')
	const dismiss = () => toast.dismiss(toastId)
	session.signal.addEventListener('abort', dismiss)
	useWriteStore.setState({ operation: 'delete' })
	try {
		await deleteBlog(slug, toastId, session.signal)
		if (!isCurrent(session)) return
		useWriteStore.setState(state => ({ dirty: false, saveStatus: 'idle', revision: state.revision + 1, operation: 'redirect' }))
		try {
			await deleteDraft(draftKey('edit', slug), publishedKey(slug))
			if (isCurrent(session)) toast.success('删除成功，部署完成后生效', { id: toastId })
		} catch {
			if (isCurrent(session)) toast.warning('文章已删除，但本地草稿清理失败', { id: toastId })
		}
		if (isCurrent(session)) exit()
	} catch (error) {
		if (isCurrent(session)) {
			useWriteStore.setState({ operation: null })
			toast.error(error instanceof Error ? error.message : '删除失败', { id: toastId })
		}
	} finally {
		session.signal.removeEventListener('abort', dismiss)
	}
}

export function usePublish() {
	const session = useWriteStore(state => state.session)
	const { isAuth, setPrivateKey } = useAuthStore()
	const router = useRouter()

	return {
		isAuth,
		onChoosePrivateKey: async (file: File) => {
			const pem = await readFileAsText(file)
			if (isCurrent(session)) setPrivateKey(pem)
		},
		onPublish: () => publishCurrent(session),
		onDelete: () => deleteCurrent(session, () => router.replace('/blog'))
	}
}
