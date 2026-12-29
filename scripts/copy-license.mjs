// npm packs only files inside the package, so bring the licence (with its copyright line) along.
import { copyFileSync } from "node:fs";
copyFileSync(new URL("../LICENSE", import.meta.url), new URL("../packages/headless/LICENSE", import.meta.url));
