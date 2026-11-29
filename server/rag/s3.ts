import { addAbortSignal, type Readable } from "node:stream";
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { DeleteVectorsCommand, PutVectorsCommand, QueryVectorsCommand, S3VectorsClient } from "@aws-sdk/client-s3vectors";
import { awsConfig } from "../aws.ts";

export const VECTOR_INDEX = "chunks";
const VECTORS_PER_CALL = 500;
const DOCS_PER_QUERY = 100;
const TIMEOUT_MS = 20_000;
const TRANSFER_TIMEOUT_MS = 120_000;

export function bucket(): string {
  const name = process.env.RAG_BUCKET;
  if (!name) throw new Error("RAG_BUCKET is not set, lecture material needs it (see docs/rag.md)");
  return name;
}

const testConfig = () =>
  process.env.S3_BASE_URL ? { ...awsConfig(), endpoint: process.env.S3_BASE_URL, credentials: { accessKeyId: "test", secretAccessKey: "test" } } : awsConfig();

let files: S3Client | undefined;
let vectors: S3VectorsClient | undefined;
const s3 = () => (files ??= new S3Client({ ...testConfig(), forcePathStyle: !!process.env.S3_BASE_URL }));
const s3vectors = () => (vectors ??= new S3VectorsClient(testConfig()));

const within = (signal?: AbortSignal, ms = TIMEOUT_MS) => ({ abortSignal: signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms) });
const batches = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
const index = () => ({ vectorBucketName: bucket(), indexName: VECTOR_INDEX });

export const pdfKey = (docId: string) => `${docId}.pdf`;
export const pageKey = (docId: string, page: number) => `${docId}/p${page}.jpg`;

export async function putFile(key: string, body: Uint8Array, contentType: string) {
  await s3().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType }), within(undefined, TRANSFER_TIMEOUT_MS));
}

export async function getFile(key: string, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const limit = within(signal, TRANSFER_TIMEOUT_MS);
    const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }), limit);
    addAbortSignal(limit.abortSignal, res.Body as Readable);
    return new Uint8Array(await res.Body!.transformToByteArray());
  } catch (e) {
    if ((e as Error).name === "NoSuchKey") return null;
    throw e;
  }
}

async function deleteFiles(docId: string) {
  const found = await s3().send(new ListObjectsV2Command({ Bucket: bucket(), Prefix: docId }), within());
  const keys = (found.Contents ?? []).map((o) => ({ Key: o.Key! }));
  if (!keys.length) return;
  const res = await s3().send(new DeleteObjectsCommand({ Bucket: bucket(), Delete: { Objects: keys, Quiet: true } }), within());
  if (res.Errors?.length) throw new Error(`${res.Errors.length} file(s) not deleted: ${res.Errors[0].Message}`);
}

export async function putVectors(docId: string, items: { key: string; vector: number[] }[]) {
  for (const batch of batches(items, VECTORS_PER_CALL))
    await s3vectors().send(new PutVectorsCommand({ ...index(), vectors: batch.map((v) => ({ key: v.key, data: { float32: v.vector }, metadata: { doc_id: docId } })) }), within());
}

async function deleteVectors(keys: string[]) {
  for (const batch of batches(keys, VECTORS_PER_CALL)) await s3vectors().send(new DeleteVectorsCommand({ ...index(), keys: batch }), within());
}

export async function nearest(docIds: string[], q: number[], n: number, signal?: AbortSignal): Promise<{ key: string; score: number }[]> {
  const found = await Promise.all(
    batches(docIds, DOCS_PER_QUERY).map((ids) =>
      s3vectors().send(new QueryVectorsCommand({ ...index(), queryVector: { float32: q }, topK: n, filter: { doc_id: { $in: ids } }, returnDistance: true }), within(signal)),
    ),
  );
  return found
    .flatMap((r) => r.vectors ?? [])
    .map((v) => ({ key: v.key!, score: 1 - v.distance! }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

export async function discard(docIds: string[], vectorKeys: string[]) {
  const results = await Promise.allSettled([deleteVectors(vectorKeys), ...docIds.map(deleteFiles)]);
  for (const r of results) if (r.status === "rejected") console.warn(`[rag] cleaning up S3 failed: ${(r.reason as Error).message}`);
}
