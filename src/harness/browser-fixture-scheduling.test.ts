import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

test("browser fixture groups partition the current inventory, keep G2 exclusive and propagate child failures", async () => {
  // Local construction, not website replay. A bounded held read makes overlap
  // observable. The oracle awaits process completion, not a machine-speed window.
  const directory = await mkdtemp(join(tmpdir(), "browser-fixture-order-"));
  const fixture = join(directory, "src/harness/browser");
  try {
    await mkdir(fixture, { recursive: true }); await mkdir(join(directory, "scripts"));
    await symlink(resolve("node_modules"), join(directory, "node_modules"), "dir");
    await writeFile(join(directory, "package.json"), '{"type":"module"}\n');
    for (const name of ["run-browser-fixtures.mjs", "browser-fixture-worker.mjs", "test-filesystem-guard.mjs"])
      await writeFile(join(directory, "scripts", name), await readFile(join("scripts", name)));
    const web = ["web-current", "web-another", "browser-read-workspace", "restaurant-photos"];
    const sources = ["dom-change", "other-one", "other-two"];
    const all = [...web, ...sources];
    const discovered = new Map<string, string[]>();
    const source = (name: string, fail: boolean) => `
      import test from 'node:test'; import assert from 'node:assert/strict';
      import {appendFileSync} from 'node:fs';
      const trace=new URL('../../../trace.jsonl',import.meta.url), name=${JSON.stringify(name)};
      test(name,async()=>{
        appendFileSync(trace,JSON.stringify({name,event:'start'})+'\\n');
        if(name==='dom-change')await new Promise(resolve=>setTimeout(resolve,1000));
        appendFileSync(trace,JSON.stringify({name,event:'end'})+'\\n');
        ${fail ? "assert.fail('constructed child failure');" : ""}
      });`;
    for (const group of ["all", "web", "sources"] as const) {
      const failingFile = group === "web" ? "web-current" : group === "sources" ? "other-one" : undefined;
      for (const name of all) {
        await writeFile(join(fixture, name + ".test.ts"), source(name, name === failingFile));
      }
      await writeFile(join(directory, "trace.jsonl"), "");
      const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
      const args = group === "all" ? [] : [`--group=${group}`];
      const result = spawnSync(process.execPath, ["scripts/run-browser-fixtures.mjs", ...args], {
        cwd: directory, env, encoding: "utf8", timeout: 60_000,
      });
      assert.ifError(result.error);
      assert.equal(result.status, failingFile ? 1 : 0, result.stdout + result.stderr);
      const events = (await readFile(join(directory, "trace.jsonl"), "utf8")).trim().split("\n")
        .map(line => JSON.parse(line) as { name: string; event: string });
      const expected = group === "web" ? web : group === "sources" ? sources : all;
      const starts = events.filter(event => event.event === "start").map(event => event.name).sort();
      discovered.set(group, starts);
      assert.deepEqual(starts, [...expected].sort());
      assert.deepEqual(events.filter(event => event.event === "end").map(event => event.name).sort(), starts);
      assert.match(result.stdout, /remaining fixtures: \d+ files, concurrency 4/);
      if (group !== "web") {
        assert.match(result.stdout, /G2 \(exclusive\): 1 files, concurrency 1/);
        const end = events.findIndex(event => event.name === "dom-change" && event.event === "end");
        assert.ok(end >= 0);
        assert.ok(events.slice(0, end).every(event => event.name === "dom-change"), "G2 has exclusive use of the browser runner");
      }
      const count = (key: string) => Number([...result.stdout.matchAll(new RegExp(`^ℹ ${key} (\\d+)$`, "gm"))].at(-1)?.[1]);
      assert.equal(count("tests"), expected.length);
      assert.equal(count("pass"), expected.length - Number(!!failingFile));
      assert.equal(count("fail"), Number(!!failingFile));
    }
    assert.deepEqual(discovered.get("web")!.filter(name => discovered.get("sources")!.includes(name)), []);
    assert.deepEqual([...discovered.get("web")!, ...discovered.get("sources")!].sort(), discovered.get("all"));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("browser outer guard identifies unfinished files and retains buffered output", async t => {
  // Local construction, not the intermittent Linux failure or website replay.
  // Advance only the outer clock after genuine started/finished/output events;
  // neither browser deadlines nor a machine-speed wait defines this oracle.
  const directory = await mkdtemp(join(tmpdir(), "browser-fixture-timeout-"));
  try {
    const fixture = join(directory, "src/harness/browser");
    await mkdir(fixture, { recursive: true }); await mkdir(join(directory, "scripts"));
    await symlink(resolve("node_modules"), join(directory, "node_modules"), "dir");
    await writeFile(join(directory, "package.json"), '{"type":"module"}\n');
    for (const name of ["run-browser-fixtures.mjs", "browser-fixture-worker.mjs", "test-filesystem-guard.mjs"])
      await writeFile(join(directory, "scripts", name), await readFile(join("scripts", name)));
    const names = ["a-held", "b-finished", "c-held", "d-queued"];
    for (const name of names) await writeFile(join(fixture, name + ".test.ts"), `
      import test from 'node:test';
      test(${JSON.stringify(name + " lifecycle step")}, async t => {
        console.log(${JSON.stringify(name + " partial output")});
        ${name === "b-finished" ? "" : `await new Promise(resolve => {
          const timer = setInterval(() => {}, 1000);
          t.signal.addEventListener('abort', () => { clearInterval(timer); resolve(); }, {once:true});
        });`}
      });`);
    await writeFile(join(directory, "driver.mjs"), `
      import assert from 'node:assert/strict';
      import childProcess from 'node:child_process';
      import {syncBuiltinESMExports} from 'node:module';
      import {runBrowserFixturePhase} from './scripts/run-browser-fixtures.mjs';
      const files=${JSON.stringify(names)}.map(name=>new URL('./src/harness/browser/'+name+'.test.ts',import.meta.url).pathname);
      let now=0, expire, output=false, finished=false, nextStarted=false, fired=false;
      let heldStarted=false;
      const check=()=>{if(output&&finished&&nextStarted&&heldStarted&&!fired){fired=true;now=600000;expire()}};
      const writeOut=process.stdout.write.bind(process.stdout), writeErr=process.stderr.write.bind(process.stderr);
      process.stdout.write=(chunk,...args)=>{const result=writeOut(chunk,...args);if(String(chunk).includes('a-held partial output'))output=true;queueMicrotask(check);return result};
      process.stderr.write=(chunk,...args)=>{
        const result=writeErr(chunk,...args), line=String(chunk);
        if(line.startsWith('[browser fixtures] {')) {
          const event=JSON.parse(line.slice('[browser fixtures] '.length));
          if(event.event==='FILE_END'&&event.file.endsWith('b-finished.test.ts'))finished=true;
          if(event.event==='FILE_START'&&event.file.endsWith('c-held.test.ts'))nextStarted=true;
        }
        queueMicrotask(check);return result;
      };
      // stdout and the lifecycle pipe are independent. Observe the genuine
      // TEST_START and check after the parent's listener consumes that chunk.
      const originalSpawn=childProcess.spawn;
      childProcess.spawn=(...args)=>{
        const child=originalSpawn(...args);let lifecycle='';
        child.stdio[3].on('data',chunk=>{
          lifecycle+=String(chunk);let newline;
          while((newline=lifecycle.indexOf('\\n'))>=0){
            const event=JSON.parse(lifecycle.slice(0,newline));lifecycle=lifecycle.slice(newline+1);
            if(event.event==='TEST_START'&&event.file.endsWith('a-held.test.ts')&&event.name==='a-held lifecycle step')heldStarted=true;
          }
          queueMicrotask(check);
        });
        return child;
      };
      syncBuiltinESMExports();
      const result=await runBrowserFixturePhase({name:'constructed timeout',concurrency:2,files},{
        now:()=>now,setTimeout:(callback,ms)=>{assert.equal(ms,600000);expire=callback;return 1},clearTimeout:()=>{},
      });
      childProcess.spawn=originalSpawn;syncBuiltinESMExports();
      assert.equal(fired,true);assert.equal(result.timedOut,true);process.exitCode=1;
    `);
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ["driver.mjs"], { cwd: directory, env, encoding: "utf8", timeout: 60_000 });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /a-held partial output/);
    assert.match(result.stdout, /b-finished partial output/, "ordered output behind the held file must survive timeout cleanup");
    const rows = result.stderr.split("\n").filter(line => line.startsWith("[browser fixtures] {"))
      .map(line => JSON.parse(line.slice("[browser fixtures] ".length)) as { event: string; file?: string; elapsedMs?: number; limitMs?: number; lastObservedTests?: string[]; notStarted?: string[] });
    assert.equal(rows.filter(row => row.event === "OUTER_TIMEOUT").length, 1);
    assert.equal(rows.find(row => row.event === "OUTER_TIMEOUT")?.limitMs, 600_000);
    const unfinished = rows.filter(row => row.event === "UNFINISHED");
    assert.deepEqual(unfinished.map(row => row.file).sort(), ["src/harness/browser/a-held.test.ts", "src/harness/browser/c-held.test.ts"]);
    assert.ok(unfinished.every(row => row.elapsedMs === 600_000));
    assert.ok(unfinished.find(row => row.file?.endsWith("a-held.test.ts"))?.lastObservedTests?.includes("a-held lifecycle step"));
    assert.deepEqual(rows.find(row => row.event === "PHASE_PROGRESS")?.notStarted, ["src/harness/browser/d-queued.test.ts"]);
    t.diagnostic(JSON.stringify({ mode: "LOCAL_CONSTRUCTION_INJECTED_OUTER_CLOCK", unfinished,
      progress: rows.find(row => row.event === "PHASE_PROGRESS"), heldAndBufferedFinishedOutputRetained: true }));
  } finally { await rm(directory, { recursive: true, force: true }); }
});
