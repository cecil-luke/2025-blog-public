import { NextConfig } from 'next'

const nextConfig: NextConfig = {
	distDir: process.env.NEXT_DIST_DIR || '.next',
	devIndicators: false,
	reactStrictMode: false,
	reactCompiler: true,
	transpilePackages: ['@lukias/l2d-cubism2'],
	experimental: {
		scrollRestoration: false
	},
	turbopack: {
		rules: {
			'*.svg': {
				loaders: ['@svgr/webpack'],
				as: '*.js'
			}
		}
	},
	webpack: config => {
		config.module.rules.push({
			test: /\.svg$/i,
			use: [{ loader: '@svgr/webpack', options: { svgo: false } }]
		})

		return config
	},

	async redirects() {
		return [
			{
				source: '/zh',
				destination: '/',
				permanent: true
			},
			{
				source: '/en',
				destination: '/',
				permanent: true
			}
		]
	}
}

export default nextConfig
