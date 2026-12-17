#!/usr/bin/env node
import { main } from "./cli.js";

// Set the exit code rather than calling process.exit, which would cut off output still being written to a pipe.
main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
