import { HfInference } from "@huggingface/inference";

const HF_MODEL = "sentence-transformers/all-MiniLM-L6-v2";

export async function embed(texts: string[]): Promise<number[][]> {
  const token = process.env.HUGGINGFACE_TOKEN;
  if (!token) {
    throw new Error("HUGGINGFACE_TOKEN environment variable is not set");
  }

  const hf = new HfInference(token);
  const result = await hf.featureExtraction({ model: HF_MODEL, inputs: texts });

  // featureExtraction returns number[][] for batch inputs
  if (!Array.isArray(result) || !Array.isArray(result[0])) {
    throw new Error("Unexpected embedding response shape from HuggingFace");
  }

  return result as number[][];
}

/**
 * Convenience wrapper for embedding a single string.
 */
export async function embedOne(text: string): Promise<number[]> {
  const [embedding] = await embed([text]);
  return embedding;
}
