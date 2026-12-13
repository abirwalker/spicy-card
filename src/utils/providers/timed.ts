// Builds spicy card's lyric types from timed lines, for providers that answer in JSON (LyricsPlus, Spotify).
import type {
	Interlude, LineVocal, SyllableMetadata, SyllableVocalSet, TransformedLyrics
} from '../../types/Lyrics'

export type TimedSyllable = { text: string; start: number; end: number }
export type TimedLine = {
	text: string
	// Seconds; null when the line has no time.
	start: number | null
	end: number | null
	syllables?: TimedSyllable[]
}
export type LyricsHeader = {
	NaturalAlignment: "Left" | "Right"
	Language: string
	SongWriters?: string[]
}

const FIRST_INTERLUDE_S = 3
const INTERLUDE_GAP_S = 2.5

function staticLyrics(lines: TimedLine[], header: LyricsHeader): TransformedLyrics | null {
	const texts = lines.map(line => line.text.trim()).filter(Boolean)
	return texts.length ? { ...header, Type: "Static", Lines: texts.map(Text => ({ Text })) } : null
}

function withInterludes<T extends { StartTime: number; EndTime: number }>(items: T[]): (T | Interlude)[] {
	const content: (T | Interlude)[] = []
	items.forEach((item, index) => {
		if (index === 0 && item.StartTime >= FIRST_INTERLUDE_S) {
			content.push({ Type: "Interlude", StartTime: 0, EndTime: item.StartTime })
		} else if (index > 0) {
			const previousEnd = items[index - 1].EndTime
			if (item.StartTime - previousEnd >= INTERLUDE_GAP_S) {
				content.push({ Type: "Interlude", StartTime: previousEnd, EndTime: item.StartTime })
			}
		}
		content.push(item)
	})
	return content
}

function syllablesOf(line: TimedLine, start: number, end: number): SyllableMetadata[] {
	if (!line.syllables?.length) return [{ StartTime: start, EndTime: end, Text: line.text.trim(), IsPartOfWord: false }]
	const raw = line.syllables
	const syllables: SyllableMetadata[] = []
	raw.forEach((syllable, index) => {
		const text = syllable.text.trim()
		if (!text) return
		const next = raw[index + 1]
		const isPartOfWord = next !== undefined && !/\s$/.test(syllable.text) && !/^\s/.test(next.text)
		syllables.push({
			StartTime: syllable.start,
			EndTime: Math.max(syllable.end, syllable.start + 0.05),
			Text: text,
			IsPartOfWord: isPartOfWord
		})
	})
	return syllables.length ? syllables : [{ StartTime: start, EndTime: end, Text: line.text.trim(), IsPartOfWord: false }]
}

// Word timing wins when any line has it; otherwise line timing; otherwise static text. Lyrics whose
// times are all zero are shown as static, as Liquid Lyrics does.
export function buildLyrics(rawLines: TimedLine[], header: LyricsHeader): TransformedLyrics | null {
	const lines = rawLines.filter(line => line.text.trim())
	if (lines.length === 0) return null

	const timed = lines.filter(line => line.start !== null)
		.sort((a, b) => a.start! - b.start!)
	const collapsed = timed.length > 1 && timed.every(line => line.start === 0)
	if (timed.length === 0 || collapsed) return staticLyrics(lines, header)

	// Fill missing or broken end times from the next line's start.
	const ends = timed.map((line, index) => {
		const next = timed[index + 1]?.start
		const end = line.end !== null && line.end > line.start! ? line.end : (next ?? line.start! + 4)
		return Math.max(end, line.start! + 0.5)
	})

	const hasWords = timed.some(line => (line.syllables?.length ?? 0) > 0)
	if (hasWords) {
		const sets: (SyllableVocalSet & { StartTime: number; EndTime: number })[] = timed.map((line, index) => {
			const syllables = syllablesOf(line, line.start!, ends[index])
			const start = syllables[0].StartTime
			const end = syllables[syllables.length - 1].EndTime
			return {
				Type: "Vocal",
				OppositeAligned: false,
				Lead: { StartTime: start, EndTime: end, Syllables: syllables },
				StartTime: start,
				EndTime: end
			}
		})
		const content = withInterludes(sets).map(item => {
			if (item.Type === "Interlude") return item
			const { StartTime: _s, EndTime: _e, ...set } = item
			return set as SyllableVocalSet
		})
		return {
			...header,
			Type: "Syllable",
			StartTime: sets[0].StartTime,
			EndTime: Math.max(...sets.map(set => set.EndTime)),
			Content: content
		}
	}

	const vocals: LineVocal[] = timed.map((line, index) => ({
		Type: "Vocal",
		OppositeAligned: false,
		StartTime: line.start!,
		EndTime: ends[index],
		Text: line.text.trim()
	}))
	return {
		...header,
		Type: "Line",
		StartTime: vocals[0].StartTime,
		EndTime: Math.max(...vocals.map(vocal => vocal.EndTime)),
		Content: withInterludes(vocals)
	}
}
