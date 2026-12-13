import useSWR from 'swr'
import { useAuthStore } from '@/hooks/use-auth'
import { newestFirst, validateBlogsIndex } from '@/lib/blog-index-data'
import type { BlogIndexItem } from '@/app/blog/types'

export type { BlogIndexItem } from '@/app/blog/types'

// 改进 fetcher，抛出状态码以便处理 404
// 服务器返回 max-age=0 + ETag，默认缓存策略每次都会校验，内容没变时只走 304
const fetcher = async (url: string) => {
	const res = await fetch(url)
	if (!res.ok) {
		const error: any = new Error('Fetch failed')
		error.status = res.status
		throw error
	}
	return validateBlogsIndex(await res.json()).sort(newestFirst)
}

export function useBlogIndex() {
	const { isAuth } = useAuthStore()
	const { data, error, isLoading } = useSWR<BlogIndexItem[]>('/blogs/index.json', fetcher, {
		revalidateOnFocus: false,
		revalidateOnReconnect: true
	})

	let result = data || []
	if (!isAuth) {
		result = result.filter(item => !item.hidden)
	}

	return {
		items: result,
		loading: isLoading,
		error
	}
}

export function useLatestBlog() {
	const { items, loading, error } = useBlogIndex()

	return {
		blog: items[0] ?? null,
		loading,
		error
	}
}
