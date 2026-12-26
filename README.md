# labrynth.info

The deck guide kai publishes from Neue Master Tool. GitHub Pages serves the root of the
`main` branch at https://labrynth.info. The repository’s default branch may be different.

- `index.html` starts in Neue. Keep the approved social metadata, optimized artwork and guide navigation
  when preparing a new edition. Run the checks below on the final export.
- `service-worker.js` removes the old prep site from browsers that kept a copy offline. Leave it in place.
- `CNAME` names the domain.

The old NAWCQ 2026 prep site is in this repository's history.

## Guide updates

The public history is at https://labrynth.info/updates/ with an [RSS feed](https://labrynth.info/updates/feed.xml).
It belongs to the website, so replacing the book keeps the history. Each entry has a permanent link.
The page, fonts, cards and feed work without a service. Search, topic filters and copying links work in
the browser. The date and ID of the last edition seen are kept locally when storage is available.

### Write an entry

1. Open **Labrynth - Guide updates** on the author's PC. From a trusted checkout of this branch,
   `python _guide/editor.py` opens the same editor. Windows installation uses `_guide/install.ps1`.
   Python 3.10 or newer and Git are required. The desk uses the computer's existing GitHub access.
2. Start a draft when a card, deck, list, ruling or result changes a decision. Record unfinished tests
   in **Working notes**. The editor saves even incomplete drafts locally. Refresh after the guide changes.
   If Neue published a fresh single-file export, the **Finish the new guide export** panel restores
   Updates, the web-sized guide and the approved social preview. Check it, then choose **Publish changes**.
   This step works on the already published guide. It keeps draft text private and adds no announcement.
3. Give the change a short headline. Say what changed, why and what it means in a game. Use **Effective date**
   when a ban list or format starts on a different date. Link to the exact revised sections. Add up to three
   cards from the public guide, a primary source or a timestamp when they help.
4. Check the changed guide passages first. Choose **Review update**, check the phone layout, then
   **Publish update**. Only the reviewed entry is published. It does not change the deck or write the guide
   chapters for you. A correction to a published entry keeps its date and link. A later change in strategy
   gets its own entry. Skip routine typos, image fixes and formatting.

The editor binds to this computer only. Its drafts, working notes and copies of submitted drafts live
outside the repository under `%LOCALAPPDATA%\Labrynth\Guide updates\private` on Windows.
The private files never belong in Git or the website. A new tab cannot overwrite another tab's draft.
Publication is a single, fast-forward commit to the reviewed parent. If the guide moved, refresh and review again.
If GitHub cannot confirm a push, check the public history before retrying. The editor never runs code from
the fetched guide. Reinstall the desk from a reviewed checkout after changing its templates.

### Maintain an export

The only editorial source in this repository is the reviewed, newest-first list in
`_guide/entries.json`. The IDs are permanent even if a title changes. Never stage drafts. The stored card
references in `_guide/card-faces.json` let an older entry retain its image if that card leaves the list.
Keep those image files when pruning assets. Chapter titles and numbers are resolved from the current
guide's heading IDs. Correct any missing target before publishing. If the guide was already published
with retired headings, use **Refresh** in the desk. **Restore guide links** appears only when needed.
Pick the new destinations, review all affected entries and publish just the links in one pass.
This keeps the original dates and share links. It never posts a private draft.

Keep the public link named **Guide updates** pointing to `https://labrynth.info/updates/` in the Start here
chapter. Newer home templates promote it to the navigation bar. After a fresh site export, run the same
finishing step even if there is no entry to add. It reapplies the header, the edition marker and the RSS
link without changing the history. Publish these files and the updated guide together.

```sh
python _guide/guide.py --build
python _guide/guide.py --check
python _guide/test_guide.py
```

Check chapter jumps, the phone layout, the cover, the deck download and the approved social preview.
The builder keeps packaged editions intact. For a fresh single-file export, it verifies the approved
cover files and the original artwork script, restores social tags and separates the images from the page.
The package must be reversible to the source byte for byte. A changed artwork script or custom social
metadata needs a separate review. Include newly created card images in the same commit as the guide.
In the desk, the action appears only for a changed export. A fresh edition with a typo fix can be
prepared without a new log entry. Reread the finished page after deployment.
The tests publish to a disposable local repository. Production is never used as a sandbox.

`privacy.html`, `terms.html` and `style.css` are Neue Master Tool's privacy policy and terms, copied from
`kai-master-tool/site/`, so a link to them at labrynth.info (Google's sign-in screen for Drive sync) keeps working. The
app's own page is at https://kaiharimoto.github.io/kai-master-tool/.
