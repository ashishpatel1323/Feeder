import { describe, expect, it } from 'vitest'
import { samePageBreaks } from '../samepage'

// The same texts and answers are in the Android app's SamePageTest: both must break alike
const PARA = 'Paragraph 3. The quick brown fox jumps over the lazy dog while the reader writes notes in the margin with a pen. Handwriting should stay next to the words it was written by, even when the text reflows on another screen or with another text size.'
const MIXED = '“Claude has not been trained to sabotage work,” wrote Edwin Arbus, a member of Anthropic’s communications team.  “Yes, it sometimes makes mistakes, and other agents\\nmight identify them — but this isn’t sabotage.”'

const MIXED_BREAKS = [59, 118, 171]

describe('same page line breaks', () => {
  it('breaks a paragraph at the same words every time', () => {
    expect(samePageBreaks(PARA)).toEqual([56, 112, 173, 226])
  })
  it('handles curly quotes, dashes, runs of spaces and newlines', () => {
    expect(samePageBreaks(MIXED)).toEqual(MIXED_BREAKS)
  })
})
