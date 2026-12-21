/* which dances a game plays, and where each character's video of a dance lives */
export const DEFAULT_CHARACTER = 'kelinci'

/* a dancer's avatar (ids in profiles.js; "bear" is Froggy) decides which character's videos play */
const AVATAR_CHARACTERS = { bunny: 'kelinci', kitty: 'kucing', bear: 'katak' }
export const characterFor = (avatar) => AVATAR_CHARACTERS[avatar] || DEFAULT_CHARACTER

/* the first game always plays these, in this order; every later game draws from the others */
const FIRST_ROUNDS = ['IMG_5213', 'IMG_5205', 'IMG_5215']
const OTHER_DANCES = ['IMG_5207', 'IMG_5208', 'IMG_5209', 'IMG_5214', 'IMG_5216', 'IMG_5217']

const ALL_DANCES = [...FIRST_ROUNDS, ...OTHER_DANCES]

let firstGamePlayed = false

/* one dance id per round; the id also names the pose file (output/<id>_pose.npz) */
export function pickDances() {
	/* for collecting training data: ?dances=IMG_5205,IMG_5207,IMG_5208 plays exactly these 3 dances */
	const chosen = new URLSearchParams(window.location.search).get('dances')?.split(',').filter((id) => ALL_DANCES.includes(id))
	if (chosen?.length === FIRST_ROUNDS.length) return chosen
	if (!firstGamePlayed) return FIRST_ROUNDS
	const pool = [...OTHER_DANCES]
	return FIRST_ROUNDS.map(() => pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
}

export function markGameStarted() {
	firstGamePlayed = true
}

export const videoPath = (character, dance) => `/video/${character}/${dance}.mp4`
