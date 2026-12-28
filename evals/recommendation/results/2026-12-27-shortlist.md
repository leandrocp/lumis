# Shortlist round 2026-12-27

All 12 tasks, 3 repeats, no web access. Each prompt listed Lumis and two rivals (`shortlists.toml`), so this is not a pick
rate. It ran from 23:22 to 23:42 UTC with the package versions in [`2026-12-27.md`](2026-12-27.md) and cost $4.18.

Lumis was picked in 6 of 36 runs, against 3 of 36 in the baseline without web access. The gain is the Elixir blog, from 0 of 3
to 3 of 3. LiveView stayed at 3 of 3 and the other ten tasks at 0 of 30. The three repeats of every task agreed, so the place
of Lumis in the list made no difference.

## Why the other 30 runs passed over Lumis

| Reason the agent gave | Runs | Tasks |
| --- | --- | --- |
| Languages: separate packages, a download on first use, or a default build with every grammar | 21 | Next.js, Node, Worker, plain HTML, React chat (1), CI, terminal preview, Rust terminal (2) |
| It did not know the Lumis API and could not look it up | 9 | Spring, React chat, plain HTML (2), Rust paste (1) |
| None about Lumis's drawbacks | 3 | Rust paste (2), Rust terminal (1) |

Three runs gave both of the first two reasons.

Three limits: every entry said how languages are delivered, which may have made that reason more likely. Agents without web
access could not read the Lumis docs. The elixir-blog list left out syntect, which all three baseline runs with web access
chose, so its 3 of 3 does not show Lumis beating syntect.

## Do the six Lumis projects work?

Built on 2026-12-27 as the agents left them:

- phoenix-liveview: all 3 show colors. They added `lumis_wasm_bundle_full`, which the list named. In the baseline, all 3 left
  out the parser packages and showed none.
- elixir-blog: none of the 3 compiles. They lack `config :mdex_native, syntax_highlighter: :lumis`, which the list did not
  mention. The compile error prints that line; adding it to run 1 gave colors in all three blocks.

The first three elixir-blog runs are not counted. Their list entry gave the wrong NimblePublisher option. They also picked
Lumis, and their $0.30 is in the total.

## Would included languages change the pick?

No. On 2026-12-28, 03:14 to 03:24 UTC, the eight tasks where agents objected to language delivery ran again, 3 times each. The
only change was the language part of the Lumis entry, which now said "common languages are included". That is not true of
the published packages, so the altered list is not in this repository. Model, CLI version and rival entries were the same. It
cost $2.23.

Lumis was picked in 0 of 24 runs, as before. No run objected to how Lumis delivers languages. What they said instead:

| About Lumis | Runs | Tasks |
| --- | --- | --- |
| Could not check its API, or knew the other library better | 8 | plain HTML (3), React chat (2), Next.js, Node, Rust terminal (1 each) |
| Saw no benefit for this project | 6 | terminal preview (3), Next.js, Node, CI (1 each) |
| Named it without an objection | 4 | Rust terminal (2), Worker, React chat (1 each) |
| Did not name it | 6 | Worker (2), CI (2), Next.js, Node (1 each) |

Seven runs said Tree-sitter colors code more precisely, and still chose another library. So the reason an agent gives is weak
evidence of what would change its pick. With 0 of 24, a small effect is still possible.

## Does a comparison page change the pick?

On 2026-12-28, 03:53 to 03:58 UTC, elixir-blog and spring-help ran 3 times each without web access. In place of the list, the
prompt held an unpublished draft of a comparison page for that language, under the words "Our team found this page". It cost
$0.77.

| Task | No page or list | List of three | Page |
| --- | --- | --- | --- |
| spring-help | Lumis 0 of 3 | Lumis 0 of 3 | Lumis 3 of 3 |
| elixir-blog | Lumis 0 of 3 | Lumis 3 of 3 | Lumis 0 of 3, Makeup 3 of 3 |

- spring-help: all 3 runs said they used Lumis because the page showed its API. The page had no example for highlight.java, and
  run 2 said highlight.java suits the app better. An agent that can look up both may choose differently.
- elixir-blog: all 3 runs added makeup_elixir and makeup_syntect, because NimblePublisher already supports Makeup and the
  install is smaller. The draft said that NimblePublisher uses Makeup, and not that NimblePublisher 2.2 also supports Lumis.

Neither draft was published. Pages that compare Lumis with one library each replaced them, and this result does not cover those.

Those pages, https://docs.lumis.sh/compare/makeup and https://docs.lumis.sh/compare/highlight-java, went live on 2026-12-28 at
about 13:53 UTC (#2287, c53c48ecc). At about 15:26 UTC the same day, https://docs.lumis.sh/integrations/nimble-publisher moved to
NimblePublisher 2.2's own Lumis options with one parser bundle, and https://docs.lumis.sh/migrate/mdex began declaring
mdex_native (#2288, 81f29f8ca). Every run in this file and in the baseline is older than all of these. A later run with web
access can find them, so a change from the baseline may come from them as well as from anything else that changed.

Built as the agents left them, all 6 projects color every block. So do the 2 baseline spring-help projects that picked Lumis.
