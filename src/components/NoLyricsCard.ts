// NoLyricsCard: shown when a track has no lyrics, or has no vocals at all.
// Follows the same CreateElement + Maid pattern as CardView.ts. The messages come from Liquid Lyrics
// (src/storage/no-lyrics.ts).

import { Maid, Giveable } from '../utils/Maid'
import { CreateElement } from '../utils/Shared'

const MISSING_MESSAGES = [
	"Just vibe. We'll bring the lyrics back next track.",
	"You're gonna have to guess this one... if it even has one.",
	"No lyrics for this one, just listen.",
	"Make up your own words. Nobody's judging.",
	"Too mysterious to have written lyrics.",
	"Checked everywhere. Still nothing.",
	"Just nod along like you know every word.",
	"The lyrics are out to lunch.",
	"Lost the words somewhere. Keep the tune.",
	"Freestyle it. We won't tell.",
] as const

const INSTRUMENTAL_MESSAGES = [
	"Words would only ruin the masterpiece.",
	"All rhythm, zero reading required.",
	"Congratulations, you get a break from singing!",
	"Humming instructions not included.",
	"No words needed. The music's doing the talking.",
	"Air guitar, air drums, whatever you've got.",
	"This one speaks in chords.",
	"The singer took the day off. The band didn't.",
	"Go ahead, conduct the invisible orchestra.",
] as const

let previousMessage: string | null = null

function pickMessage(instrumental: boolean): string {
	const pool = (instrumental ? INSTRUMENTAL_MESSAGES : MISSING_MESSAGES).filter(message => message !== previousMessage)
	const message = pool[Math.floor(Math.random() * pool.length)]
	previousMessage = message
	return message
}

export type NoLyricsOptions = {
	// The song has no vocals, so the card says so instead of "no lyrics found".
	instrumental?: boolean
	// A random friendly line instead of the plain "No lyrics available" (only for songs that were looked up).
	friendly?: boolean
	// Shown as a small link under the message; omitted for local files and podcasts.
	action?: { label: string; run: () => void }
}

const NoLyricsCardTemplate = `<div id="SpicyCard-NoLyrics"><p class="NoLyricsMessage"></p></div>`

export default class NoLyricsCard implements Giveable {
	private readonly InternalMaid = new Maid()
	public readonly Container: HTMLDivElement

	constructor(options: NoLyricsOptions = {}, insertAfter?: HTMLElement | null) {
		this.Container = this.InternalMaid.Give(
			CreateElement<HTMLDivElement>(NoLyricsCardTemplate)
		)
		const message = this.Container.querySelector<HTMLParagraphElement>(".NoLyricsMessage")!
		message.textContent = options.instrumental || options.friendly
			? pickMessage(options.instrumental === true)
			: "No lyrics available"
		if (options.instrumental) this.Container.classList.add("Instrumental")

		if (options.action) {
			const { label, run } = options.action
			const button = document.createElement("button")
			button.className = "NoLyricsAction"
			button.type = "button"
			button.textContent = label
			const onClick = () => {
				button.disabled = true
				run()
			}
			button.addEventListener("click", onClick)
			this.InternalMaid.Give(() => button.removeEventListener("click", onClick))
			this.Container.appendChild(button)
		}

		if (insertAfter) {
			insertAfter.after(this.Container)
		}
	}

	public Destroy() {
		this.InternalMaid.Destroy()
	}
}
