# Analysis (Phase 4)

Python notebooks that plot captured swings, tune detector thresholds and report precision/recall against button labels. Input: JSON exported from the app's capture mode (Phase 3).

## Other scripts

- `fonts/share_glyphs.py`: writes `webapp/js/views/sharefont.js`, the outlines of Barlow Condensed that the round's share picture draws its words with (app 0.30.0, [docs/plan/share-picture.md](../docs/plan/share-picture.md)). How to run it is at the top of the script.
- `launch/make_launch_images.cjs`: draws the iPhone launch pictures (`webapp/launch/*.png`) from the app's own launch screen, one for each `apple-touch-startup-image` link in `webapp/index.html`, in Light and Dark. Run `node analysis/launch/make_launch_images.cjs` after changing the launch screen; it needs Playwright with Chromium. See `docs/plan/polish.md`.
