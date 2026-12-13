import type { Metadata } from 'next'
import { sectionTitle } from '@/lib/metadata'

export const metadata: Metadata = { title: sectionTitle('推荐分享') }

export default function Layout({ children }: { children: React.ReactNode }) {
	return children
}
