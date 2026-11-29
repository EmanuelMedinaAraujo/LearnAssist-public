# Lecture material (RAG)

Students upload their lecture slides, scripts and notes into course folders. In every turn the
tutor gets the passages from the chosen folder that fit what the student just said, and when one slide clearly
fits, the student gets a card under the reply that opens that page in a large viewer.

## How it works

```
upload ─► S3: <id>.pdf
       ─► text per page (pdf.js) ─► chunks
       ─► pages with little or no text layer (figure slides, scanned or handwritten notes, photos): render JPEG (S3: <id>/p<page>.jpg) ─►
          Nova reads the page (READ_MODEL): heading, every word in reading order, formulas as plain text, and a
          description of any drawing; the transcription becomes the page text, the page image is kept
       ─► Nova describes every slide (8 per call, sees all slide titles of the document): what it teaches in
          plain words + three questions a student might ask, in English and the slide's language
       ─► Cohere Embed v4 (text, description, and the image for scanned / figure pages) ─► S3 Vectors
       ─► folders, documents, slide text and descriptions ─► data/library.db (node:sqlite)

change ─► (3 s quiet) ─► Nova writes the folder's subtitle from its slide titles ─► then the parent's (from its
          subfolders' subtitles)

turn   ─► transcript ─► embed it ─► S3 Vectors: 20 nearest chunks in the folder subtree ─► Cohere Rerank 3.5 ─► top 3
       ─► passages with rerank score ≥ RAG_MIN_SCORE (0.15) ─► tutor prompt (+ the page image for a scan / figure)
       ─► best passage with score ≥ RAG_SHOW_SCORE (0.5) ─► "sources" event ─► card under the reply bubble
          ─► tap ─► GET /api/documents/:id/file ─► that page of the original PDF in a large viewer
```

- **Folders.** A course is a top-level folder, folders nest (Numerik › Übungen). The open-book button in the toolbar
  opens a small Files-style browser: new course / folder, rename, delete with confirmation, upload several PDFs at
  once, and "Use this folder for the tutor" (per device, subfolders included; with a single course and no choice
  the app uses it). Turns send that folder's id once it has documents: voice turns in the `end` context of
  `/api/listen`, typed turns in `/api/turn`. All folders are shared by everyone with the site password.
- **Retrieval** starts together with the tutor call (also the speculative one that starts while the decision model
  is still deciding) and ends with it: a NO from the decision model or an interruption cancels the search. It
  never holds up or fails a turn: after `RAG_BUDGET_MS` (2.5 s; a search normally takes 0.3–0.6 s), on an error or
  with nothing fitting, the tutor answers without lecture material. After a timeout or an error the prompt says the
  slides could not be searched, not that they do not cover the question.
- **Long-task tutor.** With the stronger-tutor setting on, a very long handwritten task is answered by Claude Sonnet,
  which only selects app-written replies. It gets no passages; the source card is still shown.
- **Which passages.** Passages under `RAG_MIN_SCORE` stay out of the prompt (an unrelated slide only distracts the
  tutor). The best one is shown to the student when it clearly fits (`RAG_SHOW_SCORE`), or as soon as it fits at
  all when the student asks for their material ("zeig mir die Folie", "show me the slide", "Skript",
  "Vorlesung"). If the reranker fails, all passages go to the prompt in vector order and nothing is shown.
- **The tutor's prompt.** Whenever a folder is chosen, the prompt says the student's slides are connected and that
  the tutor can read the passages, also when nothing fits, so it never claims it cannot read or show them. The
  shown passage is marked ★; the tutor may point to it ("slide 2 of your lecture, linked below", never by file name,
  because the reply is read aloud) once it asks
  about the idea behind a step, not on the first hint about where to look.
- **Handwritten and scanned material** becomes searchable like slides through the page reading above; when such a
  page is retrieved, the tutor also gets the page image.
- **Slide descriptions** bridge the gap between how students ask ("where does the U-shaped graph turn around")
  and how slides are written ("vertex of a parabola", or only formulas). They are embedded and reranked with the
  slide but never shown as slide text: the tutor and the source card get the slide's own words. Uploads made before
  this get their descriptions in the background at server start (each chunk once).
- **Upgrading** from the disk-only version: its `data/rag.db` and `data/files/` are not read any more. Delete them
  and upload again.
- **Logs.** Each turn with a folder logs one line, e.g. `[rag] "zeig mir die Folie zur Konditionszahl": top
  4_Fehleranalyse.pdf#3 0.28 → 1 in the prompt, showing 4_Fehleranalyse.pdf#3 (520 ms)`. No line means the turn
  carried no folder.

## Design decisions, measured

All on the generated corpus in `bench/corpus` (slide decks in English and German, a dense script, figure slides,
handwritten scans; questions phrased like students, with known answer pages). R@k: the answer page is among the
first k results.

| Configuration (88 questions, before the handwritten set) | R@1 | R@3 |
|---|---|---|
| BM25 (keywords) only | 48% | 52% |
| vector only (Cohere Embed v4) | 77–78% | 92–93% |
| vector + BM25 fused (RRF) | 64% | 80% |
| vector + BM25 + Cohere Rerank, without figure captions | 70% | 89% |
| vector + BM25 + Cohere Rerank | 78–80% | 92–93% |
| **vector + Cohere Rerank** | 80–82% | 94–95% |
| **vector + Cohere Rerank + slide descriptions** (current) | **86%** | 94–97% |

- Keyword search fails on paraphrases, formulas and German questions, and fusing it in drags good vector rankings
  down, so there is none.
- The reranker only sees text: without a description of a figure, figure slides drop to 44% R@3.
- Slide descriptions reliably put the right slide first (what the source card shows); whether it makes the top 3
  stays within run-to-run noise. They make uploads ~3.5× slower (78 pages: ~15 s → ~50 s), search time is unchanged.
- With the 17 handwritten questions (105 in total): R@1 85%, R@3 95%; handwritten alone R@3 94% (16 of 17). The
  synthetic handwriting is tidier than most real handwriting, which is not measured yet.
- Search takes ~450 ms (p50), 550–700 ms (p95): embedding ~170 ms, S3 Vectors ~90 ms, rerank ~160 ms, plus ~55 ms to
  fetch page images when a hit is a scan or figure (measured from a laptop, not from inside AWS).
- **S3 Vectors vs. an exact scan** (the earlier in-memory cosine search), 123 vectors and 105 questions, three
  uploads: R@1 and R@3 always identical. S3 Vectors searches approximately, so the 20th candidate is now and then a
  different one (99.8–100% of the exact top 20), and the top 3 after rerank matched in 103–105 of 105 questions. Not
  measured on a large library.
- Two uploads of the same PDFs do not score the same, because Nova writes the descriptions anew: R@1 82–87%,
  R@3 93–95% over the runs so far, figure questions vary the most.
- The thresholds 0.15 / 0.5 are first estimates from the scores seen so far (a fitting slide ~0.6–0.8, a related
  one ~0.3–0.5, unrelated < 0.1).

## Code

| File | What |
|---|---|
| `server/rag/chunk.ts` | pdf.js text per page, chunking |
| `server/rag/bedrock.ts` | the Bedrock calls through the SDK client in `server/aws.ts`: embed, rerank, read a page, describe slides, folder subtitle |
| `server/rag/store.ts` | SQLite (folders, documents, chunk text and descriptions) |
| `server/rag/s3.ts` | S3 (PDFs, page images) and S3 Vectors (embeddings: write, delete, nearest among given documents) |
| `server/rag/folders.ts` | the tree (create, rename, delete with everything below), library listing, AI subtitles |
| `server/rag/ingest.ts` | upload into a folder → index; delete a document; background descriptions for older uploads |
| `server/rag/search.ts` | `searchFolder(folderId, query, k)` over the folder and its subfolders |
| `server/pipeline.ts` | `retrieve()` and `pickPassages()`, started with the tutor call; `Deps.retrieve` for tests |
| `server/index.ts` | `GET /api/library`, `POST/PATCH/DELETE /api/folders[/:id]`, `POST /api/folders/:id/documents`, `GET /api/documents/:id/file`, `DELETE /api/documents/:id`, `POST /api/folders/:id/search` |
| `src/components/LibraryPanel.tsx`, `src/library.ts` | the folder browser |
| `src/components/SourceViewer.tsx`, `SourceChip` in `chrome/parts.tsx` | the source card under the reply bubble and the page viewer |

```bash
curl -X POST -H 'content-type: application/json' -d '{"name":"Numerik"}' http://localhost:8787/api/folders   # → {"id": …}
curl -X POST --data-binary @"Lecture 3.pdf" -H 'content-type: application/pdf' \
  "http://localhost:8787/api/folders/<id>/documents?name=Lecture%203.pdf"
curl -X POST -H 'content-type: application/json' -d '{"query":"why does the sign flip"}' \
  http://localhost:8787/api/folders/<id>/search
curl http://localhost:8787/api/library
npm test                 # tests/rag.test.ts against a fake Bedrock and a fake S3 (free)
npx tsx bench/eval.ts    # live accuracy + latency on bench/corpus (spends credits)
```

Settings: `RAG_BUCKET` (required, see below), `RAG_DATA_DIR` (default `data/`, gitignored), `RAG_MIN_SCORE`, `RAG_SHOW_SCORE`, `RAG_BUDGET_MS`,
`RAG_CONTEXT=0` (no slide descriptions), `READ_MODEL`, `RAG_SUMMARY_DELAY_MS` (default 3000).

Uploads: the request blocks until the document is indexed (a few seconds per deck, longer for many scanned pages).
The response is streamed: a space every 10 s keeps proxies with an idle timeout (the AWS load balancer closes
connections after 60 s of silence) from cutting it, then the JSON result, or `{"error", "status"}` if indexing
failed (a failed upload is removed from S3 again).

Limits: 50 MB, 500 pages and 150 scanned or figure pages per PDF, and images over 40 megapixels inside a page are
left out. The server indexes one upload at a time; further uploads wait in line
(an upload that is still not done after 15 minutes stops holding the line). Indexing runs on the server's main
thread and yields between pages, so a very dense page can still delay other requests for a moment.

Scans stored as fax, JBIG2 or JPEG 2000 images need pdf.js's WebAssembly decoders: the server reads them from
`node_modules/pdfjs-dist/wasm/` and serves them to the browser under `/pdfjs/wasm/`.

## Storage

| What | Where |
|---|---|
| original PDFs, images of scanned / figure pages | S3 bucket `RAG_BUCKET` |
| embeddings (1024 dimensions, cosine), tagged with their document id | S3 Vectors: vector bucket `RAG_BUCKET`, index `chunks` |
| folder tree, documents, slide text and descriptions | `data/library.db` on the server |

Create a private S3 bucket and an S3 Vectors bucket with the same name in your AWS account. Enable all four S3 Block Public Access settings for the file bucket. Create an S3 Vectors index named `chunks` with the `float32` data type, 1024 dimensions, and cosine distance. Set `AWS_REGION` to their region and put the shared bucket name in `RAG_BUCKET` in your server environment.

Scope the server's AWS identity to these resources. The file bucket needs `s3:ListBucket` and its objects need `s3:GetObject`, `s3:PutObject`, and `s3:DeleteObject`. The vector index needs `s3vectors:PutVectors`, `s3vectors:QueryVectors`, `s3vectors:GetVectors`, and `s3vectors:DeleteVectors`. Bedrock also needs to allow the configured Cohere Embed, Cohere Rerank, and Nova Pro models. You can use the worksheet and tutor features without configuring lecture storage.

A search filters on the ids of the documents in the folder and its subfolders, one S3 Vectors query per 100
documents (the filter limit), in parallel. Vectors of deleted or replaced documents are therefore never searched,
even if removing them failed. A page image is left out of a turn when it takes longer than 1 s, or longer than what
is left of `RAG_BUDGET_MS`.

## Hosting

Keep `RAG_DATA_DIR` on persistent storage and back it up. If the local database is lost or replaced, the app loses the links to previously uploaded PDFs and vectors even though the objects remain in AWS. Apply any retention policy with both storage backends and the database in mind.

The app uses one shared library. Everyone with the site password can see, change, and delete every folder. Self-host it for a trusted group, with a dedicated pair of buckets for each deployment.
