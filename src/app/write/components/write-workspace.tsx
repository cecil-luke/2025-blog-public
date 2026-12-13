'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useLoadBlog } from '../hooks/use-load-blog'
import { isCurrent, useWriteStore } from '../stores/write-store'
import { usePreviewStore } from '../stores/preview-store'
import { WriteEditor } from './editor'
import { WriteSidebar } from './sidebar'
import { WriteActions } from './actions'
import { WritePreview } from './preview'

export function WriteWorkspace({ slug }: { slug?: string }) {
	const router = useRouter()
	const { status } = useLoadBlog(slug)
	const { form, cover, session, operation, originalSlug } = useWriteStore()
	const { isPreview, closePreview } = usePreviewStore()

	useEffect(() => {
		if (!slug && status === 'ready' && operation === 'redirect' && originalSlug && isCurrent(session)) {
			router.replace(`/write/${encodeURIComponent(originalSlug)}`)
		}
	}, [slug, status, operation, originalSlug, session, router])

	if (status === 'loading') return <div className='text-secondary flex h-screen items-center justify-center text-sm'>加载中...</div>
	if (status === 'error') return <div className='flex h-screen items-center justify-center text-sm text-red-500'>文章加载失败，请确认文章存在后刷新重试</div>

	const coverPreviewUrl = cover ? (cover.type === 'url' ? cover.url : cover.previewUrl) : null
	return isPreview ? (
		<WritePreview form={form} coverPreviewUrl={coverPreviewUrl} onClose={closePreview} slug={slug} />
	) : (
		<>
			<div inert={!!operation && operation !== 'publish'} className='flex h-full justify-center gap-6 px-6 pt-24 pb-12'>
				<WriteEditor />
				<WriteSidebar />
			</div>
			<WriteActions />
		</>
	)
}
