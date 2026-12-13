'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import dayjs from 'dayjs'
import weekOfYear from 'dayjs/plugin/weekOfYear'
import { motion } from 'motion/react'

dayjs.extend(weekOfYear)
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { INIT_DELAY } from '@/consts'
import ShortLineSVG from '@/svgs/short-line.svg'
import { useBlogIndex, type BlogIndexItem } from '@/hooks/use-blog-index'
import { useCategories } from '@/hooks/use-categories'
import { useReadArticles } from '@/hooks/use-read-articles'
import { useAuthStore } from '@/hooks/use-auth'
import { useConfigStore } from '@/app/(home)/stores/config-store'
import { blogDate } from '@/lib/blog-date'
import { readFileAsText } from '@/lib/file-utils'
import { loadBlog, type LoadedBlog } from '@/lib/load-blog'
import { cn } from '@/lib/utils'
import type { BlogSnapshot } from './services/blog-edits'
import { saveBlogEdits } from './services/save-blog-edits'
import { Check, Search } from 'lucide-react'
import { BlogCoverHoverPreview, useBlogCoverHover } from './components/blog-cover-hover'
import { CategoryModal } from './components/category-modal'

type DisplayMode = 'day' | 'week' | 'month' | 'year' | 'category'

const DISPLAY_MODES: DisplayMode[] = ['day', 'week', 'month', 'year', 'category']

function isDisplayMode(value: string | null): value is DisplayMode {
	return value !== null && (DISPLAY_MODES as string[]).includes(value)
}

function BlogArchive() {
	const { items, loading, error } = useBlogIndex()
	const { categories: categoriesFromServer, loading: categoriesLoading, error: categoriesError } = useCategories()
	const { isRead } = useReadArticles()
	const { isAuth, setPrivateKey } = useAuthStore()
	const { siteContent } = useConfigStore()
	const hideEditButton = siteContent.hideEditButton ?? false
	const enableCategories = siteContent.enableCategories ?? false

	const keyInputRef = useRef<HTMLInputElement>(null)
	const [snapshot, setSnapshot] = useState<BlogSnapshot | null>(null)
	const editMode = snapshot !== null
	const [editableItems, setEditableItems] = useState<BlogIndexItem[]>([])
	const [selectedSlugs, setSelectedSlugs] = useState<Set<string>>(new Set())
	const [deleted, setDeleted] = useState<Map<string, LoadedBlog>>(new Map())
	const [progress, setProgress] = useState('')
	const busy = !!progress
	const router = useRouter()
	const searchParams = useSearchParams()
	// 默认按月分组：组头带年份和月份，一眼看出文章时期；按年分组时一年文章过多、看不出时期
	// 初始模式从 URL ?mode= 读取：后退/前进/刷新时组件重建，靠 URL 还原分组状态
	const [displayMode, setDisplayMode] = useState<DisplayMode>(() => {
		const mode = searchParams.get('mode')
		return isDisplayMode(mode) ? mode : 'month'
	})
	// 切换分组时同步写入 URL（?mode=），使浏览器后退/前进能还原到原分组；月为默认值，URL 保持干净
	const changeDisplayMode = useCallback(
		(mode: DisplayMode) => {
			setDisplayMode(mode)
			router.replace(mode === 'month' ? '/blog' : `/blog?mode=${mode}`, { scroll: false })
		},
		[router]
	)
	const [categoryModalOpen, setCategoryModalOpen] = useState(false)
	const [editableCategories, setCategoryList] = useState<string[]>([])
	const categoryList = editMode ? editableCategories : categoriesFromServer
	const [newCategory, setNewCategory] = useState('')

	const { cancelCoverPreview, onCoverLinkMouseEnter, hoverCoverPreview, mousePosition } = useBlogCoverHover(editMode)

	const displayItems = editMode ? editableItems : items

	const { groupedItems, groupKeys, getGroupLabel } = useMemo(() => {
		const grouped = displayItems.reduce(
			(acc, item) => {
				let key: string
				let label: string
				const date = blogDate(item.date)

				switch (displayMode) {
					case 'category':
						key = item.category || '未分类'
						label = key
						break
					case 'day':
						key = date.format('YYYY-MM-DD')
						label = date.format('YYYY年MM月DD日')
						break
					case 'week':
						const week = date.week()
						key = `${date.format('YYYY')}-W${week.toString().padStart(2, '0')}`
						label = `${date.format('YYYY')}年第${week}周`
						break
					case 'month':
						key = date.format('YYYY-MM')
						label = date.format('YYYY年MM月')
						break
					case 'year':
					default:
						key = date.format('YYYY')
						label = date.format('YYYY年')
						break
				}

				if (!acc[key]) {
					acc[key] = { items: [], label }
				}
				acc[key].items.push(item)
				return acc
			},
			Object.create(null) as Record<string, { items: BlogIndexItem[]; label: string }>
		)

		const keys = Object.keys(grouped).sort((a, b) => {
			if (displayMode === 'category') {
				const categoryOrder = new Map(categoryList.map((c, index) => [c, index]))
				const aOrder = categoryOrder.has(a) ? categoryOrder.get(a)! : Number.MAX_SAFE_INTEGER
				const bOrder = categoryOrder.has(b) ? categoryOrder.get(b)! : Number.MAX_SAFE_INTEGER
				if (aOrder !== bOrder) return aOrder - bOrder
				return a.localeCompare(b)
			}
			// 按时间倒序排序
			if (displayMode === 'week') {
				// 周格式：YYYY-WW
				const [yearA, weekA] = a.split('-W').map(Number)
				const [yearB, weekB] = b.split('-W').map(Number)
				if (yearA !== yearB) return yearB - yearA
				return weekB - weekA
			}
			return b.localeCompare(a)
		})

		return {
			groupedItems: grouped,
			groupKeys: keys,
			getGroupLabel: (key: string) => grouped[key]?.label || key
		}
	}, [displayItems, displayMode, categoryList])

	const selectedCount = selectedSlugs.size
	const buttonText = isAuth ? '保存' : '导入密钥'

	const startEditing = useCallback(() => {
		if (loading || categoriesLoading) return
		if (error || categoriesError) {
			toast.error('文章索引或分类读取失败，请刷新后重试')
			return
		}
		// 编辑期间使用进入时可见的数据；导入密钥和 SWR 刷新都不改变比较基准。
		setSnapshot({ items, categories: categoriesFromServer })
		setEditableItems(items)
		setCategoryList(categoriesFromServer)
	}, [loading, categoriesLoading, error, categoriesError, items, categoriesFromServer])

	const toggleSelect = useCallback((slug: string) => {
		setSelectedSlugs(prev => {
			const next = new Set(prev)
			if (next.has(slug)) {
				next.delete(slug)
			} else {
				next.add(slug)
			}
			return next
		})
	}, [])

	// 全选所有文章
	const handleSelectAll = useCallback(() => {
		setSelectedSlugs(new Set(editableItems.map(item => item.slug)))
	}, [editableItems])

	// 全选/取消全选某个时间维度分组
	const handleSelectGroup = useCallback(
		(groupKey: string) => {
			const group = groupedItems[groupKey]
			if (!group) return

			// 检查该分组是否所有文章都已选中
			const allSelected = group.items.every(item => selectedSlugs.has(item.slug))

			setSelectedSlugs(prev => {
				const next = new Set(prev)
				if (allSelected) {
					// 如果已全选，则取消该分组的选择
					group.items.forEach(item => {
						next.delete(item.slug)
					})
				} else {
					// 如果未全选，则全选该分组
					group.items.forEach(item => {
						next.add(item.slug)
					})
				}
				return next
			})
		},
		[groupedItems, selectedSlugs]
	)

	// 取消全选
	const handleDeselectAll = useCallback(() => {
		setSelectedSlugs(new Set())
	}, [])

	const handleItemClick = useCallback(
		(event: React.MouseEvent, slug: string) => {
			if (!editMode) return
			event.preventDefault()
			event.stopPropagation()
			if (!busy) toggleSelect(slug)
		},
		[editMode, busy, toggleSelect]
	)

	const handleDeleteSelected = useCallback(async () => {
		if (!selectedSlugs.size) return
		try {
			setProgress('核对中...')
			const articles = await Promise.all(Array.from(selectedSlugs, slug => loadBlog(slug)))
			setDeleted(prev => {
				const next = new Map(prev)
				for (const article of articles) next.set(article.slug, article)
				return next
			})
			setEditableItems(prev => prev.filter(item => !selectedSlugs.has(item.slug)))
			setSelectedSlugs(new Set())
		} catch {
			toast.error('待删除文章读取失败，请刷新后重试')
		} finally {
			setProgress('')
		}
	}, [selectedSlugs])

	const handleAssignCategory = useCallback((slug: string, category?: string) => {
		setEditableItems(prev =>
			prev.map(item => {
				if (item.slug !== slug) return item
				const nextCategory = category?.trim()
				if (!nextCategory) return { ...item, category: undefined }
				return { ...item, category: nextCategory }
			})
		)
	}, [])

	const handleAddCategory = useCallback(() => {
		const value = newCategory.trim()
		if (!value) {
			toast.info('请输入分类名称')
			return
		}
		setCategoryList(prev => (prev.includes(value) ? prev : [...prev, value]))
		setNewCategory('')
	}, [newCategory])

	const handleRemoveCategory = useCallback((category: string) => {
		setCategoryList(prev => prev.filter(item => item !== category))
		setEditableItems(prev => prev.map(item => (item.category === category ? { ...item, category: undefined } : item)))
	}, [])

	const handleReorderCategories = useCallback((nextList: string[]) => {
		setCategoryList(nextList)
	}, [])

	const finishEditing = useCallback(() => {
		setSnapshot(null)
		setDeleted(new Map())
		setSelectedSlugs(new Set())
		setCategoryModalOpen(false)
		setNewCategory('')
	}, [])

	const handleSave = useCallback(async () => {
		if (!snapshot) return
		try {
			setProgress('保存中...')
			const saved = await saveBlogEdits({ original: snapshot, items: editableItems, categories: editableCategories, deleted })
			if (saved) finishEditing()
		} catch (error) {
			console.error(error)
			toast.error(error instanceof Error ? error.message : '保存失败')
		} finally {
			setProgress('')
		}
	}, [snapshot, editableItems, editableCategories, deleted, finishEditing])

	const handleSaveClick = useCallback(() => {
		if (!isAuth) {
			keyInputRef.current?.click()
			return
		}
		void handleSave()
	}, [handleSave, isAuth])

	const handlePrivateKeySelection = useCallback(
		async (file: File) => {
			try {
				const pem = await readFileAsText(file)
				setPrivateKey(pem)
				toast.success('密钥导入成功，请再次点击保存')
			} catch (error) {
				console.error(error)
				toast.error('读取密钥失败')
			}
		},
		[setPrivateKey]
	)

	const handleSearchClick = useCallback(() => {
		window.dispatchEvent(new CustomEvent('dsh-toggle-search-palette'))
	}, [])

	useEffect(() => {
		const handleKeyDown = (e: KeyboardEvent) => {
			if (!editMode && (e.ctrlKey || e.metaKey) && e.key === ',') {
				e.preventDefault()
				startEditing()
			}
		}

		window.addEventListener('keydown', handleKeyDown)
		return () => {
			window.removeEventListener('keydown', handleKeyDown)
		}
	}, [editMode, startEditing])

	return (
		<>
			<input
				ref={keyInputRef}
				type='file'
				accept='.pem'
				className='hidden'
				onChange={async e => {
					const f = e.target.files?.[0]
					if (f) await handlePrivateKeySelection(f)
					if (e.currentTarget) e.currentTarget.value = ''
				}}
			/>

			<div className='flex flex-col items-center justify-center gap-6 px-6 pt-24 max-sm:pt-24'>
				{displayItems.length > 0 && (
					<div className='flex items-center gap-3 max-sm:hidden'>
						<motion.div
							initial={{ opacity: 0, scale: 0.6 }}
							animate={{ opacity: 1, scale: 1 }}
							className='card btn-rounded relative flex items-center gap-1 p-1'>
							{[
								{ value: 'day', label: '日' },
								{ value: 'week', label: '周' },
								{ value: 'month', label: '月' },
								{ value: 'year', label: '年' },
								...(enableCategories ? ([{ value: 'category', label: '分类' }] as const) : [])
							].map(option => (
								<motion.button
									key={option.value}
									whileHover={{ scale: 1.05 }}
									whileTap={{ scale: 0.95 }}
									onClick={() => changeDisplayMode(option.value as DisplayMode)}
									className={cn(
										'btn-rounded px-3 py-1.5 text-xs font-medium transition-all',
										displayMode === option.value ? 'bg-brand text-white shadow-sm' : 'text-secondary hover:text-brand hover:bg-white/60'
									)}>
									{option.label}
								</motion.button>
							))}
						</motion.div>

						<motion.button
							initial={{ opacity: 0, scale: 0.6 }}
							animate={{ opacity: 1, scale: 1 }}
							whileHover={{ scale: 1.05 }}
							whileTap={{ scale: 0.95 }}
							onClick={handleSearchClick}
							className='btn-rounded bg-card text-secondary hover:text-brand relative flex items-center gap-2 border px-3 py-2 text-xs font-medium transition-all'>
							<Search className='size-3.5' />
							<span>搜索</span>
							<kbd className='rounded border bg-white/60 px-1.5 py-0.5 text-[10px] font-normal'>
								{typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl+K'}
							</kbd>
						</motion.button>
					</div>
				)}

				{groupKeys.map((groupKey, index) => {
					const group = groupedItems[groupKey]
					if (!group) return null

					return (
						<motion.div
							onMouseLeave={cancelCoverPreview}
							key={groupKey}
							initial={{ opacity: 0, scale: 0.95 }}
							whileInView={{ opacity: 1, scale: 1 }}
							transition={{ delay: INIT_DELAY / 2 }}
							className='card relative w-full max-w-[840px] space-y-6'>
							<div className='mb-3 flex items-center justify-between gap-3 text-base'>
								<div className='flex items-center gap-3'>
									<div className='font-medium'>{getGroupLabel(groupKey)}</div>
									<div className='h-2 w-2 rounded-full bg-[#D9D9D9]'></div>
									<div className='text-secondary text-sm'>{group.items.length} 篇文章</div>
								</div>
								{editMode &&
									(() => {
										const groupAllSelected = group.items.every(item => selectedSlugs.has(item.slug))
										return (
											<motion.button
												whileHover={{ scale: 1.05 }}
												whileTap={{ scale: 0.95 }}
												onClick={() => handleSelectGroup(groupKey)}
												disabled={busy}
												className={cn(
													'rounded-lg border px-3 py-1 text-xs transition-colors',
													groupAllSelected
														? 'border-brand/40 bg-brand/10 text-brand hover:bg-brand/20'
														: 'text-secondary hover:border-brand/40 hover:text-brand border-transparent bg-white/60 hover:bg-white/80'
												)}>
												{groupAllSelected ? '取消全选' : '全选该分组'}
											</motion.button>
										)
									})()}
							</div>
							<div>
								{group.items.map(it => {
									const hasRead = isRead(it.slug)
									const isSelected = selectedSlugs.has(it.slug)
									return (
										<Link
											onMouseEnter={() => onCoverLinkMouseEnter(it.cover)}
											onMouseLeave={cancelCoverPreview}
											href={`/blog/${it.slug}`}
											key={it.slug}
											onClick={event => handleItemClick(event, it.slug)}
											className={cn(
												'group flex min-h-10 items-center gap-3 py-3 transition-all',
												editMode
													? cn(
															'rounded-lg border px-3',
															isSelected ? 'border-brand/60 bg-brand/5' : 'hover:border-brand/40 border-transparent hover:bg-white/60'
														)
													: 'cursor-pointer'
											)}>
											{editMode && (
												<span
													className={cn(
														'flex h-4 w-4 items-center justify-center rounded-full border text-[10px] font-semibold',
														isSelected ? 'border-brand bg-brand text-white' : 'border-[#D9D9D9] text-transparent'
													)}>
													<Check />
												</span>
											)}
											{/* 分类模式的组头是分类名、不带年份，行内需显示完整日期；时间分组模式的组头已带年份，行内只显示 MM-DD
												min-w + whitespace-nowrap 防长日期折行（数字为比例宽度时固定宽度会挤断），tabular-nums 保证各日期等宽对齐 */}
											<span
												className={cn(
													'text-secondary shrink-0 text-sm font-medium whitespace-nowrap tabular-nums',
													displayMode === 'category' ? 'min-w-[84px]' : 'min-w-[44px]'
												)}>
												{blogDate(it.date).format(displayMode === 'category' ? 'YYYY-MM-DD' : 'MM-DD')}
											</span>

											<div className='relative flex h-2 w-2 items-center justify-center'>
												<div className='bg-secondary group-hover:bg-brand h-[5px] w-[5px] rounded-full transition-all group-hover:h-4'></div>
												<ShortLineSVG className='absolute bottom-4' />
											</div>
											<div
												className={cn(
													'flex-1 truncate text-sm font-medium transition-all',
													editMode ? null : 'group-hover:text-brand group-hover:translate-x-2'
												)}>
												{it.title || it.slug}
												{hasRead && <span className='text-secondary ml-2 text-xs'>[已阅读]</span>}
											</div>
											<div className='flex flex-wrap items-center gap-2 max-sm:hidden'>
												{(it.tags || []).map(t => (
													<span key={t} className='text-secondary text-sm'>
														#{t}
													</span>
												))}
											</div>
										</Link>
									)
								})}
							</div>
						</motion.div>
					)
				})}
				{displayItems.length > 0 && (
					<div className='text-center'>
						<motion.button
							initial={{ opacity: 0, scale: 0.6 }}
							animate={{ opacity: 1, scale: 1 }}
							whileHover={{ scale: 1.05 }}
							whileTap={{ scale: 0.95 }}
							onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
							className='card text-secondary static inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs'>
							已经到最底部啦～点击返回到最顶部！
						</motion.button>
					</div>
				)}
			</div>

			<div className='pt-12'>
				{!editMode && error && <div className='text-secondary py-6 text-center text-sm'>文章索引读取失败，请刷新后重试</div>}
				{!editMode && !error && !loading && !items.length && <div className='text-secondary py-6 text-center text-sm'>暂无文章</div>}
				{!editMode && loading && <div className='text-secondary py-6 text-center text-sm'>加载中...</div>}
			</div>

			<motion.div
				initial={{ opacity: 0, scale: 0.6 }}
				animate={{ opacity: 1, scale: 1 }}
				className='absolute top-4 right-6 flex items-center gap-3 max-sm:hidden'>
				{editMode ? (
					<>
						{deleted.size > 0 && <span className='text-sm text-red-600'>待删除 {deleted.size} 篇</span>}
						{enableCategories && (
							<motion.button
								whileHover={{ scale: 1.05 }}
								whileTap={{ scale: 0.95 }}
								onClick={() => setCategoryModalOpen(true)}
								disabled={busy}
								className='rounded-xl border bg-white/60 px-4 py-2 text-sm transition-colors hover:bg-white/80'>
								分类
							</motion.button>
						)}
						<motion.button
							whileHover={{ scale: 1.05 }}
							whileTap={{ scale: 0.95 }}
							onClick={finishEditing}
							disabled={busy}
							className='rounded-xl border bg-white/60 px-6 py-2 text-sm'>
							取消
						</motion.button>
						<motion.button
							whileHover={{ scale: 1.05 }}
							whileTap={{ scale: 0.95 }}
							onClick={selectedCount === editableItems.length ? handleDeselectAll : handleSelectAll}
							disabled={busy}
							className='rounded-xl border bg-white/60 px-4 py-2 text-sm transition-colors hover:bg-white/80'>
							{selectedCount === editableItems.length ? '取消全选' : '全选'}
						</motion.button>
						<motion.button
							whileHover={{ scale: 1.05 }}
							whileTap={{ scale: 0.95 }}
							onClick={handleDeleteSelected}
							disabled={busy || selectedCount === 0}
							className='rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-600 transition-colors disabled:opacity-60'>
							删除(已选:{selectedCount}篇)
						</motion.button>
						<motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }} onClick={handleSaveClick} disabled={busy} className='brand-btn px-6'>
							{progress || buttonText}
						</motion.button>
					</>
				) : (
					!hideEditButton && (
						<motion.button
							whileHover={{ scale: 1.05 }}
							whileTap={{ scale: 0.95 }}
							onClick={startEditing}
							disabled={loading || categoriesLoading}
							className='bg-card rounded-xl border px-6 py-2 text-sm backdrop-blur-sm transition-colors hover:bg-white/80'>
							编辑
						</motion.button>
					)
				)}
			</motion.div>

			<BlogCoverHoverPreview preview={hoverCoverPreview} position={mousePosition} />

			<CategoryModal
				open={categoryModalOpen}
				onClose={() => setCategoryModalOpen(false)}
				categoryList={categoryList}
				newCategory={newCategory}
				onNewCategoryChange={setNewCategory}
				onAddCategory={handleAddCategory}
				onRemoveCategory={handleRemoveCategory}
				onReorderCategories={handleReorderCategories}
				editableItems={editableItems}
				onAssignCategory={handleAssignCategory}
			/>
		</>
	)
}

// useSearchParams 需要 Suspense 包裹（Next 构建要求）；fallback 与页面加载态一致，避免首帧空白
export default function BlogPage() {
	return (
		<Suspense fallback={<div className='text-secondary py-6 text-center text-sm'>加载中...</div>}>
			<BlogArchive />
		</Suspense>
	)
}
