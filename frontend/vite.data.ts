import { cpSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

const PUBLISHED = resolve(__dirname, '../backend/data/published')

/** `npm run build:site`: puts the published data next to the built site (dist/data), so one host serves both and no API is needed. */
export function withData(): Plugin {
  return {
    name: 'published-data',
    apply: 'build',
    closeBundle() {
      if (process.env.VITE_DATA !== 'static') return
      // Fail the build rather than publish a site without data: the version that is live stays live.
      if (!existsSync(resolve(PUBLISHED, 'seasons.json'))) throw new Error(`no published data at ${PUBLISHED}`)
      cpSync(PUBLISHED, resolve(__dirname, 'dist/data'), { recursive: true })
    },
  }
}
