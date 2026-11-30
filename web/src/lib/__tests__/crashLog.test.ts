import { beforeEach, describe, expect, it } from 'vitest'
import { clearCrashLog, crashEntries, recordCrash } from '../crashLog'

describe('crash log', () => {
  beforeEach(() => clearCrashLog())

  it('keeps errors newest first with what was open', () => {
    recordCrash('error', new Error('first'))
    recordCrash('promise', new TypeError('second'))
    const list = crashEntries()
    expect(list.map((e) => e.title)).toEqual(['TypeError: second', 'Error: first'])
    expect(list[0].text).toContain('What Feeder was doing:')
  })

  it('writes the same error once a minute and skips opaque script errors', () => {
    recordCrash('error', new Error('loop'))
    recordCrash('error', new Error('loop'))
    recordCrash('error', 'Script error.')
    expect(crashEntries()).toHaveLength(1)
  })

  it('keeps the newest 30', () => {
    for (let i = 0; i < 35; i++) recordCrash('error', new Error(`e${i}`))
    expect(crashEntries()).toHaveLength(30)
    expect(crashEntries()[0].title).toBe('Error: e34')
  })
})
