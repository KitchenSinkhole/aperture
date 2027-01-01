## MapEmptyState

**Purpose:** The card a map route shows when there is no map to show.
**File:** `src/components/map/MapEmptyState.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| title | string | yes | Card title |
| description | string | yes | One line under it |

### Renders
A card with the title, the description and a link back to the maps list.

### MapNotFound
The same card, without props, for a map that is missing, deleted or not open to the viewer. Its text does not tell these apart.
