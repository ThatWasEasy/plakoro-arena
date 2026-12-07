// 這個站自己的網址。
//
// 單獨一個檔案的理由跟 community.js 一樣：它被幾個性質不同的地方用到（主畫面的
// 「分享工具」、匯出圖片的 PNG metadata），而抄成好幾份之後，改網域的那天一定會有
// 一份沒改到 —— 而且最後才被發現的通常是藏在 metadata 裡的那一份。
//
// 寫死而不是用 location.origin：分享出去的網址必須是正式站，不能是某人在 localhost
// 或預覽站上按出來的那一個。
export const SITE_URL = 'https://plakoro.tw/'
