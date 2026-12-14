import { TransformedLyrics } from '../../types/Lyrics'
import { Maid, Giveable } from '../../utils/Maid'
import { OnPreRender, Timeout } from '../../utils/Scheduler'
import { BaseVocals, SyncedVocals } from './Types.d'
import { LyricsScroller, VocalGroups } from './LyricsScroller'
import InterludeVisual from './Interlude'
import StaticVocals from './StaticVocals'
import LineVocals from './LineVocals'
import SyllableVocals from './SyllableVocals'
import { getSmoothProgress } from '../../utils/PlayerPosition'

// How long the loop keeps running every frame after a pause, resume or seek, so the lines finish moving.
const SETTLE_MS = 2000
// How often a paused or hidden card checks whether it should wake up again.
const IDLE_CHECK_SECONDS = 0.25

export default class LyricsRenderer implements Giveable {
	private Maid: Maid = new Maid()
	public readonly Scroller: LyricsScroller<any> | undefined

	constructor(
		parentContainer: HTMLDivElement,
		transformedLyrics: TransformedLyrics,
		isRomanized: boolean
	) {
		const scrollContainer = this.Maid.Give(document.createElement("div"))
		scrollContainer.classList.add("LyricsScrollContainer")
		const lyricsContainer = this.Maid.Give(document.createElement("div"))
		lyricsContainer.classList.add("Lyrics")
		scrollContainer.appendChild(lyricsContainer)

		lyricsContainer.classList.add(`NaturallyAligned${transformedLyrics.NaturalAlignment}`)

		if (transformedLyrics.Type === "Static") {
			const lines: VocalGroups<BaseVocals> = []
			for (const line of transformedLyrics.Lines) {
				const lineContainer = this.Maid.Give(document.createElement("div"))
				lineContainer.classList.add("VocalsGroup")
				lines.push({
					GroupContainer: lineContainer,
					Vocals: [this.Maid.Give(new StaticVocals(lineContainer, line, isRomanized))]
				})
				lyricsContainer.appendChild(lineContainer)
			}
			this.Scroller = this.Maid.Give(new LyricsScroller(scrollContainer, lyricsContainer, lines, false))
		} else {
			const vocalGroups: VocalGroups<SyncedVocals> = []
			const vocalGroupStartTimes: number[] = []

			if (transformedLyrics.Type === "Line") {
				for (const vocalGroup of transformedLyrics.Content) {
					const vocalGroupContainer = this.Maid.Give(document.createElement("button"))
					vocalGroupContainer.classList.add("VocalsGroup")

					if (vocalGroup.Type === "Vocal") {
						if (vocalGroup.OppositeAligned) vocalGroupContainer.classList.add("AlignedOpposite")
						vocalGroups.push({
							GroupContainer: vocalGroupContainer,
							Vocals: [this.Maid.Give(new LineVocals(vocalGroupContainer, vocalGroup, isRomanized))]
						})
						vocalGroupStartTimes.push(vocalGroup.StartTime)
					} else {
						vocalGroups.push({
							GroupContainer: vocalGroupContainer,
							Vocals: [this.Maid.Give(new InterludeVisual(vocalGroupContainer, vocalGroup))]
						})
						vocalGroupStartTimes.push(vocalGroup.StartTime)
					}
					lyricsContainer.appendChild(vocalGroupContainer)
				}
			} else {
				for (const vocalGroup of transformedLyrics.Content) {
					const vocalGroupContainer = this.Maid.Give(document.createElement("button"))
					vocalGroupContainer.classList.add("VocalsGroup")

					if (vocalGroup.Type === "Vocal") {
						if (vocalGroup.OppositeAligned) vocalGroupContainer.classList.add("AlignedOpposite")
						const vocals = []
						let startTime = vocalGroup.Lead.StartTime
						vocals.push(this.Maid.Give(new SyllableVocals(vocalGroupContainer, vocalGroup.Lead.Syllables, false, isRomanized)))
						if (vocalGroup.Background !== undefined) {
							for (const backgroundVocal of vocalGroup.Background) {
								startTime = Math.min(startTime, backgroundVocal.StartTime)
								vocals.push(this.Maid.Give(new SyllableVocals(vocalGroupContainer, backgroundVocal.Syllables, true, isRomanized)))
							}
						}
						vocalGroups.push({ GroupContainer: vocalGroupContainer, Vocals: vocals })
						vocalGroupStartTimes.push(startTime)
					} else {
						vocalGroups.push({
							GroupContainer: vocalGroupContainer,
							Vocals: [this.Maid.Give(new InterludeVisual(vocalGroupContainer, vocalGroup))]
						})
						vocalGroupStartTimes.push(vocalGroup.StartTime)
					}
					lyricsContainer.appendChild(vocalGroupContainer)
				}
			}

			const scroller = this.Maid.Give(new LyricsScroller(scrollContainer, lyricsContainer, vocalGroups, true))
			this.Scroller = scroller

			let justSkippedByVocal = false
			let lastFrameTime = -1
			let lastAudioTimestamp = -1
			// The loop runs every frame only while there is something to move: the song is playing and the
			// card is on screen, or a pause or seek happened in the last couple of seconds and the lines are
			// still settling. Otherwise it checks four times a second, so a paused song costs almost nothing.
			let settleUntil = 0
			let wasActive = false
			const isActive = () =>
				Spicetify.Player.isPlaying() && scrollContainer.isConnected && document.visibilityState === "visible"
			const scheduleNext = (now: number) => {
				const active = isActive()
				if (active !== wasActive) settleUntil = now + SETTLE_MS
				wasActive = active
				if (active || now < settleUntil) {
					this.Maid.Give(OnPreRender(animationLoop), "AnimationLoop")
				} else {
					this.Maid.Give(Timeout(IDLE_CHECK_SECONDS, animationLoop), "AnimationLoop")
				}
			}
			const animationLoop = () => {
				const now = performance.now()
				const deltaTime = (lastFrameTime < 0) ? (1 / 60) : Math.min((now - lastFrameTime) / 1000, 0.05)
				lastFrameTime = now

				const currentTimestamp = (getSmoothProgress() / 1000)
				const skipped = (lastAudioTimestamp >= 0 && Math.abs(currentTimestamp - lastAudioTimestamp) > 0.5) ? true : undefined

				for (const vocalGroup of vocalGroups) {
					for (const vocal of vocalGroup.Vocals) {
						vocal.Animate(currentTimestamp, deltaTime, skipped)
					}
				}
				scroller.SetLyricsEnded(currentTimestamp >= transformedLyrics.EndTime)
				if (skipped) scroller.ForceToActive(justSkippedByVocal || undefined)
				if (skipped && justSkippedByVocal) justSkippedByVocal = false

				lastAudioTimestamp = currentTimestamp
				if (skipped) settleUntil = now + SETTLE_MS
				scheduleNext(now)
			}
			this.Maid.Give(OnPreRender(animationLoop), "AnimationLoop")

			for (const [index, vocalGroup] of vocalGroups.entries()) {
				const startTime = vocalGroupStartTimes[index]
				for (const vocal of vocalGroup.Vocals) {
					vocal.RequestedTimeSkip.Connect(() => {
						justSkippedByVocal = true
						Spicetify.Player.seek(startTime * 1000)
					})
				}
			}
		}

		parentContainer.appendChild(scrollContainer)
	}

	public Destroy() {
		this.Maid.Destroy()
	}
}
