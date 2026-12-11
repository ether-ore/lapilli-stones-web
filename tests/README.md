# Game-review regression checks

The review page has no build step or runtime dependencies. Run the tests with
Node 24 (the version used for validation):

```sh
node --test tests/review.test.cjs
```

The suite covers capture counts in loss snapshots, simultaneous capture wins,
exhaustive win/fork candidates, consistent loss classifications, outcome states,
invalid records, practice-board handoffs, import races and stale exports, CSV formula neutralization, and
ZIP integrity and resource limits. Move-only fixtures reproduce four reviewed
positions; player identities, dates and original filenames are omitted.

The independent oracle collects captures before removing stones and scans whole
lines for wins. It does not call the production capture or winner functions.
UI tests execute the shipped handlers with a small DOM test double; they are not
a substitute for browser compatibility testing.

## Check local game archives

```sh
node scripts/check-review-archives.cjs --output receipt.json export.zip
```

Pass multiple ZIP paths to check them together. An optional
`--baseline /path/to/previous/review.js` compares classifications against a prior
version. The receipt includes archive hashes, replay counts, outcome totals,
changed classifications and the source hash. Input archives remain local and
are not committed or uploaded by this script.

For every game, this command independently checks tokenization, captures,
capture annotations and winners. For every reported saving move it verifies that
the opponent cannot immediately win. For every reported prevention move it tries
all legal opponent replies and checks whether the player can survive.
Every practice position is round-tripped through the practice board's decoder
and checked against the independently replayed board, capture totals and turn.

The supplied validation set contained 604 games and 17,457 moves, including an
explicit resignation before the first move. All records were retained, and the
win/loss totals stayed unchanged. Corrected analysis changed 18 classifications;
141 reported saves and 52 prevention moves passed the independent checks.

## Import policy

Approved defaults: 10,000 entries, 5 MiB per entry, 100 MiB per archive, and
100 MiB total decompressed data. Override individual fields through
`unzip(buffer, limits)` in Node, or `window.LapilliReviewLimits` before the review
script loads in a browser. Keys are `maxEntries`, `maxEntryBytes`,
`maxArchiveBytes` and `maxTotalBytes`; values must be nonnegative safe integers.
Browser selections share the total byte and file budgets across files.

Stored and deflated entries, including data descriptors, are supported. Corrupt,
encrypted, ZIP64, multi-disk and unsupported-compression archives fail explicitly.
Replayed records with illegal moves, capture-note mismatches or conflicting
results are excluded with an explanation. Draws, unfinished and unknown results
are reported separately; completed-game win rates include draws and exclude
unfinished and unknown records.
