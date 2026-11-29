import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { PollyClient } from "@aws-sdk/client-polly";
import { TranscribeStreamingClient } from "@aws-sdk/client-transcribe-streaming";

export const REGION = process.env.AWS_REGION || "eu-central-1";

function credentials() {
  const accessKeyId = process.env.AMAZON_ACCESS_KEY;
  const secretAccessKey = process.env.AMAZON_ACCESS_SECRET_KEY;
  return accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined;
}

export const awsAuth = () => (credentials() ? "keys" : "chain");

export const awsConfig = () => ({ region: REGION, credentials: credentials(), authSchemePreference: ["sigv4"] });

let bedrock: BedrockRuntimeClient | undefined;
let polly: PollyClient | undefined;
let transcribe: TranscribeStreamingClient | undefined;
export const bedrockClient = () => (bedrock ??= new BedrockRuntimeClient(awsConfig()));
export const pollyClient = () => (polly ??= new PollyClient(awsConfig()));
export const transcribeClient = () => (transcribe ??= new TranscribeStreamingClient(awsConfig()));
