
import {html} from "lit"
import {createRef, ref} from "lit/directives/ref.js"
import {shadowElement, useHost, useOnce, useStyles} from "@e280/sly"

import styleCss from "./style.css.js"
import themeCss from "../../theme.css.js"

import {findLocalGroup} from "../../utils/find-local-group.js"

export const QuayDropzone = shadowElement(() => {
	useStyles(themeCss, styleCss)
	const host = useHost()

	const group = findLocalGroup(host)
	const {dropzone, config: {root}, trail} = group
	const target = () => trail.signal().at(-1) ?? root

	const input = useOnce(() => createRef<HTMLInputElement>())

	return html`
		<input ${ref(input)} type="file" multiple hidden
			@change=${(event: DragEvent) => {
				dropzone.change(event, target())
				if (input.value) input.value.value = ""
			}}>
		<button type="button" class="dropzone" aria-label="Import files"
			?data-hovering=${dropzone.hovering}
			@click=${() => input.value?.click()}
			@drop=${(event: DragEvent) => dropzone.drop(event, target())}
			@dragover=${(event: DragEvent) => dropzone.dragover(event, target())}
			@dragenter=${(event: DragEvent) => dropzone.dragenter(event, target())}
			@dragleave=${dropzone.dragleave}>
			<sl-icon name="upload" aria-hidden="true"></sl-icon>
			Drop files here
		</button>
	`
})
