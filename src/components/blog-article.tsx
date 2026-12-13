'use client'

import type { ReactNode } from 'react'
import { useConfigStore } from '@/app/(home)/stores/config-store'
import { useSize } from '@/hooks/use-size'
import type { TocItem } from '@/lib/markdown-renderer'
import { BlogSidebar } from './blog-sidebar'
import { MobileBlogToc } from './mobile-blog-toc'

type ArticleProps = {
	title: string
	date: string
	tags: string[]
	cover?: string
	summary?: string
	slug?: string
	toc: TocItem[]
	wordCount?: number
	readingMinutes?: number
	children: ReactNode
	footer?: ReactNode
}

/** 阅读页传入预渲染正文；编辑页传入即时预览。这里不引入 Markdown 渲染器。 */
export function BlogArticle({ title, date, tags, cover, summary, slug, toc, wordCount, readingMinutes, children, footer }: ArticleProps) {
	const isMobile = useSize(state => state.maxSM)
	const summaryInContent = useConfigStore(state => state.siteContent.summaryInContent)
	return (
		<div className='mx-auto flex max-w-[1140px] justify-center gap-6 px-6 pt-28 pb-12 max-sm:px-0'>
			<article className='card bg-article static flex-1 overflow-auto rounded-xl p-8'>
				<h1 className='text-center text-2xl font-semibold'>{title}</h1>
				<div className='text-secondary mt-4 flex flex-wrap items-center justify-center gap-3 px-8 text-center text-sm'>
					{tags.map(tag => (
						<span key={tag}>#{tag}</span>
					))}
				</div>
				<div className='text-secondary mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-sm'>
					<span>{date}</span>
					{!!wordCount && (
						<>
							<span aria-hidden='true'>·</span>
							<span>{wordCount.toLocaleString('zh-CN')} 字</span>
							<span aria-hidden='true'>·</span>
							<span>约 {readingMinutes} 分钟阅读</span>
						</>
					)}
				</div>
				{summary && summaryInContent && <div className='text-secondary mt-6 cursor-text text-center text-sm'>“{summary}”</div>}
				<div className='prose mt-6 max-w-none cursor-text'>{children}</div>
				{footer}
			</article>
			{!isMobile && <BlogSidebar cover={cover} summary={summary} toc={toc} slug={slug} />}
			{isMobile && wordCount !== undefined && <MobileBlogToc toc={toc} />}
		</div>
	)
}
