
import {css} from "lit"
export default css`

.dropzone {
	width: 100%;
	height: 100%;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-direction: column;
	gap: var(--space-sm);
	background: transparent;
	color: var(--text-muted);
	font: inherit;
	cursor: pointer;
	border: var(--border-width) dashed var(--border-muted);
	border-radius: var(--radius);
	transition: background var(--transition), border-color var(--transition), color var(--transition);
}

.dropzone:hover {
	background: var(--surface-hover);
}

.dropzone[data-hovering] {
	background: var(--surface-hover);
	border-color: var(--primary);
	color: var(--primary-soft);
}

`
