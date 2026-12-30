import { mkdirSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { CampaignBrief, PublishJob, QAReport, ReviewPatch, VariantManifest } from "../src/index.js";

const contracts = { CampaignBrief, VariantManifest, QAReport, ReviewPatch, PublishJob };
const outDir = new URL("../schemas/", import.meta.url);

mkdirSync(outDir, { recursive: true });
for (const [name, schema] of Object.entries(contracts)) {
  const json = z.toJSONSchema(schema, { io: "input" });
  writeFileSync(new URL(`${name}.json`, outDir), `${JSON.stringify(json, null, 2)}\n`);
}
