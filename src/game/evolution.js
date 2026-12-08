// 一隻角色進化過幾次：種子 0、中間型 1、最終型 2。
//
// 卡表裡沒有「階段」這一欄，也不需要：進化鏈已經寫在「進化チャンス！」那張招式上了
// （`chara_name` 是誰進化、`evolves_into` 是變成誰），階段就是沿著那條鏈往回數幾步。
// 另外替每隻角色填一個數字，等於把同一件事寫兩遍 —— 兩邊遲早會有一邊忘了改，而且
// 錯的那一邊不會喊。新的進化套組只要照常填 `evolves_into`，階段就自己對了。
//
// 吃的是 cards.json 的原始列，不是 useCharacterData 整理過的物件：階段要在角色物件
// 建起來的時候就放上去，而且這樣測試不必把 Vue 與 i18n 一起載進來。
const trimmed = value => (value === null || value === undefined ? '' : String(value).trim())

// 每隻角色往回走到種子的那條路：[自己, 進化前, 再往前, …]。
//
// seen 擋的是資料填成一個圈（A 進化成 B、B 又進化成 A）。那是資料錯了，但錯的資料不該
// 讓整個 app 在載入時卡死。
function ancestries(charaRows, wazaRows) {
  const idByName = new Map(charaRows.map(c => [trimmed(c.name), trimmed(c.id)]))

  // 進化後的 id → 進化前的 id。
  const previousOf = new Map()
  wazaRows.forEach(w => {
    const into = trimmed(w.evolves_into)
    const from = idByName.get(trimmed(w.chara_name))
    if (into && from) previousOf.set(into, from)
  })

  const paths = new Map()
  charaRows.forEach(c => {
    const id = trimmed(c.id)
    const path = [id]
    const seen = new Set(path)
    for (let at = previousOf.get(id); at && !seen.has(at); at = previousOf.get(at)) {
      seen.add(at)
      path.push(at)
    }
    paths.set(id, path)
  })
  return paths
}

/**
 * @param {Array} charaRows  cards.json 的 chara
 * @param {Array} wazaRows   cards.json 的 waza
 * @returns {Map<string, number>} 角色 id → 階段。沒有人會進化成它的角色是 0。
 */
export function evolutionStages(charaRows, wazaRows) {
  const stages = new Map()
  ancestries(charaRows, wazaRows).forEach((path, id) => stages.set(id, path.length - 1))
  return stages
}

/**
 * 這隻角色一路進化上來經過了誰，從種子排到自己。
 *
 * 骰子是開場就組好的，進化只是多擲一顆，原本的不能換 —— 所以進化型手上的骰是照這個順序
 * 一顆一顆決定的，要知道它帶什麼骰就得知道它之前是誰（見 suggestedDice.js）。
 *
 * @returns {Map<string, string[]>} 角色 id → [種子, …, 自己]。沒進化過的角色只有自己。
 */
export function evolutionLines(charaRows, wazaRows) {
  const lines = new Map()
  ancestries(charaRows, wazaRows).forEach((path, id) => lines.set(id, [...path].reverse()))
  return lines
}
