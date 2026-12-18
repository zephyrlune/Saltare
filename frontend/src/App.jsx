import { useEffect, useRef, useState } from 'react'
import './App.css'
import { GameResults, GameScreen, NoScore, PoseGame } from './game.jsx'
import { LeaderboardScreen } from './leaderboard.jsx'
import { saveScore } from './scores.js'
import { Critter, Sparkle, StoryBackdrop } from './scenery.jsx'
import { SoundToggle } from './SoundToggle.jsx'
import { startMusic } from './music.js'
import { DancerChip, DancerPicker } from './dancers.jsx'
import { chooseProfile, createProfile, loadProfiles } from './profiles.js'
import { characterFor } from './dances.js'

function PlayIcon() {
	return <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" /></svg>
}

function TrophyIcon() {
	return <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V17h3v4H8v-4h3v-2.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V5h3V3Zm0 4H6v1a2 2 0 0 0 1 1.7V7Zm10 0v2.7A2 2 0 0 0 18 8V7h-1Z" fill="currentColor" /></svg>
}

function MenuButton({ children, variant, onClick, buttonRef, selected, onHover }) {
	return (
		<div className={`menu-button ${selected ? 'is-selected' : ''}`} onPointerEnter={onHover}>
			<Sparkle className="menu-cursor" color="var(--sun)" />
			<button ref={buttonRef} className={`candy-btn candy-btn--${variant} menu-candy`} type="button" onClick={onClick}>
				{children}
			</button>
		</div>
	)
}

function TitleScreen({ onStart, onLeaderboard, leaving, paused, profile, onChangeDancer }) {
	const [selected, setSelected] = useState(0)
	const startRef = useRef(null)
	const boardRef = useRef(null)

	useEffect(() => {
		if (paused) return undefined
		const buttons = [startRef, boardRef]
		const handleKeyDown = (event) => {
			if (event.target.closest?.('.sound-toggle, button:not(.menu-candy)')) return
			if (['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
				event.preventDefault()
				setSelected((current) => (current + 1) % 2)
			}
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault()
				buttons[selected].current?.click()
			}
		}

		window.addEventListener('keydown', handleKeyDown)
		return () => window.removeEventListener('keydown', handleKeyDown)
	}, [selected, paused])

	return (
		<main className={`title-screen ${leaving ? 'is-leaving' : ''}`}>
			<StoryBackdrop />
			<SoundToggle className="title-sound" />

			<section className="title-card" aria-labelledby="game-title">
				<p className="title-ribbon"><span>a sunny dance adventure</span></p>
				<h1 id="game-title" className="logo-word title-word" data-text="Saltare">Saltare</h1>
				<p className="title-tagline">Watch the dance, copy the moves, and catch three shining stars!</p>
				{profile && <DancerChip profile={profile} onClick={onChangeDancer} />}
				<div className="title-actions">
					<MenuButton buttonRef={startRef} variant="primary" selected={selected === 0} onHover={() => setSelected(0)} onClick={onStart}><PlayIcon />Let&rsquo;s Dance!</MenuButton>
					<MenuButton buttonRef={boardRef} variant="cream" selected={selected === 1} onHover={() => setSelected(1)} onClick={onLeaderboard}><TrophyIcon />Leaderboard</MenuButton>
				</div>
				<p className="title-hint">use the arrow keys &amp; press <kbd>Enter</kbd></p>
			</section>

			<div className="title-dancers" aria-hidden="true">
				<Critter kind="bunny" className="dancer dancer-side" delay={-0.3} />
				<Critter kind="kitty" className="dancer dancer-lead" delay={0} />
				<Critter kind="bear" className="dancer dancer-side" delay={-0.6} />
			</div>
		</main>
	)
}

function App() {
	const [screen, setScreen] = useState('title')
	const [isLeaving, setIsLeaving] = useState(false)
	const [gameStatus, setGameStatus] = useState('playing')
	const [round, setRound] = useState(1)
	const [roundScores, setRoundScores] = useState([])
	const [finalScore, setFinalScore] = useState(0)
	const [gameKey, setGameKey] = useState(0)
	const [dancers, setDancers] = useState(loadProfiles)
	const [picker, setPicker] = useState(null) // null | { thenStart: boolean }
	const [save, setSave] = useState({ status: 'idle' })
	const profile = dancers.profiles.find((dancer) => dancer.id === dancers.currentId) || null
	/* whose videos the game shows */
	const character = characterFor(profile?.avatar)

	/* browsers only allow sound after the first tap or key press, so start the music then */
	useEffect(() => {
		const begin = () => startMusic()
		window.addEventListener('pointerdown', begin, { once: true })
		window.addEventListener('keydown', begin, { once: true })
		return () => {
			window.removeEventListener('pointerdown', begin)
			window.removeEventListener('keydown', begin)
		}
	}, [])

	const resetGame = () => {
		setGameStatus('playing')
		setRound(1)
		setRoundScores([])
		setFinalScore(0)
		setSave({ status: 'idle' })
	}

	const goToGame = () => {
		resetGame()
		if (screen !== 'title') {
			setGameKey((value) => value + 1)
			setScreen('game')
			return
		}
		setIsLeaving(true)
		window.setTimeout(() => {
			setScreen('game')
			setIsLeaving(false)
		}, 420)
	}

	/* every dance needs a dancer, so ask "who's dancing?" first if nobody is picked */
	const startGame = () => {
		if (profile) goToGame()
		else setPicker({ thenStart: true })
	}

	const pickDancer = (chosen) => {
		chooseProfile(chosen.id)
		setDancers((current) => ({ ...current, currentId: chosen.id }))
		const thenStart = picker?.thenStart
		setPicker(null)
		if (thenStart) goToGame()
	}

	const createDancer = (fields) => {
		const { profiles, profile: created } = createProfile(dancers.profiles, fields)
		setDancers({ profiles, currentId: created.id })
		const thenStart = picker?.thenStart
		setPicker(null)
		if (thenStart) goToGame()
	}

	const saveResult = (dancer, score) => {
		setSave({ status: 'saving' })
		saveScore(dancer, score)
			.then((result) => setSave({ status: 'saved', ...result }))
			.catch((error) => {
				console.error('[Saltare] Could not save score:', error.code || '', error.message)
				setSave({ status: 'error' })
			})
	}

	const restartGame = () => {
		resetGame()
		setGameKey((value) => value + 1)
	}

	const pickerDialog = picker && (
		<DancerPicker profiles={dancers.profiles} currentId={dancers.currentId} onChoose={pickDancer} onCreate={createDancer} onClose={() => setPicker(null)} />
	)

	if (screen === 'game') {
		const finishGame = (score, scoresByRound) => {
			setFinalScore(score)
			setRoundScores(scoresByRound)
			setGameStatus('finished')
			if (profile && score !== null) saveResult(profile, score)
		}

		return (
			<GameScreen
				round={round}
				status={gameStatus}
				onBack={() => setScreen('title')}
				finishedContent={finalScore === null ? <NoScore onRestart={restartGame} /> : <GameResults profile={profile} roundScores={roundScores} finalScore={finalScore} save={save} onRetrySave={() => saveResult(profile, finalScore)} onLeaderboard={() => setScreen('leaderboard')} onRestart={restartGame} />}
			>
				<PoseGame key={gameKey} character={character} onRoundChange={setRound} onFinished={finishGame} />
			</GameScreen>
		)
	}

	if (screen === 'leaderboard') {
		return <>
			<LeaderboardScreen currentId={dancers.currentId} onBack={() => setScreen('title')} onPlay={startGame} />
			{pickerDialog}
		</>
	}

	return <>
		<TitleScreen onStart={startGame} onLeaderboard={() => setScreen('leaderboard')} leaving={isLeaving} paused={Boolean(picker)} profile={profile} onChangeDancer={() => setPicker({ thenStart: false })} />
		{pickerDialog}
	</>
}

export default App
