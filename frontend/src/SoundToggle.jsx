import { useSyncExternalStore } from 'react'
import { isMuted, setMuted, startMusic, subscribeMuted } from './music.js'

export function SoundToggle({ className = '' }) {
	const muted = useSyncExternalStore(subscribeMuted, isMuted)

	const toggle = () => {
		setMuted(!muted)
		if (muted) startMusic()
	}

	return (
		<button type="button" className={`candy-btn candy-btn--small sound-toggle ${muted ? 'is-muted' : ''} ${className}`} onClick={toggle} aria-pressed={!muted} aria-label={muted ? 'Turn music on' : 'Turn music off'} title={muted ? 'Music off' : 'Music on'}>
			<svg className="btn-icon" viewBox="0 0 24 24" aria-hidden="true">
				<path d="M4 9.5h3.2L12 5.6v12.8l-4.8-3.9H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z" fill="currentColor" />
				{muted
					? <path d="m15.5 9.5 5 5m0-5-5 5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
					: <path d="M15.4 8.6a4.6 4.6 0 0 1 0 6.8M17.9 6.2a8 8 0 0 1 0 11.6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />}
			</svg>
		</button>
	)
}
