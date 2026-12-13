import { toBase64Utf8, getRef, createTree, createCommit, updateRef, createBlob, type TreeItem } from '@/lib/github-client'
import { fileToBase64NoPrefix, hashFileSHA256 } from '@/lib/file-utils'
import { findSlugConflict, readBlogsIndex, serializeBlogsIndex, upsertBlogIndexItem } from '@/lib/blog-index'
import { getAuthToken } from '@/lib/auth'
import { validateSlug } from '@/lib/slug'
import { GITHUB_CONFIG } from '@/consts'
import type { ImageItem } from '../types'
import { getFileExt } from '@/lib/utils'
import { toast } from 'sonner'
import { formatDateTimeLocal, toBlogDateTime } from '@/lib/blog-date'

export type PushBlogParams = {
	form: {
		slug: string
		title: string
		md: string
		tags: string[]
		date?: string
		summary?: string
		hidden?: boolean
		category?: string
	}
	cover?: ImageItem | null
	images?: ImageItem[]
	mode?: 'create' | 'edit'
	originalSlug?: string | null
	signal?: AbortSignal
	/** 进度提示复用同一个 toast，调用方用同一个 id 显示最终结果 */
	toastId?: string | number
}

export async function pushBlog(params: PushBlogParams): Promise<void> {
	const { form, cover, images, mode = 'create', originalSlug, toastId, signal } = params
	const progress = (message: string) => {
		signal?.throwIfAborted()
		toast.loading(message, { id: toastId })
	}

	if (mode === 'edit') {
		if (!form?.slug) throw new Error('需要 slug')
		if (originalSlug && originalSlug !== form.slug) {
			throw new Error('编辑模式下不支持修改 slug，请保持原 slug 不变')
		}
	} else {
		const slugError = validateSlug(form?.slug || '')
		if (slugError) throw new Error(slugError)
	}
	if (!form.title?.trim()) throw new Error('请填写标题')

	const dateStr = toBlogDateTime(form.date || formatDateTimeLocal())
	progress('正在连接 GitHub...')
	const token = await getAuthToken()
	signal?.throwIfAborted()
	const refData = await getRef(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, `heads/${GITHUB_CONFIG.BRANCH}`)
	signal?.throwIfAborted()
	const latestCommitSha = refData.sha

	// 先读索引：新建时 slug 撞了已有文章就立刻停下，免得白传图片、更别覆盖旧文
	const blogsIndex = await readBlogsIndex(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, latestCommitSha)
	signal?.throwIfAborted()
	if (mode === 'create') {
		const conflict = findSlugConflict(blogsIndex, form.slug)
		if (conflict) throw new Error(`slug「${form.slug}」已被文章《${conflict.title || conflict.slug}》使用，请换一个`)
	}

	const basePath = `public/blogs/${form.slug}`
	const commitMessage = mode === 'edit' ? `更新文章: ${form.slug}` : `新增文章: ${form.slug}`

	// collect all local images (content + cover)
	const allLocalImages: Array<{ img: Extract<ImageItem, { type: 'file' }>; id: string }> = []

	// add content images
	for (const img of images || []) {
		if (img.type === 'file') {
			allLocalImages.push({ img, id: img.id })
		}
	}

	// add cover if local
	if (cover?.type === 'file') {
		allLocalImages.push({ img: cover, id: cover.id })
	}

	const uploadedHashes = new Set<string>()
	let mdToUpload = form.md
	let coverPath: string | undefined

	// prepare tree items for all files
	const treeItems: TreeItem[] = []

	// process all images
	if (allLocalImages.length > 0) {
		let uploaded = 0
		for (const { img, id } of allLocalImages) {
			const hash = img.hash || (await hashFileSHA256(img.file))
			const ext = getFileExt(img.file.name)
			const filename = `${hash}${ext}`
			const publicPath = `/blogs/${form.slug}/${filename}`

			if (!uploadedHashes.has(hash)) {
				uploaded++
				progress(`正在上传图片 ${uploaded}/${allLocalImages.length}...`)
				const path = `${basePath}/${filename}`
				const contentBase64 = await fileToBase64NoPrefix(img.file)
				signal?.throwIfAborted()
				// create blob for image
				const blobData = await createBlob(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, contentBase64, 'base64')
				treeItems.push({
					path,
					mode: '100644',
					type: 'blob',
					sha: blobData.sha
				})
				uploadedHashes.add(hash)
			}

			// replace placeholder in markdown
			const placeholder = `local-image:${id}`
			mdToUpload = mdToUpload.split(`(${placeholder})`).join(`(${publicPath})`)

			// set cover path if this is the cover
			if (cover?.type === 'file' && cover.id === id) {
				coverPath = publicPath
			}
		}
	}

	// handle external cover URL
	if (cover?.type === 'url') {
		coverPath = cover.url
	}

	progress('正在提交文章...')

	// create blob for index.md
	const mdBlob = await createBlob(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, toBase64Utf8(mdToUpload), 'base64')
	treeItems.push({
		path: `${basePath}/index.md`,
		mode: '100644',
		type: 'blob',
		sha: mdBlob.sha
	})

	// 编辑器里的空分类不覆盖索引里已有的分类（部分旧文只在索引中有分类）。
	const category = form.category?.trim() || blogsIndex.find(item => item.slug === form.slug)?.category

	// create blob for config.json
	const config = {
		title: form.title,
		tags: form.tags,
		date: dateStr,
		summary: form.summary,
		cover: coverPath,
		hidden: form.hidden,
		...(category ? { category } : {})
	}

	signal?.throwIfAborted()
	const configBlob = await createBlob(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, toBase64Utf8(JSON.stringify(config, null, 2)), 'base64')
	treeItems.push({
		path: `${basePath}/config.json`,
		mode: '100644',
		type: 'blob',
		sha: configBlob.sha
	})

	const indexJson = serializeBlogsIndex(
		upsertBlogIndexItem(blogsIndex, {
			slug: form.slug,
			title: form.title,
			tags: form.tags,
			date: dateStr,
			summary: form.summary,
			cover: coverPath,
			hidden: form.hidden,
			...(category ? { category } : {})
		})
	)
	signal?.throwIfAborted()
	const indexBlob = await createBlob(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, toBase64Utf8(indexJson), 'base64')
	treeItems.push({
		path: 'public/blogs/index.json',
		mode: '100644',
		type: 'blob',
		sha: indexBlob.sha
	})

	signal?.throwIfAborted()
	const treeData = await createTree(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, treeItems, latestCommitSha)
	signal?.throwIfAborted()
	const commitData = await createCommit(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, commitMessage, treeData.sha, [latestCommitSha])
	signal?.throwIfAborted()
	await updateRef(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, `heads/${GITHUB_CONFIG.BRANCH}`, commitData.sha)
}
