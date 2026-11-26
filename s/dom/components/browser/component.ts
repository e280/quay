
import {html} from "lit"
import {repeat} from "lit/directives/repeat.js"
import {shadowElement, useHost, useMount, useRender, useStyles} from "@e280/sly"

import styleCss from "./style.css.js"
import themeCss from "../../theme.css.js"

import {findLocalGroup} from "../../utils/find-local-group.js"
import {CodexItem} from "../../../logic/aspects/codex/parts/codex-item.js"

export const QuayBrowser = shadowElement(() => {
	useStyles(themeCss, styleCss)
	const host = useHost()
	const render = useRender()

	const group = findLocalGroup(host)
	const {trail, config} = group

	useMount(() => {
		const dispose = group.on.refresh.sub(() => render())
		return () => dispose()
	})

	const getItems = () => {
		return group.sort(trail.currentFolder).filter(item => group.matches(item)) as CodexItem[]
	}

	const renderTiles = () => html`
		<div class="tiles" part="tiles">
			${repeat(getItems(), item => item.id, item => html`
				<div class="item" part="item" @click="${(e: Event) => trail.setTrail(e, item)}">
					<div class="media-icon" part="thumbnail">
						${config.renderPreview(item) ?? config.renderIcon(item, false)}
					</div>
					<div class="label" part="label" title="${config.renderLabel(item)}">
						${config.renderLabel(item)}
					</div>
				</div>
			`)}
		</div>
	`

	return html`
		<div class="toolbar" part="toolbar">
		</div>

		${renderTiles()}
	`
})

