## prime-time-on-map.test.tsx

**Purpose:** Tests the Prime time heatmap as the map wires it: `usePrimeTime` and `usePrimeTimeChoice` feeding `HeatmapLayer` and the key's `PrimeTimePicker` in a real `ReactFlow`.
**File:** `tests/unit/prime-time-on-map.test.tsx`

### Covers

- The slider and the weekdays reshape the zones without a request, and "Now" returns to the clock.
- Dragging on the picker does not pan the map, while the same drag on the canvas does. The key lies over the canvas in a layer that lets presses through, as in `MapCanvas`. jsdom does no hit testing, so the test sends a press to the picker or to the canvas by their pointer-events classes.
- Keyboard use: the slider steps by the hour within the day, and every control can take focus. jsdom does not act on arrow keys, so the test applies the browser's own step unless the key was prevented.
- The key's count of systems without data, which ignores quiet systems and those no longer on the map, its loading text, and its reminder that quiet does not mean safe.
