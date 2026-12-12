import { useId } from 'react'
import bunnySprite from './assets/critters/bunny.png'
import kittySprite from './assets/critters/kitty.png'
import frogSprite from './assets/critters/frog.png'
import styles from './scenery.module.css'

/* ——— tiny deterministic random so the starfield never jumps between renders ——— */
function seeded(seed) {
	let value = seed
	return () => {
		value = (value * 9301 + 49297) % 233280
		return value / 233280
	}
}

/* a soft four-point sparkle, the signature shape of the whole UI */
function sparklePath(cx, cy, r, pinch = 0.14) {
	const k = r * pinch
	return `M${cx} ${cy - r} Q${cx + k} ${cy - k} ${cx + r} ${cy} Q${cx + k} ${cy + k} ${cx} ${cy + r} Q${cx - k} ${cy + k} ${cx - r} ${cy} Q${cx - k} ${cy - k} ${cx} ${cy - r}Z`
}

const SKY_DOTS = (() => {
	const random = seeded(7)
	return Array.from({ length: 34 }, () => ({ x: random() * 1600, y: 40 + random() * 460, r: 2 + random() * 3, delay: random() * 4 }))
})()

/* little dash marks that give the hills a painted, grassy texture */
const GRASS_FLECKS = (() => {
	const random = seeded(19)
	return Array.from({ length: 120 }, () => ({ x: random() * 1600, y: 560 + random() * 260, w: 6 + random() * 10, a: -30 + random() * 60, o: 0.25 + random() * 0.35 }))
})()

const STARBURSTS = [[300, 470, 22], [1290, 470, 18], [560, 170, 14], [1130, 120, 16], [140, 140, 12], [1500, 330, 14]]

function Starburst({ x, y, r, delay = 0 }) {
	const arms = [0, 30, 60, 90, 120, 150]
	return (
		<g className={styles.twinkle} style={{ animationDelay: `${delay}s` }}>
			{arms.map((angle) => {
				const rad = (angle * Math.PI) / 180
				const len = angle % 60 === 0 ? r : r * 0.6
				return <line key={angle} x1={x - Math.cos(rad) * len} y1={y - Math.sin(rad) * len} x2={x + Math.cos(rad) * len} y2={y + Math.sin(rad) * len} stroke="#fff" strokeWidth="3" strokeLinecap="round" />
			})}
		</g>
	)
}

/* painterly cloud: white puffs with a soft blue belly, like gouache */
function Cloud({ x, y, scale = 1, delay = 0 }) {
	return (
		<g className={styles.drift} style={{ animationDelay: `${delay}s` }}>
			<g transform={`translate(${x} ${y}) scale(${scale})`}>
				<path d="M-120 30 Q-130 -6 -86 -10 Q-80 -52 -30 -46 Q-6 -84 44 -62 Q90 -70 98 -26 Q140 -22 132 20 Q130 40 100 40 L-96 40 Q-122 40 -120 30Z" fill="#fff" />
				<path d="M-120 30 Q-110 10 -70 16 Q-40 0 0 14 Q40 2 80 14 Q120 6 132 20 Q130 40 100 40 L-96 40 Q-122 40 -120 30Z" fill="#cfe4fa" />
				<path d="M-60 -24 Q-40 -40 -14 -32" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity="0.9" />
			</g>
		</g>
	)
}

function Gem({ x, y, size, light, dark, delay = 0, tilt = 0 }) {
	return (
		<g className={styles.float} style={{ animationDelay: `${delay}s` }}>
			<g transform={`translate(${x} ${y}) rotate(${tilt})`}>
				<path d={`M0 ${-size} L${size} 0 L0 ${size} L${-size} 0Z`} fill={dark} />
				<path d={`M0 ${-size} L0 ${size} L${-size} 0Z`} fill={light} />
				<path d={`M0 ${-size} L${size} 0 L0 ${size} L${-size} 0Z`} fill="none" stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
			</g>
		</g>
	)
}

/* round orange blossom with painted vein lines, like a nasturtium */
function Flower({ x, y, r = 40, tilt = 0 }) {
	const veins = [0, 60, 120, 180, 240, 300]
	return (
		<g transform={`translate(${x} ${y}) rotate(${tilt})`}>
			<path d={`M0 ${-r} Q${r * 0.7} ${-r * 1.05} ${r} ${-r * 0.2} Q${r * 1.1} ${r * 0.7} ${r * 0.3} ${r} Q${-r * 0.5} ${r * 1.1} ${-r} ${r * 0.35} Q${-r * 1.1} ${-r * 0.6} 0 ${-r}Z`} fill="var(--orange)" />
			<path d={`M${-r * 0.7} ${-r * 0.5} Q${-r * 0.2} ${-r * 0.95} ${r * 0.4} ${-r * 0.75}`} fill="none" stroke="#ff9a52" strokeWidth={r * 0.18} strokeLinecap="round" />
			{veins.map((angle) => {
				const rad = (angle * Math.PI) / 180
				return <line key={angle} x1="0" y1="0" x2={Math.cos(rad) * r * 0.62} y2={Math.sin(rad) * r * 0.62} stroke="var(--orange-dark)" strokeWidth="3" strokeLinecap="round" opacity="0.75" />
			})}
			<circle r={r * 0.14} fill="var(--sun)" />
		</g>
	)
}

function Leaf({ x, y, length = 120, tilt = 0, color = '#4caf5a' }) {
	return (
		<g transform={`translate(${x} ${y}) rotate(${tilt})`}>
			<path d={`M0 0 Q${length * 0.22} ${-length * 0.55} 0 ${-length} Q${-length * 0.22} ${-length * 0.55} 0 0Z`} fill={color} />
			<path d={`M0 -6 L0 ${-length * 0.85}`} stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.35" />
		</g>
	)
}

/* piano-key path across the meadow — the dance floor */
function PianoRoad() {
	const top = 640
	const bottom = 1000
	const keys = 14
	const tl = 700
	const tr = 900
	const bl = -260
	const br = 1860
	const at = (i, y) => {
		const t = (y - top) / (bottom - top)
		const xt = tl + ((tr - tl) * i) / keys
		const xb = bl + ((br - bl) * i) / keys
		return xt + (xb - xt) * t
	}
	const blackKeys = [1, 2, 4, 5, 6, 8, 9, 11, 12, 13]
	const blackEnd = 800
	return (
		<g>
			<path d={`M${tl} ${top} L${tr} ${top} L${br} ${bottom} L${bl} ${bottom}Z`} fill="url(#road)" />
			{Array.from({ length: keys - 1 }, (_, n) => n + 1).map((i) => (
				<line key={i} x1={at(i, top)} y1={top} x2={at(i, bottom)} y2={bottom} stroke="#c9c9cf" strokeWidth="2.5" />
			))}
			{blackKeys.map((i) => {
				const w = 0.28
				const p = [[at(i - w, top), top], [at(i + w, top), top], [at(i + w, blackEnd), blackEnd], [at(i - w, blackEnd), blackEnd]]
				return <path key={`b${i}`} d={`M${p.map((pt) => pt.join(' ')).join(' L')}Z`} fill="#1f2230" />
			})}
			<path d={`M${tl} ${top} L${bl} ${bottom} M${tr} ${top} L${br} ${bottom}`} stroke="var(--sun)" strokeWidth="6" />
		</g>
	)
}

export function StoryBackdrop({ road = true, className = '' }) {
	return (
		<div className={`${styles.backdrop} ${className}`} aria-hidden="true">
			<svg className={styles.scene} viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
				<defs>
					<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
						<stop offset="0" stopColor="#4a9cf3" />
						<stop offset="0.3" stopColor="#6db3f7" />
						<stop offset="0.52" stopColor="#9fd0fa" />
						<stop offset="0.64" stopColor="#d4ebfd" />
					</linearGradient>
					<radialGradient id="sunGlow">
						<stop offset="0" stopColor="#fff6c2" stopOpacity="0.8" />
						<stop offset="0.45" stopColor="#ffd43b" stopOpacity="0.2" />
						<stop offset="1" stopColor="#ffd43b" stopOpacity="0" />
					</radialGradient>
					<linearGradient id="road" x1="0" y1="0" x2="0" y2="1">
						<stop offset="0" stopColor="#ffffff" />
						<stop offset="1" stopColor="#fff4d8" />
					</linearGradient>
				</defs>

				<rect width="1600" height="1000" fill="url(#sky)" />

				{/* soft sunbeams slanting in from the corner */}
				<g className={styles.beams}>
					<path d="M-60 -60 L380 -60 L1100 1000 L760 1000Z" fill="#fff" opacity="0.09" />
					<path d="M-60 -60 L120 -60 L520 1000 L330 1000Z" fill="#fff" opacity="0.12" />
					<path d="M-60 -60 L620 -60 L1600 760 L1600 980Z" fill="#fff" opacity="0.06" />
				</g>

				{SKY_DOTS.map((dot, index) => (
					<circle key={index} className={styles.twinkle} style={{ animationDelay: `${dot.delay}s` }} cx={dot.x} cy={dot.y} r={dot.r} fill="#fff" opacity="0.85" />
				))}

				{/* the sunny sparkle that crowns the title */}
				<circle cx="800" cy="140" r="230" fill="url(#sunGlow)" />
				<g className={styles.pulse}>
					<path d={sparklePath(800, 140, 82, 0.1)} fill="var(--sun)" stroke="#fff" strokeWidth="4" />
					<path d={sparklePath(800, 140, 34, 0.12)} fill="#fff" />
				</g>

				<Cloud x={250} y={250} scale={1.25} delay={0} />
				<Cloud x={1340} y={190} scale={1.45} delay={-6} />
				<Cloud x={1080} y={380} scale={0.8} delay={-3} />
				<Cloud x={470} y={90} scale={0.7} delay={-9} />

				{STARBURSTS.map(([x, y, r], index) => <Starburst key={index} x={x} y={y} r={r} delay={index * 0.5} />)}

				<Gem x={160} y={400} size={24} light="#ffc08f" dark="var(--orange)" delay={0} tilt={12} />
				<Gem x={1450} y={420} size={22} light="#fff3a6" dark="var(--sun)" delay={-2} tilt={-10} />
				<Gem x={1200} y={290} size={14} light="#eef7a8" dark="var(--lime)" delay={-3} tilt={-18} />

				{/* rolling meadow hills */}
				<path d="M-20 600 C 180 520, 420 540, 640 590 S 1080 520, 1300 560 S 1560 560, 1620 530 L1620 1000 L-20 1000Z" fill="var(--lime)" />
				<path d="M-20 650 C 260 590, 520 690, 820 640 S 1320 590, 1620 650 L1620 1000 L-20 1000Z" fill="var(--grass)" />
				{GRASS_FLECKS.map((fleck, index) => (
					<rect key={index} x={fleck.x} y={fleck.y} width={fleck.w} height="4" rx="2" fill="var(--leaf)" opacity={fleck.o} transform={`rotate(${fleck.a} ${fleck.x} ${fleck.y})`} />
				))}
				<path d="M-20 600 C 180 520, 420 540, 640 590 S 1080 520, 1300 560 S 1560 560, 1620 530" fill="none" stroke="#e6f28a" strokeWidth="5" opacity="0.8" />

				{road && <PianoRoad />}

				{/* leafy corners with orange blossoms */}
				<path d="M-40 1010 L-40 700 Q50 650 120 710 Q200 670 240 750 Q330 750 330 840 Q400 870 370 940 Q400 980 380 1010Z" fill="var(--leaf)" />
				<path d="M1640 1010 L1640 690 Q1550 650 1480 710 Q1400 680 1370 760 Q1280 760 1280 850 Q1210 880 1240 950 Q1210 990 1230 1010Z" fill="var(--leaf)" />
				<Leaf x={60} y={1000} length={210} tilt={-18} />
				<Leaf x={190} y={1010} length={150} tilt={22} color="var(--grass)" />
				<Leaf x={1540} y={1000} length={220} tilt={16} />
				<Leaf x={1400} y={1010} length={140} tilt={-24} color="var(--grass)" />
				<Flower x={110} y={790} r={56} tilt={-10} />
				<Flower x={290} y={920} r={42} tilt={20} />
				<Flower x={1490} y={800} r={60} tilt={14} />
				<Flower x={1320} y={930} r={40} tilt={-18} />
			</svg>
		</div>
	)
}

/* ——— the dancing critter friends ———
 * Each buddy is a cut-out sprite split at the neck into two layers, so the
 * whole body hops and squashes while the head bops on its own beat.
 * Ids stay bunny / kitty / bear so saved profiles and leaderboard rows keep working
 * ("bear" is now the crowned froggy). */
const CRITTERS = {
	bunny: { src: bunnySprite, neck: 0.5, bop: 'bopA' },
	kitty: { src: kittySprite, neck: 0.57, bop: 'bopB' },
	bear: { src: frogSprite, neck: 0.51, bop: 'bopA' },
}
/* sprite box inside the 120×150 viewBox: feet sit on the shadow at y=142 */
const SPRITE_TOP = -6
const SPRITE_HEIGHT = 148
const BLEND = 4

export function Critter({ kind = 'bunny', className = '', delay = 0, still = false }) {
	const critter = CRITTERS[kind] || CRITTERS.bunny
	const id = useId().replace(/:/g, '')
	const neckY = SPRITE_TOP + SPRITE_HEIGHT * critter.neck
	const sprite = <image href={critter.src} x="0" y={SPRITE_TOP} width="120" height={SPRITE_HEIGHT} preserveAspectRatio="xMidYMax meet" />
	return (
		<svg className={`${styles.critter} ${still ? styles.still : ''} ${className}`} viewBox="0 0 120 150" style={{ '--delay': `${delay}s` }} aria-hidden="true">
			<defs>
				<clipPath id={`${id}-torso`}><rect x="-40" y={neckY - BLEND} width="200" height="200" /></clipPath>
				{/* the head fades out over the torso instead of ending in a hard seam */}
				<linearGradient id={`${id}-fade`} gradientUnits="userSpaceOnUse" x1="0" y1={neckY - BLEND} x2="0" y2={neckY + BLEND}>
					<stop offset="0" stopColor="#fff" />
					<stop offset="1" stopColor="#000" />
				</linearGradient>
				<mask id={`${id}-head`} maskUnits="userSpaceOnUse" x="-40" y="-80" width="200" height="300">
					<rect x="-40" y="-80" width="200" height="300" fill={`url(#${id}-fade)`} />
				</mask>
			</defs>
			<ellipse className={styles.critterShadow} cx="60" cy="142" rx="30" ry="6" fill="rgba(31,58,95,.22)" />
			<g className={styles.critterBody}>
				<g clipPath={`url(#${id}-torso)`}>{sprite}</g>
				<g className={`${styles.critterHead} ${styles[critter.bop]}`} style={{ transformOrigin: `60px ${neckY}px` }}>
					<g mask={`url(#${id}-head)`}>{sprite}</g>
				</g>
			</g>
		</svg>
	)
}

/* round head-only avatar for small spots (leaderboard rows, the "Hi!" chip).
 * face = where the head sits in the sprite: center x/y and the crop size, in sprite pixels */
const FACES = {
	bunny: { width: 198, height: 360, cx: 86, cy: 118, size: 158, tint: '#ffe3ec' },
	kitty: { width: 199, height: 360, cx: 100, cy: 132, size: 148, tint: '#e6e3f3' },
	bear: { width: 219, height: 360, cx: 114, cy: 106, size: 160, tint: '#e6f4d2' },
}

export function CritterFace({ kind = 'bunny', className = '' }) {
	const face = FACES[kind] ? kind : 'bunny'
	const { width, height, cx, cy, size, tint } = FACES[face]
	const id = useId().replace(/:/g, '')
	const scale = 100 / size
	return (
		<svg className={`${styles.face} ${className}`} viewBox="-3 -3 106 106" aria-hidden="true">
			<defs><clipPath id={`${id}-face`}><circle cx="50" cy="50" r="48" /></clipPath></defs>
			<circle cx="50" cy="50" r="48" fill={tint} />
			<g clipPath={`url(#${id}-face)`}>
				<g className={styles.faceTilt}>
					<image href={CRITTERS[face].src} x={-(cx - size / 2) * scale} y={-(cy - size / 2) * scale} width={width * scale} height={height * scale} preserveAspectRatio="none" />
				</g>
			</g>
			<circle cx="50" cy="50" r="48" fill="none" stroke="var(--ink)" strokeWidth="5" />
		</svg>
	)
}

export function Sparkle({ className = '', color = 'currentColor' }) {
	return <svg className={className} viewBox="0 0 24 24" aria-hidden="true"><path d={sparklePath(12, 12, 11, 0.16)} fill={color} /></svg>
}

/* five-point star used for rounds & score badges */
export function StarShape({ filled = true, className = '' }) {
	return (
		<svg className={className} viewBox="0 0 40 40" aria-hidden="true">
			<path d="M20 3.5 L25 14.2 L36.6 15.6 L28 23.6 L30.3 35.2 L20 29.4 L9.7 35.2 L12 23.6 L3.4 15.6 L15 14.2Z" fill={filled ? 'var(--sun)' : 'rgba(255,255,255,.5)'} stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" />
			{filled && <path d="M14 15 L18 14.5" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity="0.8" />}
		</svg>
	)
}
