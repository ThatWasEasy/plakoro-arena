import { STEP, plantMod, modOf } from './turnMods'

export function pushDiceModBadge(player, name, type) {
  if (!player.diceModBadges) player.diceModBadges = []
  if (player.diceModBadges.some(b => b.name === name)) return
  player.diceModBadges.push({ name, type })
}

// 「このワザはキャラコロを合計N回振る」—— 招式自己帶一段擲骰流程，跟其他招式不一樣。
//
// 平常一回合只擲一次角色骰，擲中哪一列就跑哪一列的效果；沒中就沒有效果。這幾招不是這樣：
// 卡面要求的是「擲滿 N 次，中幾次算幾次」，所以第一擲沒中也還有 N-1 次機會。水手裏劍基礎
// 傷害 0，照前者算的話第一擲沒中整招就是 0，可是卡片上它還有兩次機會打到 40。
//
// 因此這一列不走「玩家選到哪一列」的路，而是只要招式帶這種效果就一定排進佇列，並且把這回合
// 已經擲過的那一次當成第 1 擲 —— 中不中由 result 決定。剩下的由效果佇列一次問一擲。
//
// @returns {{ceIndex:number, entry:object, multi:{thrown:number,hits:number}}|null}
export function multiRollStart(mv, result) {
  if (!mv || !result || result.kind === 'fail') return null
  const chara = mv.chara || []
  const idx = chara.findIndex(ce => /^DAMAGE_EXTRA_(\d+)CHARADICE$/.test(ce.type || ''))
  if (idx < 0) return null
  const ce = chara[idx]
  const hit = result.kind === 'chara' && result.ce === ce
  return {
    ceIndex: idx,
    entry: { type: ce.type, value: ce.value },
    multi: { thrown: 1, hits: hit ? 1 : 0 }
  }
}

// Whether a character-die effect row is still reachable while `fix` is in force.
//
// `fix.value === 1` pins the die TO the listed orientations, so a row is available only if it
// covers at least one of them; any other value bars those orientations instead, leaving a row
// available as long as it has some orientation outside the barred set.
export function charaDiceOrientationAllowed(ceOrientations, fix) {
  if (!fix) return true
  const inFix = o => fix.orientations.includes(o)
  if (fix.value === 1) return ceOrientations.some(inFix)
  return ceOrientations.some(o => !inFix(o))
}

// The last effect type that reached the default branch — i.e. that no handler claimed. Read
// straight after a run to tell "no handler exists" apart from "a handler ran but its condition
// was false", which is what makes `isEffectTypeHandled` below exact rather than heuristic.
let lastUnhandledType = null

// Generic resolver for a move's effect + character-die effect queue. Shared between
// the 2P duel and the solo run mode: both build a `ctx` ({moverKey?, mover, oppKey?, opp, mv,
// dmgToOpp, dmgToSelf}) and a `hooks` object that knows how to surface the handful of
// effect types that need extra player input (dice prompts, move-binding picks, etc.) in
// that mode's own UI/state.
/**
 * Run the queue from wherever it is, stopping the moment something needs asking.
 *
 * `ctx` carries its own position (`cursor`) and its own accumulators, so this is resumable by
 * construction: hand it the same ctx and the answer, and it picks up exactly where it stopped.
 * There is no closure anywhere in the chain, which is what makes a mid-battle reload
 * survivable — the caller can serialise ctx, and rebuilding it is enough to continue.
 *
 * (It used to be `runEffectQueue(queue, idx, ctx, hooks, done)`, where `next` closed over the
 * position and `done` over what came after. Both lived only on the heap of whoever happened to
 * be running the turn, so a refresh lost them and the battle could not be resumed — the state
 * knew it was waiting for an answer but nothing knew what to do with one.)
 *
 * @param {object} ctx     { queue, cursor, mover, opp, mv, dmgToOpp, dmgToSelf, ... }
 * @param {*} [answer]     the answer to the request this last returned, if any
 * @returns {object|null}  the next request, or null when the whole queue is done
 */
export function advanceEffectQueue(ctx, answer) {
  while (ctx.cursor < ctx.queue.length) {
    const ask = applyOneEffect(ctx.queue[ctx.cursor], ctx, answer)
    // An answer belongs to exactly one effect; the next one starts fresh.
    answer = undefined
    if (ask) return ask
    ctx.cursor += 1
  }
  return null
}

/**
 * Apply one effect, or say what it needs to know first.
 *
 * Called at most twice per effect: once with `answer === undefined`, which either resolves it
 * outright (returns null) or returns a request for the one thing only a player can supply;
 * then once more with that answer, which resolves it (returns null).
 *
 * Nothing here holds a continuation. That is the whole point — see advanceEffectQueue.
 *
 * @returns {object|null} a request to put to a player, or null when the effect is finished
 */
function applyOneEffect(eff, ctx, answer) {

  const enemyDiceMatch = /^DAMAGE_BY_ENEMY_(\d+)DICE$/.exec(eff.type)
  if (enemyDiceMatch) {
    const n = parseInt(enemyDiceMatch[1], 10)
    if (answer === undefined) return { kind: 'diceNumber', max: n * 2, multiplier: eff.value }
    ctx.dmgToOpp += answer * eff.value
    return null
  }
  // 閃電鳥「雙重閃電」/ 甲賀忍蛙「水手裏劍」: the move throws the character die a fixed number
  // of times in total and pays per hit.
  //
  // Asked one throw at a time, not as a single "how many hit?" count. At a table the player
  // throws, looks, throws again — batching it into one number asks them to do the bookkeeping
  // the app is for.
  //
  // The tally is seeded by whoever starts the queue (multiRollStart), not here, because only
  // they know how the turn's own throw landed. The fallback below is for a context that
  // somehow arrives without one: throw the whole N rather than assume a hit nobody saw.
  const charaDiceMatch = /^DAMAGE_EXTRA_(\d+)CHARADICE$/.exec(eff.type)
  if (charaDiceMatch) {
    const total = parseInt(charaDiceMatch[1], 10)
    const st = ctx.multi || (ctx.multi = { thrown: 0, hits: 0 })
    if (answer !== undefined) {
      st.thrown += 1
      if (answer) st.hits += 1
    }
    if (st.thrown < total) {
      return {
        kind: 'charaDiceStep',
        index: st.thrown + 1,
        total,
        hits: st.hits,
        orientations: (ctx.ce && ctx.ce.orientations) || [],
        effectValue: eff.value
      }
    }
    ctx.dmgToOpp += st.hits * eff.value
    ctx.multi = null
    return null
  }
  // 「エネコロで出た〔くさ〕エネルギーの数1個につき、HPを10回復」/「…-10する」。
  //
  // 跟 DAMAGE_EXTRA_ENE_<energy> 是同一個形狀 —— 數這一擲裡某種能量有幾顆，乘上一個
  // 固定值 —— 只是結果一個進傷害、一個進回血、一個進減傷。沿用同一個 'eneCount' 問句，
  // 所以 app 不必為了它們多做一種提示。
  const healEne = /^HEAL_SELF_ENE_(.+)$/.exec(eff.type)
  if (healEne) {
    if (answer === undefined) return { kind: 'eneCount', effectValue: eff.value, countedType: healEne[1] }
    ctx.dmgToSelf -= answer * eff.value
    return null
  }
  const reduceEne = /^MOD_REDUCE_TAKEN_ENE_(.+)$/.exec(eff.type)
  if (reduceEne) {
    if (answer === undefined) return { kind: 'eneCount', effectValue: eff.value, countedType: reduceEne[1] }
    if (answer > 0) {
      plantMod(ctx.mover, { step: STEP.DAMAGE, kind: 'damageDelta', delta: answer * eff.value, from: ctx.mv.name })
    }
    return null
  }

  const hpLowMatch = /^DAMAGE_EXTRA_(\d+)HP_LOW$/.exec(eff.type)
  if (hpLowMatch) {
    const n = parseInt(hpLowMatch[1], 10)
    if (ctx.mover.hp <= n) ctx.dmgToOpp += eff.value
    return null
  }
  // Same HP gate as above, but granting damage reduction instead of extra damage. It needs its
  // own arm rather than riding on `case "MOD_REDUCE_TAKEN"`: that case matches the whole string,
  // so the `_80HP_LOW` suffix fell through to default and the effect was silently dropped.
  const reduceTakenHpLowMatch = /^MOD_REDUCE_TAKEN_(\d+)HP_LOW$/.exec(eff.type)
  if (reduceTakenHpLowMatch) {
    const n = parseInt(reduceTakenHpLowMatch[1], 10)
    if (ctx.mover.hp <= n) {
      plantMod(ctx.mover, { step: STEP.DAMAGE, kind: 'damageDelta', delta: eff.value, from: ctx.mv.name })
    }
    return null
  }
  const charaDiceEnemyMatch = /^DAMAGE_EXTRA_CHARADICE_ENEMY_(.+)$/.exec(eff.type)
  if (charaDiceEnemyMatch) {
    const orientations = charaDiceEnemyMatch[1].split(',').map(s => s.trim()).filter(s => s !== "")
    if (answer === undefined) return { kind: 'charaDiceEnemyManual', orientations, effectValue: eff.value }
    if (answer) ctx.dmgToOpp += eff.value
    return null
  }
  // The opponent rolls their character die n times and every hit on one of the listed
  // orientations adds damage. Distinct from DAMAGE_EXTRA_CHARADICE_ENEMY_ above, which is a
  // single roll answered yes/no — here the answer is a count, so it needs its own prompt.
  const charaDiceComboEnemyMatch = /^DAMAGE_EXTRA_CHARADICE_(\d+)COMBO_ENEMY_(.+)$/.exec(eff.type)
  if (charaDiceComboEnemyMatch) {
    const n = parseInt(charaDiceComboEnemyMatch[1], 10)
    const orientations = charaDiceComboEnemyMatch[2].split(',').map(s => s.trim()).filter(s => s !== "")
    // One throw at a time, same as the self version above. No head start here: none of these
    // throws has happened yet, because it is the opponent's die.
    const st = ctx.multi || (ctx.multi = { thrown: 0, hits: 0 })
    if (answer !== undefined) {
      st.thrown += 1
      if (answer) st.hits += 1
    }
    if (st.thrown < n) {
      return {
        kind: 'charaDiceStep',
        index: st.thrown + 1,
        total: n,
        hits: st.hits,
        orientations,
        effectValue: eff.value,
        enemy: true
      }
    }
    ctx.dmgToOpp += st.hits * eff.value
    ctx.multi = null
    return null
  }
  // Like FIX_CHARADICE_SELF_ below, except the player chooses which of the listed orientations
  // to pin to — it's whichever one this move's own character die actually landed on, which only
  // the player at the table can see.
  const fixCharaSelectSelfMatch = /^FIX_CHARADICE_SELECT_SELF_(.+)$/.exec(eff.type)
  if (fixCharaSelectSelfMatch) {
    const orientations = fixCharaSelectSelfMatch[1].split(',').map(s => s.trim()).filter(s => s !== "")
    if (answer === undefined) return { kind: 'charaDiceSelect', orientations, effectValue: eff.value, target: 'self' }
    plantMod(ctx.mover, { step: STEP.DICE_ROLL, kind: 'fixCharaDie', value: eff.value, orientations: [answer], from: ctx.mv.name })
    pushDiceModBadge(ctx.mover, ctx.mv.name, ctx.mv.type)
    return null
  }
  // Same, aimed at the opponent. Unused by the current roster, present so the pair stays whole.
  const fixCharaSelectEnemyMatch = /^FIX_CHARADICE_SELECT_ENEMY_(.+)$/.exec(eff.type)
  if (fixCharaSelectEnemyMatch) {
    const orientations = fixCharaSelectEnemyMatch[1].split(',').map(s => s.trim()).filter(s => s !== "")
    if (answer === undefined) return { kind: 'charaDiceSelect', orientations, effectValue: eff.value, target: 'enemy' }
    plantMod(ctx.opp, { step: STEP.DICE_ROLL, kind: 'fixCharaDie', value: eff.value, orientations: [answer], from: ctx.mv.name })
    pushDiceModBadge(ctx.opp, ctx.mv.name, ctx.mv.type)
    return null
  }
  // Bonus damage conditional on the opponent's own species type (not their move's type) —
  // e.g. ムーンフォース's "opponent is Dragon-type" clause. The condition is knowable the
  // instant a move is cast (ctx.opp.character is already picked), unlike the die-based
  // effects above, so it needs no prompt and resolves inline.
  const vsTypeMatch = /^DAMAGE_EXTRA_VS_TYPE_(.+)$/.exec(eff.type)
  if (vsTypeMatch) {
    if (ctx.opp.character && ctx.opp.character.type === vsTypeMatch[1]) {
      ctx.dmgToOpp += eff.value
    }
    return null
  }

  // Pins a player's character die for their next turn: rows whose orientations fall outside the
  // fixed set become unselectable (see charaDiceOrientationAllowed). Mirrors `charaDiceBlocked`
  // in lifecycle — set here, consumed next turn, cleared when that turn resolves.
  // `DAMAGE_EXTRA_ENE_<energy>` — counts a named energy instead of the move's own type.
  // EBW02-049 ドラゴンバースト is a Fire-cost Dragon move that counts Lightning, which is what
  // this exists for; the bare `DAMAGE_EXTRA_ENE` below still means "this move's type".
  const eneTypedMatch = /^DAMAGE_EXTRA_ENE_(.+)$/.exec(eff.type)
  if (eneTypedMatch) {
    const countedType = eneTypedMatch[1]
    if (answer === undefined) return { kind: 'eneCount', effectValue: eff.value, countedType }
    ctx.dmgToOpp += answer * eff.value
    return null
  }

  // チルタリス「ふわふわひこう」: next opponent turn, if THEIR character die comes up on one
  // of these faces, this move's damage does not land (other effects still do).
  //
  // The long-standing blocker (TODO.md) was that the engine only learns the die's face when
  // it happens to match the current move's own conditions. That assumed the app rolls the
  // die — it does not: hotseat and solo are played with real dice and the app asks what came
  // up (the 3D canvas is online-only). So the shield is armed here and the question is put
  // to the attacker on their turn, which is one prompt of a shape that already exists.
  const nullifyIfEnemyChara = /^MOD_NULLIFY_TAKEN_IF_ENEMY_CHARADICE_(.+)$/.exec(eff.type)
  if (nullifyIfEnemyChara) {
    plantMod(ctx.mover, {
      step: STEP.DAMAGE,
      kind: 'nullifyIfCharaDice',
      orientations: nullifyIfEnemyChara[1].split(',').map(x => x.trim()).filter(Boolean),
      from: ctx.mv.name
    })
    return null
  }

  const fixCharaDiceEnemyMatch = /^FIX_CHARADICE_ENEMY_(.+)$/.exec(eff.type)
  if (fixCharaDiceEnemyMatch) {
    const orientations = fixCharaDiceEnemyMatch[1].split(',').map(s => s.trim()).filter(s => s !== "")
    plantMod(ctx.opp, { step: STEP.DICE_ROLL, kind: 'fixCharaDie', value: eff.value, orientations, from: ctx.mv.name })
    pushDiceModBadge(ctx.opp, ctx.mv.name, ctx.mv.type)
    return null
  }
  // No move uses this yet, but it's the self-targeting half of the pair above — handled now so a
  // future roster addition doesn't repeat the silent-drop bug.
  const fixCharaDiceSelfMatch = /^FIX_CHARADICE_SELF_(.+)$/.exec(eff.type)
  if (fixCharaDiceSelfMatch) {
    const orientations = fixCharaDiceSelfMatch[1].split(',').map(s => s.trim()).filter(s => s !== "")
    plantMod(ctx.mover, { step: STEP.DICE_ROLL, kind: 'fixCharaDie', value: eff.value, orientations, from: ctx.mv.name })
    pushDiceModBadge(ctx.mover, ctx.mv.name, ctx.mv.type)
    return null
  }

  switch (eff.type) {
    case "DAMAGE_EXTRA":
      ctx.dmgToOpp += eff.value
      return null
    case "SPECIAL_IGNORE_WEAKNESS":
      return null
    case "MOD_REDUCE_TAKEN":
      plantMod(ctx.mover, { step: STEP.DAMAGE, kind: 'damageDelta', delta: eff.value, from: ctx.mv.name })
      return null
    case "MOD_NULLIFY_TAKEN":
      plantMod(ctx.mover, { step: STEP.DAMAGE, kind: 'damageSetTo', value: eff.value, from: ctx.mv.name })
      return null
    // The conditional cousin: nothing is blocked unless the hit is small enough. Cleared the
    // same turn the unconditional one is (see the two battle hosts).
    case "NULLIFY_TAKEN_LE":
      plantMod(ctx.mover, { step: STEP.DAMAGE, kind: 'nullifyAtMost', value: eff.value, from: ctx.mv.name })
      return null
    // "If this Pokemon took no move damage on the previous opponent turn." Reads the flag the
    // hosts commit at end of turn, the same way DAMAGE_EXTRA_DICE_SUCCESS_SELF_* reads
    // committedLastMoveFailed.
    case "DAMAGE_EXTRA_IF_UNHURT":
      if (!ctx.mover.committedTookDamage) ctx.dmgToOpp += eff.value
      return null
    case "DAMAGE_SELF":
      ctx.dmgToSelf += eff.value
      return null
    // Healing is negative self-damage. Both battle hosts already apply `dmgToSelf` with
    // `Math.min(hp - dmgToSelf, maxHp)` on the negative side, so the cap at full HP and the
    // damage animation come for free — there is no second path to keep in step.
    case "HEAL_SELF":
      ctx.dmgToSelf -= eff.value
      return null
    case "HEAL_SELF_FULL":
      ctx.dmgToSelf -= Math.max(0, (ctx.mover.maxHp || 0) - ctx.mover.hp)
      return null
    case "MOD_DICE_ENEMY":
      plantMod(ctx.opp, { step: STEP.DICE_ROLL, kind: 'diceCount', delta: eff.value, from: ctx.mv.name })
      pushDiceModBadge(ctx.opp, ctx.mv.name, ctx.mv.type)
      return null
    case "MOD_CHARADICE_ENEMY":
      plantMod(ctx.opp, { step: STEP.DICE_ROLL, kind: 'charaDieBlocked', from: ctx.mv.name })
      pushDiceModBadge(ctx.opp, ctx.mv.name, ctx.mv.type)
      return null
    case "MOD_DICE-CHARADICE_ENEMY":
      plantMod(ctx.opp, { step: STEP.DICE_ROLL, kind: 'charaDieBlocked', from: ctx.mv.name })
      plantMod(ctx.opp, { step: STEP.DICE_ROLL, kind: 'diceCount', delta: eff.value, from: ctx.mv.name })
      pushDiceModBadge(ctx.opp, ctx.mv.name, ctx.mv.type)
      return null
    case "SPECIAL_REPEAT":
      ctx.repeatValue = eff.value
      return null
    case "MOD_DICE_SELF":
      plantMod(ctx.mover, { step: STEP.DICE_ROLL, kind: 'diceCount', delta: eff.value, from: ctx.mv.name })
      pushDiceModBadge(ctx.mover, ctx.mv.name, ctx.mv.type)
      return null
    case "DAMAGE_MULTIPLY":
      ctx.dmgToOpp = ctx.dmgToOpp * eff.value
      return null
    case "DAMAGE_COPY_LAST":
      return null
    case "DAMAGE_EXTRA_CHARADICE_REPEAT":
      // サンダー「サンダーチェイン」: keeps throwing until one misses, so the end is the
      // answer rather than a count known up front.
      {
        const st = ctx.multi || (ctx.multi = { thrown: 0, hits: 0, open: true })
        if (answer !== undefined) {
          st.thrown += 1
          if (answer) st.hits += 1
          else st.open = false
        }
        if (st.open) {
          return {
            kind: 'charaDiceStep',
            index: st.thrown + 1,
            total: null,
            hits: st.hits,
            orientations: (ctx.ce && ctx.ce.orientations) || [],
            effectValue: eff.value
          }
        }
        ctx.dmgToOpp += st.hits * eff.value
        ctx.multi = null
        return null
      }
    // --- effects the app records but cannot carry out for you -------------------------
    //
    // Hotseat and solo are played with real dice: the app records which face came up, it does
    // not throw anything (the 3D canvas is online-only — see DiceOverlay's `needsThrow`). So
    // "reroll a die" and "swap your chips" are things the players do at the table, and the
    // honest implementation is to make sure the right person is told at the right moment
    // rather than to pretend to simulate it.
    //
    // Each of these parks a notice on whoever it applies to, consumed on their next turn.
    case "REROLL_CHARADICE_SELF": {
      // Value is how many rerolls, not a damage figure: 吉利蛋「機會擲骰」grants one on its
      // own and upgrades to two when the character die cooperates, so they do not stack —
      // the larger wins.
      //
      // Raised in place rather than planted twice. The reader of this mod is modOf(), which
      // takes the *first* match — so a second mod carrying the bigger number was never read,
      // and the [立] upgrade did nothing. A second one also duplicated the notice on the move
      // panel, where both copies share a v-for key.
      const existing = modOf(ctx.mover, STEP.DICE_ROLL, 'rerollCharaDie')
      if (existing) existing.n = Math.max(existing.n, eff.value)
      else plantMod(ctx.mover, { step: STEP.DICE_ROLL, kind: 'rerollCharaDie', n: eff.value, from: ctx.mv.name, notice: 'rerollCharaSelf' })
      return null
    }
    // 「このワザは失敗する」—— 這一招不造成傷害，就這樣。
    //
    // 以前是寫成 DAMAGE_EXTRA = -(招式傷害)，那在平常剛好等於零，但 dmgToOpp 的起點是
    // 已經加過弱點的數字：七夕青鳥「飛翔」(40) 打到弱飛行的對手是 40+20-40 = 20，一個
    // 失敗的招式還是打出了傷害。歸零才是卡面寫的事。
    //
    // 只動傷害。失敗的是這一招打出去的那一下，之前已經種下的控制效果（對手角色骰倒立、
    // 能量骰減少…）不受影響 —— 卡面也沒說它們會一起消失。
    case "SPECIAL_MOVE_FAILS":
      ctx.dmgToOpp = 0
      return null
    case "REROLL_DICE_ENEMY":
      // Both: the flag drives the real picker when the app owns the dice, and the notice is
      // what tells two people sharing one device that it is about to ask.
      plantMod(ctx.opp, { step: STEP.DICE_ROLL, kind: 'forcedReroll', n: eff.value, from: ctx.mv.name, notice: 'rerollDiceEnemy' })
      return null
    case "SPECIAL_PICK_ENEMY_WAZA":
      // The one of the four the app can actually enforce: it owns the move-select screen.
      plantMod(ctx.opp, { step: STEP.MOVE_SELECT, kind: 'pickedByOpponent', from: ctx.mv.name, notice: 'pickEnemyWaza' })
      return null
    // 進化セット 01–03 的「進化チャンス！」。它要第三顆骰（進化サイコロ）與中途把角色
    // 換成下一階，兩件事引擎都還沒有 —— 這不是補一個 handler 能解決的，所以先只種一個
    // 記號讓畫面說得出「這裡要擲進化骰」，狀態不動。
    //
    // 帶這兩個效果的卡在資料裡是 battle_ready: false，正常玩不到；留著這兩個 case 是為了
    // 讓「沒有 handler」與「有 handler 但還沒實作機制」分得開 —— 前者會被 roster 的測試
    // 擋下來，後者是刻意的。
    case "SPECIAL_EVOLVE":
      plantMod(ctx.mover, { step: STEP.DICE_ROLL, kind: 'evolve', hpBonus: eff.value, from: ctx.mv.name, notice: 'evolve' })
      return null
    case "SPECIAL_EXTRA_TURN":
      plantMod(ctx.mover, { step: STEP.MOVE_SELECT, kind: 'extraTurn', n: eff.value, from: ctx.mv.name, notice: 'extraTurn' })
      return null
    case "SPECIAL_SWAP_CHIP":
      plantMod(ctx.mover, { step: STEP.DICE_ROLL, kind: 'swapChip', n: eff.value, from: ctx.mv.name, notice: 'swapChip' })
      return null
    case "SPECIAL_BIND_WAZA":
      if (answer === undefined) return { kind: 'bindWaza', targetKey: ctx.oppKey, count: eff.value }
      plantMod(ctx.opp, { step: STEP.MOVE_SELECT, kind: 'banMoves', ids: answer, from: ctx.mv.name })
      return null
    case "DAMAGE_EXTRA_ENE":
      // Bare form: counts the move's own type. Every card did until EBW02-049 — see the
      // suffixed branch above.
      if (answer === undefined) return { kind: 'eneCount', effectValue: eff.value, countedType: ctx.mv.type }
      ctx.dmgToOpp += answer * eff.value
      return null
    case "MOD_DICE_STEAL":
      plantMod(ctx.opp, { step: STEP.DICE_ROLL, kind: 'diceCount', delta: -eff.value, from: ctx.mv.name })
      pushDiceModBadge(ctx.opp, ctx.mv.name, ctx.mv.type)
      plantMod(ctx.mover, { step: STEP.DICE_ROLL, kind: 'diceCount', delta: eff.value, from: ctx.mv.name })
      pushDiceModBadge(ctx.mover, ctx.mv.name, ctx.mv.type)
      return null
    case "DAMAGE_EXTRA_DICE_MISS_ENEMY":
      if (ctx.opp.committedLastMoveFailed) ctx.dmgToOpp += eff.value
      return null
    case "DAMAGE_EXTRA_DICE_MISS_SELF":
      if (ctx.mover.committedLastMoveFailed) ctx.dmgToOpp += eff.value
      return null
    default: {
      const successSelfDmgMatch = /^DAMAGE_EXTRA_DICE_SUCCESS_SELF_(.+)$/.exec(eff.type)
      if (successSelfDmgMatch) {
        const wazaId = successSelfDmgMatch[1]
        if (ctx.mover.committedLastMoveId !== null && String(ctx.mover.committedLastMoveId) === String(wazaId) && !ctx.mover.committedLastMoveFailed) {
          ctx.dmgToOpp += eff.value
        }
        return null
      }
      const successSelfSelfMatch = /^DAMAGE_SELF_DICE_SUCCESS_SELF_(.+)$/.exec(eff.type)
      if (successSelfSelfMatch) {
        const wazaId = successSelfSelfMatch[1]
        if (ctx.mover.committedLastMoveId !== null && String(ctx.mover.committedLastMoveId) === String(wazaId) && !ctx.mover.committedLastMoveFailed) {
          ctx.dmgToSelf += eff.value
        }
        return null
      }
      // Nothing claimed this type. The move still lands and deals its damage, so an unhandled
      // effect is invisible in play — which is how four of the 07-09 effects shipped doing
      // nothing at all. Record it so checkEffectCoverage can report it up front, and say so in
      // dev rather than letting it pass in silence.
      lastUnhandledType = eff.type
      if (import.meta.env?.DEV) {
        console.warn(`[effectQueue] 未實作的效果類型「${eff.type}」，此招的附加效果不會發生`)
      }
      return null
    }
  }
}

// Whether any handler claims `type`, decided by actually running the dispatcher and seeing
// whether it reached the default branch. Running it is what makes this exact: a static list of
// patterns kept alongside the dispatch would drift from it, and probing for an observable change
// instead would report a handler whose condition happened to be false as missing.
export function isEffectTypeHandled(type) {
  const probeCtx = {
    moverKey: 'a', oppKey: 'b',
    mover: { hp: 0, diceModBadges: [], moves: [] },
    opp: { hp: 0, diceModBadges: [], moves: [] },
    mv: { name: '', type: '', baseDamage: 0 },
    dmgToOpp: 0, dmgToSelf: 0
  }
  probeCtx.queue = [{ type, value: 0 }]
  probeCtx.cursor = 0
  lastUnhandledType = null
  try {
    // One step only. An effect that stops to ask has already proved it is claimed, and
    // answering it here would serve no purpose.
    advanceEffectQueue(probeCtx)
  } catch {
    // A handler that threw on the stub context is still a handler.
    return true
  }
  return lastUnhandledType !== type
}
