# Contributing

Thanks for taking a look. Bug reports, ideas and pull requests are welcome.

## Reporting a bug

Open an issue with:

- what you did and what happened
- your browser and device (desktop or phone)
- a screenshot or short clip, if you can

## Creating an issue with the GitHub CLI

Use `tools/create_issue.sh` to create a repository issue with one of its required types:

```sh
tools/create_issue.sh --type Feature --title "Add a feature" --body "Describe what players should be able to do."
```

Types are `Bug`, `Feature`, and `Task`. To also add the issue to a GitHub Project as Todo, pass its owner and
project number. This is optional because contributors may not have access to the maintainers' project:

```sh
tools/create_issue.sh --type Task --title "Update the guide" --project OWNER/1
```

The script requires an authenticated GitHub CLI (`gh auth login`). Project placement also requires access to
that project and the `project` scope (`gh auth refresh --hostname github.com --scopes project`). Use
`--body-file PATH` instead of `--body` for a longer description.

Run `bash tools/tests/create_issue_test.sh` to test the helper without making GitHub changes.

## Making a change

1. Fork the repo and create a branch.
2. Run the game locally (see the [README](README.md#running-locally)).
3. Keep the change focused: one fix or feature per pull request.
4. Follow the [coding conventions](CONVENTIONS.md).
5. Before opening the pull request, run:
   ```sh
   cd game
   npm run format      # Biome: formats the code in place
   npm run check       # Biome: formatting and lint, as CI runs it
   npm run typecheck
   npx tsc -p worker
   npm run build
   npm run test:unit
   ```
6. While the branch is in review, run only the end-to-end test(s) of the feature it changes (see `game/tests/e2e/README.md`). The affected tests and the smoke set run once per batch of reviewed branches, by whoever merges.
7. In the pull request, say what changed and how you tested it. Screenshots help for anything visual.

The code was reformatted once by Biome in a single commit, listed in `.git-blame-ignore-revs`. Run
`git config blame.ignoreRevsFile .git-blame-ignore-revs` once so `git blame` looks past it; GitHub already does.

## Ground rules for content

- **Parody names only.** Bars, brands, songs, artists and characters must be made up. Don't use real celebrities, real songs or real business names.
- **Free assets only.** Any model, texture or sound you add must be CC0 or your own work. Note its source and licence in your pull request.
- **No API keys or secrets** in commits. `.env` is gitignored for a reason.
- **Keep the HUD minimal** and effects realistic rather than cartoonish.

By contributing, you agree that your contribution is released under the [MIT License](LICENSE).
