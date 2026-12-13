import { MetadataRoute } from 'next'
import blogIndex from '@/../public/blogs/index.json'
import type { BlogIndexItem } from '@/app/blog/types'
import { SITE_URL } from '@/lib/site-url'
import { blogDateMs } from '@/lib/blog-date'

export const dynamic = 'force-static'

const STATIC_PATHS = ['/blog', '/projects', '/about', '/share', '/bloggers', '/albums', '/pictures']

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
	const posts = (blogIndex as BlogIndexItem[]).filter(post => post.slug && !post.hidden)

	const postEntries: MetadataRoute.Sitemap = posts.map(post => ({
		url: `${SITE_URL}/blog/${post.slug}`,
		lastModified: new Date(blogDateMs(post.date)),
		changeFrequency: 'weekly',
		priority: 0.8
	}))

	const staticEntries: MetadataRoute.Sitemap = [
		{
			url: SITE_URL,
			lastModified: new Date(),
			changeFrequency: 'daily',
			priority: 1
		},
		...STATIC_PATHS.map(path => ({
			url: `${SITE_URL}${path}`,
			changeFrequency: 'weekly' as const,
			priority: 0.5
		}))
	]

	return [...staticEntries, ...postEntries]
}
