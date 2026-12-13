import type { Metadata } from 'next'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import blogIndex from '@/../public/blogs/index.json'
import type { BlogIndexItem } from '@/app/blog/types'
import siteContent from '@/config/site-content.json'
import { RSS_PATH, absoluteUrl } from '@/lib/site-url'
import { blogDate } from '@/lib/blog-date'
import { newestFirst, validateBlogsIndex } from '@/lib/blog-index-data'
import type { MarkdownRenderResult } from '@/lib/markdown-renderer'
import { BlogArticle } from '@/components/blog-article'
import { MarkdownContent } from '@/components/markdown-content'
import { GiscusComments } from '@/components/giscus-comments'
import BlogInteractions from './blog-page'

const blogs = validateBlogsIndex(blogIndex)
const publicBlogs = blogs.filter(blog => !blog.hidden).sort((a, b) => newestFirst(a, b) || a.slug.localeCompare(b.slug))

type PageProps = { params: Promise<{ id: string }> }

// 文章随 git 推送重新部署，构建时就知道全部 slug；不在索引里的直接 404
export const dynamicParams = false

export function generateStaticParams() {
	return blogs.map(blog => ({ id: blog.slug }))
}

function findBlog(slug: string): BlogIndexItem | undefined {
	return blogs.find(blog => blog.slug === slug)
}

function BlogNavigation({ slug }: { slug: string }) {
	const index = publicBlogs.findIndex(blog => blog.slug === slug)
	if (index < 0 || publicBlogs.length < 2) return null
	const previous = publicBlogs[index - 1]
	const next = publicBlogs[index + 1]
	return (
		<nav aria-label='文章导航' className='mt-12 grid gap-3 border-t pt-6 sm:grid-cols-2'>
			{previous ? <BlogNavLink item={previous} direction='上一篇' /> : <div />}
			{next ? <BlogNavLink item={next} direction='下一篇' /> : <div />}
		</nav>
	)
}

function BlogNavLink({ item, direction }: { item: BlogIndexItem; direction: '上一篇' | '下一篇' }) {
	return (
		<Link
			href={`/blog/${item.slug}`}
			prefetch={false}
			className={`bg-card hover:border-brand/50 block rounded-xl border p-4 transition-colors ${direction === '下一篇' ? 'text-right' : ''}`}>
			<span className='text-secondary text-xs'>{direction}</span>
			<span className='mt-2 line-clamp-2 block font-medium'>{item.title || item.slug}</span>
		</Link>
	)
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
	const { id } = await params
	const blog = findBlog(id)
	if (!blog) return {}

	const title = blog.title || blog.slug
	const description = blog.summary || undefined
	const url = `/blog/${blog.slug}`
	const images = blog.cover ? [blog.cover] : undefined

	return {
		title,
		description,
		keywords: blog.tags,
		// alternates / openGraph 会整体覆盖根布局的同名字段，RSS 和站点名要再带上
		alternates: {
			canonical: url,
			types: { 'application/rss+xml': [{ url: RSS_PATH, title: siteContent.meta.title }] }
		},
		robots: blog.hidden ? { index: false, follow: false } : undefined,
		openGraph: {
			type: 'article',
			siteName: siteContent.meta.title,
			locale: 'zh_CN',
			url,
			title,
			description,
			publishedTime: blogDate(blog.date).toISOString(),
			tags: blog.tags,
			images
		},
		twitter: {
			card: blog.cover ? 'summary_large_image' : 'summary',
			title,
			description,
			images
		}
	}
}

async function getBody(slug: string): Promise<MarkdownRenderResult> {
	if (process.env.NODE_ENV === 'development') {
		const { renderMarkdown } = await import('@/lib/markdown-renderer')
		return renderMarkdown(await readFile(join(process.cwd(), 'public/blogs', slug, 'index.md'), 'utf8'))
	}
	return JSON.parse(await readFile(join(process.cwd(), '.blog-cache', `${slug}.json`), 'utf8'))
}

export default async function Page({ params }: PageProps) {
	const { id } = await params
	const blog = findBlog(id)
	if (!blog) notFound()
	const { html, codeBlocks, toc, wordCount, readingMinutes } = await getBody(blog.slug)
	const date = blogDate(blog.date)

	const jsonLd = !blog.hidden
		? {
				'@context': 'https://schema.org',
				'@type': 'BlogPosting',
				headline: blog.title || blog.slug,
				description: blog.summary || undefined,
				datePublished: date.toISOString(),
				image: blog.cover ? absoluteUrl(blog.cover) : undefined,
				url: absoluteUrl(`/blog/${blog.slug}`),
				keywords: blog.tags?.length ? blog.tags.join(', ') : undefined,
				inLanguage: 'zh-CN',
				author: { '@type': 'Person', name: siteContent.meta.username || siteContent.meta.title }
			}
		: null

	return (
		<>
			{jsonLd && <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />}
			<BlogArticle
				title={blog.title || id}
				date={date.format('YYYY年 M月 D日')}
				tags={blog.tags}
				cover={blog.cover}
				summary={blog.summary}
				slug={id}
				toc={toc}
				wordCount={wordCount}
				readingMinutes={readingMinutes}
				footer={
					!blog.hidden && (
						<>
							<BlogNavigation slug={id} />
							<GiscusComments key={id} slug={id} />
						</>
					)
				}>
				<MarkdownContent html={html} codeBlocks={codeBlocks} />
			</BlogArticle>
			<BlogInteractions slug={id} />
		</>
	)
}
