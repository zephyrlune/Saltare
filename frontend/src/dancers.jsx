import { useEffect, useRef, useState } from 'react'
import { Critter, CritterFace } from './scenery.jsx'
import { AVATARS } from './profiles.js'
import styles from './dancers.module.css'

function useDialogKeys(dialogRef, onClose) {
	useEffect(() => {
		const handleKeyDown = (event) => {
			if (event.key === 'Escape') onClose()
			if (event.key !== 'Tab') return
			const focusable = dialogRef.current?.querySelectorAll('button:not([disabled]), input') || []
			if (!focusable.length) return
			const first = focusable[0]
			const last = focusable[focusable.length - 1]
			if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
			else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
		}
		document.addEventListener('keydown', handleKeyDown)
		return () => document.removeEventListener('keydown', handleKeyDown)
	}, [dialogRef, onClose])
}

function NewDancer({ onCreate, onBack }) {
	const [name, setName] = useState('')
	const [avatar, setAvatar] = useState('bunny')
	const inputRef = useRef(null)
	useEffect(() => { inputRef.current?.focus() }, [])

	return (
		<form className={styles.form} onSubmit={(event) => { event.preventDefault(); if (name.trim()) onCreate({ name, avatar }) }}>
			<h2 id="dancer-title">New dancer!</h2>
			<label className={styles.nameField}>
				<span>What&rsquo;s your name?</span>
				<input ref={inputRef} value={name} maxLength={20} onChange={(event) => setName(event.target.value)} placeholder="Type your name" autoComplete="off" />
			</label>
			<fieldset className={styles.buddies}>
				<legend>Pick your dance buddy</legend>
				<div className={styles.buddyRow}>
					{AVATARS.map((option) => (
						<label key={option.id} className={`${styles.buddy} ${avatar === option.id ? styles.buddyPicked : ''}`}>
							<input type="radio" name="avatar" value={option.id} checked={avatar === option.id} onChange={() => setAvatar(option.id)} />
							<Critter kind={option.id} className={styles.buddyCritter} still={avatar !== option.id} />
							<span>{option.label}</span>
						</label>
					))}
				</div>
			</fieldset>
			<div className={styles.actions}>
				{onBack && <button type="button" className="candy-btn" onClick={onBack}>Back</button>}
				<button type="submit" className="candy-btn candy-btn--primary" disabled={!name.trim()}>Let&rsquo;s go!</button>
			</div>
		</form>
	)
}

/* "Who's dancing?" — pick a saved dancer on this device, or make a new one */
export function DancerPicker({ profiles, currentId, onChoose, onCreate, onClose }) {
	const [mode, setMode] = useState(profiles.length ? 'list' : 'new')
	const dialogRef = useRef(null)
	const firstRef = useRef(null)
	useDialogKeys(dialogRef, onClose)
	useEffect(() => { if (mode === 'list') firstRef.current?.focus() }, [mode])

	return (
		<div className={styles.backdrop} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
			<section ref={dialogRef} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="dancer-title">
				<button type="button" className={styles.close} onClick={onClose} aria-label="Close">
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
				</button>
				{mode === 'new' ? (
					<NewDancer onCreate={onCreate} onBack={profiles.length ? () => setMode('list') : null} />
				) : (
					<>
						<h2 id="dancer-title">Who&rsquo;s dancing?</h2>
						<ul className={styles.dancerGrid}>
							{profiles.map((profile, index) => (
								<li key={profile.id}>
									<button ref={index === 0 ? firstRef : undefined} type="button" className={`${styles.dancer} ${profile.id === currentId ? styles.dancerCurrent : ''}`} onClick={() => onChoose(profile)}>
										<Critter kind={profile.avatar} className={styles.dancerCritter} still />
										<span>{profile.name}</span>
									</button>
								</li>
							))}
							<li>
								<button type="button" className={`${styles.dancer} ${styles.addDancer}`} onClick={() => setMode('new')}>
									<span className={styles.plus} aria-hidden="true">+</span>
									<span>New dancer</span>
								</button>
							</li>
						</ul>
					</>
				)}
			</section>
		</div>
	)
}

/* small "Hi, Mina!" badge for the title screen */
export function DancerChip({ profile, onClick }) {
	return (
		<button type="button" className={styles.chip} onClick={onClick} aria-label={`Dancing as ${profile.name}. Change dancer`}>
			<CritterFace kind={profile.avatar} className={styles.chipCritter} />
			<span className={styles.chipText}>Hi, <strong>{profile.name}</strong>!</span>
			<span className={styles.chipChange}>change</span>
		</button>
	)
}
