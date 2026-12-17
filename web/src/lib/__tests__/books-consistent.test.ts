import { describe, expect, it } from 'vitest'
import { tidyTitle } from '../../components/Shelf'
import { sameStem, sameZim, zimDetailsKey } from '../zim/library'

describe('Books tabs', () => {
  it('tidies titles made from file names', () => {
    expect(tidyTitle('Starting Strength Basic Barbell Training -- Mark Rippetoe & Lon Kilgore [Rippetoe, Mark & Kilgore, Lon] -- 2005 -- Aasgaard Co -- 174ec02639a80e568200')).toBe('Starting Strength Basic Barbell Training')
    expect(tidyTitle('Non Violent Communication{Rosenberg, Marshall B.}(2015, PuddleDancer Press){112048214} libgen.li')).toBe('Non Violent Communication (2015, PuddleDancer Press)')
    expect(tidyTitle('Integrating Artificial and Human Intelligence through Agent Oriented Systems Design (Systems Innovation Book Series) (1) 1')).toBe(
      'Integrating Artificial and Human Intelligence through Agent Oriented Systems Design (Systems Innovation Book Series)',
    )
    expect(tidyTitle('Never Finished: Unshackle Your Mind and Win the War Within')).toBe('Never Finished: Unshackle Your Mind and Win the War Within')
    expect(tidyTitle('Catch 22')).toBe('Catch 22')
    expect(tidyTitle('Dune -- Frank Herbert')).toBe('Dune -- Frank Herbert')
  })

  it('matches a ZIM with its Dropbox copy that has a copy number', () => {
    expect(sameStem('hubarchitecture-docubook_2026-11.zim', 'hubarchitecture-docubook_2026-11_1.zim')).toBe(true)
    expect(sameStem('site.zim', 'site (1).zim')).toBe(true)
    expect(sameStem('wiki_2026-10.zim', 'wiki_2026-11.zim')).toBe(false)
    expect(sameZim({ file: 'hubarchitecture-docubook_2026-11.zim', size: 5 }, { name: 'hubarchitecture-docubook_2026-11_1.zim', size: 5 })).toBe(true)
    expect(sameZim({ file: 'hubarchitecture-docubook_2026-11.zim', size: 5 }, { name: 'hubarchitecture-docubook_2026-11_1.zim', size: 6 })).toBe(false)
  })

  it('finds the details set on another device for a ZIM only in Dropbox or elsewhere', () => {
    const known = ['zim:Hub_Architecture_docs', 'zim:af3-docs_2026-12-1', 'epub:x']
    // Same name, made safe
    expect(zimDetailsKey('Hub Architecture (docs).zim', known)).toBe('zim:Hub_Architecture_docs')
    // Lower case catalog id from another device, and a copy number on the other side
    expect(zimDetailsKey('hub_architecture_docs', known)).toBe('zim:Hub_Architecture_docs')
    expect(zimDetailsKey('af3-docs_2026-12.zim', known)).toBe('zim:af3-docs_2026-12-1')
    // Nothing known: the id it gets when downloaded here
    expect(zimDetailsKey('wiki_2026-11.zim', known)).toBe('zim:wiki_2026-11')
  })
})
