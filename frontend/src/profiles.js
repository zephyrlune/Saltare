/*
 * Dancer profiles live on this device only (like "who's watching?" profiles).
 * Each profile has its own id, which is also its leaderboard entry id, so
 * several kids can share one laptop and still each have their own best score.
 */

const PROFILES_KEY = 'saltare-dancers'
const CURRENT_KEY = 'saltare-current-dancer'

export const AVATARS = [
	{ id: 'bunny', label: 'Bunny' },
	{ id: 'kitty', label: 'Kitty' },
	{ id: 'bear', label: 'Froggy' },
]

function read(key, fallback) {
	try {
		const raw = window.localStorage.getItem(key)
		return raw ? JSON.parse(raw) : fallback
	} catch {
		return fallback
	}
}

function write(key, value) {
	try { window.localStorage.setItem(key, JSON.stringify(value)) } catch { /* private mode: profiles just won't be remembered */ }
}

function newId() {
	if (window.crypto?.randomUUID) return window.crypto.randomUUID()
	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function loadProfiles() {
	const profiles = read(PROFILES_KEY, []).filter((profile) => profile?.id && profile?.name)
	const currentId = read(CURRENT_KEY, null)
	return { profiles, currentId: profiles.some((profile) => profile.id === currentId) ? currentId : null }
}

export function createProfile(profiles, { name, avatar }) {
	const profile = { id: newId(), name: name.trim().slice(0, 20), avatar }
	const next = [...profiles, profile]
	write(PROFILES_KEY, next)
	write(CURRENT_KEY, profile.id)
	return { profiles: next, profile }
}

export function chooseProfile(id) {
	write(CURRENT_KEY, id)
}
