# Green preview (plan addition, 10 Oct 2026)

The plan for the feature. What was built, and how it behaves for the player, is in [docs/green-preview.md](../green-preview.md).

Show each green's shape and general slope on the hole screen: an outline, arrows pointing downhill, and an overall slope figure. It's a rough guide to how the green sits, not a putting read.

Web app only, with no hardware dependency. It slots in as Phase 1b, alongside the OSM course import that was moved forward from Phase 6, and can be built while the tracker hardware is in progress.

## Data sources

| What | Source | Notes |
|---|---|---|
| Green outline | OpenStreetMap `golf=green` polygons via the Overpass API | Free (ODbL, credit "© OpenStreetMap contributors"). Coverage per course unknown until queried. Fallback: trace the outline on the satellite map in the course editor. |
| Heights | Queensland Government QldDem ImageServer (bare-ground LiDAR DTM, 0.5–1 m) | `https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer`. Credit "© State of Queensland". Confirm licence terms in the Queensland Spatial Catalogue before release. |

Commercial green-reading data (StrackaLine and similar) is licensed and has no public API, so it's out of scope.

## Method

1. Get the green polygon, from OSM or traced.
2. Sample heights on a 1 m grid inside the polygon plus a 3 m border, using `getSamples` or `identify` on the ImageServer.
3. Fit a plane to get the overall fall (direction and %). Then take 3 × 3 m local gradients for the arrows, and mark tiers where the local slope is over about 4%.
4. Store the result on the course hole (`green.polygon`, `green.slope = {grid, plane, capturedAt}`), so it works offline and only needs fetching once.
5. Hole screen: tapping the green opens a preview, showing the outline rotated so the shot direction plays up the screen, downhill arrows sized by slope, the fall in %, and where the ball sits once On green is tapped.

If the phone can't call the service directly (CORS), use a small script in `/analysis` that precomputes each course's greens to JSON, committed to the repo and loaded by the app.

## Limits to show in the app

- LiDAR picks up the main tilt, tiers and false fronts (greens usually fall 1–3%, about 0.25–0.75 m over 25 m). Subtle breaks within a few metres of the hole are near the data's error and won't show.
- Scans can be years old, so a rebuilt green shows its old shape. Show the capture year.

## Done when

Ashgrove and Pine Rivers greens show outlines and slope arrows. The main fall on at least 5 greens matches what the user sees on the course.

## 3D green view (added 7 Nov 2026, app 0.8.3)

The green preview sheet has a **Top view | 3D** switch. The 3D view uses the same saved LiDAR height grid as the top view (about 1 m cells, with a 5 m margin around the green), so it needs no extra data and works offline once the course's green data is downloaded. OpenStreetMap only gives the outline; the heights come from QldDem.

- **Drawing:** plain WebGL (no library), in `webapp/js/green3d.js`. `buildGreenMesh` turns the grid into triangles: the green coloured by height (lighter is higher, as in the top view), contour lines every 10 cm (20 cm on greens with over 1.2 m of relief), the smoothed OSM edge, sand for bunkers within about 4 m of the green, and the ball as a white dot on a short post.
- **Edges:** a 4 m collar around the green fades into the background, and its height eases towards the green's edge height, so the square grid cells don't show as a jagged or spiky border.
- **Starting view:** from where the player is looking (the same viewpoint as the top view), about 40° above the green.
- **Controls:** drag to turn (side to side spins, up and down tilts, stopping at about 17° above level), pinch or scroll to zoom, double-tap or Reset to go back to the starting view.
- **Height stretch:** ×2, ×4 (default) or ×8. It's capped so the stretched height stays under about a third of the green's size; on a steep green the note says it's been held back. The chosen view and stretch are remembered on the phone.
- **Fallback:** the 3D switch only shows when the green has LiDAR heights and the phone supports WebGL.

Tested on the real QldDem grids for all 18 Ashgrove greens (relief from 0.26 m on 2 to 2.04 m on 16; about 450–840 points each), fetched with a one-off GitHub Actions run because the test sandbox can't reach the height service.

### Height-coloured grid (added 8 Nov 2026, app 0.8.5)

A grid of lines every 1.5 m in both directions, lined up with the view, is draped over the 3D green. Each point is coloured by its height relative to the green's own lowest and highest points: blue (lowest) → green (middle) → yellow → orange → red (highest), fading smoothly between them (`heatColour` and `HEAT_STOPS` in `green3d.js`).

- The lines are drawn as thin flat strips about 13 cm wide on the ground, not WebGL lines, which are only one hairline pixel on iPhones. They scale with zoom, and the ground is pushed back slightly (polygon offset) so the strips always show on top of it.
- The grass under the grid is dimmed and the dark contour lines are made fainter, so the colours stand out.
- A colour key under the view runs from Low to High, with the green's height range (for example "High (+1.8 m)").
- **Colour grid on/off** button, on by default and remembered on the phone. With it off, the view is the earlier shaded green.
- The colours stretch across each green's own height range, so a nearly flat green (0.26 m on Ashgrove 2) still runs from blue to red. Check the key's height range to see how much fall there really is.
