# Biber (the `tectonic-biber` sidecar)

Simpleafy bundles Biber 2.17, the bibliography backend for biblatex, as the
`tectonic-biber` sidecar. Biber is written by François Charette and Philip Kime
and is published at https://sourceforge.net/projects/biblatex-biber/. Its source
is at https://github.com/plk/biber (tag `v2.17`). The binary is a Perl program
packed with PAR::Packer.

## Copyright and licence, as Biber 2.17 states it

`bin/biber` and `lib/Biber.pm`:

> Copyright 2009-2012 François Charette and Philip Kime, all rights reserved.
> Copyright 2012-2022 Philip Kime, all rights reserved.
>
> This module is free software.  You can redistribute it and/or
> modify it under the terms of the Artistic License 2.0.
>
> This program is distributed in the hope that it will be useful,
> but without any warranty; without even the implied warranty of
> merchantability or fitness for a particular purpose.

`lib/Biber/Utils.pm` and `lib/Biber/Config.pm`:

> Copyright 2012-2022 Philip Kime, all rights reserved.
>
> This module is free software.  You can redistribute it and/or
> modify it under the terms of the Artistic License 2.0.
>
> This program is distributed in the hope that it will be useful,
> but without any warranty; without even the implied warranty of
> merchantability or fitness for a particular purpose.

The licence text is in `biber-Artistic-2.0.txt`. It is Biber's own `LICENSE`
file, copied unchanged from
https://github.com/plk/biber/blob/950d265f9b5d7a2b8e315125e1d5123e2a05fb9f/LICENSE.

## This copy is modified

Simpleafy patches the Perl inside the packed binary before it ships, so that a
document cannot make Biber run code while shell escape is off. Every edit is in
`biber-hardening.mjs` next to this file, which is the same script as
`scripts/biber/harden-biber.mjs` in the Simpleafy repository (revision
`simpleafy-biber-hardening-1`, unchanged there since 2026-12-11).

The changed files are `script/biber`, `lib/Biber.pm`, `lib/Biber/Utils.pm` and
`lib/Biber/Config.pm`. What changed:

- Command-line options that start with a dash or name a path are dropped, unless
  Simpleafy itself starts Biber, and a `biber.conf` in a project folder never
  loads.
- An unknown output format is an error instead of a module name that gets
  loaded.
- A source-map replacement from the document is expanded instead of evaluated as
  Perl.
- Only `bibtex` and `biblatexml` file sources can load a data source module by
  name.
- The sort locale and the collation options are validated, and collation options
  are read as plain key and value pairs instead of evaluated text.
- Sort fields are quoted before they are used in a sort key.
- The POD documentation of those four files is removed to make room for the
  edits. That documentation includes their copyright and licence sections, so
  the notices quoted above replace them.

The modified binary is named `tectonic-biber`, not `biber`.

## Source of this modified version

- Biber 2.17 source: https://github.com/plk/biber/releases/tag/v2.17, also
  published on SourceForge.
- The modification: `biber-hardening.mjs` next to this file. It reads an
  unmodified Biber binary on standard input and writes the modified one to
  standard output, so `node biber-hardening.mjs < biber > tectonic-biber`
  rebuilds it.

The other modules packed inside the binary, the CPAN dependencies Biber needs,
are unchanged and keep their own copyright and licence sections inside it.
