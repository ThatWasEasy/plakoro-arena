// One way to turn a piece of the screen into a PNG someone can share.
//
// Every "匯出圖片" button in the app goes through here, which is the point: the three of them
// used to each call html2canvas with their own options, and the differences between those
// options were accidents rather than decisions. The two things every export needs — the custom
// fonts surviving the capture, and the footer saying where the picture came from — are
// therefore written once.
import html2canvas from 'html2canvas'
import { SITE_URL } from './siteUrl'
import { asset } from './assetPath'
import { computed, ref } from 'vue'
import { currentIdentity, isSignedIn } from './currentPlayer'
import { isAdminMode } from './adminSession'

// Fetched once per page load and cached. An export is a deliberate, occasional action, so
// paying for the read on the first one is fine; paying for it on every one is not.
const dataUrlCache = new Map()
function dataUrl(path) {
  const key = asset(path)
  if (!dataUrlCache.has(key)) {
    dataUrlCache.set(key, fetch(key)
      .then(r => (r.ok ? r.blob() : Promise.reject(new Error(`${r.status} ${key}`))))
      .then(b => new Promise((res, rej) => {
        const fr = new FileReader()
        fr.onload = () => res(fr.result)
        fr.onerror = rej
        fr.readAsDataURL(b)
      }))
      // A missing file must not take the whole export down with it — the picture is still
      // worth having without the QR code.
      .catch(() => null))
  }
  return dataUrlCache.get(key)
}

// NOTE there is deliberately no font installation here any more.
//
// An earlier attempt inlined 851Gkktt as a data URI and registered it on the live document
// (document.fonts.add + a second @font-face in <head>) so the capture could use it. It did
// two bad things and one useless one: the page then carried two declarations of the same
// family with different font-display values, which is enough to change how text renders on
// screen; it fetched 1.4MB and base64'd it; and it never worked, because html2canvas does not
// honour this element's font at all — enlarging the real node made the live page visibly
// change while the captured image stayed exactly the same.

// How much bigger a damage number gets in the picture.
//
// It needs the help because html2canvas cannot use 851Gkktt. That face fills its em box almost
// completely, so swapping it for the fallback at the same size drops the digits to roughly
// half the height they had — which is why 1rem of 851Gkktt out-reads the 0.8125rem the success
// rate beside it uses, and why matching font-size alone is not enough.
const DMG_SCALE = 1.0

// Done with a transform, not font-size.
//
// font-size does not survive the capture in any form. Set in onclone, the layout moved but
// the glyphs did not, so the number drifted left without growing. Set on the live element
// before capturing — the page visibly flashed at the new size and the picture still came out
// identical. html2canvas is not reading this node's font metrics at all. `transform` goes
// through its matrix handling instead, which is a different path entirely.
//
// Applied in the clone, so the live page never flickers. Origin at the right edge because the
// number is right-aligned on the card: growing from there keeps it inside the card instead of
// pushing it across the artwork.
// html2canvas 畫 box-shadow 的位置是錯的：它用元素在「整份文件」裡的座標，而不是相對
// 於被拍的那個元素。被拍的元素只要不在頁面左上角，每一道陰影就會整團平移出去，在內容
// 旁邊變成一塊一塊沒有東西的灰色色塊。
//
// 平移量就等於那個元素在頁面裡的偏移，所以它跟視窗寬度綁在一起：stage 剛好貼齊左邊時
// 偏移是 0，陰影正好疊回自己的元素底下，看不出有問題；視窗一寬、stage 置中，偏移變成
// 一兩百 px，灰塊就全部跑出來了。同一份程式在兩台機器上一個有事一個沒事，就是這樣來的。
//
// 模擬組骰最明顯，因為每顆骰子都帶兩顆有陰影的按鈕（.btn.secondary）。
//
// 匯出的是一張平面圖，陰影本來就不是重點，複本裡直接拔掉 —— 比起賭 html2canvas 哪天
// 會把座標算對，這個做法在每一種視窗寬度下都是對的。
function dropShadows(root) {
  root.style.setProperty('box-shadow', 'none', 'important')
  root.querySelectorAll('*').forEach(node => {
    node.style.setProperty('box-shadow', 'none', 'important')
  })
}

function enlargeDamage(root) {
  root.querySelectorAll('.mc-dmg').forEach(n => {
    n.style.setProperty('display', 'inline-block', 'important')
    n.style.setProperty('transform-origin', '100% 50%', 'important')
    n.style.setProperty('transform', `scale(${DMG_SCALE})`, 'important')
  })
}

// ── 浮水印與出處 ────────────────────────────────────────────────────────────
//
// 底下那條 credit 是「署名」，不是「浮水印」：它在內容下面、自成一條，任何看圖軟體
// 裁掉最底部那一塊就沒了，而且裁完看不出痕跡。實際上也真的被這樣用過 —— 匯出的圖被
// 拿走、裁掉出處、換成別人的東西。
//
// 所以再加一層斜向平鋪，蓋在內容本體上。重點不是好看的署名，是讓「裁掉浮水印」等於
// 「裁掉內容」：要把字去掉就得連表格一起去掉，那張圖也就不完整了。
//
// 誠實的限度：淡浮水印現在的修圖工具消得掉，重畫一張更是完全擋不住。它買到的是成本
// 和證據，不是防護。真正的證據在資料本身（例如主／副屬性是本站自己算的，官方沒公布過）。

// 每一張匯出圖的編號，就是匯出者的玩家代號 —— 外流的時候查得出是誰。
//
// 這裡一度還有一條訪客用的隨機碼。它沒有用：隨機碼對不到任何人，圖上等於蓋了一串誰也
// 查不到的字，而「可追溯」正是浮水印存在的理由。既然訪客匯不出圖（見 canExport），
// 那條路也到不了，留著只會讓人以為真的追得到。
export function exportSerial() {
  return currentIdentity.value.code
}

// 浮水印的顏色得看它蓋在什麼底色上 —— 同一個淡灰在白底上剛好，在深色模式的底上會整個
// 消失。讀被拍的那個元素自己的底色來決定要用深墨還是淺墨。
function luminanceOf(color) {
  const rgb = /rgba?\(([^)]+)\)/.exec(color)
  let r, g, b
  if (rgb) {
    const parts = rgb[1].split(',').map(v => parseFloat(v))
    // 完全透明代表這個元素沒有自己的底，交給呼叫端給的 background 判斷
    if (parts.length > 3 && parts[3] === 0) return null
    ;[r, g, b] = parts
  } else {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color).trim())
    if (!hex) return null
    const h = hex[1].length === 3 ? [...hex[1]].map(c => c + c).join('') : hex[1]
    r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16)
  }
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

function inkFor(el, fallback) {
  let lum = luminanceOf(getComputedStyle(el).backgroundColor)
  if (lum === null) lum = luminanceOf(fallback)
  // 判斷不出來就當淺底 —— 匯出的預設底色是白的
  return (lum === null || lum > 0.5) ? 'rgba(0,0,0,0.055)' : 'rgba(255,255,255,0.075)'
}

// 管理員匯出的是官方素材 —— 公告圖、社群貼文、手冊插圖 —— 那些本來就是我們自己要發
// 出去的東西，蓋上編號只會擋到自己。其他人匯出的一律蓋。
//
// 看的是 isAdminMode（管理員模式那個勾）而不是 isAdminAccount（這個帳號是不是管理員）。
// 兩個理由：管理員模式每次重新載入都是關的，所以「不蓋」變成一個要刻意做的動作，不會
// 哪天忘了自己沒蓋就把乾淨的圖發出去；而且勾不勾就能切換，管理員自己測得到一般會員
// 看到的結果，不必登出換帳號。
//
// 分出來是為了測得到。這個判斷錯一邊是「管理員的圖被蓋髒」，錯另一邊是「所有人的圖
// 都沒浮水印」，而後者不會有任何人察覺 —— 圖看起來完全正常，只是保護沒了。
export function shouldMark() {
  return !isAdminMode.value
}

// ── 誰可以匯出 ──────────────────────────────────────────────────────────────
//
// 訪客不行。理由不是「防下載」—— 畫面就在那裡，螢幕截圖永遠繞得過去 —— 而是編號：
// 訪客的隨機碼查不到人，等於圖上蓋了一組誰也對不上的字。要讓浮水印真的能用來追查，
// 匯出的人就得是一個查得到的帳號。
//
// 擋在這支函式裡，不是只擋在按鈕上：全站八個匯出按鈕都走這條路，擋在這裡就沒有哪個
// 畫面會漏掉，之後新增的匯出按鈕也自動被擋。
export const canExport = computed(() => isSignedIn.value)

// 擋下來的時候要有人說話。這個專案沒有 toast 之類的全域提示，所以用一個 module 層的
// ref 當訊號，由 App.vue 去畫 —— 比在七個元件裡各寫一份提示少得多，也不會有哪一個
// 畫面忘了寫。
export const exportBlocked = ref(false)

// 浮水印上寫的話。它跟底下那條 credit 講同一件事，差別只在這一句裁不掉。
// 後面接的是匯出者的玩家代號 —— 那是整張圖唯一能追回到人的東西。
const WATERMARK_NOTICE = '來源為 plakoro.tw，轉載挪用禁止移除資料來源'

const WATERMARK_ANGLE = -Math.PI / 9

/**
 * 把浮水印直接畫在拍好的畫布上。
 *
 * 一開始是在複本裡疊一層 `position:absolute` 的 div 當浮水印，而那個做法會壞掉：絕對
 * 定位要有一個定位過的祖先，所以它得把被拍的那個元素改成 `position:relative`，而那一行
 * 就換掉了元素內部所有絕對定位子元素的定位基準。原本定在版面外、拍不到的東西，於是被
 * 拉進了畫面裡 —— 模擬組骰匯出來的圖上，凹槽那一欄每顆骰子旁邊都多出兩團灰色色塊。
 *
 * 畫在畫布上就完全沒有這個問題：不碰 DOM、不經過 html2canvas 的 CSS 實作，而且是在輸出
 * 解析度上畫的，字比先前用背景圖平鋪時更銳利。
 */
function stampWatermark(canvas, label, ink) {
  const ctx = canvas.getContext('2d')
  // 字級跟著輸出寬度走。匯出的圖從兩千多到三千多像素寬都有，固定字級在大圖上會細得
  // 看不見、在小圖上又會糊成一片。
  const fontPx = Math.max(12, Math.round(canvas.width / 130))
  ctx.save()
  ctx.font = `700 ${fontPx}px "Hiragino Sans","Noto Sans TC",sans-serif`
  ctx.fillStyle = ink
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // 間距從「這串字斜著放之後實際佔掉多大」算出來，不是寫死的倍數。
  //
  // 關鍵在高度：一串字轉了之後佔掉的垂直空間遠比字高本身大（長度 × sin(角度)），行距
  // 讓不過去的話上下兩行就會疊在一起糊成一團 —— 那不是浮水印，是雜訊。寫死倍數會在
  // 玩家代號長度一變、或換個語言之後又失準，算出來的不會。
  const textW = ctx.measureText(label).width
  const spanX = Math.abs(textW * Math.cos(WATERMARK_ANGLE))
  const spanY = Math.abs(textW * Math.sin(WATERMARK_ANGLE)) + fontPx
  const stepX = spanX + fontPx * 4
  const stepY = spanY * 1.2
  let row = 0
  for (let y = -stepY; y < canvas.height + stepY; y += stepY, row += 1) {
    // 隔行錯開半格，不然每一欄會對齊成一條直線，看起來像版面的一部分而不是浮水印
    const offset = (row % 2) * stepX / 2
    for (let x = -stepX + offset; x < canvas.width + stepX; x += stepX) {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(WATERMARK_ANGLE)
      ctx.fillText(label, 0, 0)
      ctx.restore()
    }
  }
  ctx.restore()
}

// ── PNG metadata ────────────────────────────────────────────────────────────
//
// 看圖看不到，`exiftool` 之類的一驗就出來。它不防任何人 —— 重新存一次 JPEG 或螢幕截圖
// 就沒了 —— 它是存證用的：真要申訴的時候，「這個檔是某年某月某日從 plakoro.tw 匯出的，
// 編號是這組」是一句硬話。
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes) {
  let c = 0xFFFFFFFF
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8)
  return (c ^ 0xFFFFFFFF) >>> 0
}

// tEXt 的規格是 Latin-1，塞中文會變成壞掉的位元組。這幾行本來就寫成英文，這裡只是
// 把漏網的非 ASCII 擋掉，免得整個 chunk 變成不合法的 PNG。
function ascii(value) {
  return String(value).replace(/[^\x20-\x7E]/g, '')
}

function textChunk(keyword, text) {
  const body = new TextEncoder().encode(`${ascii(keyword)}\0${ascii(text)}`)
  const chunk = new Uint8Array(12 + body.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, body.length)
  chunk.set([0x74, 0x45, 0x58, 0x74], 4) // 'tEXt'
  chunk.set(body, 8)
  view.setUint32(8 + body.length, crc32(chunk.subarray(4, 8 + body.length)))
  return chunk
}

/**
 * 把幾段 tEXt 插進 PNG 的 IHDR 後面。
 *
 * 插入點用讀的而不是寫死 33：IHDR 的長度欄位就在固定位置，讀它比假設 canvas 永遠產出
 * 同一種標頭安全，而且讀錯了會當場壞掉，不會變成一個看起來正常的壞檔。
 */
async function withPngText(blob, fields) {
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const ihdrLength = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8)
    const at = 8 + 12 + ihdrLength
    const chunks = Object.entries(fields)
      .filter(([, v]) => v)
      .map(([k, v]) => textChunk(k, v))
    const extra = chunks.reduce((n, c) => n + c.length, 0)
    const out = new Uint8Array(bytes.length + extra)
    out.set(bytes.subarray(0, at), 0)
    let at2 = at
    for (const chunk of chunks) { out.set(chunk, at2); at2 += chunk.length }
    out.set(bytes.subarray(at), at2)
    return new Blob([out], { type: 'image/png' })
  } catch {
    // metadata 是加分項，不該為了它讓整張圖匯不出來
    return blob
  }
}

const CREDIT_LINES = [
  '此資料來自 PLAKORO ARENA 工具，',
  '最新資訊請參考 PLAKORO TAIWAN 社群。',
  '請勿移除出處來源。'
]
const QR_PATH = 'image/line-invite-qrcode.png'

// 2, not 3.
//
// The odds sheet is the biggest thing exported here, and at 3 its canvas came out
// 3348x4638 — 15.5 million pixels, about 62MB once RGBA. That is close enough to the canvas
// area ceiling iOS Safari enforces that the export can come back blank on a phone, which is
// the device most likely to be sharing it. At 2 the same sheet is 2232x3092 (6.9M px, ~28MB)
// and the file drops from 7.5MB to 4.1MB — still 2232px wide, so it survives being zoomed
// into on any screen. Nothing legible was bought by the third multiple.
const DEFAULT_SCALE = 2

// The stage the picture is always drawn at, whatever stage the exporter happens to be on.
//
// Everything in the app is sized in `rem`, and the root font-size tracks the stage's short
// edge (useStageLayout). That is right for a screen and wrong for a file: capture the same
// sheet on a phone and on a desktop and you got two different pictures, because the element
// being photographed was literally a different number of CSS pixels tall.
//
// So the capture is scaled by however far the live root sits from this reference. The element
// is N rem across either way, and N rem at the reference root is a fixed pixel count — so the
// PNG comes out the same size on every device, and the only thing the window still decides is
// how much of the scaling html2canvas does versus how much the layout already did.
const EXPORT_STAGE_HEIGHT = 720
const EXPORT_ROOT_PX = 16 * EXPORT_STAGE_HEIGHT / 375

// One rem, in pixels, on the live page. Both the capture scale and the credit row's size are
// measured against it.
function rootPx() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize)
}

function normalisedScale(density) {
  const live = rootPx()
  // A root font-size this should never be means the stage has not laid out yet; capturing at
  // the plain density is wrong-sized but still a picture, which beats dividing by zero.
  if (!(live > 0)) return density
  return density * EXPORT_ROOT_PX / live
}

// Shrink the credit row until it fits the sheet it is sitting under.
//
// Why it has to: the capture is exactly the target element's box, and a child wider than that
// box simply falls outside the canvas. The row is centred, so an overflow spills off both
// edges at once, and the QR code — the right-most thing in it — is the first part to go. That
// was the "sometimes the QR code is missing" bug: not a failed image load, a crop. Measured on
// a 500px-wide sheet, the exported QR came out 115px of its 215px with the cut running exactly
// down the canvas edge; on a narrower sheet the whole code lands outside and nothing of it is
// left to see.
//
// Everything inside the row is sized in `em` so one font-size here scales the lot — text, gap,
// padding and QR together — which keeps the proportions the design had and makes the fit exact
// rather than approximate: scaling the content by `avail / natural` makes it `avail` wide.
//
// `max-content` is what gets the honest natural width. Reading scrollWidth instead would
// undercount by half, because a centred overflow hangs off the left edge too and scrollWidth
// only counts what spills to the right.
function fitCredit(bar, target, basePx) {
  const avail = target.clientWidth
  if (!(avail > 0)) return
  // max-width has to come off for the measurement. It caps `max-content` too, so leaving it
  // on makes the row report the width it has already been squeezed into — which is never
  // wider than the space available, so the overflow it is there to catch measures as zero.
  bar.style.maxWidth = 'none'
  bar.style.width = 'max-content'
  const natural = bar.getBoundingClientRect().width
  bar.style.width = ''
  bar.style.maxWidth = '100%'
  if (!(natural > avail)) return
  bar.style.fontSize = `${basePx * avail / natural}px`
}

// Appended inside the clone, so nothing about the live screen moves while the picture is
// taken. The row's own font-size is one rem's worth of pixels, read from the live document and
// passed in rather than written as `1rem`: everything inside it is in `em`, so fitCredit only
// has to change this one number to scale the lot, and it can do that arithmetic without asking
// the clone's window for a computed style — a cross-document getComputedStyle call that comes
// back empty, which is how the first attempt at this fix silently did nothing.
//
// `qrSrc` is already a data URI by the time it gets here. An <img> created during onclone has
// no chance to finish a network request before html2canvas paints, so a plain path renders as
// a blank gap.
function appendCredit(doc, target, qrSrc, basePx) {
  const bar = doc.createElement('div')
  bar.setAttribute('style', [
    'display:flex', 'align-items:center', 'gap:0.75em', 'justify-content:center',
    'padding:0.625em 0.75em 0.25em', 'margin-top:0.375rem',
    'box-sizing:border-box', 'max-width:100%', `font-size:${basePx}px`,
    'border-top:0.0625rem solid rgba(0,0,0,.12)'
  ].join(';'))

  const text = doc.createElement('div')
  text.setAttribute('style', [
    'font-size:1em', 'font-weight:700', 'line-height:1.45', 'color:#1F1F1D',
    'font-family:"Hiragino Sans","Noto Sans TC","Noto Sans JP",sans-serif',
    'text-align:right', 'white-space:nowrap'
  ].join(';'))
  CREDIT_LINES.forEach(line => {
    const row = doc.createElement('div')
    row.textContent = line
    text.appendChild(row)
  })

  bar.appendChild(text)
  if (qrSrc) {
    const qr = doc.createElement('img')
    qr.src = qrSrc
    qr.setAttribute('style', 'width:3.5em;height:3.5em;display:block;flex:none;')
    bar.appendChild(qr)
  }
  target.appendChild(bar)
  fitCredit(bar, target, basePx)
}

/**
 * Capture `el` and hand the viewer a PNG.
 *
 * @param {HTMLElement} el          what to photograph
 * @param {string} filename         without the extension; illegal characters are stripped
 * @param {object} [opts]
 * @param {string} [opts.background]  the ground the capture composites onto
 * @param {number} [opts.scale]       pixel density; see DEFAULT_SCALE
 * @param {string} [opts.hide]        selector for edit-only chrome to drop from the clone
 * @param {(doc: Document, root: HTMLElement) => void} [opts.onclone]  further clone surgery
 */
export async function exportElementAsPng(el, filename, opts = {}) {
  if (!el) return false
  if (!canExport.value) {
    exportBlocked.value = true
    return false
  }
  const { background = '#ffffff', scale = DEFAULT_SCALE, hide, onclone } = opts

  // Resolved before the capture starts, so the clone has no network round trip to lose.
  const qrSrc = await dataUrl(QR_PATH)

  const marked = shouldMark()
  const serial = marked ? exportSerial() : null
  const canvas = await html2canvas(el, {
    backgroundColor: background,
    scale: normalisedScale(scale),
    useCORS: true,
    // NOT foreignObjectRendering. It draws the text correctly — the browser's own engine, so
    // 851Gkktt and the multi-value text-shadow outlines both survive — but everything inside
    // an SVG <foreignObject> has to be a data URI, so every card's artwork and every energy
    // icon comes out blank. Losing the outline is a smaller loss than losing the pictures.
    // Fixing it properly means inlining every <img> AND every CSS background-image first.
    onclone(doc, root) {
      dropShadows(root)
      enlargeDamage(root)
      if (hide) doc.querySelectorAll(hide).forEach(n => n.remove())
      if (onclone) onclone(doc, root)
      appendCredit(doc, root, qrSrc, rootPx())
    }
  })

  // 拍完才蓋，所以連底下那條 credit 一起蓋到 —— 不然「把浮水印連同 credit 一起裁掉」
  // 又變回一刀的事。
  if (marked) stampWatermark(canvas, `${WATERMARK_NOTICE}　${serial}`, inkFor(el, background))

  const raw = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!raw) return false
  const blob = await withPngText(raw, {
    Title: 'PLAKORO ARENA export',
    Author: 'PLAKORO ARENA (plakoro.tw)',
    Copyright: `(c) ${new Date().getFullYear()} PLAKORO ARENA / plakoro.tw. All rights reserved. `
      + 'Removing the attribution, or redistributing this image as your own work, is prohibited.',
    Source: SITE_URL,
    Software: 'PLAKORO ARENA',
    'Creation Time': new Date().toISOString(),
    Comment: serial ? `Export id ${serial}` : 'Exported by the site operator'
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${String(filename).replace(/[\\/:*?"<>|]/g, '-') || 'plakoro'}.png`
  a.click()
  URL.revokeObjectURL(url)
  return true
}
