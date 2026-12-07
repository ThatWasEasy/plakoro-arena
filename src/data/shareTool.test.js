import { describe, it, expect, vi } from 'vitest'
import { SHARE_URL, copyShare } from './shareTool'

class FakeBlob {
  constructor(parts, opts) { this.parts = parts; this.type = opts?.type }
}
class FakeClipboardItem {
  constructor(items) { this.items = items }
}
const okFetch = () => vi.fn(async () => ({ ok: true, blob: async () => new FakeBlob(['png'], { type: 'image/png' }) }))

function deps(over = {}) {
  return {
    clipboard: { write: vi.fn(async () => {}), writeText: vi.fn(async () => {}) },
    fetchFn: okFetch(),
    ClipboardItemCtor: FakeClipboardItem,
    BlobCtor: FakeBlob,
    ...over
  }
}

describe('分享工具的複製', () => {
  it('圖片與網址裝在同一個項目裡', async () => {
    const d = deps()
    expect(await copyShare('/qr.png', d)).toBe('both')
    const [[items]] = d.clipboard.write.mock.calls
    expect(Object.keys(items[0].items).sort()).toEqual(['image/png', 'text/plain'])
  })

  // 兩種格式要同一次寫進去，不是寫兩次 —— 第二次寫會把第一次蓋掉，結果是只剩一種。
  it('只呼叫一次 write', async () => {
    const d = deps()
    await copyShare('/qr.png', d)
    expect(d.clipboard.write).toHaveBeenCalledTimes(1)
    expect(d.clipboard.writeText).not.toHaveBeenCalled()
  })

  it('複製的是正式站網址', async () => {
    expect(SHARE_URL).toBe('https://plakoro.tw/')
    const d = deps()
    await copyShare('/qr.png', d)
    const [[items]] = d.clipboard.write.mock.calls
    expect(items[0].items['text/plain'].parts).toEqual([SHARE_URL])
  })

  // 以下都是「圖片這條路不通」。網址才是分享的本體，所以一律還要能退到純文字。
  it('瀏覽器沒有 ClipboardItem 就只複製網址', async () => {
    const d = deps({ ClipboardItemCtor: undefined })
    expect(await copyShare('/qr.png', d)).toBe('text')
    expect(d.clipboard.writeText).toHaveBeenCalledWith(SHARE_URL)
  })

  it('圖片抓不到就只複製網址', async () => {
    const d = deps({ fetchFn: vi.fn(async () => ({ ok: false, status: 404 })) })
    expect(await copyShare('/qr.png', d)).toBe('text')
    expect(d.clipboard.writeText).toHaveBeenCalledWith(SHARE_URL)
  })

  it('瀏覽器不給寫圖片就只複製網址', async () => {
    const d = deps()
    d.clipboard.write = vi.fn(async () => { throw new Error('NotAllowedError') })
    expect(await copyShare('/qr.png', d)).toBe('text')
    expect(d.clipboard.writeText).toHaveBeenCalledWith(SHARE_URL)
  })

  it('完全沒有剪貼簿就回報失敗，不丟例外', async () => {
    expect(await copyShare('/qr.png', { clipboard: undefined })).toBe('failed')
  })

  it('連純文字都被拒絕也只回報失敗', async () => {
    const d = deps({ ClipboardItemCtor: undefined })
    d.clipboard.writeText = vi.fn(async () => { throw new Error('denied') })
    expect(await copyShare('/qr.png', d)).toBe('failed')
  })
})
