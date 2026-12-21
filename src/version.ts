import { readFileSync } from "node:fs";

/**
 * The version of e39g that `dir` holds. A build writes dist/version.json, so a checkout that was pulled but not
 * rebuilt still reports the version its dist/ was built from. Run from source, there is no version.json, and
 * package.json one folder up is the truth.
 */
export function readVersion(dir: URL): string {
  for (const file of ["version.json", "../package.json"]) {
    let text: string;
    try {
      text = readFileSync(new URL(file, dir), "utf8");
    } catch {
      continue;
    }
    return JSON.parse(text).version;
  }
  throw new Error(`Can't find the version of e39g in ${dir.pathname}.`);
}
