import { toast } from 'sonner'
import { isCurrent, useWriteStore, type WriteStore } from '../stores/write-store'
import { deleteDraft, draftKey, isBlankDraft, saveDraft, toStoredImage, type WriteDraft } from '../services/drafts'

const SAVE_DELAY = 800

export function snapshotDraft({ form, images, cover }: WriteStore): WriteDraft {
	return { form, images: images.map(toStoredImage), cover: cover ? toStoredImage(cover) : null, savedAt: Date.now() }
}

function unchanged({ session, revision }: WriteStore) {
	return isCurrent(session) && useWriteStore.getState().revision === revision
}

export async function saveCurrentDraft() {
	const state = useWriteStore.getState()
	if (state.saveStatus !== 'pending' && state.saveStatus !== 'error') return
	const { mode, originalSlug, publication, dirty, form, images, cover } = state
	const draft = dirty && !isBlankDraft(form, images, cover) ? snapshotDraft(state) : null
	useWriteStore.setState({ saveStatus: 'saving' })
	try {
		await saveDraft(draftKey(mode, originalSlug), draft, publication)
		if (!unchanged(state)) return
		useWriteStore.setState({
			saveStatus: draft ? 'saved' : 'idle',
			savedAt: draft?.savedAt,
			publication: undefined,
			...(publication?.fromCreate && { operation: 'redirect' })
		})
	} catch (error) {
		console.error('Failed to save draft:', error)
		if (!unchanged(state)) return
		useWriteStore.setState({ saveStatus: 'error' })
		toast.error(publication ? '文章已提交，但本地快照保存失败。请勿刷新，点击重试' : '草稿保存失败，请检查浏览器存储空间后重试')
	}
}

/** 旧 toast 即使指向同一个 slug，也不能丢弃之后输入的内容。 */
export async function discardCurrentDraft(state: WriteStore, restore?: () => Promise<WriteDraft>) {
	const { operation, publication } = useWriteStore.getState()
	if (!unchanged(state) || operation || publication) return false
	useWriteStore.setState({ operation: 'discard' })
	try {
		const base = await restore?.()
		if (!unchanged(state)) return false
		await deleteDraft(draftKey(state.mode, state.originalSlug))
		if (!unchanged(state)) return false
		if (base) state.restoreDraft(base, false)
		useWriteStore.setState({
			operation: base ? null : 'redirect',
			revision: state.revision + 1,
			dirty: false,
			saveStatus: 'idle',
			savedAt: undefined
		})
		return true
	} catch {
		if (isCurrent(state.session)) toast.error('丢弃失败，已保留草稿，请重试')
		return false
	} finally {
		if (isCurrent(state.session) && useWriteStore.getState().operation === 'discard') {
			useWriteStore.setState({ operation: null })
		}
	}
}

/** 数据版本和保存状态都跟随会话；比当前内容旧的写入完成时，仍需保留离开提示。 */
export function watchDraft(session: AbortController) {
	let timer: ReturnType<typeof setTimeout> | undefined
	const unsubscribe = useWriteStore.subscribe((state, prev) => {
		if (state.session !== session || (state.revision === prev.revision && state.saveStatus === prev.saveStatus && state.operation === prev.operation)) return
		clearTimeout(timer)
		if (state.saveStatus === 'pending' && (!state.operation || state.operation === 'publish')) {
			timer = setTimeout(saveCurrentDraft, SAVE_DELAY)
		}
	})
	const onBeforeUnload = (e: BeforeUnloadEvent) => {
		const { saveStatus } = useWriteStore.getState()
		if (saveStatus === 'idle' || saveStatus === 'saved') return
		e.preventDefault()
		e.returnValue = ''
	}
	window.addEventListener('beforeunload', onBeforeUnload)
	session.signal.addEventListener('abort', () => {
		clearTimeout(timer)
		unsubscribe()
		window.removeEventListener('beforeunload', onBeforeUnload)
		const state = useWriteStore.getState()
		// 删除尚未提交时切走会中止远端操作，此时仍应保存修改。
		if (state.session === session && state.saveStatus === 'pending' && state.operation !== 'discard') void saveCurrentDraft()
	})
}
