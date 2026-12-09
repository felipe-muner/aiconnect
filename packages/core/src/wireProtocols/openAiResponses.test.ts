// The Responses protocol as the Vercel AI SDK's openai() models speak it, through the real @ai-sdk/openai. With its
// store option on, the default, the SDK names the text of an earlier answer by an item_reference to its message id
// for a model it does not count as reasoning, such as gpt-4o-mini.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOpenAI } from '@ai-sdk/openai';
import {
  APICallError, convertToModelMessages, defaultSettingsMiddleware, generateText, jsonSchema, readUIMessageStream,
  stepCountIs, streamText, tool, wrapLanguageModel,
} from 'ai';
import type { ModelMessage, UIMessage } from 'ai';
import type { ChatRequest, ChatResponse, ProviderSession, ToolCall } from '../types.ts';
import { createWalletFetch } from './walletFetch.ts';

interface Reply {
  texts: string[];
  response?: ChatResponse;
  toolCalls?: ToolCall[];
}

const USAGE = { inputTokens: 12, outputTokens: 5, cachedInputTokens: 2 };
const MODEL = 'gpt-4o-mini';

function textReply(text: string, toolCalls?: ToolCall[]): Reply {
  const message = { role: 'assistant' as const, content: text, toolCalls };
  const finishReason = toolCalls ? 'toolCalls' as const : 'stop' as const;
  return { texts: [text], response: { message, finishReason, model: 'claude-sonnet-5-5', usage: USAGE } };
}

// An answer that streams its texts and stays open until the SDK stops it.
function cutReply(...texts: string[]): Reply {
  return { texts };
}

function hang(signal?: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
}

// A wallet behind one AiConnect fetch that answers each chat with the next scripted reply. It records what the wallet
// was asked and the input items the SDK sent, so a test can tell that the SDK named an answer by reference.
function scriptedWallet(...replies: Reply[]) {
  const requests: ChatRequest[] = [];
  const inputs: { type?: string }[][] = [];
  const session: ProviderSession = {
    providerId: 'aiwallet',
    model: '',
    chat: async (request) => {
      requests.push(request);
      const reply = replies.shift()!;
      request.onStart?.({ providerName: 'Claude', model: 'claude-sonnet-5-5' });
      reply.texts.forEach((text) => request.onText?.(text));
      return reply.response ?? hang(request.signal);
    },
  };
  const walletFetch = createWalletFetch(async () => session);
  const fetch: typeof walletFetch = async (input, init) => {
    inputs.push(JSON.parse(String(init?.body)).input);
    return walletFetch(input, init);
  };
  return { requests, inputs, openai: createOpenAI({ apiKey: 'aiwallet', fetch }) };
}

const weatherCall: ToolCall = { id: 'call_1', name: 'weather', arguments: { city: 'Paris' } };

const weather = tool({
  description: 'Weather of a city',
  inputSchema: jsonSchema<{ city: string }>({ type: 'object', properties: { city: { type: 'string' } } }),
  execute: async ({ city }) => `22 degrees in ${city}`,
});

function referenced(inputs: { type?: string }[]): number {
  return inputs.filter((item) => item.type === 'item_reference').length;
}

async function firstExchange(wallet: ReturnType<typeof scriptedWallet>): Promise<ModelMessage[]> {
  const first = await generateText({ model: wallet.openai(MODEL), prompt: 'Hi', maxRetries: 0 });
  return [{ role: 'user', content: 'Hi' }, ...first.response.messages, { role: 'user', content: 'Where is Paris?' }];
}

test('the Vercel AI SDK asks a second question with gpt-4o-mini, naming the first answer by reference', async () => {
  const wallet = scriptedWallet(textReply('Hello there'), textReply('Paris is in France'));
  const messages = await firstExchange(wallet);
  const second = await generateText({ model: wallet.openai(MODEL), messages, maxRetries: 0 });
  assert.equal(second.text, 'Paris is in France');
  assert.equal(referenced(wallet.inputs[1]), 1);
  assert.deepEqual(wallet.requests[1].messages, [
    { role: 'user', content: 'Hi' },
    { role: 'assistant', content: 'Hello there' },
    { role: 'user', content: 'Where is Paris?' },
  ]);
});

// What useChat holds after Stop: the message read from the UI stream, whose text part keeps the message id.
async function stoppedAnswer(wallet: ReturnType<typeof scriptedWallet>): Promise<UIMessage> {
  const controller = new AbortController();
  const result = streamText({ model: wallet.openai(MODEL), prompt: 'A story', abortSignal: controller.signal });
  let last: UIMessage | undefined;
  for await (const message of readUIMessageStream({ stream: result.toUIMessageStream() })) {
    last = message;
    if (message.parts.some((part) => part.type === 'text' && part.text === 'Once upon a time')) {
      controller.abort();
    }
  }
  return last!;
}

test('a question asked after Stop names the answer cut short, which the fetch kept as it streamed', async () => {
  const wallet = scriptedWallet(cutReply('Once upon', ' a time'), textReply('The end'));
  const stopped = await stoppedAnswer(wallet);
  const messages = await convertToModelMessages([
    { role: 'user', parts: [{ type: 'text', text: 'A story' }] },
    stopped,
    { role: 'user', parts: [{ type: 'text', text: 'Finish it' }] },
  ]);
  const next = await generateText({ model: wallet.openai(MODEL), messages, maxRetries: 0 });
  assert.equal(next.text, 'The end');
  assert.equal(referenced(wallet.inputs[1]), 1);
  assert.deepEqual(wallet.requests[1].messages[1], { role: 'assistant', content: 'Once upon a time' });
  assert.equal(wallet.requests[0].signal?.aborted, true);
});

test('a tool loop keeps the text the model wrote before its tool call', async () => {
  const wallet = scriptedWallet(textReply('Let me check.', [weatherCall]), textReply('It is sunny in Paris'));
  const result = streamText({
    model: wallet.openai(MODEL), prompt: 'Weather?', tools: { weather }, stopWhen: stepCountIs(3), maxRetries: 0,
  });
  assert.equal(await result.text, 'It is sunny in Paris');
  assert.equal(referenced(wallet.inputs[1]), 1);
  assert.deepEqual(wallet.requests[1].messages.slice(1), [
    { role: 'assistant', content: 'Let me check.', toolCalls: [weatherCall] },
    { role: 'tool', toolCallId: 'call_1', name: 'weather', content: '22 degrees in Paris' },
  ]);
});

test('a chat restored after a reload is refused unless the site sets store: false', async () => {
  const messages = await firstExchange(scriptedWallet(textReply('Hello there')));
  // A new page: a new AiConnect, whose fetch never saw the first answer.
  const reloaded = scriptedWallet(textReply('Paris is in France'));
  await assert.rejects(
    generateText({ model: reloaded.openai(MODEL), messages, maxRetries: 0 }),
    (error) => APICallError.isInstance(error) && error.statusCode === 400
      && /item_reference to msg_.*providerOptions: \{ openai: \{ store: false \} \}/.test(error.message),
  );
  const model = wrapLanguageModel({
    model: reloaded.openai(MODEL),
    middleware: defaultSettingsMiddleware({ settings: { providerOptions: { openai: { store: false } } } }),
  });
  const answered = await generateText({ model, messages, maxRetries: 0 });
  assert.equal(answered.text, 'Paris is in France');
  assert.equal(referenced(reloaded.inputs[1]), 0);
  assert.deepEqual(reloaded.requests[0].messages[1], { role: 'assistant', content: 'Hello there' });
});

test('a conversation stored by the provider is refused, as previous_response_id is', async () => {
  const wallet = scriptedWallet();
  for (const openai of [{ conversation: 'conv_1' }, { previousResponseId: 'resp_1' }]) {
    await assert.rejects(
      generateText({ model: wallet.openai(MODEL), prompt: 'Hi', providerOptions: { openai }, maxRetries: 0 }),
      (error) => APICallError.isInstance(error) && error.statusCode === 400 && /AI Wallet keeps none/.test(error.message),
    );
  }
  assert.equal(wallet.requests.length, 0);
});

test('the fetch keeps the 256 messages it last wrote or read', async () => {
  const wallet = scriptedWallet(...Array.from({ length: 258 }, (_, index) => textReply(`Answer ${index}`)));
  const answers = [];
  for (let index = 0; index < 257; index += 1) {
    answers.push(await generateText({ model: wallet.openai(MODEL), prompt: 'Hi', maxRetries: 0 }));
  }
  const ask = (index: number) => generateText({
    model: wallet.openai(MODEL),
    messages: [...answers[index].response.messages, { role: 'user', content: 'And?' }],
    maxRetries: 0,
  });
  await assert.rejects(ask(0), (error) => APICallError.isInstance(error) && error.statusCode === 400);
  assert.equal((await ask(1)).text, 'Answer 257');
});
