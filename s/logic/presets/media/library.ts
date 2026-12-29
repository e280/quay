
import {collect, guarantee, isHappy, sub} from "@e280/stz"
import {Kv, MemoryMagazine, StorageMagazine, type Op} from "@e280/kv"

import {MediaGroup} from "./group.js"
import {Cellar} from "../../../cellar/cellar.js"
import {CodexItem} from "../../aspects/codex/parts/codex-item.js"
import {generateId} from "../../aspects/codex/utils/generate-id.js"
import {mediaFormat, trackProgress, videoThumbnail} from "./utils.js"
import {MediaFormat, MediaProgress, MediaSchema, ROOT_FOLDER_ID} from "./schema.js"

export type MediaRecord = {
	hash: string
	label: string
	format: MediaFormat
	mime: string
	size: number
	createdAt: number
	updatedAt: number
	folderId?: string
}

type FolderRecord = {label: string; parentId?: string}

export class MediaLibrary extends MediaGroup {
	static async open(scope: string, workerUrl: string | URL) {
		const group = new this()
		group.cellar = await Cellar.opfs("media", workerUrl)
		const {index, magazine, folders} = mediaIndex(scope)
		group.#mediaIndex = index
		group.#folderIndex = folders
		group.#magazine = magazine
		group.#lineage = [group.#mediaIndex]
		await group.#restoreFolders()
		await group.#loadFiles()
		return group
	}

	/** Clear a child library and its descendants. Open instances are not updated. */
	static async clear(scope: string, child: string, ...descendants: string[]) {
		const {index, folders} = mediaIndex(scope)
		await index.scope(child, ...descendants).subtree.clear()
		await folders.scope(child, ...descendants).subtree.clear()
	}

	#mediaIndex
	#folderIndex

	#folders = new Map<string, CodexItem<MediaSchema>>([[ROOT_FOLDER_ID, this.config.root]])

	#magazine
	#lineage
	#root = this
	#family = new Set<MediaLibrary>([this])
	#objectUrls = new Map<string, string>()

	progress = sub<[MediaProgress]>()
	fileAdded = sub<[{hash: string}]>()
	cellar = new Cellar()

	constructor() {
		super()
		if (this.config.root.isKind("folder"))
			this.config.root.specimen.id = ROOT_FOLDER_ID
		const {index, magazine, folders} = mediaIndex("default")
		this.#mediaIndex = index
		this.#folderIndex = folders
		this.#magazine = magazine
		this.#lineage = [this.#mediaIndex]
		const permissions = this.config.permissions
		this.config.permissions = item => {
			const current = permissions(item)
			return {
				...current,
				move: item.isKind("file") && !!item.specimen.hash,
				delete: item !== this.config.root && current.delete,
			}
		}
		this.on.delete.sub(({items}) => this.#delete(items))
		this.on.rename.sub(({item, newName}) => {
			if (item.isKind("folder")) return this.#renameFolder(item, newName)
		})
		this.on.newFolder.sub(async({parent, name}) => {
			await this.#createFolder(name, parent)
		})
	}

	get #isRoot() {
		return this === this.#root
	}

	async scope(name: string) {
		const child = new MediaLibrary()
		child.cellar = this.cellar
		child.#mediaIndex = this.#mediaIndex.scope<MediaRecord>(name)
		child.#folderIndex = this.#folderIndex.scope<FolderRecord>(name)
		child.#magazine = this.#magazine
		child.#lineage = [...this.#lineage, child.#mediaIndex]
		child.#root = this.#root
		await child.#restoreFolders()
		await child.#loadFiles()
		this.#root.#family.add(child)
		return child
	}

	async #createFolder(label: string, parent: CodexItem<MediaSchema>) {
		const folderId = generateId()
		const record = {label: label.trim(), parentId: this.#folderId(parent)}
		if (!record.label) throw new Error("Folder name is required.")
		await this.#folderIndex.set(folderId, record)
		const folder = this.#attachFolder(folderId, record.label, parent)
		this.on.refresh.pub({})
		return folder
	}

	async #renameFolder(folder: CodexItem<MediaSchema>, label: string) {
		const folderId = this.#folderId(folder)
		if (folderId === ROOT_FOLDER_ID) throw new Error("Choose a folder to rename.")
		label = label.trim()
		if (!label) throw new Error("Folder name is required.")
		await this.#folderIndex.set(folderId, {label, parentId: this.#folderId(folder.parent!)})
		folder.specimen.label = label
		this.on.refresh.pub({})
	}

	override async move(item: CodexItem<MediaSchema>, target: CodexItem<MediaSchema>) {
		if (!item.isKind("file") || !item.specimen.hash || !this.permissions(item).move)
			throw new Error("Choose an imported file to move.")
		const folderId = this.#folderId(target)
		const record = await this.#mediaIndex.need(item.specimen.hash)
		await this.#mediaIndex.set(record.hash, {...record, folderId})
		super.move(item, target)
		this.on.refresh.pub({})
	}

	#folderId(item: CodexItem<MediaSchema>) {
		if (item.isKind("folder") && item.specimen.id && this.#folders.get(item.specimen.id) === item)
			return item.specimen.id
		throw new Error("Choose a folder in this library.")
	}

	#attachFolder(folderId: string, label: string, parent: CodexItem<MediaSchema>) {
		const folder = parent.create("folder", {label, id: folderId})
		this.#folders.set(folderId, folder)
		return folder
	}

	async #restoreFolders() {
		const records = new Map(await collect(this.#folderIndex.entries()))

		const restore = (id: string): CodexItem<MediaSchema> => {
			const existing = this.#folders.get(id)
			if (existing) return existing
			const record = records.get(id)!
			const parent = restore(record.parentId ?? ROOT_FOLDER_ID)
			return this.#attachFolder(id, record.label, parent)
		}
		for (const id of records.keys()) restore(id)
	}

	async *records() {
		for await (const [, record] of this.#mediaIndex.entries())
			yield record
	}

	async include(hash: string, folder: CodexItem<MediaSchema> = this.config.root) {
		const record = await this.#root.#mediaIndex.need(hash)
		await this.#saveInLineage(record, this.#folderId(folder))
		await this.#syncAdded(hash)
	}

	async #loadFiles(records: AsyncIterable<MediaRecord> | Iterable<MediaRecord> = this.records()) {
		let added = false
		for await (const record of records) {
			if (record.format === "image")
				await this.#loadImagePreview(record)
			const folder = this.#folders.get(record.folderId ?? ROOT_FOLDER_ID)
			added = this.#attachFile(record, folder) || added
			if (record.format === "video")
				this.#loadVideoPreview(record)
		}
		this.on.refresh.pub({})
		return added
	}

	/** Upload files and return their content hashes in input order. */
	override upload(files: File[], parent: CodexItem<MediaSchema>): Promise<string[]> {
		if (!this.permissions(parent).upload)
			throw new Error("upload permission not granted")
		return Promise.all(files.map(file => this.#storeFile(file, parent))).then(async hashes => {
			await super.upload(files, parent)
			return hashes
		})
	}

	async #storeFile(file: File, parent: CodexItem<MediaSchema>) {
		const folderId = this.#folderId(parent)
		const item = this.#attachPending(file, parent)

		try {
			const hash = await this.cellar.write(trackProgress(file.stream(), loaded =>
				this.progress.pub({item, loaded, total: file.size})
			))
			await this.#saveFileRecord(file, hash, folderId)
			item.destroy()
			await this.#syncAdded(hash)
			return hash
		}
		catch (error) {
			item.destroy()
			this.on.refresh.pub({})
			throw error
		}
	}

	#attachPending(file: File, parent: CodexItem<MediaSchema>) {
		const item = this.config.codex.create("file", {
			label: file.name,
			format: mediaFormat(file.type),
			mime: file.type,
			size: file.size,
			previewUrl: null,
		})
		parent.attach(item)
		this.on.refresh.pub({})
		return item
	}

	async #saveFileRecord(file: File, hash: string, folderId: string) {
		const existing = await this.#mediaIndex.get(hash) ?? await this.#root.#mediaIndex.get(hash)
		const now = Date.now()
		const record: MediaRecord = {
			hash,
			label: existing?.label ?? file.name,
			format: mediaFormat(file.type),
			mime: file.type,
			size: file.size,
			createdAt: existing?.createdAt ?? now,
			updatedAt: now,
		}
		await this.#saveInLineage(record, folderId)
		if (record.format === "image")
			this.#cachePreview(hash, file)
	}

	async #saveInLineage(record: MediaRecord, folderId: string) {
		const ops = await Promise.all(this.#lineage.map(async index => {
			const existing = await index.get(record.hash)
			const newFileFolder = index === this.#mediaIndex ? folderId : ROOT_FOLDER_ID
			const savedFolder = existing ? existing.folderId ?? ROOT_FOLDER_ID : newFileFolder
			return index.op.set(record.hash, {...record, folderId: savedFolder})
		}))
		await this.#mediaIndex.commit(ops)
	}

	#hashes(items: CodexItem<MediaSchema>[]) {
		return items
			.map(item => item.isKind("file") ? item.specimen.hash : undefined)
			.filter((hash): hash is string => !!hash)
	}

	async #delete(items: CodexItem<MediaSchema>[]) {
		const folderIds = items
			.map(item => item.isKind("folder") ? item.specimen.id : undefined)
			.filter(isHappy)
		await this.#folderIndex.delete(...folderIds)
		for (const id of folderIds)
			this.#folders.delete(id)

		const hashes = this.#hashes(items)
		const prefix = this.#mediaIndex.op.delete("")[0]
		const scope = prefix.slice(0, -1)
		const selected = new Set(hashes)
		const changes: Op<MediaRecord>[] = []
		for await (const [key, value] of this.#magazine.entries()) {
			if (scope && !key.startsWith(prefix) && !key.startsWith(scope + "."))
				continue
			if (selected.has((value as MediaRecord).hash))
				changes.push([key, undefined])
		}
		await this.#magazine.commit(changes)

		for (const hash of hashes) {
			if (this.#isRoot)
				await this.cellar.delete(hash)
		}
		this.#syncDeleted(hashes)
	}

	#syncDeleted(hashes: string[]) {
		for (const library of this.#root.#family) {
			if (!library.#lineage.includes(this.#mediaIndex))
				continue
			for (const hash of hashes) {
				library.findByHash(hash)?.destroy()
				library.#revokePreview(hash)
			}
			library.on.refresh.pub({})
		}
	}

	async #syncAdded(hash: string) {
		for (const library of this.#root.#family) {
			if (this.#lineage.includes(library.#mediaIndex)) {
				const added = await library.#loadFiles([await library.#mediaIndex.need(hash)])
				if (added) void library.fileAdded.pub({hash})
			}
		}
	}

	findByHash(hash: string) {
		for (const [item] of this.config.root.crawl()) {
			if (item.isKind("file") && item.specimen.hash === hash)
				return item
		}
	}

	dispose() {
		this.#root.#family.delete(this)
		for (const url of this.#objectUrls.values())
			URL.revokeObjectURL(url)
		this.#objectUrls.clear()
	}

	#attachFile(record: MediaRecord, parent = this.config.root) {
		const existing = this.findByHash(record.hash)
		if (existing)
			return false

		const item = this.config.codex.create("file", {
			hash: record.hash,
			label: record.label,
			format: record.format,
			mime: record.mime,
			size: record.size,
			previewUrl: this.#objectUrls.get(record.hash) ?? null,
		})
		parent.attach(item)
		return true
	}

	async #loadImagePreview(record: MediaRecord) {
		if (this.#objectUrls.has(record.hash)) return
		const cask = await this.cellar.load(record.hash)
		const blob = new Blob([cask.file], {type: record.mime || "image/*"})
		this.#cachePreview(record.hash, blob)
	}

	#cachePreview(hash: string, blob: Blob) {
		if (!this.#objectUrls.has(hash))
			this.#objectUrls.set(hash, URL.createObjectURL(blob))
	}

	#revokePreview(hash: string) {
		const url = this.#objectUrls.get(hash)
		if (url) {
			URL.revokeObjectURL(url)
			this.#objectUrls.delete(hash)
		}
	}

	#loadVideoPreview(record: MediaRecord) {
		if (this.#objectUrls.has(record.hash)) return
		void (async () => {
			const {file} = await this.cellar.load(record.hash)
			const blob = await videoThumbnail(new Blob([file], {type: record.mime}))
			const item = this.findByHash(record.hash)
			if (!blob || !item) return
			this.#cachePreview(record.hash, blob)
			item.specimen.previewUrl = this.#objectUrls.get(record.hash) ?? null
			this.on.refresh.pub({})
		})().catch(error => console.error("Could not generate video preview", error))
	}
}

const memoryMagazines = new Map<string, MemoryMagazine>()

function mediaIndex(scope: string) {
	const storage = globalThis.localStorage
	const magazine = storage
		? new StorageMagazine(storage)
		: guarantee(memoryMagazines, scope, () => new MemoryMagazine())
	const media = new Kv<MediaRecord>(magazine)
	const index = storage
		? media.scope<MediaRecord>("quay", "media", scope)
		: media
	const folders = new Kv<FolderRecord>(magazine).scope<FolderRecord>("quay", "media-folders", scope)
	return {index, magazine, folders}
}

