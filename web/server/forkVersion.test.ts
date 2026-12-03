import { describe, expect, it } from 'vitest'
import { forkReleases, releaseTitle, versionDay } from './forkVersion'

describe('fork versions', () => {
  it('uses the India date, adding .2, .3 for later merges that day', () => {
    // 2026-12-02 19:00 UTC is 2026-12-03 00:30 in India
    const t1 = Date.UTC(2026, 11, 2, 19, 0) / 1000
    const t2 = t1 + 3600
    const t3 = t1 + 7200
    const t0 = Date.UTC(2026, 11, 2, 10, 0) / 1000
    const log = [`c\x1f${t3}\x1fThird\x1f`, `b\x1f${t2}\x1fSecond\x1f`, `a\x1f${t1}\x1fFirst\x1f`, `z\x1f${t0}\x1fYesterday\x1f`].join('\x1e\n')
    expect(forkReleases(log).map((r) => r.version)).toEqual(['26.12.03.3', '26.12.03.2', '26.12.03', '26.12.02'])
    expect(versionDay(t1)).toBe('26.12.03')
  })

  it('takes a merge commit title from its body', () => {
    expect(releaseTitle('Merge pull request #205 from x/y', '\nPlaylists: drag to reorder\n')).toBe('Playlists: drag to reorder (#205)')
    expect(releaseTitle('Fix things (#9)', '')).toBe('Fix things (#9)')
  })
})
