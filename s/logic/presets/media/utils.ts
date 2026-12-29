
import type {MediaFormat} from "./schema.js"

export async function videoThumbnail(file: Blob) {
	const url = URL.createObjectURL(file)
	const video = document.createElement("video")
	try {
		video.muted = true
		video.preload = "auto"
		video.src = url
		return await new Promise<Blob | null>(resolve => {
			video.onerror = () => resolve(null)
			video.requestVideoFrameCallback(() => {
				const canvas = document.createElement("canvas")
				canvas.width = 200
				canvas.height = Math.max(1, Math.round(200 * video.videoHeight / video.videoWidth))
				canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height)
				canvas.toBlob(resolve, "image/webp", 0.8)
			})
		})
	} finally {
		video.removeAttribute("src")
		video.load()
		URL.revokeObjectURL(url)
	}
}

const mediaFormats = new Set(["video", "image", "audio"])

export function mediaFormat(mime: string): MediaFormat {
	const [type] = mime.split("/")
	return mediaFormats.has(type) ? type as MediaFormat : "other"
}

export function trackProgress(
		readable: ReadableStream<Uint8Array>,
		onProgress: (loaded: number) => void,
	) {
	let loaded = 0
	return readable.pipeThrough(new TransformStream({
		transform(chunk, controller) {
			loaded += chunk.byteLength
			onProgress(loaded)
			controller.enqueue(chunk)
		},
	}))
}

