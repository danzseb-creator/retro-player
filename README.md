# Retro Player

Emulator als Web-App auf Deutsch, für iPhone, Android und PC: Super Nintendo, PlayStation, Nintendo 64, NES, Game Boy, Game Boy Advance, Mega Drive, Master System und Game Gear.

Es sind keine kommerziellen Spiele und kein BIOS enthalten. Du öffnest eigene Spieldateien. Sie bleiben auf deinem Gerät und werden nicht hochgeladen.

## Auf dem iPhone installieren

1. Die Adresse der App in Safari öffnen.
2. Auf **Teilen** und dann auf **Zum Home-Bildschirm** tippen.
3. Die App vom Home-Bildschirm starten und dort Spiele öffnen.

## Emulatoren und Lizenzen

Die Emulatoren stammen von anderen Projekten und stehen unter deren Lizenzen:

| Konsole | Projekt | Lizenz | Fertige Version aus npm |
|---|---|---|---|
| Super Nintendo | [Snes9x](https://github.com/snes9xgit/snes9x) | nur private, nicht kommerzielle Nutzung | `@wasm-gaming/snes9x-wasm` |
| PlayStation | [PCSX-ReARMed](https://github.com/libretro/pcsx_rearmed) | GPL | `romdev-core-pcsx-rearmed` |
| Nintendo 64 | [ParaLLEl-N64](https://github.com/libretro/parallel-n64) | GPL | `romdev-core-parallel-n64` |
| NES | [FCEUmm](https://github.com/libretro/libretro-fceumm) | GPL | `romdev-core-fceumm` |
| Game Boy | [Gambatte](https://github.com/libretro/gambatte-libretro) | GPL | `romdev-core-gambatte` |
| Game Boy Advance | [mGBA](https://github.com/mgba-emu/mgba) | MPL 2.0 | `romdev-platform-gba` |
| Sega | [Genesis Plus GX](https://github.com/ekeeke/Genesis-Plus-GX) | nicht kommerziell | `romdev-core-gpgx` |

Bauanleitungen für die `romdev`-Versionen: [monteslu/romdev](https://github.com/monteslu/romdev). Schrift: Lexend, SIL Open Font License.

Dieses Projekt darf wegen Snes9x und Genesis Plus GX nicht verkauft werden. Es steht in keiner Verbindung zu Nintendo, Sony oder Sega.
