// 「分享工具」那顆鈕背後的複製動作。
//
// 一次寫進剪貼簿兩種格式：圖片與網址。同一個 ClipboardItem 裝兩種 MIME，貼到聊天室
// 之類吃得下圖的地方會得到 QR，貼到輸入框會得到網址 —— 使用者不必先決定要分享哪一種，
// 貼到哪裡就變成那裡能用的東西。
//
// 抽出來不只是為了整齊：剪貼簿這條路上每一步都可能在某些瀏覽器上失敗（ClipboardItem
// 不存在、不給寫圖片、非安全來源、使用者拒絕），而那些分支用手點是點不完的。
import { SITE_URL } from './siteUrl'

export const SHARE_URL = SITE_URL

/**
 * @param {string} imageUrl 要一起複製的圖片網址
 * @param {object} deps 注入瀏覽器 API，方便測試
 * @returns {Promise<'both'|'text'|'failed'>} 實際複製到的東西
 */
export async function copyShare(imageUrl, deps = {}) {
  const {
    clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined,
    fetchFn = typeof fetch !== 'undefined' ? fetch : undefined,
    ClipboardItemCtor = typeof ClipboardItem !== 'undefined' ? ClipboardItem : undefined,
    BlobCtor = typeof Blob !== 'undefined' ? Blob : undefined
  } = deps

  if (!clipboard) return 'failed'

  // 先試「圖片 + 網址」。任何一步不成就退到只複製網址 —— 網址才是分享的本體，
  // 圖片是方便，兩個一起失敗才算失敗。
  if (clipboard.write && ClipboardItemCtor && fetchFn && BlobCtor) {
    try {
      const res = await fetchFn(imageUrl)
      if (!res.ok) throw new Error(`image ${res.status}`)
      const image = await res.blob()
      await clipboard.write([new ClipboardItemCtor({
        'image/png': image,
        'text/plain': new BlobCtor([SHARE_URL], { type: 'text/plain' })
      })])
      return 'both'
    } catch {
      // 往下走，試純文字
    }
  }

  try {
    if (!clipboard.writeText) return 'failed'
    await clipboard.writeText(SHARE_URL)
    return 'text'
  } catch {
    return 'failed'
  }
}
