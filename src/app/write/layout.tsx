import type { Metadata } from 'next'
import { sectionTitle } from '@/lib/metadata'

export const metadata: Metadata = {
	title: sectionTitle('写文章'),
	robots: { index: false, follow: false }
}

export default function Layout({ children }: { children: React.ReactNode }) {
	return children
}
