# Third-party notices

Vost itself is MIT licensed (see [LICENSE](../LICENSE)). The pictures of the Icons, Emojis and Stickers drawing tools are bundled from the open sets below, as curated subsets stored in `client/src/lib/iconSets/`. They are loaded only when the picker opens or a stored picture is drawn, and nothing is fetched from the internet. The OpenMarket theme bundles three fonts (Inter, Roboto Mono and Barlow Semi Condensed) from `@fontsource` packages; they load from the Vost server too.

## Lucide icons

- Used for: the **Icons** tool (`client/src/lib/iconSets/icons.ts`), converted to SVG path data.
- Source: <https://lucide.dev>, package `lucide-static` 1.65.0 (<https://github.com/lucide-icons/lucide>).
- Licence: ISC (<https://github.com/lucide-icons/lucide/blob/main/LICENSE>), with MIT for the icons derived from Feather.
- Notice: "ISC License. Copyright (c) 2026 Lucide Icons and Contributors. Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS." The icons Lucide lists as derived from the Feather project are under the MIT licence, "Copyright (c) 2013-present Cole Bemis" (the full text is in the `LICENSE` file of the `lucide-static` package and in the repository linked above).

## Twemoji (jdecked fork)

- Used for: the **Emojis** tool (`client/src/lib/iconSets/emojis.ts`), full-colour SVG graphics.
- Source: <https://github.com/jdecked/twemoji>, package `@twemoji/svg` 15.0.0. The original Twemoji was created by Twitter, Inc.
- Licence: graphics CC-BY 4.0 (<https://creativecommons.org/licenses/by/4.0/>).
- Attribution: "Twemoji graphics, Copyright 2020 Twitter, Inc and other contributors (https://github.com/twitter/twemoji), maintained by jdecked (https://github.com/jdecked/twemoji), licensed under CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Changes: a curated subset, kept as the original SVG."
- Emoji names and search keywords come from the OpenMoji emoji data (<https://github.com/hfg-gmuend/openmoji>, `data/openmoji.json`, built on the Unicode CLDR annotations, licence: CC-BY-SA 4.0 and the Unicode licence).

## OpenMoji

- Used for: the **Stickers** tool (`client/src/lib/iconSets/stickers.ts`), full-colour SVG art.
- Source: <https://openmoji.org>, package `openmoji` 17.0.0 (<https://github.com/hfg-gmuend/openmoji>).
- Licence: CC-BY-SA 4.0 (<https://creativecommons.org/licenses/by-sa/4.0/>).
- Attribution: "All emojis designed by OpenMoji - the open-source emoji and icon project. License: CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Changes: a curated subset; comments and whitespace removed from the SVG files."
- Share-alike: the OpenMoji artwork in `client/src/lib/iconSets/stickers.ts` stays under CC-BY-SA 4.0, separately from the MIT licence of the rest of Vost.

## Inter

- Used for: the interface font of the **OpenMarket** theme, the latin subset in weights 400, 500, 600 and 700, self-hosted from `client/src/themes/openmarket.css` under the family name `Vost Inter`.
- Source: <https://rsms.me/inter/>, package `@fontsource/inter` 5.3.1 (<https://github.com/fontsource/font-files>).
- Licence: SIL Open Font License 1.1 (<https://openfontlicense.org>). "Copyright (c) 2016 The Inter Project Authors (https://github.com/rsms/inter)". The full text is in the `LICENSE` file of the package.

## Roboto Mono

- Used for: the code and number font of the **OpenMarket** theme, the latin subset in weights 400, 500, 600 and 700, self-hosted from `client/src/themes/openmarket.css` under the family name `Vost Roboto Mono`.
- Source: <https://github.com/googlefonts/robotomono>, package `@fontsource/roboto-mono` 5.3.1.
- Licence: SIL Open Font License 1.1 (<https://openfontlicense.org>). "Copyright 2015 The Roboto Mono Project Authors (https://github.com/googlefonts/robotomono)". The full text is in the `LICENSE` file of the package.

## Barlow Semi Condensed

- Used for: the chart legend font of the **OpenMarket** theme, the latin subset in weights 500 and 600, self-hosted from `client/src/themes/openmarket.css` under the family name `Vost Barlow Semi Condensed`.
- Source: <https://github.com/jpt/barlow>, package `@fontsource/barlow-semi-condensed` 5.3.1.
- Licence: SIL Open Font License 1.1 (<https://openfontlicense.org>). "Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow)". The full text is in the `LICENSE` file of the package.
