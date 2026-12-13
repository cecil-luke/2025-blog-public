import { toast } from 'sonner'
import { GITHUB_CONFIG } from '@/consts'
import { getAuthToken } from '@/lib/auth'
import { readBlogsIndex, serializeBlogsIndex } from '@/lib/blog-index'
import { INDEX_PATH } from '@/lib/blog-index-data'
import {
	createCommit,
	createTree,
	getRef,
	listRepoFilesRecursive,
	readTextFileFromRepo,
	type TreeItem,
	updateRef,
	withGitFastForwardRetry
} from '@/lib/github-client'
import { getChanges, mergeBlogEdits, type BlogEdits } from './blog-edits'

const { OWNER, REPO, BRANCH } = GITHUB_CONFIG
const REF = `heads/${BRANCH}`
const CATEGORIES_PATH = 'public/blogs/categories.json'

function parseFile(text: string | null, path: string): unknown {
	if (text === null) throw new Error(`${path} 不存在或无权读取（404）`)
	if (!text.trim()) throw new Error(`${path} 内容为空`)
	try {
		return JSON.parse(text)
	} catch {
		throw new Error(`${path} 格式损坏`)
	}
}

function parseCategories(text: string | null) {
	const data = parseFile(text, CATEGORIES_PATH)
	if (!data || typeof data !== 'object') throw new Error(`${CATEGORIES_PATH} 格式错误`)
	const categories = Array.isArray(data) ? data : 'categories' in data && data.categories
	if (!Array.isArray(categories) || categories.some(name => typeof name !== 'string' || !name.trim()) || new Set(categories).size !== categories.length) {
		throw new Error(`${CATEGORIES_PATH} 分类格式错误或重复`)
	}
	return {
		categories,
		serialize: (next: string[]) => JSON.stringify(Array.isArray(data) ? next : { ...data, categories: next }, null, 2)
	}
}

function parseConfig(text: string | null, path: string) {
	const config = parseFile(text, path)
	if (!config || typeof config !== 'object' || Array.isArray(config) || ('category' in config && typeof config.category !== 'string')) {
		throw new Error(`${path} 配置格式错误`)
	}
	return config
}

function writeFile(path: string, content: string): TreeItem {
	return { path, mode: '100644', type: 'blob', content }
}

export async function saveBlogEdits(edits: BlogEdits): Promise<boolean> {
	const changes = getChanges(edits)
	const { removals, assignments, categoriesChanged } = changes
	if (!removals.length && !assignments.size && !categoriesChanged) {
		toast.info('没有需要保存的改动')
		return false
	}
	if (removals.length) {
		const names = removals.map(item => `《${item.title}》（${item.slug}）`).join('\n')
		if (!window.confirm(`确认删除以下 ${removals.length} 篇文章及目录内的所有文件并保存？\n${names}`)) return false
	}

	const token = await getAuthToken()
	toast.info('正在核对仓库中的最新文章和分类...')
	// 每次重试都从同一提交读取完整数据，再应用最初确认过的改动。
	await withGitFastForwardRetry(async () => {
		const { sha } = await getRef(token, OWNER, REPO, REF)
		const read = (path: string) => readTextFileFromRepo(token, OWNER, REPO, path, sha)
		const [items, categoryFile] = await Promise.all([readBlogsIndex(token, OWNER, REPO, sha), read(CATEGORIES_PATH).then(parseCategories)])
		const merged = mergeBlogEdits(edits, changes, { items, categories: categoryFile.categories })
		const tree: TreeItem[] = []

		for (const [slug, snapshot] of edits.deleted) {
			const base = `public/blogs/${slug}`
			const configPath = `${base}/config.json`
			const [files, markdown, config] = await Promise.all([
				listRepoFilesRecursive(token, OWNER, REPO, base, sha),
				read(`${base}/index.md`),
				read(configPath).then(text => parseConfig(text, configPath))
			])
			if (!files.includes(`${base}/index.md`) || !files.includes(configPath) || files.some(path => !path.startsWith(`${base}/`))) {
				throw new Error(`文章「${slug}」目录异常，已停止删除`)
			}
			if (markdown !== snapshot.markdown || JSON.stringify(config) !== JSON.stringify(snapshot.config)) {
				throw new Error(`待删除文章「${slug}」正文或配置已变更，请刷新后重试`)
			}
			for (const path of files) tree.push({ path, mode: '100644', type: 'blob', sha: null })
		}

		for (const [slug, { before, category }] of assignments) {
			const path = `public/blogs/${slug}/config.json`
			const config = parseConfig(await read(path), path)
			// 旧文可能只在索引中设置了分类，不能把缺少 category 当成冲突。
			if ('category' in config && config.category !== before && config.category !== category) {
				throw new Error(`文章「${slug}」配置中的分类已变更，请刷新后重试`)
			}
			tree.push(writeFile(path, JSON.stringify({ ...config, category }, null, 2)))
		}
		if (removals.length || assignments.size) tree.push(writeFile(INDEX_PATH, serializeBlogsIndex(merged.items)))
		if (categoriesChanged) tree.push(writeFile(CATEGORIES_PATH, categoryFile.serialize(merged.categories)))

		const { sha: treeSha } = await createTree(token, OWNER, REPO, tree, sha)
		const message = removals.length ? `更新文章列表，删除：${removals.map(item => item.slug).join(', ')}` : '更新文章分类'
		const commit = await createCommit(token, OWNER, REPO, message, treeSha, [sha])
		await updateRef(token, OWNER, REPO, REF, commit.sha)
	})

	toast.success('保存成功！请等待页面部署后刷新')
	return true
}
