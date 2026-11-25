import assert from "node:assert/strict";
import { test } from "node:test";
import { pilotObservability } from "./pilot-observability.js";

test("pilot alarms send only selected operational fields and throttle duplicate 429s", async t => {
  const output: string[] = [];
  t.mock.method(console,"log",(value:string) => { output.push(value); });
  const posts: unknown[] = [];
  const monitor = pilotObservability("https://alerts.example.test/hook", async (url,init) => {
    assert.equal(String(url),"https://alerts.example.test/hook");
    assert.equal(init?.method,"POST");
    assert.equal(init?.redirect,"error");
    posts.push(JSON.parse(String(init?.body)));
    return new Response(null,{status:204});
  });
  const expected = {event:"SOURCE_RATE_LIMITED",stage:"AVAILABILITY",code:"RATE_LIMITED",source:"TABELOG",durationMs:54};
  const sample = {...expected,email:"private@example.test",token:"fixture-secret"};
  monitor(sample);
  monitor(sample);
  assert.deepEqual(posts,[expected]);
  assert.equal(output.length,2);
  assert.deepEqual(output.map(line=>JSON.parse(line)),[expected,expected]);
});
