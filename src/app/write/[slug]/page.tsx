'use client'

import { useParams } from 'next/navigation'
import { WriteWorkspace } from '../components/write-workspace'

export default function EditBlogPage() {
	const params = useParams() as { slug?: string }
	const slug = params?.slug || ''

	if (!slug) {
		return <div className='flex h-screen items-center justify-center text-sm text-red-500'>无效的博客 ID</div>
	}

	return <WriteWorkspace key={slug} slug={slug} />
}
