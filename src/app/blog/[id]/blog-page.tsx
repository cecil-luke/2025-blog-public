'use client'

import { useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { motion } from 'motion/react'
import { useReadArticles } from '@/hooks/use-read-articles'
import { useConfigStore } from '@/app/(home)/stores/config-store'
import { ReadingProgress } from '@/components/reading-progress'

const LiquidGrass = dynamic(() => import('@/components/liquid-grass'), { ssr: false })

export default function BlogInteractions({ slug }: { slug: string }) {
	const router = useRouter()
	const markAsRead = useReadArticles(state => state.markAsRead)
	const hideEditButton = useConfigStore(state => state.siteContent.hideEditButton)

	useEffect(() => {
		if (!window.location.hash) window.scrollTo({ top: 0, behavior: 'auto' })
		markAsRead(slug)
	}, [slug, markAsRead])

	const handleEdit = useCallback(() => {
		router.push(`/write/${slug}`)
	}, [router, slug])

	useEffect(() => {
		const handleKeyDown = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && e.key === ',') {
				e.preventDefault()
				handleEdit()
			}
		}

		window.addEventListener('keydown', handleKeyDown)
		return () => {
			window.removeEventListener('keydown', handleKeyDown)
		}
	}, [handleEdit])

	return (
		<>
			<ReadingProgress />

			{!hideEditButton && (
				<motion.button
					initial={{ opacity: 0, scale: 0.6 }}
					animate={{ opacity: 1, scale: 1 }}
					whileHover={{ scale: 1.05 }}
					whileTap={{ scale: 0.95 }}
					onClick={handleEdit}
					className='bg-card absolute top-4 right-6 z-10 rounded-xl border px-6 py-2 text-sm backdrop-blur-sm transition-colors max-sm:hidden'>
					编辑
				</motion.button>
			)}

			{slug === 'liquid-grass' && <LiquidGrass />}
		</>
	)
}
