import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore'
import { db, ensureSignedIn } from './firebase'

/* one document per dancer profile, keeping only their best score */
const players = collection(db, 'players')

const toEntry = (snapshot) => {
  const data = snapshot.data()
  return { id: snapshot.id, name: data.name, avatar: data.avatar, score: data.bestScore }
}

export async function saveScore(profile, score) {
  const user = await ensureSignedIn()
  const ref = doc(players, profile.id)
  const clean = Math.max(0, Math.min(100, Math.round(score)))

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref)
    const previous = snapshot.exists() ? snapshot.data() : null
    const previousBest = previous ? previous.bestScore : null
    const best = Math.max(previousBest ?? 0, clean)
    const data = {
      owner: user.uid,
      name: profile.name.trim().slice(0, 20),
      avatar: profile.avatar,
      bestScore: best,
      lastScore: clean,
      plays: (previous?.plays ?? 0) + 1,
      updatedAt: serverTimestamp(),
    }
    if (previous) transaction.update(ref, data)
    else transaction.set(ref, { ...data, createdAt: serverTimestamp() })
    return { best, previousBest, isNewBest: previousBest === null || clean > previousBest }
  })
}

export async function getTopScores(n = 10) {
  const snapshot = await getDocs(query(players, orderBy('bestScore', 'desc'), limit(n)))
  return snapshot.docs.map(toEntry)
}

/* this dancer's entry and real rank, for when they're not in the top list */
export async function getPlayerStanding(id) {
  const snapshot = await getDoc(doc(players, id))
  if (!snapshot.exists()) return null
  const entry = toEntry(snapshot)
  const ahead = await getCountFromServer(query(players, where('bestScore', '>', entry.score)))
  return { ...entry, rank: ahead.data().count + 1 }
}
