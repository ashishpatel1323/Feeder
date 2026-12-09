import { IconButton } from './Icon'

/** Beside a Feeds view's title while the docked Feeds panel is hidden (wide screens only): shows it again. */
export function PanelShowButton(p: { onShow?: () => void }) {
  if (!p.onShow) return null
  return (
    <span className="panel-show">
      <IconButton icon="leftPanelOpen" label="Show feeds panel" title="Show the feeds panel ( [ )" onClick={p.onShow} />
    </span>
  )
}
