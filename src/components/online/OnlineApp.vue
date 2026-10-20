<script setup>
// The online lobby: every room that exists, everyone who is here, and one conversation.
//
// Three panels rather than three screens. At a venue this is read over someone's shoulder
// while they are still deciding what to play — switching tabs to find out whether anyone is
// around would make the answer cost a click, and the answer is the reason to be here.
//
// Running on MOCKED DATA (`src/data/lobbyMock.js`). Nothing below talks to a server yet: the
// lobby WebSocket is still to be built (API repo, `docs/online-battle.md`), so creating a
// room, joining one and sending a message all stop at this component. The shapes it reads are
// the shapes that socket will push, so wiring it up is replacing the import.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '../Icon.vue'
import PlayerBanner from '../tournament/PlayerBanner.vue'
import { NAMEPLATE_VERSION } from '../../game/playerNameplate'
import { avatarUrl } from '../../data/nameplateAssets'
import { currentIdentity, isSignedIn } from '../../data/currentPlayer'
import { MOCK_CHAT, MOCK_PLAYERS, MOCK_ROOMS } from '../../data/lobbyMock'

const emit = defineEmits(['back'])
const { t } = useI18n()

// The one real thing on this screen. Everyone else is mocked; the viewer is whoever is
// actually signed in, so the row to check the layout against is a row that tells the truth.
const me = computed(() => currentIdentity.value.code)
const rooms = ref(MOCK_ROOMS)
const chat = ref(MOCK_CHAT)

// Yourself first, then the mocked crowd. The server will send one list with you already in
// it; splicing you in here is the mock standing in for that, not a rule about ordering.
const players = computed(() => {
  const them = MOCK_PLAYERS
  if (!isSignedIn.value) return them
  const i = currentIdentity.value
  return [{ code: i.code, name: i.name, avatar: i.avatar, where: 'lobby' }, ...them]
})

// --- room filters ---
//
// Both on by default, because the default question is "what can I join right now" — a locked
// room and a room mid-battle are both answers of "not this one". Unticking either is how you
// go looking for a specific room instead.
//
// Remembered per browser: whoever turns the filters off is doing it because of how they use
// the lobby, and having to redo it every visit is the kind of small tax that makes people
// stop bothering.
const FILTER_KEY = 'plakoro.lobby.filters'

function loadFilters() {
  try {
    const raw = localStorage.getItem(FILTER_KEY)
    if (!raw) return { publicOnly: true, waitingOnly: true }
    const v = JSON.parse(raw)
    // Read each key on its own rather than trusting the object: a stored value from an older
    // build can be missing one, and `undefined` would silently read as unticked.
    return {
      publicOnly: v.publicOnly !== false,
      waitingOnly: v.waitingOnly !== false
    }
  } catch {
    return { publicOnly: true, waitingOnly: true }
  }
}

const saved = loadFilters()
const publicOnly = ref(saved.publicOnly)
const waitingOnly = ref(saved.waitingOnly)

watch([publicOnly, waitingOnly], () => {
  try {
    localStorage.setItem(FILTER_KEY, JSON.stringify({
      publicOnly: publicOnly.value,
      waitingOnly: waitingOnly.value
    }))
  } catch {
    // A browser that refuses storage still gets working filters, just not remembered ones.
  }
})

// Waiting rooms first. A full room is still worth showing — knowing a battle is on is half of
// what the lobby is for — but it is not the thing anyone is scanning the list for.
const sortedRooms = computed(() => rooms.value
  .filter(r => (!publicOnly.value || !r.locked) && (!waitingOnly.value || r.state === 'waiting'))
  .sort((a, b) => (a.state === 'playing') - (b.state === 'playing')))

const lobbyCount = computed(() => players.value.length)

// --- the player a row was tapped on ---
//
// A modal rather than a panel sliding up from the foot: the lobby's three boxes are all still
// behind it and still being read — the question is "who is this", not "do something down
// here", and a sheet covering the bottom half would bury the chat to answer it.
const shown = ref(null)

const shownRoom = computed(() => {
  if (!shown.value) return null
  return rooms.value.find(r =>
    r.host.code === shown.value.code || r.guest?.code === shown.value.code) || null
})

// Enough of a nameplate for the banner to draw. Avatar and name are all the presence list
// carries; background, title and medals arrive with the real lookup, and until then the
// banner falls back to the season default on its own.
const shownPlate = computed(() => shown.value && ({
  version: NAMEPLATE_VERSION,
  playerKey: `code:${shown.value.code}`,
  name: shown.value.name,
  code: shown.value.code,
  avatar: shown.value.avatar,
  background: shown.value.background,
  title: null,
  medals: { gold: 0, silver: 0, bronze: 0 },
  events: 0,
  winRate: null
}))

function onKey(e) {
  if (e.key === 'Escape' && shown.value) shown.value = null
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

// --- chat ---

const draft = ref('')
const logEl = ref(null)

function scrollToEnd() {
  nextTick(() => {
    if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight
  })
}
watch(chat, scrollToEnd, { deep: true, immediate: true })

function send() {
  const text = draft.value.trim()
  if (!text) return
  // Appended locally so the box behaves while there is no server. Once the socket is in, the
  // message goes up and the list only ever changes when one comes back down — echoing it here
  // as well would show it twice.
  chat.value = [...chat.value, {
    id: `local-${chat.value.length}`,
    kind: 'say',
    code: me.value,
    name: currentIdentity.value.name || '',
    text,
    at: ''
  }]
  draft.value = ''
}
</script>

<template>
  <div class="board select-board lb2-board">
    <div class="lb2-head">
      <h2 class="lb2-title">{{ t('lobby.title') }}</h2>
      <span class="lb2-count">{{ t('lobby.onlineCount', { n: lobbyCount }) }}</span>
    </div>

    <div class="lb2-grid">
      <!-- Rooms. Two columns, because a room card is a name and two faces — one column would
           be a list of mostly empty rows and half the rooms off the bottom. -->
      <section class="lb2-panel lb2-rooms">
        <h3 class="lb2-panel-title">
          <span>{{ t('lobby.rooms') }}</span>
          <span class="lb2-filters">
            <label class="lb2-filter">
              <input v-model="publicOnly" type="checkbox">
              <span>{{ t('lobby.filterPublic') }}</span>
            </label>
            <label class="lb2-filter">
              <input v-model="waitingOnly" type="checkbox">
              <span>{{ t('lobby.filterWaiting') }}</span>
            </label>
          </span>
        </h3>
        <div v-if="!sortedRooms.length" class="lb2-none">
          {{ publicOnly || waitingOnly ? t('lobby.noneMatch') : t('lobby.noRooms') }}
        </div>
        <div v-else class="lb2-room-grid">
          <div
            v-for="r in sortedRooms"
            :key="r.id"
            :class="['lb2-room', r.state]"
          >
            <span class="lb2-room-top">
              <!-- The number first: it is what gets read out across a table, and a list
                   scanned for one is scanned down a column, not along each line. -->
              <span class="lb2-room-no">#{{ r.no }}</span>
              <span class="lb2-room-name">{{ r.name }}</span>
              <!-- Shown, not hidden. A lock says "this one is arranged" and saves the next
                   person a wasted attempt. -->
              <Icon v-if="r.locked" class="lb2-lock" name="lock" :aria-label="t('lobby.locked')" />
            </span>
            <span class="lb2-room-body">
            <span class="lb2-room-seats">
              <span class="lb2-seat">
                <img class="lb2-face" :src="avatarUrl(r.host.avatar)" alt="" loading="lazy">
                <span class="lb2-seat-who">
                  <span class="lb2-seat-name">{{ r.host.name }}</span>
                  <span class="lb2-code">{{ r.host.code }}</span>
                </span>
              </span>
              <span class="lb2-vs">vs</span>
              <span v-if="r.guest" class="lb2-seat">
                <img class="lb2-face" :src="avatarUrl(r.guest.avatar)" alt="" loading="lazy">
                <span class="lb2-seat-who">
                  <span class="lb2-seat-name">{{ r.guest.name }}</span>
                  <span class="lb2-code">{{ r.guest.code }}</span>
                </span>
              </span>
              <span v-else class="lb2-seat empty">
                <span class="lb2-face empty"></span>
                <span class="lb2-seat-name">{{ t('lobby.openSeat') }}</span>
              </span>
            </span>
            <span class="lb2-room-foot">
              <span class="lb2-room-state">{{ t('lobby.state.' + r.state) }}</span>
              <!-- The card is not itself the button: a room can be watchable, joinable or
                   neither, and only the button can say which. A battle whose host turned
                   spectating off carries none at all — plainer than a greyed-out one. -->
              <button
                v-if="r.state === 'waiting'"
                class="lb2-room-go"
                type="button"
              >{{ t('lobby.enter') }}</button>
              <button
                v-else-if="r.spectate"
                class="lb2-room-go watch"
                type="button"
              >{{ t('lobby.spectate') }}</button>
            </span>
            </span>
          </div>
        </div>
      </section>

      <aside class="lb2-side">
        <!-- Who is here, and where they went. A name with nothing beside it reads as
             available, which is wrong for someone two turns into a battle. -->
        <section class="lb2-panel lb2-people">
          <h3 class="lb2-panel-title">{{ t('lobby.people') }}</h3>
          <ul class="lb2-people-list">
            <li v-for="p in players" :key="p.code">
              <button
                :class="['lb2-person', { me: p.code === me }]"
                type="button"
                @click="shown = p"
              >
                <img class="lb2-face sm" :src="avatarUrl(p.avatar)" alt="" loading="lazy">
                <span class="lb2-who">
                  <span class="lb2-person-name">{{ p.name }}</span>
                  <span class="lb2-code">{{ p.code }}</span>
                </span>
                <span :class="['lb2-where', p.where]">{{ t('lobby.where.' + p.where) }}</span>
              </button>
            </li>
          </ul>
        </section>

        <section class="lb2-panel lb2-chat">
          <h3 class="lb2-panel-title">{{ t('lobby.chat') }}</h3>
          <div ref="logEl" class="lb2-log">
            <p v-for="m in chat" :key="m.id" :class="['lb2-msg', m.kind]">
              <template v-if="m.kind === 'say'">
                <span class="lb2-msg-name">{{ m.name }}</span>
                <span class="lb2-msg-text">{{ m.text }}</span>
              </template>
              <span v-else class="lb2-msg-text">{{ m.text }}</span>
            </p>
          </div>
          <form class="lb2-say" @submit.prevent="send">
            <input
              v-model="draft"
              class="lb2-input"
              type="text"
              maxlength="80"
              :placeholder="t('lobby.sayPlaceholder')"
            >
            <button class="lb2-send" type="submit" :disabled="!draft.trim()">{{ t('lobby.send') }}</button>
          </form>
        </section>
      </aside>
    </div>

    <!-- Centred, not a bottom sheet: see `shown` above. No scrim either — the lobby behind it
         is what you were reading a second ago and is about to go back to being readable; a
         dimmed room to show one card is a bigger gesture than the question deserves. -->
    <div v-if="shown" class="modal-overlay lb2-modal-wrap" @click.self="shown = null">
      <div class="modal-sheet lb2-modal">
        <!-- The same black bar the panels and room cards wear, so a dialog with no scrim
             behind it still reads as its own thing. The X lives on it rather than floating
             over the banner, where it had no contrast to sit against. -->
        <div class="lb2-modal-bar">
          <span>{{ t('lobby.modal.title') }}</span>
          <button class="lb2-modal-x" type="button" :aria-label="t('common.close')" @click="shown = null">
            <Icon name="x" />
          </button>
        </div>

        <div class="lb2-modal-body">
        <PlayerBanner :nameplate="shownPlate" size="lg" />

        <dl class="lb2-facts">
          <dt>{{ t('lobby.modal.code') }}</dt>
          <dd>{{ shown.code }}</dd>
          <dt>{{ t('lobby.modal.status') }}</dt>
          <dd>{{ t('lobby.where.' + shown.where) }}</dd>
          <!-- Only when they are in one. A blank row would read as "no room", which is a
               different thing from "the lobby". -->
          <template v-if="shownRoom">
            <dt>{{ t('lobby.modal.room') }}</dt>
            <dd>#{{ shownRoom.no }} {{ shownRoom.name }}</dd>
          </template>
        </dl>
        </div>
      </div>
    </div>

    <!-- Open a room sits beside the way out, the way the two choices actually present
         themselves: do something here, or leave. -->
    <div class="lb2-foot">
      <button class="btn secondary lb2-foot-btn" @click="emit('back')">{{ t('common.back') }}</button>
      <button class="btn lb2-foot-btn">{{ t('lobby.createRoom') }}</button>
    </div>
  </div>
</template>

<style scoped>
.lb2-board {
  display: flex;
  flex-direction: column;
  min-height: 0;
  gap: 0.375rem;
}

.lb2-head { flex-shrink: 0; display: flex; align-items: baseline; justify-content: center; gap: 0.5rem; }
.lb2-title { margin: 0; font-size: 1.125rem; font-weight: 900; color: var(--ink); }
.lb2-count { font-size: 0.625rem; font-weight: 700; color: var(--sub); font-variant-numeric: tabular-nums; }

/* Rooms take the width they need to stay two-up; the side column is fixed, because a
   presence list and a chat log do not get better at being wider. */
.lb2-grid {
  flex: 1 1 0%;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 13rem;
  gap: 0.375rem;
}

.lb2-rooms { min-height: 0; }
.lb2-room-grid {
  flex: 1 1 0%;
  min-height: 0;
  overflow-y: auto;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.375rem;
  align-content: start;
  padding: 0.375rem 0.4375rem;
}
.lb2-none { padding: 2rem 0; text-align: center; font-size: 0.75rem; font-weight: 700; color: var(--sub); }

.lb2-room {
  display: flex;
  flex-direction: column;
  border: 0.0625rem solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--card);
  font-family: inherit;
  text-align: left;
  /* The name bar runs to the card's edge, so the padding belongs to the body below it. */
  padding: 0;
}
/* Deliberately NOT overflow:hidden to clip the bar into the card's rounded corner. That makes
   the card a scroll container, whose automatic minimum size is zero — the auto-sized grid row
   then measured every card as just its title bar and the rest was never given height. The bar
   rounds its own two corners instead, inset by the card's border. */
.lb2-room-body { display: flex; flex-direction: column; gap: 0.25rem; padding: 0.375rem 0.5rem; }
/* Every battle greys, watchable or not — "already started" is the thing to read off the list
   at a glance, and making it depend on a setting buried in the room would mean looking twice.
   Faded per part rather than on the card, so the watch button stays crisp: the card is past
   tense, the button is not. */
.lb2-room.playing .lb2-room-top,
.lb2-room.playing .lb2-room-seats,
.lb2-room.playing .lb2-room-state { opacity: 0.45; }

/* The room's own title bar, the same black strip the three panels wear. A card is a room, and
   this is the line that names it — stated, not a caption floating inside white. */
.lb2-room-top {
  display: flex;
  align-items: center;
  gap: 0.3125rem;
  /* Shorter than the panel header above it — see the note there. */
  height: 1.3125rem;
  padding: 0 0.5rem;
  background: #1F1F1D;
  border-radius: calc(var(--radius-sm) - 0.0625rem) calc(var(--radius-sm) - 0.0625rem) 0 0;
}
/* Same white as the name. Separated by size rather than by fading it out — a number people
   read off the screen to each other has to survive a photo of it. */
.lb2-room-no {
  flex: none;
  font-size: 0.5rem;
  font-weight: 900;
  color: #fff;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}
.lb2-room-name {
  flex: 1;
  min-width: 0;
  font-size: 0.5625rem;
  font-weight: 800;
  color: #fff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lb2-lock { flex: none; font-size: 0.75rem; color: #fff; }

.lb2-room-seats { display: flex; align-items: center; gap: 0.3125rem; min-width: 0; }
.lb2-seat { display: flex; align-items: center; gap: 0.1875rem; min-width: 0; flex: 1; }
/* Name over code rather than beside it: side by side the two share one line's width and the
   name — the part anyone actually recognises — is what gets cut. */
.lb2-seat-who { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }
.lb2-seat-name {
  font-size: 0.5625rem;
  font-weight: 700;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lb2-seat.empty .lb2-seat-name { color: var(--sub); }
.lb2-vs { flex: none; font-size: 0.5rem; font-weight: 800; color: var(--sub); }

/* The player number, wherever a player is named. Quieter than the name: it is how you tell
   two 阿淞 apart, not what you call either of them. */
.lb2-code {
  flex: none;
  font-size: 0.4375rem;
  font-weight: 700;
  color: var(--sub);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}

.lb2-face {
  flex: none;
  width: 1.125rem;
  height: 1.125rem;
  border-radius: 0.25rem;
  object-fit: cover;
  background: var(--line);
}
.lb2-face.sm { width: 1rem; height: 1rem; }
/* A dashed hole rather than a placeholder portrait — the seat is empty, and a grey face
   reads as a player whose artwork failed to load. */
.lb2-face.empty { display: block; background: none; border: 0.0625rem dashed var(--line); }

/* State on the left, the way in on the right — the card's last line reads as "this is what
   it is, and this is what you can do about it". */
.lb2-room-foot { display: flex; align-items: center; gap: 0.375rem; min-height: 0.9375rem; }
.lb2-room-state { font-size: 0.5rem; font-weight: 700; color: var(--sub); }
.lb2-room-go.watch { background: transparent; color: var(--ink); box-shadow: inset 0 0 0 0.0625rem var(--ink); }
.lb2-room-go {
  margin-left: auto;
  padding: 0.125rem 0.4375rem;
  border: 0;
  border-radius: 0.25rem;
  background: #1F1F1D;
  font-family: inherit;
  font-size: 0.5rem;
  font-weight: 800;
  color: #fff;
  cursor: pointer;
}

.lb2-side { min-height: 0; display: flex; flex-direction: column; gap: 0.375rem; }
.lb2-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 0.0625rem solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--card);
  /* The header bar runs to the panel's edge, so the padding belongs to the contents below it
     rather than to the panel. */
  overflow: hidden;
}
/* A solid bar, not a quiet label. Three panels on one screen need their edges stated, and a
   grey caption inside a white card leaves the reader working out where one ends. */
.lb2-panel-title {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  /* Stated rather than left to the text: the panel header is the parent of the cards inside
     it and reads as the taller of the two bars, which font size alone had backwards. */
  height: 1.5rem;
  padding: 0 0.5rem;
  background: #1F1F1D;
  font-size: 0.6875rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #fff;
}

/* In the header rather than above the list: they are a property of what the list is showing,
   and a strip of their own would push the rooms down by a row for something read once. */
.lb2-filters { margin-left: auto; display: flex; align-items: center; gap: 0.625rem; font-size: 0.5625rem; }
.lb2-filter {
  display: flex;
  align-items: center;
  gap: 0.1875rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: rgba(255, 255, 255, 0.85);
  cursor: pointer;
  user-select: none;
}
.lb2-filter input {
  width: 0.625rem;
  height: 0.625rem;
  margin: 0;
  cursor: pointer;
  /* The browser's own tick, recoloured. Drawing a box by hand here would be a third checkbox
     style in the project for no gain. */
  accent-color: #fff;
}

/* The two side panels split the column. People gets the smaller share: the list is scannable
   at a glance, the conversation is the one you read. */
.lb2-people { flex: 2 1 0%; }
.lb2-chat { flex: 3 1 0%; }

.lb2-people-list {
  flex: 1 1 0%;
  min-height: 0;
  overflow-y: auto;
  margin: 0;
  padding: 0.3125rem 0.4375rem;
  list-style: none;
}
.lb2-person {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  width: 100%;
  padding: 0.0625rem 0.125rem;
  border: 0;
  border-radius: 0.25rem;
  background: none;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.lb2-person:hover { background: var(--bg); }
/* One shrinking group, so the code stays with the name it belongs to instead of drifting off
   towards the status on the right. */
.lb2-who { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 0.1875rem; }
.lb2-person-name {
  min-width: 0;
  font-size: 0.5625rem;
  font-weight: 700;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lb2-person.me .lb2-person-name { font-weight: 900; }
.lb2-where { flex: none; font-size: 0.4375rem; font-weight: 700; color: var(--sub); }
.lb2-where.battle { color: var(--ink); }

.lb2-log {
  flex: 1 1 0%;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  padding: 0.3125rem 0.4375rem;
}
.lb2-msg { margin: 0; font-size: 0.5625rem; line-height: 1.35; }
.lb2-msg-name { font-weight: 900; color: var(--ink); margin-right: 0.25rem; }
.lb2-msg-text { font-weight: 600; color: var(--ink); overflow-wrap: anywhere; }
/* The lobby's own voice, set apart by weight and colour rather than an icon or a bracket —
   it is the same stream, just not someone talking. */
.lb2-msg.system .lb2-msg-text { font-weight: 700; color: var(--sub); font-style: italic; }

.lb2-say { flex-shrink: 0; display: flex; gap: 0.1875rem; padding: 0 0.4375rem 0.375rem; }
.lb2-input {
  flex: 1;
  min-width: 0;
  padding: 0.25rem 0.375rem;
  border: 0.0625rem solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg);
  font-family: inherit;
  font-size: 0.5625rem;
  font-weight: 700;
  color: var(--ink);
}
.lb2-input:focus { outline: 0.0625rem solid var(--accent-strong); }
.lb2-send {
  flex: none;
  padding: 0.25rem 0.5rem;
  border: 0;
  border-radius: var(--radius-sm);
  background: #1F1F1D;
  font-family: inherit;
  font-size: 0.5625rem;
  font-weight: 800;
  color: #fff;
  cursor: pointer;
}
.lb2-send:disabled { opacity: 0.35; cursor: default; }

/* The shared overlay stacks its sheet at the foot and dims the room; this one centres and
   does neither. Still a full-size layer so a click anywhere outside closes it. */
.lb2-modal-wrap { align-items: center; background: none; }
.lb2-modal {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 17rem;
  border-radius: 0.25rem;
  /* The title bar runs to the card's edge; the body below it carries the padding. */
  padding: 0;
  overflow: hidden;
  /* With nothing dimmed behind it, the shadow is what separates it from the lobby — deeper
     than the shared sheet's, and on its own: an outline as well read as a second frame
     against the panels it is sitting on top of. */
  box-shadow: 0 0.5rem 2rem rgba(40, 38, 32, 0.28);
}
.lb2-modal-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.25rem 0.375rem 0.25rem 0.5rem;
  background: #1F1F1D;
  font-size: 0.5625rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #fff;
}
.lb2-modal-x {
  margin-left: auto;
  display: flex;
  padding: 0.125rem;
  border: 0;
  border-radius: 0.1875rem;
  background: none;
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.75);
  cursor: pointer;
}
.lb2-modal-x:hover { color: #fff; background: rgba(255, 255, 255, 0.14); }

.lb2-modal-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 0.875rem 0.875rem;
}
/* Label left, value right, one row each — a definition list because that is what it is. */
.lb2-facts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.1875rem 0.75rem;
  width: 100%;
  margin: 0;
}
.lb2-facts dt { font-size: 0.5625rem; font-weight: 700; color: var(--sub); }
.lb2-facts dd {
  margin: 0;
  text-align: right;
  font-size: 0.625rem;
  font-weight: 800;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.lb2-foot { flex-shrink: 0; display: flex; justify-content: center; gap: 0.375rem; padding-top: 0.125rem; }
.lb2-foot-btn { padding: 0.3125rem 1.125rem; font-size: 0.75rem; }
</style>
