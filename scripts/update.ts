/**
 * Upgrades the NuGet packages (CSharpier among them) and, when anything
 * changed, runs the checks. It doesn't commit or publish anything: the daily
 * maintenance automation runs this locally and does the fixing, review, PR,
 * and release itself.
 *
 * Exits with 1 when the checks fail after an upgrade.
 *
 * Requires the WASI_SDK_PATH environment variable and dprint in order to
 * build and test the Wasm module.
 */
import $ from "jsr:@david/dax@^0.47.0";
import { csprojPath, rootDir } from "./utils.ts";

const wasmPath = rootDir.join(
  "DprintPluginCSharpier/bin/Release/net10.0/wasi-wasm/publish/dprint-plugin-csharpier.wasm",
);

Deno.chdir(rootDir.toString());

const previousCSharpierVersion = getCSharpierVersion();

$.logStep("Installing dotnet-outdated-tool...");
// fails when already installed
await $`dotnet tool install --global dotnet-outdated-tool`.noThrow();

$.logStep("Upgrading packages...");
await $`dotnet outdated --upgrade`;

if (!await hasFileChanged(csprojPath.toString())) {
  $.log("No changes.");
  Deno.exit(0);
}

const csharpierVersion = getCSharpierVersion();
const isPatchBump = isPatchBumpOrSame(previousCSharpierVersion, csharpierVersion);
$.log(`Found changes (CSharpier ${previousCSharpierVersion} -> ${csharpierVersion}).`);

$.logStep("Running checks (test + wasm build + wasm test)...");
const checks = await runChecks();
const summary = previousCSharpierVersion === csharpierVersion
  ? `Updated dependencies, CSharpier is unchanged at ${csharpierVersion} (patch).`
  : `Updated CSharpier ${previousCSharpierVersion} -> ${csharpierVersion} (${isPatchBump ? "patch" : "minor"}).`;
if (!checks.passed) {
  $.log(checks.output);
  $.logError("Error", `${summary} Checks failed.`);
  Deno.exit(1);
}
$.log(`${summary} Checks passed.`);

// the checks that must pass before publishing. The Wasm build and tests are
// included because that is what actually ships and an update may only break
// when compiled ahead of time. `inheritPiped` + `captureCombined` streams the
// output live while also capturing it so the failures can be printed again at
// the end.
async function runChecks(): Promise<{ passed: boolean; output: string }> {
  const results = [];
  for (const command of checkCommands()) {
    const result = await command()
      .stdout("inheritPiped")
      .stderr("inheritPiped")
      .captureCombined()
      .noThrow();
    results.push(result);
    // the later checks depend on the earlier ones
    if (result.code !== 0) {
      break;
    }
  }
  const failures = results.filter((r) => r.code !== 0);
  return {
    passed: failures.length === 0,
    output: failures.map((r) => r.combined).join("\n\n"),
  };
}

// a function (not a top-level const) so it is hoisted -- `runChecks` is called
// from top-level code above before a const declared here would be initialized.
function checkCommands() {
  return [
    // also updates the config schema for any defaults CSharpier changed
    () => $`dotnet test`.env("UPDATE", "1"),
    () => $`dotnet publish DprintPluginCSharpier -c Release -r wasi-wasm`,
    () => $`dotnet test --filter TestCategory=Wasm`.env("DPRINT_CSHARPIER_WASM_PATH", wasmPath.toString()),
  ];
}

function getCSharpierVersion() {
  const match = csprojPath.readTextSync().match(
    /Include="CSharpier\.Core" Version="([^"]+)"/,
  );
  const version = match?.[1];
  if (version == null) {
    throw new Error("Could not find the CSharpier version in the project file.");
  }
  return version;
}

function isPatchBumpOrSame(from: string, to: string) {
  const [fromMajor, fromMinor] = from.split(".");
  const [toMajor, toMinor] = to.split(".");
  return fromMajor === toMajor && fromMinor === toMinor;
}

async function hasFileChanged(file: string) {
  const result = await $`git diff --exit-code ${file}`.noThrow().quiet();
  return result.code !== 0;
}
