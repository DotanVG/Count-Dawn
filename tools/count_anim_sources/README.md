# DOT-188 native art inputs

27 unchanged recovered RGBA drawings and `palette20.txt`, supplied in the task
bundle by Dotan. Original art is Romi's `public/assets/RAW/count/` and `RAW/bat/`.
These copies make `../build_count_anim.py` reproducible without an external path.
They are source inputs, not sprites for runtime loading. See the asset-level
`public/assets/characters/count/PROVENANCE.md` for derivation and rights notes.

`inventory.json` records the source-to-RAW mapping and exact input SHA-256 values.
The generator preserves the native pixel size, snaps visible colours to the
supplied 20 entries, closes the outside outline and emits hard-alpha cells.
