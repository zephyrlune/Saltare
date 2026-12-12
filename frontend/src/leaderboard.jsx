import { useEffect, useState } from 'react'
import { getPlayerStanding, getTopScores } from './scores.js'
import { Critter, CritterFace, Sparkle, StarShape, StoryBackdrop } from './scenery.jsx'
import styles from './leaderboard.module.css'
import { SoundToggle } from './SoundToggle.jsx'

function useLeaderboard(currentId) {
	const [status, setStatus] = useState('loading')
	const [entries, setEntries] = useState([])
	const [standing, setStanding] = useState(null)
	const [reloadKey, setReloadKey] = useState(0)

	useEffect(() => {
		let active = true

		getTopScores()
			.then(async (scores) => {
				/* if this dancer isn't in the top list, also fetch their own entry and rank */
				const inTop = scores.some((entry) => entry.id === currentId)
				const own = currentId && !inTop ? await getPlayerStanding(currentId).catch(() => null) : null
				if (!active) return
				setEntries(scores)
				setStanding(own)
				setStatus(scores.length ? 'ready' : 'empty')
			})
			.catch((error) => {
				console.error('[Saltare] Could not load leaderboard:', error.code || '', error.message)
				if (active) setStatus('error')
			})

		return () => { active = false }
	}, [reloadKey, currentId])

	const reload = () => {
		setStatus('loading')
		setReloadKey((value) => value + 1)
	}

	return { entries, standing, status, reload }
}

const MEDALS = {
	1: { fill: '#ffd43b', shine: '#fff8c9', ribbon: '#f26b1d' },
	2: { fill: '#dfe9f5', shine: '#ffffff', ribbon: '#1e6fe0' },
	3: { fill: '#f0a46a', shine: '#ffe0c4', ribbon: '#3e8a5e' },
}

function Medal({ rank }) {
	const medal = MEDALS[rank]
	return (
		<svg className={styles.medal} viewBox="0 0 48 52" aria-hidden="true">
			<path d="M14 2 L22 22 L16 26 L8 6Z" fill={medal.ribbon} stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" />
			<path d="M34 2 L26 22 L32 26 L40 6Z" fill={medal.ribbon} stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" />
			<circle cx="24" cy="32" r="17" fill={medal.fill} stroke="var(--ink)" strokeWidth="3" />
			<ellipse cx="18" cy="25" rx="5" ry="3" fill={medal.shine} transform="rotate(-30 18 25)" />
			<text x="24" y="38.5" textAnchor="middle" fontFamily="Cherry Bomb One, Fredoka, sans-serif" fontSize="18" fill="var(--ink)">{rank}</text>
		</svg>
	)
}

function LeaderboardList({ entries, standing, currentId }) {
	const rows = entries.map((entry, index) => ({ ...entry, rank: index + 1 }))
	if (standing) rows.push({ ...standing, pinned: true })

	return (
		<ol className={styles.list} aria-label="Top dancers">
			{rows.map((entry, index) => {
				const { rank } = entry
				const isPlayer = entry.id === currentId
				const podium = rank <= 3 && !entry.pinned
				return (
					<li key={entry.id} className={`${styles.row} ${podium ? styles[`podium${rank}`] : ''} ${isPlayer ? styles.playerRow : ''} ${entry.pinned ? styles.pinnedRow : ''}`} style={{ '--row-delay': `${Math.min(index, 8) * 60}ms` }}>
						<span className={styles.rank}>
							{podium ? <><Medal rank={rank} /><span className={styles.visuallyHidden}>Rank {rank}</span></> : <span className={styles.rankNumber}>{rank}</span>}
						</span>
						<span className={styles.name}>
							<CritterFace kind={entry.avatar || 'bunny'} className={styles.rowCritter} />
							<span className={styles.nameText}>{entry.name}</span>
							{isPlayer && <span className={styles.youTag}>you!</span>}
						</span>
						<span className={styles.scoreCell}>
							<span className={styles.scoreTrack} aria-hidden="true"><span className={styles.scoreFill} style={{ width: `${Math.max(0, Math.min(100, entry.score))}%` }} /></span>
							<strong>{entry.score}</strong>
							<StarShape className={styles.rowStar} />
						</span>
					</li>
				)
			})}
		</ol>
	)
}

function EmptyState({ onPlay }) {
	return <div className={styles.message}>
		<Critter kind="bear" className={styles.messageCritter} still />
		<strong>No stars yet!</strong>
		<span>Be the very first dancer on the board.</span>
		{onPlay && <button type="button" className="candy-btn candy-btn--primary" onClick={onPlay}>Let&rsquo;s dance!</button>}
	</div>
}

export function LeaderboardScreen({ currentId = null, onBack, onPlay }) {
	const { entries, standing, status, reload } = useLeaderboard(currentId)

	return (
		<main className={styles.screen}>
			<StoryBackdrop road={false} className={styles.backdrop} />

			<section className={styles.book} aria-labelledby="board-title">
				<header className={styles.header}>
					<button type="button" className={`candy-btn candy-btn--small ${styles.backButton}`} onClick={onBack}>
						<svg className="btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 5.3a1 1 0 0 1 0 1.4L9.4 12l5.3 5.3a1 1 0 1 1-1.4 1.4l-6-6a1 1 0 0 1 0-1.4l6-6a1 1 0 0 1 1.4 0Z" fill="currentColor" /></svg>
						Back
					</button>
					<div className={styles.banner}>
						<Sparkle className={styles.bannerSparkle} color="var(--sun)" />
						<h1 id="board-title">Star Dancers</h1>
						<Sparkle className={styles.bannerSparkle} color="var(--sun)" />
					</div>
					<SoundToggle className={styles.soundButton} />
				</header>

				<div className={styles.columns} aria-hidden="true"><span>Rank</span><span>Dancer</span><span>Score</span></div>

				<div className={styles.body} tabIndex={status === 'ready' ? 0 : undefined} role={status === 'ready' ? 'region' : undefined} aria-label={status === 'ready' ? 'Leaderboard scores' : undefined}>
					{status === 'loading' && <div className={styles.loadingRows} role="status" aria-label="Loading scores">{Array.from({ length: 6 }, (_, index) => <div key={index} className={styles.skeletonRow} style={{ animationDelay: `${index * 100}ms` }} />)}</div>}
					{status === 'empty' && <EmptyState onPlay={onPlay} />}
					{status === 'error' && <div className={styles.message}>
						<Critter kind="kitty" className={styles.messageCritter} still />
						<strong>Oh no, the stars got lost!</strong>
						<span>We couldn&rsquo;t load the scores.</span>
						<button type="button" className="candy-btn candy-btn--sky" onClick={reload}>Try again</button>
					</div>}
					{status === 'ready' && <LeaderboardList entries={entries} standing={standing} currentId={currentId} />}
				</div>

				<footer className={styles.footer}>
					<span>{status === 'loading' ? 'Counting the stars…' : `${entries.length} dancer${entries.length === 1 ? '' : 's'}`}</span>
					<span>Top 10 of all time</span>
				</footer>

				<Critter kind="bunny" className={styles.peekCritter} delay={-0.4} />
			</section>
		</main>
	)
}

export default LeaderboardScreen
