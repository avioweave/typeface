"""Add class-based kerning (GPOS 'kern' feature) to a font binary using fontTools.

opentype.js (used to build the base font) has no practical GPOS kerning
support, so kerning is layered on afterward with fontTools' feaLib, which
compiles a small AFDKO feature-file snippet directly onto the saved TTF/OTF.

Usage:
    add-kerning.py <input> [output]

If <output> is omitted, the font is kerned in place.
"""

import argparse
import sys

from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.ttLib import TTFont

# ---------------------------------------------------------------------------
# Kerning feature source
#
# Values are conservative units for a 1000 UPM font (roughly -15 to -70).
# Classes group glyphs that behave the same way against a given neighbor so
# the table stays small and easy to extend as new glyphs are added.
# ---------------------------------------------------------------------------
KERN_FEATURE = """
languagesystem DFLT dflt;
languagesystem latn dflt;

@A_LETTER = [A];
@DIAGONAL_UC = [V W Y];
@ROUND_UC = [O C G Q];
@T_LETTER = [T];
@L_LETTER = [L];
@F_LETTER = [F];
@P_LETTER = [P];
@R_LETTER = [r];
@LC_AFTER_T = [o r y e a u];
@LC_AFTER_R = [y e a o];
@LC_AFTER_F = [o a];
@LC_AFTER_P = [o a];
@COMMA_PERIOD = [uni002C uni002E];
@QUOTES_OPEN = [quoteleft quotedblleft uni0027 uni0022];
@QUOTES_CLOSE = [quoteright quotedblright];
@TIGHT_QUOTE_NEIGHBORS = [A T V W Y];

# Each pairing below lives in its own named lookup. Several glyphs (o, a, r,
# e, y...) recur across multiple pairings with *different* kern values
# depending on the left-hand letter (Ta vs. Fa vs. Pa), so the rules cannot
# share one merged class-pair lookup without losing values to class
# collisions. Explicit lookup blocks keep every pairing's value intact.
feature kern {
    # A + round/diagonal uppercase neighbors
    lookup kernA {
        pos @A_LETTER @DIAGONAL_UC -65;
        pos @A_LETTER @ROUND_UC -30;
        pos @A_LETTER @T_LETTER -45;
    } kernA;

    # Diagonal/tall uppercase + A
    lookup kernToA {
        pos @DIAGONAL_UC @A_LETTER -65;
        pos @T_LETTER @A_LETTER -45;
    } kernToA;

    # T + lowercase
    lookup kernT {
        pos @T_LETTER @LC_AFTER_T -55;
    } kernT;

    # L + diagonal/tall uppercase
    lookup kernL {
        pos @L_LETTER @DIAGONAL_UC -55;
        pos @L_LETTER @T_LETTER -35;
    } kernL;

    # F + round lowercase / A
    lookup kernF {
        pos @F_LETTER @A_LETTER -35;
        pos @F_LETTER @LC_AFTER_F -25;
    } kernF;

    # P + round lowercase
    lookup kernP {
        pos @P_LETTER @LC_AFTER_P -20;
    } kernP;

    # r + lowercase
    lookup kernR {
        pos @R_LETTER @LC_AFTER_R -18;
    } kernR;

    # Punctuation after tall/diagonal uppercase letters
    lookup kernPunctuation {
        pos @DIAGONAL_UC @COMMA_PERIOD -60;
        pos @T_LETTER @COMMA_PERIOD -45;
    } kernPunctuation;

    # Quotes next to tall/diagonal/round letters
    lookup kernQuotes {
        pos @QUOTES_OPEN @A_LETTER -35;
        pos @TIGHT_QUOTE_NEIGHBORS @QUOTES_CLOSE -30;
    } kernQuotes;
} kern;
"""


def add_kerning(input_path, output_path=None):
    output_path = output_path or input_path
    font = TTFont(input_path, recalcTimestamp=False)
    # Restrict feaLib to the GPOS table: by default it rebuilds GSUB too and
    # (since this snippet has no substitution rules) would delete the
    # existing pnum/tnum GSUB feature table built by opentype.js.
    addOpenTypeFeaturesFromString(font, KERN_FEATURE, filename=input_path, tables=["GPOS"])
    # OpenType timestamps count seconds from 1904. Unix epoch is stable and
    # avoids fontTools treating the 1904 epoch as an accidental Unix value.
    font["head"].created = 2_082_844_800
    font["head"].modified = 2_082_844_800
    font.save(output_path)
    return output_path


def parse_args(argv):
    parser = argparse.ArgumentParser(description="Add GPOS kerning to a font binary.")
    parser.add_argument("input", help="Path to the source font file (ttf/otf).")
    parser.add_argument(
        "output",
        nargs="?",
        default=None,
        help="Path to write the kerned font (defaults to overwriting the input).",
    )
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv if argv is not None else sys.argv[1:])
    add_kerning(args.input, args.output)


if __name__ == "__main__":
    main()
