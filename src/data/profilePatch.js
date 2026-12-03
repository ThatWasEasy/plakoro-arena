// 設定頁按下儲存時，真正要送出去的那幾個欄位。
//
// 伺服器對 PATCH 的理解是「欄位有出現，就代表他要換這一項」—— 一個只改了名字的儲存，如果
// 把四個欄位整包送過去，頭像、旗幟、稱號也會跟著各驗一次。那三項的規則是「必須是自己擁有
// 的素材」，而「什麼都沒戴」不是任何一個素材的 id，於是還沒挑過頭像的人連改名都走不完。
//
// 只送動過的，PATCH 的語意就回到它本來的樣子：沒提到的欄位就是沒要動。順帶一個好處是，
// 送出去的東西跟玩家剛才做的動作是一對一的 —— 伺服器退件時，被退的一定是他真的碰過的那項。

// 「沒戴」在三個地方有三種寫法：資料庫是 NULL、API 回來是 null、草稿初始化時可能是
// undefined。全部收斂成 null，不然 undefined !== null 會讓一個沒動過的欄位看起來動過。
const worn = v => (v === undefined ? null : v)

/**
 * 草稿與已存檔身分的差集。
 *
 * @param {{name?: string, avatar?: ?string, background?: ?string, titleId?: ?string}} draft
 * @param {{name?: string, avatar?: ?string, background?: ?string, titleId?: ?string}} saved
 * @returns {object} 只含有變動過的欄位；沒有任何變動時是空物件
 */
export function profilePatch(draft, saved) {
  const patch = {}

  // 名字兩邊都先 trim 再比，否則在尾巴打一個空格會被當成改名，送出去之後伺服器 trim 掉，
  // 存回來的還是原本那個字串 —— 一次什麼都沒發生的儲存。
  const name = String(draft.name ?? '').trim()
  if (name !== String(saved.name ?? '').trim()) patch.name = name

  if (worn(draft.avatar) !== worn(saved.avatar)) patch.avatar = worn(draft.avatar)
  if (worn(draft.background) !== worn(saved.background)) patch.background = worn(draft.background)
  if (worn(draft.titleId) !== worn(saved.titleId)) patch.titleId = worn(draft.titleId)

  return patch
}
