
import {css} from "lit"
export default css`

:host { display: block; min-width: 0; }

.tiles {
	display: flex;
	flex-wrap: wrap;
	gap: var(--space-md) var(--space-sm);
	width: 100%;
	padding: var(--space-sm);

	.item {
		flex: 1 1 var(--quay-browser-thumb-width, 112px);
		min-width: 0;
		max-width: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;

		.media-icon {
			display: flex;
			align-items: center;
			justify-content: center;
			width: 100%;
			height: var(--quay-browser-thumb-height, auto);
			aspect-ratio: var(--quay-browser-thumb-aspect-ratio, 16 / 9);
			contain: size;
			overflow: hidden;
			border: var(--border-width) solid var(--border);
			border-radius: var(--radius-small);
			background: var(--surface);
			pointer-events: none;

			img {
				width: 100%;
				height: 100%;
				object-fit: contain;
			}
		}

		.label {
			pointer-events: none;
			margin-top: var(--space-xs);
			width: 100%;
			max-width: 100%;
			font-size: var(--font-size-sm);
			text-align: center;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
			color: var(--text-muted);
		}
	}
}

sl-icon {
	font-size: var(--icon-size);
	color: var(--icon);
}

`
