/*
 * Saltare's soundtrack, synthesized live with the Web Audio API — no audio files.
 * An original, cheerful loop: marimba melody, ukulele-style chord stabs,
 * bouncy bass and soft claps over a I–V–vi–IV progression in C major.
 */

const BPM = 112
const STEP = 60 / BPM / 2 // one eighth note, in seconds
const STEPS_PER_BAR = 8
const MUTE_KEY = 'saltare-muted'

const mtof = (midi) => 440 * 2 ** ((midi - 69) / 12)

/* C – G – Am – F, twice */
const CHORDS = [[60, 64, 67], [59, 62, 67], [57, 60, 64], [57, 60, 65]]
const BASS_ROOTS = [48, 43, 45, 41]
/* eight bars of eighth notes; null is a rest */
const MELODY = [
	[76, 79, null, 76, 74, 72, 74, null],
	[74, null, 79, null, 71, null, 74, null],
	[72, 76, 81, null, 79, 76, 72, null],
	[69, 72, 77, null, 76, null, 74, null],
	[79, null, 76, 79, 84, null, 79, null],
	[79, 77, 74, null, 71, 74, 79, null],
	[81, 79, 76, null, 72, 76, 81, null],
	[81, null, 79, null, 77, 76, 74, null],
]
const LOOP_STEPS = MELODY.length * STEPS_PER_BAR

let ctx = null
let master = null
let musicBus = null
let sfxBus = null
let noise = null
let timer = null
let nextTime = 0
let step = 0
let playing = false
let muted = readMuted()
const listeners = new Set()

function readMuted() {
	try { return window.localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

function ensureContext() {
	if (ctx) return ctx
	const AudioContextClass = window.AudioContext || window.webkitAudioContext
	if (!AudioContextClass) return null
	ctx = new AudioContextClass()
	master = ctx.createGain()
	master.gain.value = muted ? 0 : 1
	master.connect(ctx.destination)
	const compressor = ctx.createDynamicsCompressor()
	compressor.threshold.value = -18
	compressor.ratio.value = 3
	compressor.connect(master)
	musicBus = ctx.createGain()
	musicBus.gain.value = 0.5
	musicBus.connect(compressor)
	sfxBus = ctx.createGain()
	sfxBus.gain.value = 0.55
	sfxBus.connect(compressor)
	noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
	const data = noise.getChannelData(0)
	for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) ctx.suspend()
		else if (!muted) ctx.resume()
	})
	return ctx
}

/* ——— instruments ——— */
function envelope(time, peak, length, attack = 0.005) {
	const gain = ctx.createGain()
	gain.gain.setValueAtTime(0.0001, time)
	gain.gain.linearRampToValueAtTime(peak, time + attack)
	gain.gain.exponentialRampToValueAtTime(0.0001, time + length)
	return gain
}

function tone(time, frequency, length, peak, type, bus) {
	const osc = ctx.createOscillator()
	const gain = envelope(time, peak, length)
	osc.type = type
	osc.frequency.value = frequency
	osc.connect(gain).connect(bus)
	osc.start(time)
	osc.stop(time + length + 0.05)
}

function mallet(time, midi, length, peak = 0.3, bus = musicBus) {
	tone(time, mtof(midi), length, peak, 'sine', bus)
	tone(time, mtof(midi) * 4, 0.06, peak * 0.25, 'sine', bus) // the bright "tok" of a marimba
}

function stab(time, notes) {
	notes.forEach((midi) => tone(time, mtof(midi), 0.22, 0.06, 'triangle', musicBus))
}

function bass(time, midi, length) {
	tone(time, mtof(midi), length, 0.32, 'triangle', musicBus)
}

function kick(time) {
	const osc = ctx.createOscillator()
	const gain = envelope(time, 0.7, 0.24, 0.002)
	osc.frequency.setValueAtTime(150, time)
	osc.frequency.exponentialRampToValueAtTime(45, time + 0.12)
	osc.connect(gain).connect(musicBus)
	osc.start(time)
	osc.stop(time + 0.3)
}

function noiseHit(time, filterType, frequency, peak, length) {
	const source = ctx.createBufferSource()
	const filter = ctx.createBiquadFilter()
	source.buffer = noise
	filter.type = filterType
	filter.frequency.value = frequency
	source.connect(filter).connect(envelope(time, peak, length, 0.002)).connect(musicBus)
	source.start(time)
	source.stop(time + length + 0.05)
}

/* ——— sequencer ——— */
function playStep(index, time) {
	const bar = Math.floor(index / STEPS_PER_BAR)
	const beat = index % STEPS_PER_BAR
	const chord = bar % CHORDS.length
	const root = BASS_ROOTS[chord]

	if (beat === 0 || beat === 4 || (beat === 5 && bar % 2 === 1)) kick(time)
	if (beat === 2 || beat === 6) noiseHit(time, 'bandpass', 1800, 0.28, 0.12)
	if (beat % 2 === 1) {
		noiseHit(time, 'highpass', 7000, 0.08, 0.04)
		stab(time, CHORDS[chord])
	}
	if (beat === 0 || beat === 3 || beat === 6) bass(time, root, STEP * 1.6)
	if (beat === 4) bass(time, root + 7, STEP * 1.6)

	const note = MELODY[bar][beat]
	if (note !== null) {
		const nextIsRest = MELODY[bar][beat + 1] === null
		mallet(time, note, STEP * (nextIsRest ? 2.6 : 1.6))
	}
	if (beat === 0 && bar % 4 === 0) mallet(time, 96, 1.2, 0.08) // a little sparkle every four bars
}

function schedule() {
	if (nextTime < ctx.currentTime - 0.05) nextTime = ctx.currentTime + 0.05 // tab was asleep: skip, don't pile up
	while (nextTime < ctx.currentTime + 0.12) {
		playStep(step, nextTime)
		nextTime += STEP
		step = (step + 1) % LOOP_STEPS
	}
}

/* ——— public api ——— */
export function startMusic() {
	if (!ensureContext()) return
	if (!muted) ctx.resume()
	if (playing) return
	playing = true
	step = 0
	nextTime = ctx.currentTime + 0.08
	timer = window.setInterval(schedule, 25)
}

export function stopMusic() {
	playing = false
	window.clearInterval(timer)
}

export function isMuted() {
	return muted
}

export function setMuted(value) {
	muted = value
	try { window.localStorage.setItem(MUTE_KEY, value ? '1' : '0') } catch { /* private mode: just don't remember */ }
	if (ctx) {
		master.gain.setTargetAtTime(value ? 0 : 1, ctx.currentTime, 0.05)
		if (value) window.setTimeout(() => muted && ctx.suspend(), 200)
		else ctx.resume()
	}
	listeners.forEach((listener) => listener())
}

export function subscribeMuted(listener) {
	listeners.add(listener)
	return () => listeners.delete(listener)
}

/* little sound effects, played over the music */
function sfx(play) {
	if (muted || !ensureContext()) return
	ctx.resume()
	play(ctx.currentTime + 0.01)
}

export const sounds = {
	tick: () => sfx((t) => mallet(t, 79, 0.25, 0.45, sfxBus)),
	go: () => sfx((t) => [84, 88, 91].forEach((midi) => mallet(t, midi, 0.5, 0.3, sfxBus))),
	cheer: () => sfx((t) => [72, 76, 79, 84].forEach((midi, i) => mallet(t + i * 0.08, midi, 0.4, 0.35, sfxBus))),
	fanfare: () => sfx((t) => {
		;[72, 76, 79].forEach((midi, i) => mallet(t + i * 0.12, midi, 0.3, 0.35, sfxBus))
		;[79, 84, 88].forEach((midi) => mallet(t + 0.4, midi, 1.2, 0.3, sfxBus))
	}),
}
