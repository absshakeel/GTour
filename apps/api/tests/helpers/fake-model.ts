/**
 * Fake model harness for the tourism assistant tests.
 *
 * The real provider is never contacted. A `LanguageModel` stub is injected
 * through `setModelForTesting`, which is the same seam production code uses to
 * swap providers, so the tests exercise the real SDK tool loop and the real
 * SSE framing rather than a hand-written imitation of them.
 *
 * The stream-part type is derived from `LanguageModel` instead of being
 * imported from `@ai-sdk/provider`, because that package is only reachable as a
 * transitive dependency and importing it directly would couple the tests to a
 * hoisting layout that pnpm does not guarantee.
 */
import type { LanguageModel } from 'ai';

type V3Model = Extract<LanguageModel, { specificationVersion: 'v3' }>;
type StreamBody = Awaited<ReturnType<V3Model['doStream']>>['stream'];
type StreamPart = StreamBody extends ReadableStream<infer Part> ? Part : never;

export interface FakeToolCall {
  toolName: string;
  input: unknown;
}

/** Minimal usage block the SDK's finish accounting requires. */
const USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

/**
 * A scripted model. Each step of the script is one assistant turn; a step that
 * requests tools is followed by the SDK executing them and calling the model
 * again, which is exactly the loop the production adapter relies on.
 */
export function fakeModel(script: FakeToolCall[][]): LanguageModel {
  let step = 0;

  return {
    specificationVersion: 'v3',
    provider: 'fake-provider',
    modelId: 'fake-model',
    supportedUrls: {},
    doGenerate: async () => {
      throw new Error('fakeModel: doGenerate is not used by the assistant');
    },
    doStream: async () => {
      const calls = script[step] ?? [];
      step += 1;

      const parts: StreamPart[] = [{ type: 'stream-start', warnings: [] }];

      calls.forEach((call, index) => {
        // The provider protocol carries tool arguments as a JSON string.
        parts.push({
          type: 'tool-call',
          toolCallId: `call-${step}-${index}`,
          toolName: call.toolName,
          input: JSON.stringify(call.input),
        });
      });

      parts.push({
        type: 'finish',
        finishReason: { unified: calls.length > 0 ? 'tool-calls' : 'stop', raw: undefined },
        usage: USAGE,
      });

      return {
        stream: new ReadableStream<StreamPart>({
          start: (controller) => {
            for (const part of parts) controller.enqueue(part);
            controller.close();
          },
        }),
      };
    },
  };
}

/**
 * A model that accepts the call and then never answers, standing in for a
 * stalled provider. The stream only settles when the caller aborts, which is
 * what lets a test drive the assistant's own timeout budget.
 */
export function hangingModel(): LanguageModel {
  return {
    specificationVersion: 'v3',
    provider: 'fake-provider',
    modelId: 'fake-model',
    supportedUrls: {},
    doGenerate: () => new Promise(() => {}),
    doStream: async (options) => ({
      stream: new ReadableStream<StreamPart>({
        start: (controller) => {
          options.abortSignal?.addEventListener('abort', () => {
            controller.error(new Error('The operation was aborted'));
          });
        },
      }),
    }),
  };
}

/** A model whose stream fails immediately, standing in for an outage or bad key. */
export function failingModel(error: Error): LanguageModel {
  return {
    specificationVersion: 'v3',
    provider: 'fake-provider',
    modelId: 'fake-model',
    supportedUrls: {},
    doGenerate: async () => {
      throw error;
    },
    doStream: async () => {
      throw error;
    },
  };
}
