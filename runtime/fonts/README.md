# Bundled web fonts

These are the Google Fonts WOFF2 assets fetched on October 13, 2026. `manifest.json`
records the original font URL, stylesheet request, SHA-256 and each family's license.
Keep licenses with the font files. No font fetch runs during install or build.

The editor, layout and tour use `next/font/local` with their existing weights,
variables, display and preload settings. Editor/layout assets use the Latin subset,
as specified in GAPS §0ai. Editor fonts must never preload.

The multilingual motion film imports `app/motion/film/fonts.css`. Its bundled CSS
retains Google's unicode ranges: browsers download only the script chunks they need,
rather than full multi-megabyte CJK fonts. The film's variables and family lookup
remain in `fonts.ts`. All film faces use `display: block` and none preload.

When updating a face, download the stylesheet recorded in the manifest, save its
WOFF2 sources locally, update the checksum and retain its license. Preserve weights
and unicode ranges. Run the frontend tests, production build and an export comparison.
This avoids the intermittent extensionless Google URL failure tracked in
https://github.com/vercel/next.js/issues/99114.
