import assert from "node:assert/strict";
import { test } from "node:test";

import type { ModelInvocationRecord, ModelRequest } from "../../core/model/contracts.js";
import { ModelGatewayError } from "../../core/model/errors.js";
import { RestaurantSemanticInterpreter } from "../../domains/restaurant/semantic-interpreter.js";
import {
  RESTAURANT_SEMANTIC_PROPOSAL_JSON_SCHEMA,
  RESTAURANT_SEMANTIC_PROPOSAL_SCHEMA,
} from "../../domains/restaurant/semantic-proposal.js";
import { DeepSeekModelGateway } from "./deepseek-model-gateway.js";
import { BROWSER_ACTION_DECISION_SCHEMA, BROWSER_ACTION_DECISION_STRICT_WIRE_JSON_SCHEMA } from "../browser/browser-action-decision.js";

function assertEveryStrictObjectRequiresEveryProperty(value: unknown, path = "$"): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertEveryStrictObjectRequiresEveryProperty(item, `${path}[${index}]`));
    return;
  }
  if (typeof value !== "object" || value === null) return;
  const record = value as Record<string, unknown>;
  if (record.properties && typeof record.properties === "object" && !Array.isArray(record.properties)) {
    assert.ok(Array.isArray(record.required), `${path}.required must exist for a strict object`);
    assert.deepEqual(
      [...Object.keys(record.properties as Record<string, unknown>)].sort(),
      [...(record.required as unknown[])].map(String).sort(),
      `${path}.required must list every property`,
    );
  }
  for (const [key, nested] of Object.entries(record)) {
    assertEveryStrictObjectRequiresEveryProperty(nested, `${path}.${key}`);
  }
}

const request: ModelRequest = {
  taskId: "task-intent-001",
  purpose: "restaurant_semantic_interpret",
  promptVersion: "v1",
  messages: [
    { role: "system", content: "Return JSON only." },
    { role: "user", content: "Tonight at 7pm in Shinjuku for two." },
  ],
  responseFormat: "JSON_SCHEMA",
  outputSchema: {
    name: "restaurant_semantic_proposal",
    version: "1",
    jsonSchema: {
      type: "object",
      properties: { schemaVersion: { type: "string", enum: ["1"] } },
      required: ["schemaVersion"],
      additionalProperties: false,
    },
  },
  timeoutMs: 100,
  fallback: "STRUCTURED_FORM",
  maxOutputTokens: 256,
  temperature: 0,
  thinking: "disabled",
};

test("DeepSeek gateway sends the complete schema through strict structured output and records redacted metadata", async () => {
  let capturedInput: RequestInfo | URL | undefined;
  let capturedInit: RequestInit | undefined;
  const records: ModelInvocationRecord[] = [];
  const gateway = new DeepSeekModelGateway({
    apiKey: "test-key",
    model: "deepseek-v4-flash",
    now: (() => {
      let current = 100;
      return () => current++;
    })(),
    observer: {
      observe: (record) => {
        records.push(record);
      },
    },
    fetchImplementation: async (input, init) => {
      capturedInput = input;
      capturedInit = init;
      return new Response(
        JSON.stringify({
          id: "chatcmpl-123",
          model: "deepseek-v4-flash",
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                content: null,
                tool_calls: [
                  {
                    id: "call-1",
                    type: "function",
                    function: {
                      name: "restaurant_semantic_proposal",
                      arguments: '{"schemaVersion":"1"}',
                    },
                  },
                ],
              },
            },
          ],
          usage: {
            prompt_tokens: 12,
            completion_tokens: 8,
            total_tokens: 20,
            completion_tokens_details: { reasoning_tokens: 3 },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  });

  const result = await gateway.complete(request);

  assert.equal(capturedInput, "https://api.deepseek.com/beta/chat/completions");
  assert.equal(new Headers(capturedInit?.headers).get("Authorization"), "Bearer test-key");
  const body = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
  assert.deepEqual(body, {
    model: "deepseek-v4-flash",
    messages: request.messages,
    tools: [
      {
        type: "function",
        function: {
          name: "restaurant_semantic_proposal",
          description: "Return restaurant_semantic_proposal schema 1",
          strict: true,
          parameters: request.outputSchema.jsonSchema,
        },
      },
    ],
    tool_choice: {
      type: "function",
      function: { name: "restaurant_semantic_proposal" },
    },
    stream: false,
    max_tokens: 256,
    temperature: 0,
    thinking: { type: "disabled" },
  });
  assert.equal("taskId" in body, false);
  assert.equal(result.provider, "DEEPSEEK");
  assert.equal(result.outputText, '{"schemaVersion":"1"}');
  assert.equal(result.finishReason, "TOOL_CALLS");
  assert.deepEqual(result.usage, {
    inputTokens: 12,
    outputTokens: 8,
    totalTokens: 20,
    reasoningTokens: 3,
  });
  assert.equal(records.length, 1);
  assert.deepEqual(records[0], {
    invocationId: result.invocationId,
    taskId: "task-intent-001",
    purpose: "restaurant_semantic_interpret",
    promptVersion: "v1",
    fallback: "STRUCTURED_FORM",
    provider: "DEEPSEEK",
    model: "deepseek-v4-flash",
    responseFormat: "JSON_SCHEMA",
    outputSchema: { name: "restaurant_semantic_proposal", version: "1" },
    outcome: "SUCCEEDED",
    latencyMs: 1,
    providerStatus: 200,
    usage: result.usage,
    providerRequestId: "chatcmpl-123",
  });
  assert.equal(JSON.stringify(records[0]).includes("Return JSON only."), false);
  assert.equal(JSON.stringify(records[0]).includes("Tonight at 7pm"), false);
  assert.equal(JSON.stringify(records[0]).includes("partySize"), false);
});

test("DeepSeek gateway sends the actual restaurant strict schema with every object property required", async () => {
  let capturedBody: Record<string, unknown> | undefined;
  const gateway = new DeepSeekModelGateway({
    apiKey: "test-key",
    model: "deepseek-v4-flash",
    fetchImplementation: async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        model: "deepseek-v4-flash",
        choices: [{
          finish_reason: "tool_calls",
          message: { tool_calls: [{ type: "function", function: { name: "restaurant-semantic-proposal", arguments: '{"schemaVersion":"4","facts":[]}' } }] },
        }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });

  await gateway.complete({
    ...request,
    outputSchema: { ...RESTAURANT_SEMANTIC_PROPOSAL_SCHEMA, jsonSchema: RESTAURANT_SEMANTIC_PROPOSAL_JSON_SCHEMA },
  });

  const tools = capturedBody?.tools as Array<{ function?: { parameters?: unknown } }> | undefined;
  assert.equal(tools?.length, 1);
  assertEveryStrictObjectRequiresEveryProperty(tools?.[0]?.function?.parameters);
});

test("DeepSeek gateway transmits a provider-valid strict browser action schema", async () => {
  let capturedBody: { tools: Array<{ function: { strict: boolean; parameters: unknown } }> } | undefined;
  const gateway = new DeepSeekModelGateway({
    apiKey: "test-key", model: "deepseek-v4-flash",
    fetchImplementation: async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ model: "deepseek-v4-flash", choices: [{
        finish_reason: "tool_calls", message: { tool_calls: [{ type: "function", function: {
          name: BROWSER_ACTION_DECISION_SCHEMA.name,
          arguments: JSON.stringify({ action: "COMPLETE", targetRef: "", valueGroupRef: "", authoritativeField: "NONE", requestedState: "NONE", reason: "Read complete." }),
        } }] },
      }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  const result = await gateway.complete({ ...request, purpose: "browser_read_decide",
    outputSchema: { ...BROWSER_ACTION_DECISION_SCHEMA, jsonSchema: BROWSER_ACTION_DECISION_STRICT_WIRE_JSON_SCHEMA },
  });
  const fn = capturedBody?.tools[0]?.function;
  assert.ok(fn, "the serialized structured request contains its function contract");
  assert.equal(fn.strict, true);
  // Apply the independent provider contract to the actual serialized request.
  assertEveryStrictObjectRequiresEveryProperty(fn.parameters);
  assert.equal(JSON.parse(result.outputText).valueGroupRef, "", "non-advance actions carry an inert empty value scope");
});

test("DeepSeek gateway fails closed when server configuration is incomplete", () => {
  assert.throws(
    () => DeepSeekModelGateway.fromEnvironment({ DEEPSEEK_API_KEY: "configured" }),
    (error: unknown) =>
      error instanceof ModelGatewayError && error.code === "CONFIGURATION" && !error.retryable,
  );
});

test("DeepSeek gateway classifies provider rejection without exposing response body", async () => {
  const records: ModelInvocationRecord[] = [];
  const gateway = new DeepSeekModelGateway({
    apiKey: "test-key",
    model: "deepseek-v4-flash",
    observer: {
      observe: (record) => {
        records.push(record);
      },
    },
    fetchImplementation: async () =>
      new Response(JSON.stringify({ error: { code: "rate_limit", type: "invalid_request", message: "Bearer sk_secret-token must not be retained" } }), {
        status: 429, headers: { "x-request-id": "provider-request-123" },
      }),
  });

  await assert.rejects(
    () => gateway.complete(request),
    (error: unknown) =>
      error instanceof ModelGatewayError &&
      error.code === "PROVIDER_RATE_LIMITED" &&
      error.retryable &&
      error.providerStatus === 429 &&
      error.providerRequestId === "provider-request-123" &&
      error.providerError?.code === "rate_limit" &&
      error.providerError?.type === "invalid_request" &&
      error.providerError?.message === "[redacted] must not be retained" &&
      !error.message.includes("sk_secret-token"),
  );
  assert.equal(records.length, 1);
  assert.equal(records[0]?.outcome, "FAILED");
  assert.equal(records[0]?.errorCode, "PROVIDER_RATE_LIMITED");
  assert.equal(records[0]?.providerStatus, 429);
  assert.equal(records[0]?.providerRequestId, "provider-request-123");
  assert.deepEqual(records[0]?.providerError, {
    code: "rate_limit", type: "invalid_request", message: "[redacted] must not be retained",
  });
});

test("DeepSeek gateway turns an aborted bounded request into a timeout", async () => {
  const gateway = new DeepSeekModelGateway({
    apiKey: "test-key",
    model: "deepseek-v4-flash",
    fetchImplementation: async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("request aborted")));
      }),
  });

  await assert.rejects(
    () => gateway.complete({ ...request, timeoutMs: 1 }),
    (error: unknown) =>
      error instanceof ModelGatewayError && error.code === "TIMEOUT" && error.retryable,
  );
});

test("DeepSeek gateway rejects a malformed provider completion before it reaches a Domain parser", async () => {
  const gateway = new DeepSeekModelGateway({
    apiKey: "test-key",
    model: "deepseek-v4-flash",
    fetchImplementation: async () =>
      new Response(JSON.stringify({ model: "deepseek-v4-flash", choices: [] }), { status: 200 }),
  });

  await assert.rejects(
    () => gateway.complete(request),
    (error: unknown) =>
      error instanceof ModelGatewayError && error.code === "MALFORMED_RESPONSE" && !error.retryable,
  );
});

test("DeepSeek gateway records only the safe structured-output shape when a tool call is absent", async () => {
  const records: ModelInvocationRecord[] = [];
  const gateway = new DeepSeekModelGateway({
    apiKey: "test-key",
    model: "deepseek-v4-flash",
    observer: { observe: (record) => { records.push(record); } },
    fetchImplementation: async () =>
      new Response(JSON.stringify({
        model: "deepseek-v4-flash",
        choices: [{ finish_reason: "stop", message: { content: '{"secret":"must-not-log"}' } }],
      }), { status: 200 }),
  });

  await assert.rejects(
    () => gateway.complete(request),
    (error: unknown) => error instanceof ModelGatewayError
      && error.code === "MALFORMED_RESPONSE"
      && error.providerError?.type === "STRUCTURED_OUTPUT_SHAPE"
      && error.providerError.message === "finish_reason=stop; tool_calls=0",
  );
  assert.deepEqual(records[0]?.providerError, {
    type: "STRUCTURED_OUTPUT_SHAPE", message: "finish_reason=stop; tool_calls=0",
  });
  assert.equal(JSON.stringify(records[0]).includes("must-not-log"), false);
});

// The real Node fetch failure is TypeError(cause.code=ECONNRESET).
// Exercise the public gateway and observer; body failures also cross the real
// Semantic Interpreter boundary, where the diagnostic used to be discarded.
test("DeepSeek gateway preserves safe transport causes without retries or body misclassification", async () => {
  for (const phase of ["body", "connect"] as const) {
    const records: ModelInvocationRecord[] = [];
    let calls = 0;
    const code = phase === "body" ? "UND_ERR_SOCKET" : "ECONNRESET";
    const expectedDiagnostic = {
      type: "TRANSPORT", errorName: "TypeError", code,
      causes: [{ errorName: "Error", code }],
    };
    const reset = new TypeError("private URL and credential must-not-log", {
      cause: Object.assign(new Error("private socket detail must-not-log"), { code }),
    });
    const gateway = new DeepSeekModelGateway({
      apiKey: "test-key", model: "deepseek-v4-flash",
      observer: { observe: record => { records.push(record); } },
      fetchImplementation: async () => {
        calls++;
        if (phase === "connect") throw reset;
        return new Response(new ReadableStream({ start(controller) { controller.error(reset); } }));
      },
    });
    if (phase === "body") {
      const result = await new RestaurantSemanticInterpreter(gateway).interpret({
        taskId: "failed-response-body", message: "Dinner for two in Ginza.",
        referenceTime: "2026-08-05T09:00:00+09:00", timezone: "Asia/Tokyo",
      });
      assert.equal(result.status, "MODEL_FAILURE");
      if (result.status !== "MODEL_FAILURE") assert.fail("Body read error must fail closed");
      assert.equal(result.errorCode, "NETWORK");
      assert.equal(result.retryable, true);
      assert.equal(result.fallback, "STRUCTURED_FORM");
      assert.deepEqual(result.attempts, []);
      assert.deepEqual(result.providerError, expectedDiagnostic);
      assert.equal(JSON.stringify(result).includes("must-not-log"), false);
    } else {
      await assert.rejects(() => gateway.complete(request), (error: unknown) => {
        assert.ok(error instanceof ModelGatewayError);
        assert.equal(error.code, "NETWORK");
        assert.deepEqual(error.providerError, expectedDiagnostic);
        return true;
      });
    }
    assert.equal(calls, 1);
    assert.equal(records.length, 1);
    assert.equal(records[0]?.errorCode, "NETWORK");
    assert.deepEqual(records[0]?.providerError, expectedDiagnostic);
    assert.equal(JSON.stringify(records).includes("must-not-log"), false);
  }
});

test("DeepSeek environment proxy reaches only the local CONNECT receiver with no provider call", {timeout:5000}, async () => {
  const {createServer}=await import("node:http");const targets:string[]=[];
  const proxy=createServer();proxy.on("connect",(req,socket)=>{targets.push(req.url??"");socket.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n");});
  await new Promise<void>(resolve=>proxy.listen(0,"127.0.0.1",resolve));
  try {
    const address=proxy.address();assert.ok(address&&typeof address!=="string");
    const gateway=DeepSeekModelGateway.fromEnvironment({DEEPSEEK_API_KEY:"test-only-key",DEEPSEEK_MODEL:"test-model",KEENWAY_DEEPSEEK_API_PROXY_SERVER:`http://127.0.0.1:${address.port}`});
    await assert.rejects(gateway.complete({...request,timeoutMs:1000}), (error:unknown)=>error instanceof ModelGatewayError&&error.code==="NETWORK");
    assert.deepEqual(targets,["api.deepseek.com:443"]);
    assert.throws(()=>DeepSeekModelGateway.fromEnvironment({DEEPSEEK_API_KEY:"test-only-key",DEEPSEEK_MODEL:"test-model",KEENWAY_DEEPSEEK_API_PROXY_SERVER:"socks5://localhost:1"}), (error:unknown)=>error instanceof ModelGatewayError&&error.code==="CONFIGURATION");
  } finally {proxy.closeAllConnections();await new Promise<void>(resolve=>proxy.close(()=>resolve()));}
});

test("malformed structured completion records cache usage without awaiting a blocked observer", {timeout:1_000}, async () => {
  const records: ModelInvocationRecord[] = [];
  let release!: () => void;
  const hold = new Promise<void>(resolve=>{release=resolve;});
  const gateway = new DeepSeekModelGateway({
    apiKey:"offline",model:"offline",
    observer:{async observe(record){records.push(record);await hold;}},
    fetchImplementation:async()=>Response.json({model:"offline",choices:[{message:{tool_calls:[]}}],
      usage:{prompt_tokens:19,prompt_cache_hit_tokens:8,completion_tokens:4,completion_tokens_details:{reasoning_tokens:2}}}),
  });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await assert.rejects(Promise.race([gateway.complete(request),new Promise((_,reject)=>{
      timeout=setTimeout(()=>reject(new Error("observer delayed model result")),250);
    })]),{code:"MALFORMED_RESPONSE"});
    assert.equal(records.length,1);
    assert.equal(records[0]?.outcome,"FAILED");
    assert.deepEqual(records[0]?.usage,{inputTokens:19,cachedInputTokens:8,outputTokens:4,reasoningTokens:2});
  } finally {
    release();
    clearTimeout(timeout);
  }
});

test("Phase 3e: a budgeted read retries NETWORK once and records every transport attempt", async () => {
  const { RunBoundedModelGateway } = await import("../../application/run-bounded-model-gateway.js");
  for (const scenario of ["success","twice","budget","deadline","abort","4xx","schema","unmarked"] as const) {
    const records: ModelInvocationRecord[] = [];
    const abort = new AbortController();
    const times:number[] = [];
    const model = new DeepSeekModelGateway({
      model:"fixture", apiKey:"offline-fixture-key", observer:{observe:record=>{records.push(record);}},
      fetchImplementation:async () => {
        times.push(performance.now());
        if (scenario === "4xx") return new Response("{}",{status:429});
        if (scenario === "schema") return new Response("{}",{status:200});
        if (scenario === "abort") setTimeout(() => abort.abort(), 25);
        if (scenario === "twice" || times.length === 1) throw new TypeError("fixture connection reset");
        return Response.json({model:"fixture",choices:[{finish_reason:"stop",message:{content:"{}"}}]});
      },
    });
    const budget = new RunBoundedModelGateway(model, scenario === "budget" ? 1 : 4, scenario === "deadline" ? 250 : 5_000);
    const completing = budget.run(request.taskId, () => budget.complete({...request,responseFormat:"TEXT",timeoutMs:2_000},
      {signal:abort.signal,retryReadNetwork:scenario !== "unmarked"}));
    if (scenario === "success") assert.equal((await completing).outputText,"{}");
    else await assert.rejects(completing);
    const attempts = scenario === "success" || scenario === "twice" ? 2 : 1;
    assert.equal(times.length,attempts,scenario);
    assert.equal(records.length,attempts,scenario);
    assert.equal(budget.usage(request.taskId)?.calls,attempts,scenario);
    if (attempts === 2) {
      assert.ok(times[1]! - times[0]! >= 450);
      assert.equal(records[0]?.errorCode,"NETWORK");
      assert.notEqual(records[0]?.invocationId,records[1]?.invocationId);
      assert.equal(records[1]?.outcome,scenario === "success" ? "SUCCEEDED" : "FAILED");
    }
  }
});


test("3e-1.1 DeepSeek records external in-flight cancellation separately from NETWORK", {timeout:5_000}, async () => {
  const abort = new AbortController();
  const records: ModelInvocationRecord[] = [];
  let fetchStarted!: () => void;
  const started = new Promise<void>(resolve => { fetchStarted = resolve; });
  const gateway = new DeepSeekModelGateway({
    model:"fixture",apiKey:"offline-key",observer:{observe:record=>{records.push(record);}},
    fetchImplementation:async (_url, options) => new Promise<Response>((_resolve,reject) => {
      const signal = options!.signal!;
      signal.addEventListener("abort",()=>reject(signal.reason),{once:true});
      fetchStarted();
    }),
  });
  const running = gateway.complete({...request,timeoutMs:2_000},{signal:abort.signal});
  await started;
  abort.abort(new Error("private cancellation reason"));
  await assert.rejects(running,{name:"ModelGatewayError",code:"CANCELLED",retryable:false});
  assert.equal(records.length,1);
  assert.equal(records[0]?.outcome,"FAILED");
  assert.equal(records[0]?.errorCode,"CANCELLED");
  assert.doesNotMatch(JSON.stringify(records),/private cancellation reason|NETWORK/);
});
