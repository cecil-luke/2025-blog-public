'use client'

import type { ComponentProps } from 'react'
import { useMarkdownRender } from '@/hooks/use-markdown-render'
import { BlogArticle } from './blog-article'

type BlogPreviewProps = Pick<ComponentProps<typeof BlogArticle>, 'title' | 'date' | 'tags' | 'cover' | 'summary' | 'slug'> & {
	markdown: string
}

export function BlogPreview({ markdown, ...props }: BlogPreviewProps) {
	const { content, toc, loading } = useMarkdownRender(markdown)
	if (loading) return <div className='text-secondary flex h-full items-center justify-center text-sm'>渲染中...</div>
	return (
		<BlogArticle {...props} toc={toc}>
			{content}
		</BlogArticle>
	)
}
