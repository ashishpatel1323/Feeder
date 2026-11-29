import { describe, expect, it } from 'vitest'
import { smallerImageUrl } from '../smallerImage'

const s = (u: string) => smallerImageUrl(u, 800)

// The same cases as the Android app's SmallerImageUrlTest
describe('smallerImageUrl', () => {
  it('wired', () => {
    expect(s('https://media.wired.com/photos/6b089bf933af9bd86d9db0c5/master/pass/Black-Friday-Deals.jpg')).toBe(
      'https://media.wired.com/photos/6b089bf933af9bd86d9db0c5/master/w_800,c_limit/Black-Friday-Deals.jpg',
    )
    expect(s('https://media.wired.com/photos/6b089bf933af9bd86d9db0c5/master/w_320,c_limit/a.jpg')).toBeNull()
  })
  it('verge', () => {
    expect(s('https://platform.theverge.com/wp-content/uploads/sites/2/2026/11/govee.webp?quality=90&#038;strip=all&#038;crop=0,0,100,100')).toBe(
      'https://platform.theverge.com/wp-content/uploads/sites/2/2026/11/govee.webp?quality=90&strip=all&crop=0,0,100,100&w=800',
    )
  })
  it('cloudflare', () => {
    expect(s('https://inc42.com/cdn-cgi/image/quality=90/https://asset.inc42.com/2026/11/a.jpg')).toBe(
      'https://inc42.com/cdn-cgi/image/width=800,quality=90/https://asset.inc42.com/2026/11/a.jpg',
    )
  })
  it('register and imgix', () => {
    expect(s('https://image.theregister.com/?imageId=5312040&width=1600')).toBe('https://image.theregister.com/?imageId=5312040&width=800')
    expect(s('https://image.theregister.com/?imageId=5312040&width=640')).toBeNull()
    expect(s('https://images.yourstory.com/cs/2/f4/tesco.jpg')).toBe('https://images.yourstory.com/cs/2/f4/tesco.jpg?w=800')
  })
  it('google', () => {
    expect(s('https://blogger.googleusercontent.com/img/b/R29v/AVvX/s1600/pcloud.jpg')).toBe('https://blogger.googleusercontent.com/img/b/R29v/AVvX/w800/pcloud.jpg')
    expect(s('https://lh3.googleusercontent.com/abc=s900-c-k-c0x00ffffff-no-rj')).toBe('https://lh3.googleusercontent.com/abc=w800')
    expect(s('https://lh3.googleusercontent.com/abc=w528-h297-n-nu-rw-lo')).toBeNull()
  })
  it('substack', () => {
    expect(s('https://substackcdn.com/image/fetch/$s_!nbv5!,f_auto,q_auto:good/https%3A%2F%2Fx.png')).toBe(
      'https://substackcdn.com/image/fetch/$s_!nbv5!,w_800,c_limit,f_auto,q_auto:good/https%3A%2F%2Fx.png',
    )
    expect(s('https://substackcdn.com/image/fetch/$s_!AlJu!,w_1456,c_limit,f_auto/https%3A%2F%2Fx.png')).toBe(
      'https://substackcdn.com/image/fetch/$s_!AlJu!,w_800,c_limit,f_auto/https%3A%2F%2Fx.png',
    )
  })
  it('brightspot and youtube', () => {
    expect(s('https://npr.brightspotcdn.com/dims3/default/strip/false/crop/3000x3000+0+0/resize/3000/quality/100/format/jpeg/?url=x')).toBe(
      'https://npr.brightspotcdn.com/dims3/default/strip/false/crop/3000x3000+0+0/resize/800/quality/100/format/jpeg/?url=x',
    )
    expect(smallerImageUrl('https://i.ytimg.com/vi/abc/maxresdefault.jpg', 400)).toBe('https://i.ytimg.com/vi/abc/hqdefault.jpg')
    expect(s('https://i2.ytimg.com/vi/abc/hqdefault.jpg')).toBeNull()
  })
  it('leaves other hosts alone', () => {
    expect(s('https://cdn.prod.website-files.com/x/y.jpg')).toBeNull()
    expect(s('data:image/png;base64,xx')).toBeNull()
  })
})
