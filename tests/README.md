# Game-review regression checks

The review page has no build step or runtime dependencies. Run the tests with
Node 24 (the version used for validation):

```sh
node --test tests/review.test.cjs tests/workbook.test.cjs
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

## Coaching workbook

After analysis, open the workbook in the page or save it as a standalone HTML
file. The download embeds the same rules and tactical functions used on the page.
It works offline. Following a link to the hosted practice board requires a
connection and passes only the stones, turn and pair totals in the URL fragment.
The workbook itself contains game identifiers, dates and opponent names.

Each exercise references a zero-based entry in `perGame` and uses a one-based
move number counting individual stones. The analyzer keeps one exercise for
each distinct decision, giving an immediate win priority over defense. When
it finds no escape in the checked window, it shows the opponent's actual
finish as a separate recognition drill. Solved and retry counts last until
the workbook closes or the analysis changes. Printing includes answers.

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
The command checks the workbook's original moves, answers, continuation links
and defensive alternatives against the same independent replay. The checker
also tests every legal reply to a suggested fork prevention in capture losses.

The supplied validation set contained 604 games and 17,457 moves, including an
explicit resignation before the first move. All records were retained, and the
win/loss totals stayed unchanged. Corrected analysis changed 18 classifications;
141 reported saves and 52 prevention moves passed the independent checks.
The workbook produced 395 exercises across the three separate imports, including
244 player decisions and 151 drills from the opponent's perspective.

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
