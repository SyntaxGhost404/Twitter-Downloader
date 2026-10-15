# What the X package says about the new dark layout

Notes from decompiling `Xv12.35.0-alpha.03.apks` (package `com.twitter.android`, version
12.35.0-alpha.03). The rebuilt Android app draws its UI with Jetpack Compose; the design system is
named **Horizon** and lives in `com.x.compose.theme` / `com.x.compose.core` (obfuscated). Values
below were read from the bytecode that builds the theme objects.

## HorizonThemeColors

Three instances exist. The app’s Display settings only offer Default and Night (Dim was dropped,
as it was on the web), but the Dim palette is still in the code, so Snag offers it too.

| Slot | Lights out | Dim | Default (light) |
| --- | --- | --- | --- |
| appBackground / cellBackground | `#030303` | `#15202B` | `#FFFFFF` |
| cellBackgroundTranslucent | `#030303` @ 50% | `#15202B` @ 75% | `#FFFFFF` @ 75% |
| primaryText | `#D9D9D9` | `#FFFFFF` | `#0F1419` |
| secondaryText | `#7C838A` | `#8899A6` | `#536471` |
| tertiary | `#2F3336` | `#3D5466` | `#CFD9DE` |
| divider / border | `#2F3336` | `#38444D` | `#CFD9DE` |
| highlightBackground | `#121314` | `#101922` | `#ECEEF0` |
| unread | `#051D2B` | `#163043` | `#EAFAFF` |
| tombstone | `#15181C` | `#182430` | `#F7F9F9` |
| primary / link | `#1D9BF0` | `#1D9BF0` | `#1D9BF0` / `#1B95E0` |
| glassBackground | `#242424` @ 80% | `#15202B` @ 80% | `#FCFCFC` @ 80% |
| glassBorder | `#FCFCFC` @ 6% | `#FCFCFC` @ 6% | `#FCFCFC` |
| glassShadow | black @ 2% | black @ 2% | black @ 15% |

Notable: the new Lights out background is `#030303`, not pure black, and primary text is a softer
`#D9D9D9`. The glass slots (translucent surface + hairline border) back the floating controls;
Snag uses them for buttons over media and the selection bar.

The full palette (`com.x.compose.core.e2`) also carries the accent set offered in Display settings:
blue `#1D9BF0`, yellow `#FFD400`, pink `#F91880`, purple `#7856FF`, orange `#FF7A00`,
green `#00BA7C`, plus red `#F4212E` and the gray ramp from `#F7F9F9` to `#0F1419`.

## HorizonTypography

Font family Chirp (regular 400, medium 500, bold 700, heavy 800, all shipped in `res/font`).
Sizes depend on the smallest screen width; Snag uses the first bucket below 400px and the second
from 400px up.

| Style | Sw320 | Sw400 | Sw480 |
| --- | --- | --- | --- |
| title1 | 34 | 35 | 36 |
| title2 | 31 | 33 | 34 |
| title3 | 26 | 27 | 28 |
| title4 | 23 | 24 | 25 |
| headline1 | 20 | 21 | 22 |
| headline2 | 17 | 18 | 19 |
| body | 15 | 16 | 17 |
| subtext1 | 14 | 15 | 16 |
| subtext2 | 13 | 14 | 15 |
| subtext3 | 11 | 12 | 13 |

title1 carries −0.004em letter spacing.

## Icons and labels

`res/drawable/ic_vector_*` holds about 800 vector icons, including the new rounded reply bubble,
the curved share arrow and the verified badges (the gold one is drawn with two gradients). Snag
converts the ones it needs into an SVG sprite at install time (`src/apk/extract.js`).

The profile strings (`profile_tab_title_*`) and the new GraphQL operations in the web client
(`UserOriginalsTimeline`, `UserRepliesTimeline`, `UserRepostsTimeline`, `UserPhotoTimeline`,
`UserVideoTimeline`) match the redesigned profile: Posts, Replies and Reposts are separate tabs,
Highlights sits behind Posts, and media can be filtered to photos or videos.
