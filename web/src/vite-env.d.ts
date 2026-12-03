/// <reference types="vite/client" />

/** Set by vite.config.ts from git: this build's date version and release notes. */
declare const __FEEDER_BUILD__: {
  version: string
  sha: string
  time: number
  notes: { sha: string; time: number; version: string; title: string }[]
}
