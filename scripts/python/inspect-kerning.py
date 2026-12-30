"""Report GPOS 'kern' feature pair-kerning stats for a font binary as JSON.

Used by automated tests to confirm the packaged font actually carries the
kern feature (rather than just trusting that add-kerning.py ran).

Usage:
    inspect-kerning.py <font-path>

Prints a JSON object: {"hasGpos": bool, "kernFeatureTags": [...], "pairCount": int}
"""

import json
import sys

from fontTools.ttLib import TTFont


def inspect_kerning(font_path):
    font = TTFont(font_path)

    if "GPOS" not in font:
        return {"hasGpos": False, "kernFeatureTags": [], "pairCount": 0}

    gpos = font["GPOS"].table
    feature_records = gpos.FeatureList.FeatureRecord if gpos.FeatureList else []
    kern_feature_indices = [
        i for i, fr in enumerate(feature_records) if fr.FeatureTag == "kern"
    ]
    kern_feature_tags = sorted({fr.FeatureTag for fr in feature_records})

    lookup_indices = set()
    for i in kern_feature_indices:
        lookup_indices.update(feature_records[i].Feature.LookupListIndex)

    lookups = gpos.LookupList.Lookup if gpos.LookupList else []
    pair_count = 0
    for lookup_index in lookup_indices:
        lookup = lookups[lookup_index]
        for subtable in lookup.SubTable:
            if getattr(subtable, "Format", None) == 1:
                for pair_set in subtable.PairSet:
                    pair_count += len(pair_set.PairValueRecord)
            elif getattr(subtable, "Format", None) == 2:
                cov = subtable.Coverage.glyphs
                class1_map = subtable.ClassDef1.classDefs
                class2_map = subtable.ClassDef2.classDefs

                # Class 2 index 0 is the implicit "any other glyph" bucket;
                # only count classes with explicit glyph membership so the
                # pair total reflects actual authored (glyph1, glyph2) pairs
                # rather than every uncovered glyph in the font.
                class2_members = {}
                for glyph, cls in class2_map.items():
                    class2_members.setdefault(cls, []).append(glyph)

                for glyph in cov:
                    cls1 = class1_map.get(glyph, 0)
                    class1_record = subtable.Class1Record[cls1]
                    for cls2, members in class2_members.items():
                        rec = class1_record.Class2Record[cls2]
                        if rec.Value1 and rec.Value1.XAdvance:
                            pair_count += len(members)

    return {
        "hasGpos": True,
        "kernFeatureTags": kern_feature_tags,
        "pairCount": pair_count,
    }


def main(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    result = inspect_kerning(argv[0])
    print(json.dumps(result))


if __name__ == "__main__":
    main()
