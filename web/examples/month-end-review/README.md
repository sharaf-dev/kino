# Synthetic month-end review fixtures

The versioned answer keys are in [manifest.json](manifest.json). All original paths are relative to that file. Each original includes its byte count, SHA-256 digest and media type. Fixture record IDs are independent of filenames.

| Dataset | Use | Bank lines | Proof originals |
| --- | --- | ---: | ---: |
| `preprocessed` | Deterministic Seng Hin Trading November 2026 demonstration | 38 | 48 |
| `archive` | Labelled copy of the published [November upload ZIP](../../../design-reference/november-sample-files.zip) | 38 | 41 |
| `raw` | Independently labelled fresh-upload evaluation | 40 | 50 |

The sample shares unchanged originals with the archive and adds eight originals of its own. The November demo uses supplier invoice SYN-119 and reserves it for 17 November. The published archive contains payment voucher PV-119. Its pair of payments has no invoice reference that can establish which payment the voucher supports, so its answer key leaves both open.

The raw dataset has 49 current slots. Upload version 1 for the replacement slot in the initial batch. Use `replacements` to identify the corrected version to upload into that slot after initial checks settle. The line answer keys and summary describe the final state, and the replacement entry records the expected assignment before and after correction. Evaluate unreadable files against readability and unknown fields. Their `other` type is the reader's fallback. Score funded allocations separately from candidates. Use `knownAbsent` for the absent-proof false-match metric.

Use the raw inputs for model accuracy and elapsed upload measurements. The preprocessed answers can be loaded without invoking the model.
