'use client'

import { motion, AnimatePresence } from 'motion/react'
import { Sun, Moon, Monitor } from 'lucide-react'
import { useTheme, type ThemeMode } from '@/hooks/use-theme'
import { cn } from '@/lib/utils'

const MODE_INFO: Record<ThemeMode, { icon: typeof Sun; label: string }> = {
	light: { icon: Sun, label: '亮色' },
	dark: { icon: Moon, label: '暗色' },
	auto: { icon: Monitor, label: '跟随系统' }
}

type Variant = 'desktop' | 'mobile'

export function ThemeToggle({ variant = 'desktop' }: { variant?: Variant }) {
	const { ready, mode, toggle } = useTheme()
	if (!ready) return null

	const info = MODE_INFO[mode]
	const Icon = info.icon
	const mobile = variant === 'mobile'

	return (
		<button
			type='button'
			aria-label={'切换主题（当前：' + info.label + '）'}
			title={'当前：' + info.label + '，点击切换'}
			onClick={toggle}
			className={cn(
				'fixed right-6 z-50 flex items-center justify-center backdrop-blur-sm transition-colors',
				mobile
					? 'bg-brand/20 hover:bg-brand/30 size-12 rounded-full shadow-md'
					: 'bg-card text-secondary hover:text-brand top-[4.75rem] size-10 rounded-xl border shadow-sm max-sm:hidden'
			)}
			style={mobile ? { bottom: 'calc(18.5rem + env(safe-area-inset-bottom))' } : undefined}>
			<AnimatePresence mode='wait'>
				<motion.div
					key={mode}
					initial={{ rotate: -90, opacity: 0 }}
					animate={{ rotate: 0, opacity: 1 }}
					exit={{ rotate: 90, opacity: 0 }}
					transition={{ duration: 0.2 }}>
					<Icon className={mobile ? 'text-primary size-5' : 'size-4'} />
				</motion.div>
			</AnimatePresence>
		</button>
	)
}
