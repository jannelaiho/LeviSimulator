# Optional card artwork

The card catalogue and collection mechanics work without image files. This directory is intentionally empty in
the public source tree; image assets are excluded by the repository's `.gitignore`.

If you have independently obtained artwork and the rights needed to use it:

1. Put the files in this directory using the IDs and extensions expected by `game/src/cards/catalogue.json`.
   Still images use `.webp`; animated GIF entries use `.gif`.
2. Run the game normally. Missing images are handled with an artwork placeholder.
3. Keep the files local. They are ignored by Git and are not included in builds made from a clean checkout.

To regenerate the optimized image files and catalogue from a separately obtained source directory, run:

```sh
python3 tools/build_cards.py /path/to/authorized/source-images
```

That script writes optimized files here and updates `game/src/cards/catalogue.json`. Only use source material
you are authorized to reproduce and modify. The upstream `all-the-bufo` collection does not provide a clear
licence, so its public availability alone is not permission to use or redistribute its images.
