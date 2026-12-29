import { main } from "./cli.js";

main().catch((e: Error) => {
  process.stderr.write(`kinetra: ${e.message}\n`);
  process.exit(1);
});
