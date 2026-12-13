# Common Layer -- Data Entity Design Decisions Log

This is the Common Layer's own counterpart to Vocabulary's and
Linguistics's `data_entity_design_decisions_log.md` (`vocabulary/`/
`linguistics/documentation/architecture/`) -- a running record of real
shape/behaviour decisions made about this layer's own data entities, in
the same prose style, kept alongside the code rather than in a separate
planning document.

## Move `PortalShell`/`ServiceStatusView`/`LoadingScreen`/`PortalDomain`/`ServiceStatusBoard` from Knowledge to Common

Requested directly: "move the common classes for the ui portal to the
common folders." `vocabulary/ui/` and `knowledge/ui/` were inspected
first -- every file under `vocabulary/ui/` turned out to be a verbatim
slice of one monolithic ported page (`dictionary_view.py`), with
Vocabulary-specific content (hardcoded WordForm columns, `WORDS`/
`PHRASES`/`SENSES` data bindings, tab names) mixed into the same files
as anything more generic, so nothing there was a clean move without a
deeper split. `knowledge/ui/`, by contrast, already was the generic
piece: `portal_shell.ts`, `service_status_view.ts`, and
`loading_screen.ts` (plus their own supporting data,
`knowledge/data/portal_domain.ts`/`service_status.ts`) only ever host
and compose *other* layers' views -- they carry no Knowledge-domain
business logic of their own. Their own docstrings already said so
directly: `ServiceStatusAction`'s own comment reads "Generic (Knowledge
doesn't know what WordNet is)", and `ServiceStatus`'s own docstring
explained it "Lives in Knowledge... alongside PortalShell/LoadingScreen/
ServiceStatusView" only because "Knowledge is already where cross-layer
composition UI lives" -- a parking-spot justification, not a real
conceptual home. `PortalDomain`'s own docstring goes further, calling
itself "deliberately NOT a port of the real `Domain`
(knowledge/data/domain.py)" -- a stand-in for the day the real
Knowledge-layer `Domain`/`HostedDomains` concepts get ported, at which
point `PortalDomain` should be replaced, not extended.

Moved all five, preserving their relative layout (`common/ui/
portal_shell.ts`, `service_status_view.ts`, `loading_screen.ts`;
`common/data/portal_domain.ts`, `service_status.ts`) so every internal
relative import (`../data/service_status`, `./service_status_view`)
kept working unchanged -- the only real edits were `src/main.ts`'s own
four top-level `lira/knowledge/...` imports (now `lira/common/...`) and
a handful of docstring path references elsewhere in the codebase
(`vocabulary/data/entities/domain.ts`, `vocabulary/role/web_worker/
vocabulary_worker_protocol.ts`, `linguistics/ui/sentence_reader_view.ts`,
`linguistics/role/web_worker/linguistics_worker_protocol.ts`) that named
the old `knowledge/ui/portal_shell.ts`/`knowledge/data/*.ts` paths in
prose. `ServiceStatus`'s own "Lives in Knowledge... since Vocabulary must
not depend on Knowledge" sentence was reworded to "Lives in Common...
since Vocabulary must not depend on Common" -- the same layering
constraint, under its new name.

Left behind, deliberately: every reference to the real Knowledge
*domain* concept (`ComponentId`'s own `"knowledge"` tab,
`knowledge/data/domain.py`/`hosted_documents.py` in `PortalDomain`'s own
docstring, the "Vocabulary / Linguistics / Knowledge" component switcher
itself) -- those describe the actual, still-unported Knowledge
Architectural Layer, not this shell's own former file location, and stay
exactly as they were. `knowledge/ui/` and `knowledge/data/` are now
empty (each gets a `.gitkeep`, matching every other currently-empty
layer subfolder's own convention) -- ready for the real Knowledge-layer
port (`Domain`/`HostedDomains`) whenever that happens, not deleted.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
188/188, unchanged (a pure move plus import-path edits, no logic
touched). Live Playwright verification (a temporary `--no-save`
`playwright` install against this environment's pre-installed Chromium,
removed again afterward): the real `npm run dev` page loads, the
`PortalShell` mounts with its tree/component-switcher/service-status/
vocab-toolbar all present, and switching to the Linguistics tab mounts
`SentenceReaderView` correctly too -- confirming the cross-file relative
imports and `main.ts`'s own updated import paths all resolve correctly
at runtime, not just under `tsc`.

## Add `Logger`/`LogEventBoard` and an Event Log viewer in `ServiceStatusView`

Requested directly: "Update the service status to including a log event
viewer. Create logger.ts role in common. Update seeder to log events."
`common/data/log_event.ts` adds `LogEvent`/`LogEventBoard` --
`ServiceStatusBoard`'s own observable-store shape (`append`/`all`/
`subscribe`), one level more detailed: many timestamped `LogEvent` rows
accumulate over a session (capped at 300, oldest dropped) instead of one
`ServiceStatus` row being overwritten in place.
`common/role/logger.ts` adds `Logger` -- the one place calling code
turns "something happened" into a real, timestamped event and hands it
to a `LogSink` (a plain callback, not a direct `LogEventBoard`
dependency) -- and `ServiceStatusView` (`common/ui/`) grew a second,
independently collapsible "Event Log" section beneath Background
Services, most-recent-event-first, rendering whatever `LogEventBoard` it
was constructed with (optional, same "caller just omits it" convention
`actions` already established).

**The layering question, asked directly rather than guessed**: `Logger`
lives in `common/role/`, but `WordSeeder` -- the thing actually asked to
"log events" -- lives in `vocabulary/role/`, running inside a Web
Worker (vocabulary_worker.ts), and this codebase already states
categorically, twice (`VocabularyServiceState`'s and
`VocabularyDomainSummary`'s own docstrings, vocabulary_worker_protocol.ts,
both predating this change), that Vocabulary must not depend on Common.
Chose to keep that rule intact rather than relax it for `Logger`
specifically: `WordSeeder.seedClosedClassWords()`/`seedDomain()`/
`seedWordNet()` each grew a trailing, optional `onLog?: (level, message)
=> void` parameter -- a plain callback, the exact same shape their
existing `onProgress?` parameter already uses, with zero import from
Common. `vocabulary_worker_protocol.ts` grew its own self-contained
`VocabularyLogLevel`/`LogMessage` (not importing `LogLevel`/`LogEvent`
from `common/data/log_event.ts`, the same `VocabularyServiceState`-vs-
`ServiceState` split already established) and a `postLog()` helper in
`vocabulary_worker.ts` that fills in `source`/`timestamp` and relays
each call out via the worker's own existing `post()` -- `StatusMessage`'s
own exact relay pattern, one level more detailed. `VocabularyWorkerClient`
grew a matching `onLog()` subscription (`onStatus()`'s own exact
counterpart). Only `common/ui/portal_shell.ts` -- which already
legitimately imports from both Vocabulary and Common -- ever constructs
a real `Logger`: one cached instance per distinct `source` seen
(`loggerFor()`), feeding its own private `LogEventBoard`, which it hands
to its own `ServiceStatusView` construction. `Logger` itself is real,
generic infrastructure, exercised end-to-end today by exactly this one
composition point, ready for any future Service worker (Linguistics,
Knowledge) that wants the same relay without needing a second design.

WordSeeder logs at coarser granularity than its own `onProgress` --
start and finish of `seedClosedClassWords()`, and start/pass-1-done/
pass-2-done/finish of `seedWordNet()`, not once per
`PROGRESS_REPORT_INTERVAL` synset batch -- milestones for a history
viewer, not a second progress bar duplicating the one `onProgress`
already drives. Both worker-side `catch` blocks (`handleSeedCommonVocabulary`/
`handleSeedWordNet`) also emit an `"error"`-level log alongside the
`StatusMessage` they already posted, so a failed seed shows up in the
Event Log too, not only as a status-row detail string that disappears
once the row's state changes again.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
188/188, unchanged (no existing test exercises the Worker-to-UI
plumbing this touches, and none needed updating). Live Playwright
verification (same temporary-install/pre-installed-Chromium approach as
the move above): clicked "Seed Vocabulary" in the real running Portal,
confirmed the Event Log panel filled with both the start
("Seeding closed-class vocabulary…") and finish ("Seeded 372 closed-class
entries.") events, each with the correct timestamp, "Info" level pill,
and "Vocabulary Service" source, newest first.

## Give the Event Log a visible scrollbar

Reported: "The event list needs a vertical scroll bar." `.service-log-rows`
already had `overflow-y: auto` over its own `max-height: 220px`, so
scrolling itself already worked once content overflowed -- the reported
gap was visibility, not behavior: platforms/browsers with an auto-hiding
overlay scrollbar (the default on e.g. macOS) give no visual cue a log
this short is even scrollable. Added an explicit, always-visible thin
scrollbar (`scrollbar-width: thin`/`scrollbar-color` for Firefox, the
matching `::-webkit-scrollbar*` pseudo-elements for Chromium/Safari),
styled from the same `--line-strong`/`--ink-faint` tokens every other
control in this file already uses, so it reads as part of the same
design system rather than a bare native scrollbar.

Verified live, not just read from CSS: seeded past enough Event Log
rows (`Seed Vocabulary` then `Load WordNet` twice) to genuinely exceed
220px (10 rows, 241px measured `scrollHeight` against a 220px
`clientHeight`) and confirmed `scrollHeight > clientHeight` plus a
visible scrollbar in a real Chromium screenshot -- not just that the CSS
property was present. `npx tsc -b --force` clean; `npx vitest run
--no-file-parallelism` 188/188 (a pure CSS change, nothing under test
coverage).

## Add Save/Load buttons for the Vocabulary stores, next to the seed buttons

Requested: "Save" and "Load from File" buttons in `vocabToolbarInner()`,
right next to the existing "Seed Vocabulary"/"Load WordNet" pair, so a
seeded (or since-edited) Domain's Dictionary/Phrases/WordForms/Senses/
Coordinations can be persisted to JSON files and brought back later
without re-seeding from scratch. Each store's own `saveToFile()`/
`loadFromFile()` pair (the native-entity-shape design, three-way entity/
private-index/derived-index split, and `relinkAfterLoad()`'s own
reasoning) is `vocabulary/`'s own concern -- see that layer's design
log for the store-level half. This entry covers the Worker protocol and
UI wiring on top of it.

**Worker protocol** (`vocabulary_worker_protocol.ts`): new
`ExportDomainRequest`/`ImportDomainRequest` request types and
`ExportedDomainMessage`/`ImportedDomainMessage` (+ their own error
variants) response types, following `renderDomain()`'s own
`requestId` + pending-`Map` + resolve/reject shape -- Save/Load are each
one bounded computation producing one result, not an open-ended
progress job the way `seedWordNet()` is. `ExportedDomainMessage` carries
each of the five stores' own `saveToFile()` output pre-`JSON.stringify()`'d
into a plain string (`words`/`phrases`/`wordForms`/`senses`/
`coordinations`), not the live objects -- a Worker message already has
to structured-clone everything it posts, so stringifying once in the
Worker and parsing once in the UI is no more work than letting
`postMessage()` clone the same data, and it hands the UI exactly the
bytes it's about to write to a file with no separate re-serialization
step of its own. `ImportDomainRequest` accepts any subset of the five
fields (a partial load leaves the rest of that Domain's data as-is) --
`Load from File`'s own file-matching below is what actually determines
which subset gets sent on any real click, but the protocol itself
doesn't require all five. Every new type is self-contained, importing
nothing from `common/` -- the same "Vocabulary must not depend on
Common" layering rule this file's own docstring already states for
`VocabularyServiceState`/`VocabularyDomainSummary`.

`vocabulary_worker.ts`'s new `handleExportDomain()`/`handleImportDomain()`
mirror `handleRender()`'s own try/catch-and-post-an-error-message shape,
`postLog(...)` on both success and failure (the Event Log work's own
helper). Import also calls `relinkAfterLoad()` once every provided
store has been loaded, invalidates `renderCache` for that Domain (every
other state-changing handler already does this), and posts the existing
`domain-updated` message so `PortalShell`'s already-wired
`onDomainUpdated` -> `this.render()` path picks up the new counts with
no new client-side re-render logic needed.

**UI** (`portal_shell.ts`): `vocabToolbarInner()` gained two buttons,
`data-action="save-vocabulary"`/`data-action="load-vocabulary"`, plus a
hidden `<input type="file" multiple accept=".json" class="portal-vocab-file-input">` --
both target `SEED_TARGET_DOMAIN` ("Common"), same as the existing pair.
**Save** (`saveVocabulary()`) calls `vocabularyClient.exportDomain()`
then downloads each of the five returned JSON strings as its own file
via a new `downloadJsonFile()` helper -- `Blob` + `URL.createObjectURL`
+ `<a download>` + `.click()` + `URL.revokeObjectURL`, adapted from
`DictionaryView.downloadAsFile()`'s own identical mechanics
(`vocabulary/ui/server/dictionary_controller.ts`) with `type:
"application/json"` in place of `"text/html"` -- this has to run here,
on the main thread, since Worker code has no `document`/`Blob` to reach
for at all. **Load** proxies the "Load from File" button's click to the
hidden file input, then `handleFileInputChange()` reads every selected
`File`, matches each one's name against the five store keys via a new
`matchVocabFileKey()` (case-insensitive substring match against
"words"/"phrases"/"word_forms"/"senses"/"coordinations", tolerant of
the `${domain}-` filename prefix `saveVocabulary()` adds -- so a user
can select every file Save produced at once, in any order, without
renaming any of them; a file matching none of the five is silently
skipped), and calls `importDomain()` once with everything that resolved
-- not once per file, which would each separately trigger
`relinkAfterLoad()` and a redundant re-render. No confirmation dialog on
either button, matching this toolbar's existing "click and it just
runs" convention (neither seed button confirms either).

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
194/194 (the 6 new store-level/`relinkAfterLoad()` tests live in
`vocabulary/vocabulary.test.ts`, this UI/protocol half added no new
Worker-plumbing tests of its own, same as the Event Log work above).
Live Playwright verification against the real bundled Common Vocabulary
Cache: seeded Common (400 words, 36 phrases, 646 word forms, 632
senses), clicked Save and captured all 5 downloads
(`common-words.json` 400 entries, `common-phrases.json` 36,
`common-word_forms.json` 646, `common-senses.json` 632,
`common-coordinations.json` 0 -- Common seeds no Coordinations today),
re-selected those same 5 files via the file input and clicked Load,
confirmed the Domain summary panel and every store tab still reported
the identical counts afterward, and the Event Log recorded both
"Exported Common — ..." and "Loaded Common from file — ..." entries
with matching counts.

## Extend the Save/Load toolbar to the two new relationship files

Follow-up to the entry above: Save/Load now also covers
`SemanticRelationshipStore`/`LexicalRelationshipStore` -- the store-level
half (native-entity-shape design, the `SystemPropertiesRef`/tensor-row
wrinkle, why `MorphologicalPointerRelationshipStore` is excluded) is
`vocabulary/`'s own concern; this entry covers only the toolbar's own
two extra files.

`saveVocabulary()` downloads two more: `${prefix}-semantic-relationships.json`,
`${prefix}-lexical-relationships.json`, alongside the existing five.
`matchVocabFileKey()` gained two more substring matches, `"semantic"`/
`"lexical"` -- both checked without needing to worry about ordering
against the existing five keys (unlike `"word_forms"` vs `"words"`,
neither new substring is a substring of, or contains, any of the
others' filenames), so a user can still select every file Save produced
in one go, in any order, without renaming any of them.

No new buttons, no new UI surface at all -- the same single Save/Load
pair now just round-trips seven files under the hood instead of five.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
196/196 (the 2 new relationship round-trip tests live in
`vocabulary/vocabulary.test.ts`, same split as before). Live Playwright
verification: seeded Common, clicked Save and confirmed all 7 files
downloaded (the two new ones at 110 and 76 entries respectively,
matching the Domain's own real seeded relationship counts), re-selected
all 7 and clicked Load, confirmed the Event Log's "Loaded Common from
file — ..." line reported the identical semantic/lexical counts back.

## Auto-populate a "Last seed snapshot" download row after Seed Vocabulary / Load WordNet

Requested: seeding shouldn't require a separate "Save" click to get a
downloadable copy of what was just seeded -- both seed actions should
save their own result, "available as blob objects". The Worker-side
half (`DomainSnapshotMessage`, `exportSnapshotFiles()`,
`postDomainSnapshot()`) is `vocabulary/`'s own concern; this entry
covers only what `portal_shell.ts` does with the seven strings it
receives.

**Blobs, not auto-downloads.** `handleDomainSnapshot()` (this class's
own new `vocabularyClient.onDomainSnapshot()` listener) builds a `Blob`
+`URL.createObjectURL()` per file -- `downloadJsonFile()`'s own first
half, minus the second half (`<a>`+`.click()`+`URL.revokeObjectURL()`).
A seed finishing is not itself a reason to push a file at the user
unprompted; these sit as real, clickable links (`snapshotLinksHtml()`,
a new trailing row in `vocabToolbarInner()`, "Last seed snapshot:" plus
one `<a href="blob:..." download="...">` per file) until the user
actually wants one.

**Each new snapshot revokes the last one for that Domain.** `domainSnapshots`
(a new `Map<domainName, {label, filename, url}[]>` field) holds exactly
one snapshot per Domain name at a time -- `handleDomainSnapshot()` calls
`URL.revokeObjectURL()` on every link already stored for that Domain
before building the new set. Without this, a session with several seed
runs (Seed Vocabulary, then Load WordNet, then Seed Vocabulary again on
a different Domain) would leak one full seven-file Blob set per run,
each potentially tens of megabytes at WordNet scale, for the rest of the
page's lifetime.

**A narrow refresh, not a full render().** `handleDomainSnapshot()` ends
by calling `updateVocabToolbar()` directly (this class's own established
"a status tick only touches the toolbar's own markup" precedent, its own
constructor comment on why) rather than `render()` -- a snapshot becoming
available is never itself a reason to remount the Vocabulary fragment.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
196/196, unchanged (pure Worker-plumbing/UI wiring, no new tests of
their own -- see `vocabulary/`'s own design log for the Worker-side
half). Live Playwright verification against the real bundled Common
Vocabulary Cache and Princeton WordNet 3.1: confirmed zero snapshot
links before any seeding; clicked "Seed Vocabulary" alone (no Save
click) and confirmed all 7 links appeared immediately after, each with
the right filename/label, and fetched one Blob directly from the page
to confirm its own real content (400 words); then clicked "Load WordNet"
and confirmed the links refreshed to a second, much larger snapshot
(92,714 words) once the worker's own considerably heavier `JSON.stringify()`
pass finished, and that the *first* run's own Blob URLs were genuinely
revoked by then (a direct `fetch()` against the old URL failed).

## Add a terminal-styled Console above Background Services -- ConsoleView

Requested: a "user shell console" in the Vocabulary view pane, above
ServiceStatusView's own Background Services panel, with a real
shell-like feel. Clarified via two questions before building anything:
(1) scope -- a visual scaffold for now (real terminal chrome, history
navigation, `help`/`clear` wired up), not real app commands yet, since
"what should typing `seed` actually do" opens a much bigger design
question (confirm first before building the Dictionary/Senses/wherever
is live, or just proxy to the existing toolbar buttons? accept partial
matches? tab-complete?) than this request asked to settle; (2) placement
-- inside `renderViewPane()`, a new `.portal-console` mount point
directly above `.portal-service-status`, present in both of that
method's own branches (the "Select a Domain" empty state and the real
content state) the exact same way `.portal-service-status` itself
already is, rather than a bigger structural change to the shell's own
top-level layout.

**New file, `common/ui/console_view.ts`, `ServiceStatusView`'s own exact
shape** (`mount(container)`, `ensureStyles()` with an ID-guarded
`<style>` tag, instance-field state surviving PortalShell's own
"rebuild the DOM from scratch on every render()" habit, a collapsible
header with the same chevron/summary-when-collapsed convention) --
consistency with the panel it sits directly above mattered more here
than any novelty, since the two read as siblings in the UI. Takes no
constructor dependencies at all (no `VocabularyWorkerClient`, nothing)
-- the scaffold doesn't need one yet, and not taking one now means
wiring a real command in later is purely additive to `runCommand()`,
never a reshaping of how this class gets constructed or mounted.

**What actually gives it "shell feel", concretely**: the one real visual
departure from this codebase's own light theme -- `.console-body` is a
hardcoded dark panel (`#14171a`), not `var(--surface)`, with a
terminal-green prompt/caret color (`#5fe3b3`) picked as a brighter tint
of the app's own teal `--accent` rather than a generic "terminal green",
so it reads as *this app's* console, not a borrowed xterm skin. The
input itself has no visible border of its own (`background: transparent;
border: none`) and sits inline after a static `lira$ ` prompt span, so
typing feels like it's happening directly in the terminal body, not in
a separate form control bolted onto it.

**Real history navigation, kept deliberately cheap.** ArrowUp/ArrowDown
mutate the live `<input>` element's own `.value` directly
(`recall()`) rather than going through a full `paint()` -- a full
re-render would tear down and rebuild the input (losing focus
mid-recall, however briefly) for a change that's purely "what text sits
in one input box", nothing the scrollback above it needs to know about
at all. `paint()` itself only runs for state the *scrollback* actually
needs to reflect: mount, a submitted command (Enter), and the
collapse toggle -- never on ordinary keystrokes, which would otherwise
reset the native input's own cursor position on every character typed.

**`help`/`clear` handled directly in `runCommand()`, not through a
dispatch table.** A `Record<string, ConsoleCommand>` registry was the
first draft -- then `clear` turned out to need to reset `this.lines`,
an instance field a module-level table has no access to, and the
registry's own `run()` contract (return lines to *append*) had no way
to express "replace the whole scrollback instead" without a special
case anyway. Two real commands sharing one `if`/`else if` is the
honest shape for what this scaffold actually has today; `COMMAND_DESCRIPTIONS`
(a plain description map, not a dispatch table) exists only so `help`'s
own listing has one place to read each description from, not two.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
208/208, unchanged (pure new UI component plus wiring, no existing
behaviour touched -- no new tests of its own, matching this file's own
established "UI/Worker-plumbing changes verified live, not unit-tested"
precedent for a PortalShell-level change). Live Playwright verification:
confirmed the console's own bounding box sits above Background
Services' own in the real rendered page; typed `help` and got the two-
command listing; typed an unmapped command and got the "not implemented
yet" message; ArrowUp twice recalled the two most recent commands in
reverse order, ArrowDown twice returned to the original (empty) draft;
`clear` emptied the scrollback to nothing; the header's own collapse
toggle hid the body and showed a "3 commands" summary, then restored it
on a second click.

## Split Console commands into their own files; add a 20MB bash-shaped virtual filesystem

Requested: every Console command in its own `.ts` file under `common/ui/`,
plus a 20MB "blob storage" and basic commands to use a filesystem
fashioned on bash/Linux. Two real pieces, in two different layers:
`common/data/virtual_file_system.ts` (the filesystem model itself --
`data/`, alongside `service_status.ts`/`log_event.ts`, since it's pure
state with no DOM of its own) and `common/ui/console_commands/*.ts`
(one file per bash-shaped command, the UI-facing half that was actually
asked to move).

**`VirtualFileSystem`: one method per bash utility, each throwing that
utility's own real error phrasing directly.** `mkdir`'s own
`"mkdir: cannot create directory 'x': File exists"`, `rm`'s own
`"rm: cannot remove 'x': Is a directory"`, and so on -- a generic
reason-code error type (`"not-found" | "exists" | ...`) that each
command translated into its own bash phrasing was the first draft, then
dropped: every `VirtualFileSystem` method already corresponds to
exactly one command file (`changeDirectory` only ever gets called from
`cd.ts`), so there's no reuse the indirection would actually buy, and
the whole point of "fashion it on bash" is that a bad command here
*reads* like a bad command in a real shell, not like a translated
error code. `touch` on an already-existing file is a deliberate no-op,
not an error -- this filesystem tracks no mtime for `touch` to
meaningfully bump, so matching real `touch`'s surface behaviour (file
still exists afterward) matters more than matching its full semantics.

**The 20MB cap is enforced against a *projected* total, not the new
content's own size in isolation.** `writeFile()` computes `usedBytes()
- (bytes the write replaces, if overwriting) + (the new content's own
bytes)` before accepting a write -- overwriting a 19MB file with a 1KB
one is never mistakenly rejected as "out of space" just because the
1KB write, considered alone, momentarily looks like it's being checked
against a nearly-full disk. Real UTF-8 byte length throughout
(`TextEncoder().encode(content).length`), not JS string `.length` --
the two diverge for any non-ASCII content (an `é` is one UTF-16 code
unit but two UTF-8 bytes), and "20MB" should mean 20 real megabytes of
storable content, not 20 million UTF-16 code units.

**"Blob storage" is literal, not just a capacity number's own name.**
`toBlob()` serialises the whole tree to one real `Blob`
(`application/json`) -- nothing inside this class calls it today, but
it exists so a future caller wanting to persist or download the virtual
disk can reuse the exact `Blob`/`URL.createObjectURL` pattern the
Vocabulary layer's own Save/Load feature already established
(`downloadJsonFile()`, `common/ui/portal_shell.ts`), rather than
inventing a second one. `capacityBytes` on its own would have made "20MB
blob storage" just a comment; a real, tested `toBlob()` makes it true.

**`console_commands/`: `ConsoleCommand.run()` returns lines, throws for
failure -- `console_view.ts`'s own `runCommand()` is the one and only
catch site.** Most commands never handle an exception themselves: every
`VirtualFileSystem` method already throws a ready-to-print bash message,
so a single-operand command (`cd`, `mv`, `cp`) just lets it propagate.
The four commands that take more than one path (`mkdir`/`touch`/`cat`/`rm`)
are the exception -- real bash doesn't abort `rm a b c` just because `a`
is missing, it prints that one operand's own error and still removes
`b`/`c` -- so those catch per-operand internally (`shared.ts`'s own
`forEachOperand()` for the three that only need the side effect;
`cat.ts` keeps its own loop since it alone needs each operand's own
*return value*, not just whether it succeeded, interleaved with any
error lines in argument order).

**`clear` is still the one command that can't just return lines.**
Clearing means resetting `ConsoleView`'s own `lines` field, which no
return value reaches -- `ConsoleCommandContext.clearScrollback()` is
`clear.ts`'s own escape hatch for exactly that, called directly rather
than expressed through `run()`'s return type. `help` needs the live
command registry, not a hand-maintained duplicate list -- it reads
`context.commands` (the same `CONSOLE_COMMANDS` `console_view.ts`
itself dispatches through), so adding a new command file plus one line
in `console_commands/index.ts` is the only step needed for `help`'s own
listing to pick it up too.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
260/260 (52 new: `virtual_file_system.test.ts`'s own thorough coverage
of path resolution, every operation's own bash-phrased error, capacity
enforcement including the overwrite-doesn't-false-reject case, and
`toBlob()`'s own round-trip; `console_commands.test.ts` exercising every
command's own `run()` directly, including the multi-operand
keep-going behaviour and `echo`'s own `>`/`>>` redirection parsing --
`VirtualFileSystem`'s own test file had to work around this project's
jsdom test environment lacking `Blob.prototype.text()`/`.arrayBuffer()`,
reading the Blob back via `FileReader` instead, a test-environment gap,
not a `VirtualFileSystem` one). Live Playwright verification against
the real running Console: `mkdir`/`cd`/`echo >`/`cat`/`echo >>`/`cp`/`mv`/`rm`
walked through in sequence, each producing real bash-shaped output
(`ls` after `mkdir projects` showing `projects/`, `cat` after an
appended `echo >>` showing both lines, `rm` on a directory without `-r`
refusing with the real bash message, `rm -r` then succeeding); `cat` on
a missing file and `df` (reporting `20.0M`/`0B`/`20.0M`/`0%` on an
empty filesystem) both confirmed; `help` listed all 13 real commands,
alphabetically, each with its own description.

## Console: a boot banner, and a prompt that shows the working directory

Two small, real shell-fidelity gaps closed: a static `"LIRA Console —
type 'help' to get started."` first line read as placeholder text, not
a real terminal's own boot banner; a hardcoded `lira$ ` prompt never
reflected `cd`, so a scrollback full of `cd`/`ls` output gave no visual
cue which directory any of it actually ran against -- the one thing a
real shell prompt exists to answer at a glance.

**The banner is `BANNER_LINES`, `lines`' own initial value -- never
reprinted by `clear`.** A real terminal's own `clear` blanks the
screen; it doesn't re-run whatever printed the MOTD on first connect,
so `clear.ts`'s existing `clearScrollback()` (resetting `lines` to `[]`)
needed no change at all for this to already be correct -- the banner
only shows up once, at mount, the same as a real login banner.

**The prompt is `lira:<cwd>$ ` (`promptFor()`), not a constant --**
bash's own familiar `user@host:cwd$` shape, trimmed to what this toy
single-user Console actually has an identity for. The live prompt row
(beside the input) recomputes `promptFor(fs.pwd())` on every `paint()`,
so it's always current. The trickier half: a *past* command's own
echoed prompt has to freeze at the directory it actually ran from, not
retroactively follow wherever a later `cd` moves to -- exactly what a
real terminal's own scrollback does (your history doesn't rewrite
itself when you change directories). `ConsoleLine` became a
discriminated union over this: only `{ kind: "command" }` carries its
own `prompt: string`, captured once in `runCommand()` *before* the
command runs (so a `cd` command's own echoed line still shows the
directory it was typed from, not the one it just changed to -- a real
shell draws the prompt before reading input, not after running it), not
recomputed at render time the way the live input row's prompt is. The
union shape (not one interface with an optional `prompt?: string`) was
deliberate: it lets `renderLine()`'s own `line.kind === "command"`
check narrow `line.prompt` to a real, non-optional `string`, rather
than every other line kind having to carry a `string | undefined` it
never uses.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
260/260, unchanged (pure UI/copy change, no new tests of its own).
Live Playwright verification: confirmed the banner's own two lines
render with `LIRA Operating System` present verbatim; the live prompt
read `lira:/$` at root and `lira:/projects$` once `cd projects` ran;
critically, after that `cd`, the *historical* `mkdir projects`/`cd
projects` command lines still both showed `lira:/$ ` (the directory
they actually ran from), not retroactively rewritten to `/projects` --
confirming the freeze-at-submission-time design actually holds, not
just the live prompt's own update.

## Console: a `ps` command, honest about what it can't measure

The request was CPU usage, memory, "as many metrics as possible." The
answer settled on carries only two real fields, and deliberately has
no CPU column at all -- not even a blank one. There is no browser API
that exposes per-thread or per-Worker CPU usage to JS, full stop; any
number `ps` printed there would be invented, which this whole session's
own running rule (`Measure`, `Uri`, the relationship-store docstrings)
has consistently refused to do. `uptimeMs` (wall-clock since the Worker
started, trivially real) and JS heap usage via `performance.memory`
are the only two things left that are actually measurable, so those are
what `WorkerMetrics` carries.

**`performance.memory` turned out to have a narrower reach than its own
docstring first claimed.** The first pass wrote it off as "Chrome/Edge
only, `undefined` on Firefox/Safari" -- true, but incomplete. Live
Playwright verification showed `ps` printing `-` for HEAP/%HEAP on
*both* real Worker-backed Services even in this project's own Chromium
build, which could have been a bug in `handleMetrics()` instead of an
honest gap. Two targeted probes settled it: `performance.memory` on the
*main thread* of the same running page, in the same browser, returned
real numbers (`{used: 3020450, limit: 4294705152}`); the identical
check run *inside a real dedicated Worker* (`new Worker(...)` with a
one-line body posting back `typeof performance.memory`) came back
`"undefined"`. So the API genuinely doesn't reach into a dedicated
Worker's own global scope at all in Chromium, not just on the browsers
it was already known to be missing from entirely -- the `-` every
Worker-backed Service shows for HEAP/%HEAP is the honestly correct
answer, not a defect, and every docstring that previously said
"Chrome/Edge only" was corrected to say so precisely instead of
overclaiming a guarantee the API doesn't keep.

**`MetricsProvider` is a narrow structural interface, not the real
client classes.** `ConsoleServices` needed *some* way to reach
`VocabularyWorkerClient.getMetrics()`/`LinguisticsWorkerClient.getMetrics()`,
but both real classes construct an actual `Worker` in their own
constructors -- which `jsdom` cannot do, so a test importing either
class directly would never run. `MetricsProvider`'s shape
(`{ getMetrics(): Promise<{uptimeMs, heapUsedBytes?, heapLimitBytes?}> }`)
is exactly narrow enough that both real client classes satisfy it
structurally with no adapter, while tests construct a trivial literal
instead of a real `Worker`-backed object.

**`ConsoleCommand.run()` widened from `readonly string[]` to
`readonly string[] | Promise<readonly string[]>`.** `ps`'s own numbers
only exist after a real round-trip to each Service's Worker, so it has
to be the first genuinely asynchronous command. `console_view.ts`'s
dispatch wraps every `run()` call in `Promise.resolve(...)` rather than
making `runCommand()` itself `async` -- a synchronous command (the other
thirteen) still resolves on the same microtask and calls `paint()`
exactly once, so none of them gained a double-render flash from a
command that happens to be async elsewhere.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
266/266 (6 new: header-plus-row shape, per-Service `STATE`, correct
`uptimeMs`/heap formatting including the `G`-tier byte formatting
`formatBytes()` gained for a realistic ~4GB heap limit, `-` for a
Service with no live Worker behind it at all, and `-` rather than a
thrown error when `getMetrics()` itself rejects). Live Playwright
verification against the real running Console confirmed the exact
output described above: `PID`/`SERVICE`/`STATE`/`UPTIME` all real and
correct for both live Services and for the not-ported Knowledge
Service; `HEAP`/`%HEAP` showing `-` everywhere, now confirmed to be the
honestly correct answer rather than a gap in the implementation.

## Console: a `gpu` command, reading the real WebGPU adapter

The request was "all known GPU information via WebGPU." Unlike `ps`,
this needed no Worker round-trip at all: `navigator.gpu` is a
main-thread API, and the Console itself already runs on the main
thread, so `gpu.ts` calls `navigator.gpu.requestAdapter()` directly --
no protocol file, no `postMessage`, no new `ConsoleServices` field.

**No `@webgpu/types` dependency -- a local type shim instead, the same
call this session already made for `performance.memory`.** TypeScript's
own bundled `lib.dom.d.ts` (checked directly: zero `GPUAdapter`
occurrences) doesn't declare WebGPU at all, and no `@webgpu/types`
package exists in this project. Rather than add a dependency for one
command file, `gpu.ts` declares its own narrow `GpuAdapterLike`/
`GpuAdapterInfoLike`/`GpuAdapterLimitsLike` interfaces -- real WebGPU
spec shapes, not invented ones -- and casts `navigator` onto them. The
31 `GPUSupportedLimits` field names are hardcoded in a `LIMIT_NAMES`
array for the same reason `df.ts`'s own column headers are: `limits`'
real values are getters on its prototype, not enumerable own
properties, so there's no way to discover the field list by enumerating
a real adapter at runtime -- it has to be named, the same as every
other hardcoded-header command in this Console.

**A blank `GPUAdapterInfo` field is real data, not a missing one.**
`vendor`/`architecture`/`device`/`description` are specified to return
empty strings when a browser withholds them for fingerprinting
resistance -- that blank *is* the adapter's own honest answer, not a
failed read. `displayField()` shows `-` for it anyway, for the same
"nothing useful to print" reason `ps`'s own blank HEAP columns do, but
the distinction matters for anyone reading `gpu.ts` later: this isn't
the same kind of gap as `requestAdapterInfo()`/`.info` being absent
entirely (`resolveAdapterInfo()`'s own two-shape fallback, since
`GPUAdapter.info` is a newer synchronous replacement for the
now-deprecated async `requestAdapterInfo()` method some browsers still
only carry).

**Stops at the adapter -- never calls `requestDevice()`.** A
`GPUDevice` is a real, `destroy()`-needing resource allocation, and
every piece of "GPU information" this command reports (limits,
features, adapter info) is already visible on the adapter itself
without creating one. Querying `requestAdapter()` a second time with a
`powerPreference` hint was considered and dropped too -- the hint isn't
guaranteed to surface a different adapter even on a real dual-GPU
machine, so a second, slower negotiation would buy no guaranteed new
information.

**Live Playwright verification turned up the same kind of honest "no"
`ps` did, for a different reason.** A direct probe in this project's
own sandboxed headless Chromium showed `navigator.gpu` genuinely
exists (`"gpu" in navigator"` true) but `requestAdapter()` resolves to
`null` -- no real or software-fallback GPU adapter is reachable from
this sandbox at all. `gpu` correctly throws `"WebGPU is supported, but
no GPU adapter is available (requestAdapter() returned null)"` rather
than printing fabricated rows, confirmed against the real running
Console; `help` lists it alphabetically among the other fourteen
commands.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
273/273 (7 new: unsupported-browser and no-adapter throw paths, full
adapter info/features/limits reporting, the blank-field-shows-`-` case,
the deprecated `requestAdapterInfo()` fallback path, the
neither-shape-exists case, and the empty-features-set `(none)` case --
all against a stubbed `navigator.gpu`, since jsdom implements no
WebGPU of its own, which doubles as free coverage of the real
"unsupported browser" path).

## Portal: a "Canvas" top-level view, a real WebGPU render loop with nothing drawn in it yet

The request was a dedicated top-level Portal view to experiment with
converting this UI to a GPU-rendered framework later. `GpuCanvasView`
(gpu_canvas_view.ts) is deliberately *not* another ported Architectural
Layer the way Vocabulary/Linguistics/Knowledge are -- `ComponentId`'s
own docstring in portal_shell.ts now says so explicitly, since
`COMPONENTS`' existing framing ("one button per ported-or-not
Architectural Layer") stopped being literally true the moment Canvas
joined it. It still gates on a selected Domain the same way the
Linguistics tab does, even though -- like Linguistics -- nothing about
it actually depends on which Domain that is: kept consistent with the
existing two tabs' own gating rather than carved out as a special
case just for this one.

**A real WebGPU pipeline, continuously running, with nothing meaningful
drawn into it yet.** `requestAdapter()` -> `requestDevice()` -> a
configured `GPUCanvasContext` -> one real command buffer submitted
every frame (a `rAF`-driven clear-colour pass whose colour drifts
slowly over time, proof the loop is actually alive, not a single
static paint) -- genuinely the whole GPU pipeline this UI would need
to build on later, just with nothing substantive drawn into it. No
`@webgpu/types` dependency here either, same call as
`console_commands/gpu.ts`'s own -- a local, narrower type shim (just
`GPUDevice`/`GPUCanvasContext`/the two command-encoding methods this
view actually calls), kept separate from `gpu.ts`'s own shim rather
than factored into one shared module: the two files' real overlap is
one method (`requestAdapter`), not enough to be worth the coupling.

**`mount()` always `destroy()`s first -- not merely idempotent,
actively self-healing.** `PortalShell.render()` rebuilds its whole
`.portal-view` subtree via `innerHTML` on every single call, including
while the Canvas tab is already the selected one -- `onDomainUpdated`
alone fires a full `render()` any time a WordNet seed run updates a
Domain's word count in the background, regardless of which component
tab a user happens to be looking at. A real `GPUDevice` and `rAF` loop
are live resources that keep running against a now-detached canvas
forever if nothing stops them, so every `mount()` tears down whatever
session it already owns (cancels the frame, disconnects the
`ResizeObserver`, destroys the device) before building a fresh canvas
and starting a new one -- the same race-guard shape
`PortalShell.loadView()`'s own `renderToken` already uses, reused here
as `sessionToken` so a slower, now-superseded `requestAdapter()`/
`requestDevice()` await can't clobber a session a *later* `mount()`
already started.

**A real device-leak bug, caught by writing the "no WebGPU context"
test, not by inspection.** The first draft assigned `this.device =
device` only after the canvas-context-null check passed -- so a
successfully-created `GPUDevice` that then hit that one later failure
(a real, if rare, possibility: `canvas.getContext("webgpu")` can still
return `null` even with a working adapter/device, e.g. a second
`"webgpu"` context already claimed elsewhere) was never assigned to
`this.device` at all, meaning the `catch` block's own `destroy()` call
had nothing to destroy -- the device just leaked, silently, forever.
Moving the assignment immediately after `requestDevice()` succeeds,
before the context check, fixes it: any later throw now reaches a
`this.device` that's actually set, so `destroy()` genuinely tears it
down. The regression test (`gpu_canvas_view.test.ts`) asserts
`device.destroy()` was actually called in that exact failure path, not
just that the message shown is right -- the first version of that
assertion (written before the fix) would have passed just as easily
while the leak was still live, so it was flipped once the bug was
found, not left checking the wrong thing.

**Live Playwright verification found the identical real "no adapter"
outcome `console_commands/gpu.ts` already found, from inside the
Portal this time, not the Console.** This project's own sandboxed
headless Chromium reports the same `navigator.gpu` present /
`requestAdapter()` returns `null` split either way it's asked --
confirming the Canvas tab shows the honest message
`"WebGPU is supported, but no GPU adapter is available (requestAdapter()
returned null)."` rather than a blank or fabricated canvas, both on
first visit and, critically, after switching away to Vocabulary and
back to Canvas again (exercising `render()`'s own repeated-`innerHTML`-
rebuild path and confirming `mount()`'s own destroy-first behaviour
holds up against it, not just in the unit tests' own mocked version of
the same race).

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
279/279 (6 new: the unsupported-browser message, the no-adapter
message, the no-WebGPU-context message (and the device-leak regression
check alongside it), one real frame actually submitting a command
buffer through a stubbed `GPUDevice`/`GPUCanvasContext`, `destroy()`
cancelling the frame and the device together, and a second `mount()`
call tearing down the first session's own device while leaving the
second, now-current one running -- all against stubbed
`navigator.gpu`/`ResizeObserver`/`requestAnimationFrame`, none of which
jsdom implements).

## Canvas: a real moving, rotating cube-and-sphere scene, not just a clear colour

The blank clear-colour pass the "Canvas" tab shipped with was always
described as a starting harness, not a finished feature -- this is the
first real scene drawn into it: sixteen entities (eight cubes, eight
spheres), each with its own random starting position, velocity,
rotation axis, rotation speed, and colour, bouncing inside a fixed box
and spinning continuously. Split into five files under
`common/ui/gpu_canvas/` by concern, the same "one file per concern"
layout `console_commands/` already established for this Console:
`mat4.ts` (matrix math), `geometry.ts` (mesh generation), `scene.ts`
(entity simulation + colour), `shader.ts` (the WGSL source), and
`scene_renderer.ts` (the only one of the five that actually touches a
`GPUDevice` -- pipeline/buffer/texture creation and the per-frame
draw). `gpu_canvas_view.ts` itself stays the thin mount/lifecycle
shell it already was; it now hands its device/context to
`createSceneRenderer()` instead of running a render loop inline.

**No `gl-matrix` dependency -- a handful of hand-written matrix
functions instead (`mat4.ts`).** `identity`/`multiply`/`translation`/
`rotation`/`scaleUniform`/`perspective`/`lookAt` is the entire surface
a bouncing-TRS-model-plus-fixed-camera scene needs; a real dependency
would outweigh what it saves, the same call this session already made
for `@webgpu/types`. Column-major `Float32Array(16)` throughout, the
same layout WGSL's own `mat4x4<f32>` expects, so a matrix built here
copies straight into a uniform buffer with no reordering.

**Hand-derived cube/sphere winding turned out to need a test to get
right, not just care.** Both meshes are generated procedurally
(`geometry.ts`), and both were checked by `geometry.test.ts`
recomputing each triangle's *real* geometric face normal (the cross
product of its own two edges, straight from the generated vertex
positions) and asserting it points the same direction as that
triangle's own stored vertex normals -- not asserting the author's
intent after the fact, but actually re-deriving the fact from the
output data. This caught two real problems the by-hand derivation
missed: the sphere's naive "two triangles per quad" construction
produces a genuinely zero-area (degenerate) triangle at each pole on
every meridian, where two of its three vertices land on the exact same
point (fixed by skipping those index triples entirely rather than
emitting and hoping the rasterizer discards them, `buildSphereMesh()`'s
own comment on which rows); and once that was fixed, the sphere's
winding came out backwards (inward-facing normals) on the first try --
caught immediately by the same test, fixed by swapping each triangle's
own vertex order, no further hand-derivation needed to find or confirm
the fix. The cube's own face-frame construction (`CUBE_FACES`, each a
`{normal, right, up}` triple with `right x up == normal` by
construction) passed the same test on the first try, for the same
reason: that cross-product identity is what guarantees
counter-clockwise-from-outside winding algebraically, not luck.

**Real WebGPU resource plumbing, not instancing -- one uniform buffer
and one draw call per entity.** Sixteen entities is small enough that
GPU instancing (one shared buffer, dynamic per-instance offsets, the
`minUniformBufferOffsetAlignment` alignment rules that come with it)
would add real complexity for no measurable benefit; each entity gets
its own whole 144-byte uniform buffer (`modelViewProj` + `model` +
`color`, `shader.ts`'s own `ENTITY_UNIFORM_SIZE_BYTES`) and its own
bind group, both created once at setup and reused every frame --
`renderFrame()` only ever calls `queue.writeBuffer()` on each one with
that frame's fresh matrix/colour data, never recreates the buffer or
bind group itself.

**The real `GPUBufferUsage`/`GPUTextureUsage` flag constants, read off
`globalThis` at runtime -- not hand-copied numeric values.**
`webgpu_types.ts`'s own `gpuUsageFlags()` reads the genuine runtime
globals a WebGPU-supporting browser exposes, independent of whatever
TypeScript's own `lib.dom.d.ts` does or doesn't declare (the same gap
`console_commands/gpu.ts`'s own shim already works around) -- the same
"never fabricate" call this whole feature set has made everywhere
else, just applied to flag constants instead of adapter data: a
hand-copied magic number could silently drift from the real spec
value in a browser update; reading the real global can't.

**The depth texture is recreated lazily, only when the canvas's own
size actually changes between frames -- not on every resize event, and
not once at setup and never again.** `GpuCanvasView`'s own
`ResizeObserver` callback only ever updates `canvas.width`/`height`
(unchanged from the plain-clear-colour version); `scene_renderer.ts`'s
own `renderFrame()` compares the canvas's *current* size against the
depth texture's own last-known size at the top of every frame, and
only destroys and recreates it on an actual mismatch -- cheap enough
(two integer comparisons) to check unconditionally every frame rather
than wiring a second observer into a module that otherwise has no
reason to know about `ResizeObserver` at all.

**`destroy()` explicitly tears down every resource `scene_renderer.ts`
itself created -- depth texture, both meshes' own vertex/index
buffers, every entity's own uniform buffer -- rather than leaving it
to `GPUDevice.destroy()`'s own cascading teardown.** The same
discipline `gpu_canvas_view.ts`'s own device-leak bug (this log's own
earlier entry) was about: `device.destroy()` would eventually reclaim
all of these regardless, but explicit teardown here keeps
`SceneRenderer` correct and self-contained even if it's ever reused
outside `GpuCanvasView`'s own current one-device-per-session lifecycle.

**What this session could and couldn't verify live.** This project's
own sandboxed headless Chromium still has no real GPU adapter
(`console_commands/gpu.ts`'s own earlier finding) -- `requestAdapter()`
returns `null` before `createSceneRenderer()` is ever reached, so the
honest-failure path was confirmed live (same message, no page errors,
no regression from the plain clear-colour version), but the actual
scene -- sixteen rotating, bouncing, lit cubes and spheres actually
drawing correctly on screen -- could not be. Every piece of real logic
behind it was still verified, just by different means: the matrix math
and mesh winding by the self-checking tests described above (not
mocks -- real numerical/geometric assertions against real output
data), and the WebGPU resource orchestration (pipeline/buffer/texture
creation counts, per-frame submit/writeBuffer counts, resize-triggered
depth-texture recreation, full teardown) by `scene_renderer.test.ts`'s
own mocked-device tests. Confirming the actual pixels is the one thing
left for a real GPU-backed browser to do.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
314/314 (30 new in `mat4.test.ts`/`geometry.test.ts`/`scene.test.ts`
covering the matrix math, mesh generation, and entity simulation
described above, plus 5 new in `scene_renderer.test.ts` covering
setup-time resource counts, per-frame submit/write counts, depth-
texture reuse and resize-triggered recreation, and full teardown).

## Canvas: a live camera feed, textured onto one more cube in the same scene

The request was a camera interface whose image renders inside the
Canvas view, in a box among the already-moving cubes and spheres --
not a separate overlay or a static screenshot, but one more entity in
the exact same bounce-and-spin simulation the sixteen solid cubes and
spheres already run in, just displaying a live video feed instead of a
flat colour.

**`common/data/camera_capture.ts`'s own `CameraCapture` -- a thin,
independently testable wrapper around exactly one `getUserMedia()`
`MediaStream` and the `<video>` element it plays into, never attached
to the document.** A WebGPU texture copy reads frames straight off the
video element itself (`copyExternalImageToTexture()`'s own `source`),
so there's no need for one anywhere in the DOM. `video`/`mediaDevices`
are both constructor parameters with real defaults, the same
injectable-dependency shape `scene.ts`'s own `RandomSource` already
uses -- necessary here, not just stylistic consistency, since jsdom
(this project's own test environment) cannot decode media at all;
`.play()` on a real `<video>` element throws there, so
`camera_capture.test.ts` supplies a fake `VideoElementLike` instead. No
camera hardware, a denied permission prompt, and an unsupported
browser are all real, ordinary outcomes -- every one surfaces as a
real, honest `Error` from `start()`, the same "throw for a genuine
failure" convention this whole feature set already uses, but
`gpu_canvas_view.ts`'s own call site treats every one of them as
optional, not fatal: the cube/sphere scene keeps rendering whether or
not a camera is ever available, logging the failure
(`console.warn`) rather than blanking the pane the way an
adapter/device failure does -- there's nowhere honest to put a
persistent "camera denied" notice without implying the rest of the
already-working scene is broken too.

**A second, unlit pipeline and a second, UV-mapped cube mesh -- not a
branch inside the existing lit one.** `geometry.ts`'s own
`buildTexturedCubeMesh()` walks the exact same `CUBE_FACES` frames (now
exported) in the exact same order `buildCubeMesh()` does, so
`geometry.test.ts` can assert the two produce *identical* index
arrays -- the camera cube's own winding is correct by construction,
proven by that equality, not re-derived or re-verified by hand a
second time the way the sphere's own winding had to be. `shader.ts`'s
own `CAMERA_SHADER_WGSL` sports a `uv` vertex attribute instead of a
normal and samples a texture directly in the fragment shader with no
lighting term at all -- the cube reads as a screen showing a live feed,
not a diffuse solid object reflecting the scene's own light. Still a
real solid cube, still `cullMode: "back"` (the same primitive state as
every other entity): a flat double-sided quad was considered and
dropped, since a cube's own hidden faces are already genuinely hidden
by its own front faces regardless of culling, so there was no reason
to special-case this one pipeline's own primitive state at all.

**The camera cube moves and spins through the exact same `stepEntity()`
physics as every other entity -- `scene.ts`'s own `createRandomEntity()`
exported for exactly this, not duplicated.** `EntityKind` grew a third
value, `"camera"`, that `createRandomEntities()` itself never produces
on its own (there's always at most one camera cube, and only once a
real camera actually becomes available) -- `scene_renderer.ts`'s own
`attachCamera()` calls the same exported `createRandomEntity("camera",
BOUNDS, Math.random)` the plural wrapper already builds on, so the
camera cube bounces inside the identical `BOUNDS` box with its own
random starting position/velocity/rotation, not a special case bolted
onto the simulation from outside it.

**`attachCamera()` is deliberately a one-shot, optional add-on, called
only once a real `CameraCapture` has already resolved its own
`start()`** -- by then its `width`/`height` are already real, non-zero
dimensions (`start()` itself already awaits a first decoded frame), so
the camera's own `rgba8unorm` texture is created once, at attach time,
never needing the lazy "placeholder until real dimensions are known"
handling the depth texture's own resize path needs. A second
`attachCamera()` call is a no-op -- `gpu_canvas_view.ts` only ever
calls it once per session regardless, but the renderer enforces it
too, not just trusts the one real caller. `copyExternalImageToTexture()`
is called fresh every frame (gated on `camera.isReady`, checked rather
than assumed, even though it's true from the first frame in every
case `attachCamera()`'s own calling convention actually produces) --
the texture is only ever as current as that frame's own copy, there's
no caching of a stale previous frame to skip it.

**`destroy()` ordering, reconsidered once more.** `GpuCanvasView.destroy()`
now stops the real camera hardware (`CameraCapture.stop()`) *before*
tearing down the renderer or the device -- releasing real hardware
promptly (a camera's own recording-indicator light staying on a moment
longer than it needs to is a real, visible user-facing wrongness,
unlike any of this session's own GPU-resource-leak concerns, which are
invisible to a user) earns it the front of the queue this time, ahead
of the renderer-then-device ordering `GpuCanvasView`'s own earlier
device-leak fix established. `SceneRenderer.destroy()` itself tears
down the camera cube's own texture, mesh buffers, and uniform buffer
alongside everything else it already tore down -- but not the camera
hardware itself, which stays `GpuCanvasView`'s own job (it constructed
the `CameraCapture`, it owns stopping it).

**Resize correctness was a stated requirement, not just a side
effect -- confirmed, not just assumed, to still hold.** The camera
cube's own world-space size (`CAMERA_CUBE_SIZE`) and its own texture
size (the camera's native resolution) are both independent of the
canvas's own pixel size, so neither needed any new resize-aware
handling of its own; the aspect-ratio/projection recomputation and the
depth-texture resize-and-recreate logic `renderFrame()` already ran on
every frame (this log's own earlier "Canvas: a real moving, rotating
cube-and-sphere scene" entry) cover the camera cube for free, the same
way they already covered the other sixteen entities. Live Playwright
verification against the real running Console confirmed this
end-to-end, not just by reading the code: the honest "no GPU adapter"
message (this sandbox's own real, by-now-familiar limitation) still
shows correctly both before and after a real viewport resize, with no
page errors either time.

**What this session could and couldn't verify live.** Same limitation
as the cube/sphere scene's own entry above: this project's own
sandboxed headless Chromium still has no real GPU adapter, so the
actual textured camera cube -- a live video feed visibly mapped onto a
tumbling cube among the others -- could not be confirmed with real
pixels. What could be, and was: `CameraCapture`'s own permission/
readiness/teardown logic (`camera_capture.test.ts`, a fake video
element standing in for jsdom's own real inability to decode media);
the textured cube's own winding, by construction equality with the
already-verified plain cube (`geometry.test.ts`); and the camera-
specific WebGPU resource orchestration -- one additional pipeline/
texture/sampler/buffer set created exactly once, a fresh texture copy
and one extra draw call every frame while ready, none while not, and
full teardown including the camera's own resources
(`scene_renderer.test.ts`'s own `attachCamera` tests). Confirming the
actual pixels -- and that a real browser's own camera permission
prompt, accepted or denied, behaves the way `CameraCapture`'s own
tests predict -- is, again, the one thing left for a real GPU-and-
camera-backed browser to do.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
332/332 (18 new: 9 in `camera_capture.test.ts` covering unsupported-
browser/permission-denied/fast-ready/waits-for-loadeddata/ignores-a-
premature-loadeddata/srcObject-wiring/stop()-teardown; 4 in
`geometry.test.ts` covering `buildTexturedCubeMesh()`'s own vertex/
index counts, its identical-to-`buildCubeMesh()` index array, its
matching positions, and its own four-distinct-UV-corners-per-face
check; 5 in `scene_renderer.test.ts` covering `attachCamera()`'s own
setup-time resource counts, its no-op-on-a-second-call guard, the
per-frame texture-copy-plus-extra-draw-call while ready, the
skip-the-copy-but-keep-drawing while not, and full teardown of the
camera's own resources). Live Playwright verification against the
real running Console confirmed the resize path specifically: the
honest "no GPU adapter" message still renders correctly, with no page
errors, both before and after a real viewport resize -- the camera
cube's own addition changed nothing about `renderFrame()`'s own
existing resize handling, as the design above intended.

## Canvas: a black camera cube and invisible logging -- both found on a real phone

The cube/sphere scene and the camera feature were both built and
shipped with every test this session could write passing, and both
still shipped with a real bug neither the unit tests nor this
project's own sandboxed, adapter-less Chromium could ever have caught:
asked to actually try it on a real phone, the user reported the camera
permission prompt worked, but the cube rendered solid black -- and
separately, that "the logging is not being used" at all. Both were
real, and both are now fixed; this entry exists because of what they
reveal about the limits of the verification this session could do on
its own, not just the fixes themselves.

**The black cube: a missing `RENDER_ATTACHMENT` usage flag on the
camera texture, removed by this feature's own first draft for a
plausible-sounding but wrong reason.** `attachCamera()`'s own camera
texture was created with `TEXTURE_BINDING | COPY_DST` only -- the
comment at the time reasoned "never rendered to, so no
`RENDER_ATTACHMENT` usage, unlike the depth texture." That's true for
an ordinary `copyBufferToTexture`, but `GPUQueue.copyExternalImageToTexture()`
specifically is a real, spec-mandated exception: most implementations
perform that particular copy as an internal blit through a render
pass, not a plain memory copy, so the spec requires the destination
texture's own usage to include `RENDER_ATTACHMENT` regardless of
whether anything in this codebase ever issues a render pass against it
directly. Omit it and the call fails WebGPU's own validation -- but
validation errors from a queue operation like this are reported
asynchronously (the `uncapturederror` event / `pushErrorScope`/
`popErrorScope`, never a thrown, catchable JS exception), so nothing
in `start()`'s own `try`/`catch` ever saw a failure at all. The texture
just silently stayed at its zero-initialized default: a black cube,
rendering "successfully" by every signal this codebase's own error
handling could observe. Fixed by adding `RENDER_ATTACHMENT` back
(`scene_renderer.ts`'s own `attachCamera()`, with a comment spelling
out why this one texture is the exception), and locked in with a
regression test (`scene_renderer.test.ts`) that reads the real
descriptor `device.createTexture()` was called with and asserts all
three usage bits are actually set, not just that `createTexture` was
called some number of times the way the existing tests already
checked.

**The invisible logging: every camera (and, it turned out, every
WebGPU) outcome only ever reached `console.warn()`, which a phone with
no attached devtools can never show at all.** `GpuCanvasView` grew a
real `Logger` dependency (`role/logger.ts`, the same one
Vocabulary/Linguistics already log through) -- a narrow `LoggerLike`
structural interface (`info`/`warn`/`error`), not the concrete `Logger`
class itself, the same "structural interface over the real class" call
`console_commands/types.ts`'s own `MetricsProvider` already made,
since `Logger`'s own private fields would otherwise make a plain test
double a type error for no real benefit. `PortalShell` now constructs
`GpuCanvasView` with `this.loggerFor("Canvas")` -- moved out of its own
field initializer into the constructor body, since `loggerFor()` needs
`this.loggersBySource` already initialized, and field initializers run
in declaration order (the same reasoning `ConsoleView`/
`SentenceReaderView` were already constructed in the constructor body
for). Every real outcome now lands in the Portal's own visible Event
Log instead: "Requesting camera access…" when it starts, "Camera ready
(WxH) -- textured onto one cube in the scene." once it succeeds, the
real failure message if it doesn't, and -- since the same gap existed
there too -- the WebGPU/adapter/context failure message that used to
only ever appear as pane text, now logged as well. Confirmed live:
expanding the real Event Log panel in the running Portal shows a real
`Canvas` row with the actual failure message, where it used to say "No
events yet." at all.

**`CameraCapture` construction became injectable at the `GpuCanvasView`
level too, specifically so this exact bug class gets real regression
coverage, not just the fix.** A `createCamera: () => CameraCaptureLike`
constructor parameter (default `() => new CameraCapture()`) lets
`gpu_canvas_view.test.ts` substitute a fake camera that succeeds or
fails on command, without constructing a real `<video>` element jsdom
cannot play -- new tests assert the real "Camera ready (1280x720)"
info message and the real failure-reason warn message both actually
reach the logger, not just that *some* log call happened.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
335/335 -- new coverage in `gpu_canvas_view.test.ts` (the WebGPU-failure
path now logs too, the camera-ready info message with real dimensions,
the camera-failure warn message with the real reason, pane text left
untouched) and `scene_renderer.test.ts` (the camera texture's own
usage flags, checked bit by bit, not just a call count). Live Playwright
verification against the real running Portal confirmed the fix
end-to-end, in the one place code review alone couldn't: the Event Log
panel, expanded via its own real toggle button, now shows a genuine
`Canvas` / `Warn` row with the actual WebGPU failure message, not "No
events yet."

## Canvas: entities confined to a small central patch regardless of real canvas size

A second round of real-phone feedback, on the same visit that
confirmed the camera texture fix actually worked: the camera cube
itself needed to read bigger, and every entity -- cubes, spheres, the
camera cube alike -- only ever moved within a small, visually central
patch of the canvas, never using the real screen's own full width or
height. Both were real, and both trace back to the same root cause:
`BOUNDS`, the box every entity bounces inside of, was a fixed
`{min: [-4,-2.5,-4], max: [4,2.5,4]}` constant -- sized once, by eye,
with no relationship at all to the camera's own real field of view at
whatever aspect ratio the canvas actually ended up being. At the
`z = 0` plane the camera is centred on, the *true* visible half-height
at `FOV_Y_RADIANS = 55°` and `CAMERA_EYE = [0,2,10]` works out to
roughly `10 * tan(27.5°) ≈ 5.2` world units -- the fixed box's own
`2.5` used well under half of it, on every device, regardless of
whether the real canvas was a wide desktop window or a narrow phone
screen held in portrait.

**`computeBounds(aspect)` replaces the fixed constant -- derived from
the real camera frustum, recomputed every frame from the real,
current aspect ratio, not cached.** `renderFrame()` already recomputes
`aspect` (and the projection matrix built from it) on every single
call regardless, so deriving `bounds` from that same value costs
nothing extra and is the one change that actually makes the scene use
"the whole canvas" on a resize, not just at whatever aspect ratio
happened to be current when the session started -- a narrow phone in
portrait and the same phone rotated to landscape now get two visibly
different, both-correct bounding boxes, not one fixed box that's
either half-empty or spilling off-screen depending on which way the
phone happens to be held.

**Sized against the closest z an entity can reach, not the z=0 plane
the camera is centred on -- `Z_RANGE` shrunk from `±4` to `±2.5` to
keep that worst case usable.** The frustum narrows toward the camera,
so the *safe* half-height to hand every entity has to be computed at
whichever z value is actually closest to `CAMERA_EYE` (the smallest
camera distance, hence the narrowest slice) -- using the more generous
`z=0` figure instead would let an entity visibly clip through the
frustum's own true edge the moment it bounced to its nearest approach.
The original `±4` z-range made that worst case (`distance = 6`) too
tight to buy much of an improvement at all; pulling it in to `±2.5`
(`distance = 7.5`) keeps the worst case close enough to the generous
`z=0` figure that the computed box is a real, visible improvement
instead of being squeezed back down toward the old fixed size to stay
safe. `BOUNDS_MARGIN = 0.85` on top of that is deliberate slack, not
an exact fit to the frustum's own true mathematical edge -- enough
that a cube's own far corner (`stepEntity()`'s own
`bounds.max[axis] - entity.scale` clamp already accounts for each
entity's own size) never visibly grazes the real edge of the canvas
mid-bounce.

**`CAMERA_CUBE_SIZE` doubled (`1.6` -> `3.2`), and the camera cube's
own `entity.scale` is now fixed at `1`, not the random `0.45-0.8` draw
every other entity gets.** The sixteen solid cubes/spheres are
deliberately visually interchangeable with their own siblings, so a
random per-entity scale is the right choice for them; the camera cube
is the only one of its kind, so a random scale on top of
`CAMERA_CUBE_SIZE` could have silently undone more than half of this
very fix on any given session (an unlucky `0.45` draw against a merely
*doubled* base size nets out close to the old apparent size) --
fixing it at `1` is what actually makes `CAMERA_CUBE_SIZE`'s own value
a reliable, visible control over how big the live feed reads, every
session, not a value at the mercy of `Math.random()`.

`computeBounds()` is exported and unit-tested directly
(`scene_renderer.test.ts`): symmetric around the origin on every axis
at any aspect ratio; width scales linearly with aspect while height
and z stay fixed; the computed half-height at `aspect = 1` is
genuinely larger than the old fixed `2.5` (the concrete regression
guard for the bug this whole entry is about); and the computed box
stays strictly inside the frustum's own true mathematical edge at the
closest z an entity can reach, confirming the margin is real, not
accidentally larger than what it's meant to guard against.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
339/339 -- 4 new in `scene_renderer.test.ts` covering `computeBounds()`'s
own symmetry, linear aspect scaling, the concrete size-regression
guard, and the safety-margin check against the real frustum edge.
This sandbox's own
headless Chromium still has no real GPU adapter, so -- same as every
other visual change to this scene -- the actual on-screen effect
(entities genuinely spreading across the full canvas, the camera cube
reading visibly bigger) could not be confirmed with real pixels here;
only that nothing regressed (the honest "no GPU adapter" message still
renders correctly, no page errors) and that the underlying geometry is
correct by the tests above. Confirming it looks right is, once again,
for a real browser -- the same phone that reported both bugs in the
first place.

## Canvas: the camera cube pinned at centre, tilting to the phone's own real orientation

Requested once the camera feed and sizing/bounds were both already
working on a real phone: stop the camera cube from bouncing around the
scene like every other entity, and drive its rotation from the
phone's own real tilt (`DeviceOrientationEvent`) instead of the
existing auto-spin, while falling back to that same auto-spin whenever
a real orientation reading isn't (yet, or ever) available.

**A new `DeviceOrientationSensor` in `common/data/`, deliberately
returning the raw `{alpha, beta, gamma}` reading, not a `Mat4`.**
Mirrors `CameraCapture`'s own shape exactly: injectable
`target`/`eventConstructor` constructor parameters (default `window`
itself), since jsdom fires no real `deviceorientation` events at all,
the same reason `camera_capture.ts`'s own `video`/`mediaDevices`
parameters exist. `start()` handles iOS Safari's own real,
non-standard `DeviceOrientationEvent.requestPermission()` extension
(not declared anywhere in TypeScript's bundled `lib.dom.d.ts`, the
same gap `console_commands/gpu.ts` already found for WebGPU itself) --
calling and awaiting it only when it actually exists, since Android
Chrome and most non-Safari browsers expose no such method and need no
permission step at all. An unsupported browser or a denied permission
are both reported as a real, honest thrown `Error`, the same "throw
for a genuine failure" convention `CameraCapture.start()` already
uses; `gpu_canvas_view.ts`'s own call site treats every one of these
as optional/non-fatal, same as a camera failure. A reading with any of
its three fields `null` (a device with no compass, or one that hasn't
produced a first real reading yet) is discarded wholesale rather than
defaulting the missing field to `0`, which would read as a real,
specific orientation no sensor actually reported.

Conversion into a rotation matrix deliberately does **not** live on
this class. `common/data/` classes don't reach into `common/ui/`, even
within the same Architectural Layer, so `deviceOrientationToRotation()`
lives in `mat4.ts` instead and is called from `scene_renderer.ts` --
the one file that already owns both `mat4.ts` and every WebGPU
model-matrix concern. `DeviceOrientationSensor.orientation` hands back
the plain reading; `scene_renderer.ts` is the only place that ever
turns it into a `Mat4`.

**`deviceOrientationToRotation()`: the W3C spec's own three intrinsic
rotations, composed as the equivalent fixed-axis product.** The spec
defines a device's orientation as three *intrinsic* rotations applied
in order Z (`alpha`), then X (`beta`), then Y (`gamma`) -- each about
the device's own, already-rotated axes from the previous step, not the
original fixed ones. The standard rotation-composition identity turns
a sequence of intrinsic rotations into an equivalent sequence of
*extrinsic* (fixed-world-axis) rotations composed in the same written
order: `Rz(alpha) * Rx(beta) * Ry(gamma)`, which is exactly what
`rotation()` (already fixed-axis) lets this codebase build directly,
with no new rotation primitive needed. Verified directly in
`mat4.test.ts`: identity at `(0,0,0)`; the result stays orthonormal at
a real, arbitrary orientation; a pure `alpha` or pure `gamma` rotation
matches `rotation()` called on that single axis alone; and `alpha=360`
produces the same matrix as `alpha=0` (the angle wraps the way a
real compass heading does).

**The camera cube's position is now pinned at the origin
permanently, not merely "centred for now."** `attachCamera()` sets
`entity.position = [0, 0, 0]` and `entity.velocity = [0, 0, 0]` once,
the same place it already fixes `entity.scale = 1`; `renderFrame()` no
longer calls `stepEntity()` for this one entity at all, so there is no
bounce physics left to ever move it again, regardless of whether an
orientation reading is ever attached. The `bounds` argument still
passed into `createRandomEntity()` for this entity barely matters any
more, since position/velocity are both immediately overwritten right
after.

**Rotation source is chosen fresh every frame: a real orientation
reading replaces the existing auto-spin entirely, it never blends with
it.** `attachOrientation(orientation: OrientationSource)` is a new,
independent `SceneRenderer` method -- independent of `attachCamera()`
on purpose, since camera access and orientation access are two
separately-resolving optional permissions that can succeed or fail on
entirely unrelated schedules, and the camera cube has to render
sensibly regardless of which (if either) has resolved yet. Each frame,
if `orientationSource?.orientation` is currently defined, its rotation
matrix is used as-is; otherwise the camera cube's own pre-existing
auto-rotation (`rotationAngle` advanced by `rotationSpeed *
deltaSeconds`, same as before this feature) still runs. This mirrors
the "never fabricate" call already made for the camera feed itself
(the texture only ever shows a real frame or honest fallback, never a
synthesized one) -- a stale or fabricated orientation would read as
real device motion that never happened.

**`GpuCanvasView` wires a second, fully independent optional
permission alongside the camera, mirroring its exact shape.** A new
`createOrientationSensor: () => DeviceOrientationSensorLike`
constructor parameter (default `() => new DeviceOrientationSensor()`)
and `orientationSensor` field, started right after the camera in
`start()` with the identical `.then(attach + log success)` /
`.catch(log failure)` structure, logged through the same `Logger` the
camera already uses ("Requesting device orientation access…", then
either "Device orientation ready -- the camera cube now tilts to match
the phone's own real orientation." or the real failure reason) --
never surfaced in the pane itself, same reasoning as a camera failure:
there's nowhere honest to put a persistent notice without implying the
rest of the already-working scene is broken too. `destroy()` now also
calls `orientationSensor?.stop()`; unlike `CameraCapture.stop()` this
releases no real hardware (`device_orientation.ts`'s own docstring on
why), but a torn-down session should still leave no listener of its
own attached to `window`.

**Testing exact rotation correctness against the renderer's own real,
private `viewProjection` matrix, without exporting it.** The first
draft of `scene_renderer.test.ts`'s new tests wrongly assumed the
camera's own uniform buffer carried a separate `model` sub-field at
float offset 16, mirroring the regular entity uniform's
`modelViewProj(16) + model(16) + color(4)` layout -- but
`CAMERA_UNIFORM_FLOAT_COUNT` is only 16 floats total (just
`modelViewProj`; the camera shader is unlit, so it never needed a
separate model matrix for normal transforms), and the tests failed
with `NaN`/empty-array mismatches as a result. Fixed using a reusable
trick instead of exporting `CAMERA_EYE`/`CAMERA_TARGET`/`CAMERA_UP`/
`FOV_Y_RADIANS`/`NEAR`/`FAR` from `scene_renderer.ts` just for a test:
since `deviceOrientationToRotation(0,0,0)` is provably the identity
matrix (already verified in `mat4.test.ts`), and the camera entity's
model matrix is `T(position) * R(rotation) * S(scale)` with
`position=[0,0,0]` and `scale=1` both fixed, attaching an
identity-orientation reading makes `model = R = I` for that one frame
-- so the written `modelViewProj` **equals** the real `viewProjection`
matrix the renderer computed internally. A later frame's real `MVP`
can then be checked directly against `multiply(viewProjection,
deviceOrientationToRotation(alpha, beta, gamma))`, confirming the
renderer applies the conversion exactly, with nothing else folded in
unexpectedly. The same `describe` block also locks in the position-pin
itself (the written transform never changes across frames while
orientation stays fixed, which can only hold if position never
drifts) and the fallback (a visibly changing transform over time when
no orientation is ever attached).

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
358/358 -- 5 new tests in `mat4.test.ts` (`deviceOrientationToRotation`),
9 new in a new `device_orientation.test.ts`, 3 new in
`scene_renderer.test.ts` (position pin, auto-rotation fallback, exact
rotation match via the recovery trick above), and 2 new in
`gpu_canvas_view.test.ts` (the orientation-ready info message, the
orientation-failure warn message, plus `destroy()` now also asserting
`orientationSensor.stop()` was called). This sandbox's own headless
Chromium has no real GPU adapter, camera, or orientation sensor at
all, so -- same as every other sensor/visual change to this scene --
the actual on-device effect (the cube visibly tilting as a real phone
turns) could not be confirmed here with real pixels or real hardware;
live Playwright verification only confirmed the honest "no GPU
adapter" fallback still renders correctly with no regressions and no
page errors. Confirming the real tilt tracks correctly is, once
again, for a real phone -- the same one that reported every other
Canvas bug this far.

## Moving CameraCapture and DeviceOrientationSensor from `data/` to `role/`

Caught on review, not by a bug report: `camera_capture.ts`/
`camera_capture.test.ts` and `device_orientation.ts`/
`device_orientation.test.ts` had both been placed in `common/data/`
when they were first written, following `log_event.ts`/
`service_status.ts`/`portal_domain.ts`'s own precedent in that same
folder -- but neither one actually fits this repository's own
Repository Layout rule (`ARCHITECTURE.md`): `data/` is for
state-holding types whose primary job is owning a data structure
(`Dictionary`, `TensorLiraGraph`, and -- in this same folder --
`VirtualFileSystem`, `LogEventBoard`, `ServiceStatusBoard`,
`PortalDomainRegistry`); `role/` is for processor/service/controller
classes that play an active role without being `*Agent` subclasses
(`GraphProcessor`, `DomainController`, and already, in this port,
`Logger`).

Both `CameraCapture` and `DeviceOrientationSensor` are role classes by
that test, not data ones: their entire job is actively driving a real
browser API -- requesting a hardware permission, attaching/detaching a
live stream or event listener, reporting the real outcome -- the same
shape as `Logger` (already in `role/`), just with more state of their
own (`isReady`/`width`/`height`, the latest orientation reading) held
in service of that job rather than being the point of the class the
way `Dictionary`'s own lexicon or `VirtualFileSystem`'s own file tree
is the point of theirs. Moved both (with `git mv`, preserving history)
to `common/role/camera_capture.ts` and
`common/role/device_orientation.ts`, alongside their own test files;
updated the two call-site imports (`gpu_canvas_view.ts`) and every
docstring cross-reference to the old `common/data/...` path
(`gpu_canvas_view.ts`, `scene_renderer.ts`, `mat4.ts`,
`device_orientation.ts`'s own layering paragraph on why it never
reaches into `common/ui/`) to the new `common/role/...` one. The other
four files already in `common/data/` (`log_event.ts`,
`portal_domain.ts`, `service_status.ts`, `virtual_file_system.ts`)
were checked against the same rule and left in place -- each one's
primary job is still holding a data structure or collecting records
into one, methods and all, the same bucket `Dictionary`/
`TensorLiraGraph` already sit in on the Python side despite having
real mutation methods of their own.

No behavioural change at all -- a pure file-organisation move.
`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
436/436, including both moved test files running unchanged from their
new location.

## Canvas: a WebGPU-drawn "modern OS desktop window" UI, replacing the cube/sphere scene

Requested as a new spec for the Canvas tab -- a modern desktop window
(title bar with traffic-light controls, a toolbar, a content area, a
status bar; translucent frosted panels, soft shadows, rounded corners,
system-font text, crisp icons; basic focus/hover/press interactive
state) -- with one explicit, load-bearing constraint: every visible
pixel has to be a real WebGPU draw, not DOM/CSS/SVG laid over the
canvas. Confirmed with the user before building anything: this
replaces the Canvas tab's own earlier rotating cube/sphere/camera
scene outright, rather than adding a second, togglable scene
alongside it -- `gpu_canvas/scene_renderer.ts`, `role/camera_capture.ts`,
and `role/device_orientation.ts` all still exist, fully tested, as
reusable modules; `gpu_canvas_view.ts` simply no longer constructs any
of them.

A new `gpu_canvas/desktop_ui/` folder holds the whole thing, seven
files deep, each a self-contained, independently testable library
module in its own right (the spec's own "modular like a library for
reuse" requirement) -- not one monolithic renderer:

**`layout.ts`** -- the one GPU-free file in the folder. `roundedRectSdf()`
is the real, standard Inigo Quilez rounded-box signed distance field
(`sdRoundBox`) -- transcribed by hand into every WGSL shader below that
draws a rounded shape, since WGSL has no mechanism to literally share a
TypeScript implementation; this copy exists so the one true formula
every shader has to agree with is itself unit-tested (identity at the
centre, zero on the flat edge, an exact circle once `radius ===
halfWidth === halfHeight`). `computeDesktopWindowLayout()` derives
every band's own rect (title bar, toolbar, content, status bar), the
three control-dot rects, and the four toolbar-button rects, fresh from
the real canvas size every call -- the same "never cache a layout
against a size that can change under you" discipline
`scene_renderer.ts`'s own `computeBounds()` already established, just
for a 2D window frame instead of a 3D camera frustum. `hitTestRects()`
is plain axis-aligned containment, not the true rounded shape -- a
button's own hover/press feel only has to be right under a real
pointer; the few pixels a rounded corner shaves off aren't worth
threading a radius through every hit-test call site for.

**`panel_pipeline.ts`** -- one shared shader, one shared unit-quad mesh,
three draw modes picked per instance (`PANEL_MODE_SOLID`/`_GLASS`/
`_SHADOW`) rather than three separate pipelines: a toolbar button's
hover background and the window's own frosted pane are the same
rounded-rect SDF and the same pixel-space orthographic projection,
differing only in whether the fragment shader samples a blurred
backdrop texture or uses a flat fill colour; a shadow instance skips
fill/border/glass entirely and emits a wide, analytic SDF-based soft
falloff instead (`shadowSoftness`) -- a legitimate stand-in for
blurring a shadow's own edge, cheaper than a real blur pass over a
flat colour that would look identical anyway. A circle (every traffic
light dot, every icon ring/dot) is the *same* `PanelInstance` with
`cornerRadius === halfWidth === halfHeight` -- `layout.ts`'s own
degeneracy, not a second shape kind.

**`backdrop.ts`** -- the real mechanism behind this UI's own
`backdrop-filter: blur()` look, not a fabricated approximation: a
deterministic, parametrised procedural wallpaper (an analytic gradient
plus two slow `exp()` highlights driven by `time` alone -- real colour
computed fresh every frame, not a loaded or embedded image, this
feature's own "no external asset" constraint) rendered into an
offscreen texture, then a genuine two-pass separable Gaussian blur (a
real, standard 9-tap kernel, horizontal pass into an intermediate
texture, vertical pass into the final one) -- both passes draw one
full-screen triangle each via the standard buffer-free technique
(`@builtin(vertex_index)` alone, no vertex/index buffer at all, the one
place in this folder with no per-instance geometry varying within a
pass), a new `webgpu_types.ts`-level addition (`draw(vertexCount)`
alongside the existing `drawIndexed()`). Rendered at half the canvas's
own resolution, not full size -- a real compounding reason, not just
cheaper: a lower source resolution *is* a wider effective blur radius
for the same fixed kernel, and the glass panels' own linear-filtered
upsample softens it further, both pushing toward a better frosted-glass
look, not away from it. `panel_pipeline.ts`'s own `PANEL_MODE_GLASS`
only ever samples the one final blurred texture this produces.

**`icons.ts`** -- every toolbar/control glyph (close, minimize,
maximize, back, search, settings, info) as GPU vector primitives
(capsule-SDF line segments -- Inigo Quilez's own `sdCapsule`, same
"transcribed, not derived" citation -- plus `panel_pipeline.ts`'s own
circles), not an embedded SVG path or a loaded bitmap -- resolution-
independent at any size the same way a real SVG icon would be,
satisfying the spec's own "crisp inline SVG icons" in spirit without
the asset this feature's own constraints rule out. Each icon is a
short, declarative primitive list in a normalised `[-1,1]` icon-local
box, instantiated into real pixel-space instances at draw time
(`instantiateIconLines()`/`instantiateIconCircles()`), scaled by
whatever real on-screen size the caller needs.

**`font_atlas.ts`** -- the one real asset-preparation step in the whole
folder, not itself a WebGPU draw: bakes a small bitmap glyph atlas for
the spec's own "System UI font stack" (the conventional cross-platform
fallback chain, not a single hand-picked webfont) via an ordinary 2D
canvas, once, at setup. Baked noticeably larger than this UI ever
displays text on screen -- a bitmap atlas only ever looks crisp sampled
*down*, never up past its own baked resolution. The 2D context is an
injectable dependency (`camera_capture.ts`'s own `VideoElementLike`
pattern, one layer removed -- jsdom has no real canvas 2D rasteriser at
all, no `canvas` npm package installed, the same real gap that file's
own docstring already found for `<video>`), so `font_atlas.test.ts`
can verify the real glyph-packing/grid-sizing math (cell size off the
single widest measured glyph, UV rects, which character landed in
which cell) against a fake, deterministic context instead of a real
font rasteriser's own, machine-dependent measurements.

**`text_pipeline.ts`** -- draws the baked atlas as plain, non-indexed
textured quads (`pass.draw()`, not `drawIndexed()` -- glyph count
varies string to string, so unlike every other shape in this folder,
the *vertex data itself* varies per draw, not just a uniform
transform), sampling only the atlas's own alpha channel (every glyph
was baked as opaque white, so recolouring per draw -- a dim status
line, a brighter title -- needs no second atlas baked in a different
colour). The one real texture upload in this whole folder that isn't a
live external image (`scene_renderer.ts`'s own camera frame) is CPU-side
pixel data instead, hence `GpuQueueLike.writeTexture()`, a second new
addition to `webgpu_types.ts` alongside `draw()`.

**`desktop_window_scene.ts`** -- the library's own entry point,
composing all of the above into one real, interactive window:
`createDesktopWindowScene(device, context, format, canvas)` returns
`renderFrame`/`handlePointerMove`/`handlePointerDown`/`handlePointerUp`/
`handlePointerLeave`/`destroy`, the house shape every `SceneRenderer`-
like object in this folder already takes. Three real design calls worth
recording:

- **One glass panel for the whole frame, not one per band.** A real
  window's own title bar blends seamlessly into its body; separately
  rounding each band's own four corners would instead show a visible
  notch wherever two independently-rounded corners meet at what's
  supposed to be a perfectly straight shared edge. One
  `PANEL_MODE_GLASS` instance covers the entire window rect instead,
  with thin hairline separator lines (`icons.ts`'s own line pipeline,
  1px, low alpha) marking the toolbar/content and content/status-bar
  boundaries -- the spec's own "subtle border hairlines" requirement,
  met more literally this way than a second rounded rect ever would be.
- **A fixed-size resource pool per shape kind (panels, lines), written
  fresh every frame rather than allocated per frame.** How many
  panels/lines are actually needed varies -- closing the window to its
  reopen pill draws two panels and zero lines; the full open frame
  draws up to fifteen and thirteen -- but WebGPU resource creation
  itself stays at setup, the same discipline `scene_renderer.ts`'s own
  fixed sixteen-entity loop already established, generalised here to a
  *varying* count within a *fixed* pool (`renderFrame()` throws a real,
  named error if a future icon ever needs more than the pool holds,
  rather than silently overrunning it).
- **Minimize/maximize/close are real, working toggles, not cosmetic
  dead ends.** Minimize collapses the frame to just its own title bar;
  maximize fills the canvas (zero margin); close hides the frame
  entirely behind a small "Reopen Window" glass pill, centred on the
  canvas, so clicking close is never a one-way trip. Focus is a plain
  "was the last press inside the window's own rect" flag, dimming the
  glass tint/border/text when false -- the same rule a real OS window
  manager uses for active vs. inactive window styling, satisfying the
  spec's own "basic window focus/active styling" directly. Every one
  of these is driven by `gpu_canvas_view.ts`'s own new
  `pointermove`/`pointerdown`/`pointerup`/`pointerleave` listeners on
  the canvas -- the one real "minimal vanilla JS" piece the spec itself
  calls for, converting a pointer event's CSS-pixel position into the
  real backing-store pixel space `layout.ts`'s own rects are computed
  in, and nothing more: every visible response (a hover highlight, a
  press, the window's own focus dimming) is still a WebGPU draw the
  scene makes on its own next `renderFrame()`, never a DOM/CSS effect.

**`gpu_canvas_view.ts`** now constructs `createDesktopWindowScene()`
instead of `createSceneRenderer()`; a new `createScene` constructor
parameter (default `createDesktopWindowScene` itself) is the same
injection-point shape the old `createCamera`/`createOrientationSensor`
parameters used, for the same reason -- a *real* scene bakes a real
font atlas against a real 2D canvas, which jsdom cannot provide, so
`gpu_canvas_view.test.ts`'s own tests substitute a fake scene entirely;
the scene's own real behaviour is `desktop_window_scene.test.ts`'s job.
A real bug this session's own testing caught before it ever shipped:
the first draft recreated the backdrop's own offscreen textures (and
rebound every panel against them) on the *very first* `renderFrame()`
call regardless of whether the canvas had actually been resized since
setup, because the "last known backdrop size" sentinel started at `-1`
instead of the real size setup had already built against -- a harmless
but wasteful double allocation, caught by a resize-specific test
expecting an exact texture count and fixed by seeding that sentinel
from the real textures setup already created, not a magic placeholder.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
489/489 -- 13 new test files across `desktop_ui/` (`layout.test.ts`,
`panel_pipeline.test.ts`, `backdrop.test.ts`, `icons.test.ts`,
`font_atlas.test.ts`, `text_pipeline.test.ts`,
`desktop_window_scene.test.ts`, plus a shared `gpu_test_support.ts`
fake-device harness every one of them imports rather than
re-implementing) and a rewritten `gpu_canvas_view.test.ts` (pointer-
forwarding/coordinate-conversion tests new; camera/orientation-logging
tests removed along with the code they tested). This sandbox's own
headless Chromium still has no real GPU adapter at all, so -- same as
every other visual feature this whole Canvas tab has ever shipped --
the actual on-screen result (the frosted glass, the shadows, the
icons, the interactive feedback) could not be confirmed here with real
pixels; live Playwright verification only reconfirmed the honest "no
GPU adapter" fallback still renders correctly, with no regressions and
no page errors. Seeing the real thing is, once again, for a real
browser with a real adapter.

## Canvas: the window becomes positionable -- draggable by its own title bar, on a desktop that isn't itself the window

Immediate follow-up feedback once the desktop window UI shipped: "the
window is not the desktop and should be in a desktop and positionable
in the desktop." Read as a real, specific gap, not a restatement of
what already existed -- the wallpaper already gave the scene a desktop
backdrop distinct from the window sitting on it, but the window itself
had exactly one fixed position (centred, re-derived from the canvas
size every frame) and no way to move it at all. A real desktop window
is positionable by definition; this one wasn't.

**`layout.ts`'s own `computeDesktopWindowLayout()` gained a fourth,
optional parameter: `position?: WindowPosition`.** `WindowPosition` is
a plain `[x, y]` tuple (the same house style `rectCenter()`/`IconVec2`
already use) -- not a `Rect`, which also carries a size this type never
needed: the window is positionable, not resizable, by this feature's
own design. Omitting `position` keeps the exact old behaviour
(centred in the canvas) -- every existing call site, and every
existing test, kept working unchanged; only a caller that actually
wants to place the window somewhere specific passes one. A new
`clampWindowPosition()` keeps a (possibly just-dragged, or just
resized-out-from-under) position within reach of the real, current
desktop: `MIN_DRAGGABLE_EDGE_PX` (80px) always stays reachable on the
left and right (a window can still be dragged mostly off-screen on
either side, the same as a real window manager allows, just never
*entirely* out of reach), while the top edge never goes above the
desktop at all -- there's no reason a title bar, the only thing a drag
can ever grab, should ever be lost upward.

**`desktop_window_scene.ts`'s own `SceneState` gained `windowPosition`,
`dragging`, and `dragOffset`.** `renderFrame()` now runs two layout
passes, not one: an unpositioned pass purely for the window's own
current *size* and its own centred default, then the real position
actually used this frame -- `state.windowPosition` if one already
exists (a previous frame's own resolved position, or a drag in
progress), clamped back into reach of the *current* canvas size, since
a plain resize can push an already-positioned window out of reach just
as easily as a drag past its own edge can. The resolved position is
written straight back into `state.windowPosition` every single frame,
not just after a drag -- so "never dragged" and "dragged back to
exactly centre" end up indistinguishable, which is correct: there was
never anything more special about the initial centred position than
any other reachable one.

**The drag gesture itself is ordinary press-move-release on the title
bar's own empty space, guarded the same way a real window manager
guards it.** `handlePointerDown()` only starts a drag when the press
hit *nothing* in `hitTargets` (no control dot, no toolbar button) and
still landed inside the title bar's own current rect
(`lastTitleBar`, a new piece of per-frame state alongside the existing
`focusTestRect`) -- pressing a control dot, even one later dragged
across before release, never starts a window drag, the same "a click
needs to land where it started" discipline `handlePointerUp()`'s own
`releasedOverSamePressedTarget` check already applied to every other
control. Dragging is disabled outright while `state.maximized` (a
maximized window already fills the whole desktop -- there's nowhere
meaningful to drag it to, and skipping the clamp entirely while
maximized, as `renderFrame()` already did, only stays correct if
nothing can move the window out from under that assumption in the
first place) and while `state.closed` (no title bar exists to grab at
all). Un-maximizing restores the window to wherever it was dragged to
*before* maximizing, for free -- maximizing never touches
`state.windowPosition` at all, so the pre-maximize position simply sits
there untouched for the whole time the window is maximized, the same
way a real OS window manager remembers a window's own floating
position across a maximize/restore cycle. `handlePointerMove()`
suppresses hover updates entirely while dragging (a real window
manager doesn't highlight whatever the cursor happens to pass over
mid-drag either), and both `handlePointerUp()` and
`handlePointerLeave()` end an in-progress drag -- the pointer leaving
the canvas mid-drag stops it rather than leaving it stuck active with
no further move events to ever update it again.

`npx tsc -b --force` clean; `npx vitest run --no-file-parallelism`
498/498 -- 4 new tests in `layout.test.ts` (explicit positioning
leaves size/relative-offsets unchanged; `clampWindowPosition()`'s own
no-op/top-edge/draggable-edge/degenerate-canvas cases) and 4 new in
`desktop_window_scene.test.ts` (a real drag moves every hit-testable
control by exactly the drag delta; pressing a control dot never starts
a drag even if the pointer moves before release; dragging is a no-op
while maximized and un-maximizing restores the exact pre-maximize
position; `pointerleave` ends an in-progress drag). Live Playwright
verification reconfirmed the honest "no GPU adapter" fallback still
renders with no regressions and no page errors -- the drag gesture's
own real, on-screen feel is, once again, for a real browser with a
real pointer and a real adapter to confirm.

## Canvas: two windows, each resizable from any edge or corner

The desktop showed one window, movable by its title bar but sized only
by the canvas. It now shows two overlapping windows (`DEFAULT_DESKTOP_WINDOWS`
in `desktop_window_scene.ts`), and each can be resized by dragging any of
its four edges or four corners.

**Window state is per window, and the windows are a stack.** Everything
`SceneState` held for the one window -- closed, minimized, maximized,
position -- now lives on each `WindowState`, along with a new `size` and
that window's own text resources. The scene keeps the windows back to
front: the last is drawn on top, hit-tested first and focused. Pressing a
window raises and focuses it; pressing the empty desktop unfocuses every
window, the same rule the single window already followed. Hit targets are
keyed `${windowId}:${control}`, built front to back, and each window ends
its group with a `frame` target covering its whole rect -- so a press
anywhere on a front window can never reach a control of the window behind
it. A closed window leaves a "Reopen <title>" pill in one row across the
middle of the desktop, drawn above every window.

**Each window is drawn as one group, back to front.** The single-window
scene drew every panel, then every line, then every text run. With two
overlapping windows that order would let the back window's text show
through the front window's frosted glass, so each window's panels, lines
and text are now drawn together before the next window's.

**Resizing lives in `layout.ts`, as pure functions.** `resizeEdgeAt()`
finds the edge or corner within `RESIZE_GRAB_PX` (8px) of a frame, inside
or just outside it, corners winning where two edges meet;
`resizeWindowRect()` applies a drag to the frame it started from, moving
only the dragged edges and stopping at `MIN_WINDOW_WIDTH`/`MIN_WINDOW_HEIGHT`
without pushing the opposite edge along; `clampWindowSize()` keeps a size
no larger than the canvas. `computeDesktopWindowLayout()` takes an
optional explicit size, so a window that has none still follows the canvas
exactly as before. Resizing is disabled while a window is minimized (only
its title bar shows) or maximized (it already fills the desktop), and an
edge of a window behind never pokes through a window in front.

**The cursor is the one DOM effect.** The scene exposes `cursor` (a resize
arrow over an edge or corner, `default` elsewhere) and `gpu_canvas_view.ts`
applies it to the canvas after every pointer event -- a cursor can't be
drawn by the GPU. The view also captures the pointer on press, so a fast
drag that leaves the canvas keeps moving or resizing, and sets
`touch-action: none` so a finger drags a window instead of scrolling.

**Each window can start with its own frame.** `DesktopWindowSpec.initial`
gives a window's starting position and size as fractions of the canvas,
resolved once on the first frame and then kept in pixels. A spec without
one behaves exactly like the original window, which is how the existing
single-window tests still run unchanged against a one-window scene.

