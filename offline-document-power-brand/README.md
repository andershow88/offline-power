# Offline Document Power — Logo & Favicon Package

A hand-built vector recreation of the approved **Offline Document Power** mark. The symbol combines a folded document, a subtle conversational tail, and an emerald insight spark. All production wordmarks are converted to SVG outlines, so no font file is required or embedded.

## Package contents

### `logos/svg/`
- `odp-icon-light-bg.svg` — full-color icon for light interfaces
- `odp-icon-dark-bg.svg` — full-color icon for dark interfaces
- `odp-icon-monochrome-dark.svg` — one-color dark icon with negative-space details
- `odp-icon-monochrome-light.svg` — one-color light icon with negative-space details
- `odp-icon-currentcolor.svg` — inline-SVG version controlled with CSS `color`
- `odp-lockup-light-bg.svg` — horizontal logo for light interfaces
- `odp-lockup-dark-bg.svg` — horizontal logo for dark interfaces
- `odp-lockup-monochrome-dark.svg` / `...light.svg`
- `odp-lockup-currentcolor.svg` — CSS-controlled monochrome lockup

### `favicons/`
Includes adaptive `favicon.svg`, `favicon.ico`, 16–96 px PNGs, dark-interface alternatives, Apple touch icon, Android/PWA icons, maskable icons, Safari pinned-tab SVG, `site.webmanifest`, `browserconfig.xml`, and an HTML include snippet.

### `app-icons/`
Includes light/dark PNG app icons at 128, 256, 512, and 1024 px, a multi-resolution Windows `.ico`, and a complete macOS `.iconset` folder.

To create a macOS `.icns` file on a Mac:

```bash
iconutil -c icns OfflineDocumentPower.iconset
```

## Brand colors

- Near-black: `#18181B`
- Soft white: `#FAFAFA`
- Cool gray: `#A1A1AA`
- Emerald accent: `#10B981`

## Recommended web setup

Copy the contents of `favicons/` to the public root of the application and use the tags in `favicon-html-snippet.html`.

The adaptive SVG favicon automatically inverts its primary colors when the browser reports a dark color scheme. PNG and ICO variants use the light-interface mark unless their filename explicitly includes `dark`.

## Usage notes

- Keep clear space around the standalone mark equal to at least one quarter of its width.
- Do not recolor the emerald spark in the full-color versions.
- Use a monochrome version when production constraints prohibit the accent color.
- Avoid placing the light-background logo on low-contrast mid-gray surfaces; use the dark-background version instead.
