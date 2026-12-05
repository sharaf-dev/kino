# Month-end review evaluation

Run this configuration from `web/` with Promptfoo 0.127.0 and a supported Node.js version (22.22.2+, 24.15.0+, or 26+). Point `KINO_EVAL_ADAPTER` at a Node-loadable module that default-exports a `reader`, a `matcher`, or both using the production [review ports](../../src/review/contract.ts). The adapter should construct the production implementations using the same configuration as the Worker. Supply the API key through the environment when evaluating live extraction.

```sh
KINO_EVAL_ADAPTER=/absolute/path/to/adapter.mjs \
  PROMPTFOO_DISABLE_TELEMETRY=1 npx --yes promptfoo@0.127.0 eval \
  --config evals/month-end-review/promptfooconfig.yaml --no-cache \
  --output /tmp/kino-month-end-review.json
```

The default input is the 40-line, 50-original raw [fixture manifest](../../examples/month-end-review/manifest.json). The configuration selects the dataset and `KINO_EVAL_MANIFEST` can point to an alternate version-1 labelled manifest. Use synthetic originals. When reading files, the provider validates the byte count and SHA-256 before sending the original to the production reader.

- Supply `reader` alone to evaluate document types, extracted values, readability and confidence ranges. The report includes per-file discrepancies and observed model, prompt and schema versions.
- Supply `matcher` alone to evaluate the production matcher with labelled readings. Readable files are offered to the matcher by default. Supply `prepareMatchProofs` to run production eligibility on the labelled readings before matching. The final match includes only the latest version of each slot. The statement rows and confirmed manual links come from the answer key.
- Supply both ports and `prepareMatchProofs({ scope, proofs })` for a combined run. Wrap the production eligibility step in that function. It receives current proof IDs, digests and actual readings, including `null` on failed reads, and returns the production match inputs. This run grades the effects of extraction and eligibility on the assignment.

The grading report includes exact assignments by line, including proof state, file-version IDs and sen amounts. It also records absent-proof false matches, discrepancies by planted warning code, and falsely flagged clean lines. Passing requires at least 90% classifications and assignments for the respective port, zero absent-proof lines marked Matched, every expected warning detected, and at most two flagged clean lines. The JSON evidence includes synthetic extracted fields and version identifiers. Keep credentials in the environment and keep evidence outside the source tree.
