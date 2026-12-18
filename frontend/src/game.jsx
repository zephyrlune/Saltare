import { useCallback, useEffect, useRef, useState } from 'react'
import styles from './game.module.css'
import { Critter, Sparkle, StarShape, StoryBackdrop } from './scenery.jsx'
import { SoundToggle } from './SoundToggle.jsx'
import { sounds } from './music.js'
import { DEFAULT_CHARACTER, markGameStarted, pickDances, videoPath } from './dances.js'

const TOTAL_ROUNDS = 3

function HomeIcon() {
	return <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M11.3 3.3a1 1 0 0 1 1.4 0l8 7.6A1 1 0 0 1 20 12.6h-1.5V20a1 1 0 0 1-1 1H14v-5.5h-4V21H6.5a1 1 0 0 1-1-1v-7.4H4a1 1 0 0 1-.7-1.7l8-7.6Z" fill="currentColor" /></svg>
}

function RoundStars({ round, finished }) {
	return (
		<div className={styles.roundStars} role="status" aria-live="polite">
			<span className={styles.visuallyHidden}>{finished ? 'All rounds complete' : `Round ${round} of ${TOTAL_ROUNDS}`}</span>
			<span className={styles.roundLabel} aria-hidden="true">{finished ? 'All done!' : `Round ${round}`}</span>
			<span className={styles.starRow} aria-hidden="true">
				{Array.from({ length: TOTAL_ROUNDS }, (_, index) => {
					const number = index + 1
					const done = finished || number < round
					const current = !finished && number === round
					return <span key={number} className={`${styles.roundStar} ${current ? styles.currentStar : ''}`}><StarShape filled={done || current} /></span>
				})}
			</span>
		</div>
	)
}

function LeaveDialog({ onYes, onNo }) {
	const stayRef = useRef(null)
	const dialogRef = useRef(null)

	useEffect(() => {
		stayRef.current?.focus()
		const handleKeyDown = (event) => {
			if (event.key === 'Escape') onNo()
			if (event.key !== 'Tab') return
			const focusable = dialogRef.current?.querySelectorAll('button') || []
			if (!focusable.length) return
			const first = focusable[0]
			const last = focusable[focusable.length - 1]
			if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
			else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
		}
		document.addEventListener('keydown', handleKeyDown)
		return () => document.removeEventListener('keydown', handleKeyDown)
	}, [onNo])

	return (
		<div className={styles.modalBackdrop} onMouseDown={(event) => event.target === event.currentTarget && onNo()}>
			<section ref={dialogRef} className={styles.leaveDialog} role="alertdialog" aria-modal="true" aria-labelledby="leave-title" aria-describedby="leave-copy">
				<Critter kind="bunny" className={styles.dialogCritter} still />
				<h2 id="leave-title">Leave the dance floor?</h2>
				<p id="leave-copy">Your stars from this dance won&rsquo;t be saved.</p>
				<div className={styles.dialogActions}>
					<button ref={stayRef} type="button" className="candy-btn candy-btn--primary" onClick={onNo}>Keep dancing</button>
					<button type="button" className="candy-btn" onClick={onYes}>Go home</button>
				</div>
			</section>
		</div>
	)
}

export function GameScreen({ round = 1, status = 'playing', onBack, children, finishedContent }) {
	const [leaving, setLeaving] = useState(false)
	const homeRef = useRef(null)
	const finished = status === 'finished'

	const stay = () => {
		setLeaving(false)
		window.requestAnimationFrame(() => homeRef.current?.focus())
	}

	return (
		<main className={styles.gameScreen}>
			<StoryBackdrop road={false} className={styles.backdrop} />

			<header className={styles.topBar}>
				<button ref={homeRef} type="button" className={`candy-btn candy-btn--small ${styles.homeButton}`} onClick={() => setLeaving(true)}><HomeIcon />Home</button>
				<RoundStars round={round} finished={finished} />
				<div className={styles.topRight}>
					<p className={`logo-word ${styles.brand}`} aria-hidden="true" data-text="Saltare">Saltare</p>
					<SoundToggle />
				</div>
			</header>

			<section className={styles.stage} aria-label="Dance stage">
				<span className={`${styles.tape} ${styles.tapeLeft}`} aria-hidden="true" />
				<span className={`${styles.tape} ${styles.tapeRight}`} aria-hidden="true" />
				<Sparkle className={`${styles.cornerSparkle} ${styles.sparkleA}`} color="var(--sun)" />
				<Sparkle className={`${styles.cornerSparkle} ${styles.sparkleB}`} color="var(--peach)" />
				<div className={styles.stageInner}>
					{finished ? (finishedContent || <div className={styles.finished} role="status">All done!</div>) : children}
				</div>
				<Critter kind="kitty" className={styles.stageCritter} delay={-0.2} />
			</section>

			{leaving && <LeaveDialog onNo={stay} onYes={onBack} />}
		</main>
	)
}

function SaveStatus({ save, onRetry }) {
	if (save.status === 'saving') return <p className={styles.saveStatus} role="status">Saving your stars…</p>
	if (save.status === 'error') return (
		<p className={`${styles.saveStatus} ${styles.saveError}`} role="status">
			Oops, we couldn&rsquo;t save your score.
			<button type="button" className="candy-btn candy-btn--small" onClick={onRetry}>Try again</button>
		</p>
	)
	if (save.status !== 'saved') return null
	if (save.isNewBest) return <p className={`${styles.saveStatus} ${styles.saveBest}`} role="status"><StarShape className={styles.saveStar} />{save.previousBest === null ? 'You’re on the leaderboard!' : 'New best score!'}</p>
	return <p className={styles.saveStatus} role="status">Saved! Your best is still <strong>{save.best}</strong></p>
}

/* shown instead of the results when not a single frame could be scored, so there is no score to show or save */
export function NoScore({ onRestart }) {
	return (
		<section className={styles.results} aria-labelledby="no-score-title">
			<div className={styles.resultsHeading}>
				<p className={styles.resultsKicker}>Oops!</p>
				<h2 id="no-score-title">We couldn&rsquo;t see your dance</h2>
			</div>
			<p className={styles.saveStatus} role="status">Show your whole body to the camera, or ask a grown-up for help.</p>
			<div className={styles.resultActions}>
				<button type="button" className="candy-btn candy-btn--sky" onClick={onRestart}>Try again</button>
			</div>
		</section>
	)
}

export function GameResults({ profile, roundScores = [], finalScore = 0, save = { status: 'idle' }, onRetrySave, onLeaderboard, onRestart }) {
	const fanfareRef = useRef(false)
	useEffect(() => {
		if (fanfareRef.current) return
		fanfareRef.current = true
		sounds.fanfare()
	}, [])

	return (
		<section className={styles.results} aria-labelledby="results-title">
			<div className={styles.resultsHeading}>
				<p className={styles.resultsKicker}>Dance complete!</p>
				<h2 id="results-title">{profile ? `Bravo, ${profile.name}!` : 'Bravo, superstar!'}</h2>
			</div>

			<div className={styles.scoreRow}>
				{[0, 1, 2].map((index) => (
					<div key={index} className={styles.roundTile} style={{ '--tilt': `${[-3, 2, -2][index]}deg` }}>
						<StarShape className={styles.tileStar} />
						<span>Round {index + 1}</span>
						<strong>{roundScores[index] ?? 0}</strong>
					</div>
				))}
				<div className={styles.totalBadge}>
					<span>Total</span>
					<strong>{finalScore}</strong>
				</div>
			</div>

			<SaveStatus save={save} onRetry={onRetrySave} />

			<div className={styles.resultActions}>
				<button type="button" className="candy-btn candy-btn--sun" onClick={onLeaderboard}>See leaderboard</button>
				<button type="button" className="candy-btn candy-btn--sky" onClick={onRestart}>Dance again</button>
			</div>
		</section>
	)
}

const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'
/* round flow: watch the whole video DEMO_PLAYS times → 3-2-1 → dance from memory for as long as the video lasts */
const DEMO_PLAYS = 3
const SEND_INTERVAL_MS = 160

function playFromStart(video) {
	if (!video) return
	const go = () => {
		video.currentTime = 0
		video.play().catch(() => {})
	}
	if (video.readyState >= 1) go()
	else video.addEventListener('loadedmetadata', go, { once: true })
}

function phaseMessage(phase, demoPlay, round, error) {
	if (error) return error
	switch (phase) {
		case 'demo': return `Watch the move! (${demoPlay} of ${DEMO_PLAYS})`
		case 'countdown': return 'Get ready to copy!'
		case 'record': return 'Your turn — dance from memory!'
		case 'roundDone': return round < TOTAL_ROUNDS ? 'Great job! Next move coming…' : 'Great job!'
		case 'finishing': return 'Counting your stars…'
		default: return 'Turning on the camera…'
	}
}

export function PoseGame({ character = DEFAULT_CHARACTER, onRoundChange, onFinished }) {
	/* one dance per round, drawn once when the game mounts */
	const [dances] = useState(pickDances)
	const rootRef = useRef(null)
	const cameraRef = useRef(null)
	const moveRef = useRef(null)
	const canvasRef = useRef(null)
	const streamRef = useRef(null)
	const sessionRef = useRef(null)
	const frameLoopRef = useRef(null)
	const roundRef = useRef(1)
	const phaseRef = useRef('loading')
	const phaseStartRef = useRef(0)
	const playsRef = useRef(1)
	const sendingRef = useRef(false)
	const lastSentRef = useRef(0)
	const finishingRef = useRef(false)
	const onRoundChangeRef = useRef(onRoundChange)
	const onFinishedRef = useRef(onFinished)
	const [phase, setPhase] = useState('loading')
	const [round, setRound] = useState(1)
	const [demoPlay, setDemoPlay] = useState(1)
	const [countdown, setCountdown] = useState(3)
	const [score, setScore] = useState(null)
	const [cameraOn, setCameraOn] = useState(false)
	const [error, setError] = useState('')

	useEffect(() => {
		onRoundChangeRef.current = onRoundChange
		onFinishedRef.current = onFinished
	}, [onFinished, onRoundChange])

	const setProgress = (value) => rootRef.current?.style.setProperty('--progress', String(value))

	/* every phase change goes through here so the move video always matches the phase */
	const enterPhase = useCallback((next) => {
		phaseRef.current = next
		phaseStartRef.current = performance.now()
		setPhase(next)
		rootRef.current?.style.setProperty('--progress', '0')
		const video = moveRef.current
		if (next === 'demo') {
			playsRef.current = 1
			setDemoPlay(1)
			/* swapped by hand, so the new video is in place before we try to play it */
			const source = videoPath(character, dances[roundRef.current - 1])
			if (video && video.getAttribute('src') !== source) video.src = source
			playFromStart(video)
		}
		if (next === 'countdown') setCountdown(3)
		if (next === 'record') {
			lastSentRef.current = 0
			sounds.go()
		}
		if (next === 'roundDone') sounds.cheer()
		if (next !== 'demo') video?.pause()
	}, [character, dances])

	/* a "tock" for each number of the 3-2-1 */
	useEffect(() => {
		if (phase === 'countdown') sounds.tick()
	}, [phase, countdown])

	useEffect(() => {
		if (cameraOn && cameraRef.current) cameraRef.current.srcObject = streamRef.current
	}, [cameraOn])

	useEffect(() => {
		if (phase !== 'countdown') return undefined
		const timeout = window.setTimeout(() => {
			if (countdown <= 1) enterPhase('record')
			else setCountdown((value) => value - 1)
		}, 1000)
		return () => window.clearTimeout(timeout)
	}, [phase, countdown, enterPhase])

	useEffect(() => {
		if (phase !== 'roundDone') return undefined
		const timeout = window.setTimeout(() => {
			roundRef.current += 1
			setRound(roundRef.current)
			onRoundChangeRef.current?.(roundRef.current)
			enterPhase('demo')
		}, 1600)
		return () => window.clearTimeout(timeout)
	}, [phase, enterPhase])

	useEffect(() => {
		let active = true

		const finish = async () => {
			if (finishingRef.current) return
			finishingRef.current = true
			enterPhase('finishing')
			const sessionId = sessionRef.current
			sessionRef.current = null
			let result = { score: 0, round_scores: [], frames_scored: 0 }
			try {
				const response = await fetch(`${API_URL}/api/sessions/${sessionId}/finish`, { method: 'POST' })
				if (response.ok) result = await response.json()
			} catch { /* keep the zero result */ }
			/* a real 0 still counts; only a dance with no scored frame has no score */
			if (active) onFinishedRef.current?.(result.frames_scored > 0 ? result.score : null, result.round_scores || [])
		}

		const sendFrame = (time, elapsed) => {
			const camera = cameraRef.current
			const canvas = canvasRef.current
			const sessionId = sessionRef.current
			if (!sessionId || sendingRef.current || time - lastSentRef.current < SEND_INTERVAL_MS || !camera || camera.readyState < 2) return
			canvas.width = camera.videoWidth || 640
			canvas.height = camera.videoHeight || 480
			canvas.getContext('2d').drawImage(camera, 0, 0, canvas.width, canvas.height)
			lastSentRef.current = time
			sendingRef.current = true
			const roundNumber = roundRef.current
			const referenceMs = Math.round(elapsed)
			canvas.toBlob(async (blob) => {
				try {
					const form = new FormData()
					form.append('frame', blob, 'camera.jpg')
					form.append('round_number', String(roundNumber))
					form.append('reference_ms', String(referenceMs))
					form.append('dance_id', dances[roundNumber - 1])
					const response = await fetch(`${API_URL}/api/sessions/${sessionId}/frames`, { method: 'POST', body: form })
					if (response.ok && active) setScore((await response.json()).average_score)
				} catch { /* a dropped frame is fine */ } finally {
					sendingRef.current = false
				}
			}, 'image/jpeg', 0.7)
		}

		const tick = (time) => {
			if (!active) return
			frameLoopRef.current = requestAnimationFrame(tick)
			const current = phaseRef.current
			const video = moveRef.current

			if (current === 'demo' && video && video.readyState >= 1) {
				setProgress(Math.min(1, video.currentTime / video.duration))
				if (video.ended) {
					if (playsRef.current >= DEMO_PLAYS) {
						enterPhase('countdown')
					} else {
						playsRef.current += 1
						setDemoPlay(playsRef.current)
						playFromStart(video)
					}
				}
			}

			if (current === 'record') {
				const elapsed = Math.max(0, time - phaseStartRef.current)
				const recordMs = video.duration * 1000
				setProgress(Math.min(1, elapsed / recordMs))
				if (elapsed >= recordMs) {
					if (roundRef.current < TOTAL_ROUNDS) enterPhase('roundDone')
					else finish()
					return
				}
				sendFrame(time, elapsed)
			}
		}

		const start = async () => {
			try {
				const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
				if (!active) {
					stream.getTracks().forEach((track) => track.stop())
					return
				}
				streamRef.current = stream
				setCameraOn(true)
			} catch {
				if (active) {
					setError('Oops! We can’t turn on the camera. Ask a grown-up to allow it.')
					enterPhase('error')
				}
				return
			}
			try {
				const response = await fetch(`${API_URL}/api/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dance_id: dances[0], dance_ids: dances }) })
				if (!response.ok) throw new Error('session')
				const session = await response.json()
				if (!active) return
				sessionRef.current = session.session_id
				markGameStarted()
				onRoundChangeRef.current?.(1)
				enterPhase('demo')
				frameLoopRef.current = requestAnimationFrame(tick)
			} catch {
				if (active) {
					setError('Oops! The game server isn’t answering. Is the backend running?')
					enterPhase('error')
				}
			}
		}

		start()
		return () => {
			active = false
			if (frameLoopRef.current) cancelAnimationFrame(frameLoopRef.current)
			streamRef.current?.getTracks().forEach((track) => track.stop())
			if (sessionRef.current) fetch(`${API_URL}/api/sessions/${sessionRef.current}/finish`, { method: 'POST' }).catch(() => {})
		}
	}, [enterPhase, dances])

	const recording = phase === 'record'
	/* from the countdown on, the player dances from memory */
	const moveHidden = ['countdown', 'record', 'roundDone', 'finishing'].includes(phase)

	return (
		<div ref={rootRef} className={`${styles.poseGame} ${styles[`phase_${phase}`] || ''}`}>
			<section className={`${styles.panel} ${styles.movePanel}`} aria-label="Dance move to copy">
				<span className={styles.panelTag}><Sparkle className={styles.tagSparkle} color="var(--sun)" />Copy this move</span>
				<video ref={moveRef} className={styles.moveFeed} src={videoPath(character, dances[0])} muted playsInline preload="auto" aria-label="Dance move video" />
				{/* fetch the next round's video while this round plays */}
				{round < TOTAL_ROUNDS && <video src={videoPath(character, dances[round])} muted preload="auto" hidden />}
				{moveHidden && (
					<div className={styles.cameraWaiting}>
						<Critter kind="bunny" className={styles.waitingCritter} still />
						<p>Now dance it from memory!</p>
					</div>
				)}
				{phase === 'demo' && (
					<div className={styles.playDots} role="img" aria-label={`Watching ${demoPlay} of ${DEMO_PLAYS}`}>
						{Array.from({ length: DEMO_PLAYS }, (_, index) => {
							const number = index + 1
							return <span key={number} className={number < demoPlay ? styles.dotDone : number === demoPlay ? styles.dotNow : ''}>{number}</span>
						})}
					</div>
				)}
				{(phase === 'demo' || recording) && <span className={styles.progressTrack} aria-hidden="true"><span className={styles.progressFill} /></span>}
			</section>

			<span className={styles.copyArrow} aria-hidden="true">
				<svg viewBox="0 0 40 40"><path d="M8 20h20m-8-9 9 9-9 9" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></svg>
			</span>

			<section className={`${styles.panel} ${styles.cameraPanel} ${recording ? styles.isRecording : ''}`} aria-label="Your camera">
				<span className={`${styles.panelTag} ${styles.youTag}`}>{recording ? <><span className={styles.recDot} />Recording</> : 'You'}</span>
				<video ref={cameraRef} className={styles.cameraFeed} autoPlay muted playsInline aria-label="Your camera feed" />
				{!cameraOn && (
					<div className={styles.cameraWaiting}>
						<Critter kind="bear" className={styles.waitingCritter} still />
						<p>{error || 'Turning on your camera…'}</p>
					</div>
				)}
				{phase === 'countdown' && (
					<div className={styles.countdownOverlay} role="status" aria-live="assertive">
						<span className={styles.countdownLabel}>Get ready!</span>
						<strong key={countdown} className={styles.countdownBubble}>{countdown}</strong>
						<span className={styles.countdownHint}>Step back so your whole body fits</span>
					</div>
				)}
				{phase === 'roundDone' && (
					<div className={styles.cheer} role="status">
						<StarShape className={styles.cheerStar} />
						<strong>Great job!</strong>
					</div>
				)}
				{recording && <span className={styles.progressTrack} aria-hidden="true"><span className={`${styles.progressFill} ${styles.recordFill}`} /></span>}
				<div className={styles.scoreMedal} aria-label={score === null ? 'No score yet' : `Match ${score} percent`}>
					<strong>{score === null ? '–' : `${score}%`}</strong>
					<span>match</span>
				</div>
			</section>

			<p className={styles.speech} aria-live="polite">{phaseMessage(phase, demoPlay, round, error)}</p>
			<canvas ref={canvasRef} className={styles.captureCanvas} aria-hidden="true" />
		</div>
	)
}
