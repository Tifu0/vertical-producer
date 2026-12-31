import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { QAReport } from "@vs/contracts";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  brief as clipBrief,
  clipManifest,
  HASH,
  manifest,
  storyManifest,
} from "../../contracts/test/fixtures.js";
import { batchProblems } from "../src/batch/check.js";
import {
  discardBatch,
  finishBatch,
  parseBatch,
  renderBatch,
  startBatch,
  validateBatch,
} from "../src/commands/batch.js";
import { openDatabase } from "../src/db.js";
import { databasePath } from "../src/paths.js";
import { batchHistory, type Fractions } from "../src/quota.js";

const REPO = join(import.meta.dirname, "../../..");
const HOOKS = ["pain_point", "question", "mistake"];

let root: string;
let lines: string[];
const print = (line: string) => lines.push(line);
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vs-batch-"));
  lines = [];
  for (const dir of ["compositions", "assets"]) cpSync(join(REPO, dir), join(root, dir), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const left = (fraction: number): Fractions => ({ "gemini-weekly": fraction, "gemini-5h": fraction });
const appBrief = (extra: object = {}) => {
  const { source: _, ...base } = clipBrief();
  return {
    ...base,
    ...{ mode: "zero_source", objective: "app_promo", product: { kind: "topic", ref: "an app" } },
    allowed_archetypes: ["app_demo", "broll_kinetic"],
    allowed_claims: [{ id: "claim_gratis", text: "Es gratis", evidence: "README.md" }],
    duration_sec: { min: 5, max: 45 },
    ...extra,
  };
};

/** The batch with its three manifests, already written by the agent. */
function open(edit: (m: any, i: number) => void = () => {}, brief: object = appBrief()): string {
  const file = join(root, "brief.json");
  writeFileSync(file, JSON.stringify(brief));
  const id = startBatch(root, file, () => left(0.9), print);
  HOOKS.forEach((_, i) => {
    write(id, i, edit);
  });
  return id;
}

function write(id: string, i: number, edit: (m: any, i: number) => void = () => {}): void {
  const m = manifest();
  Object.assign(m, { batch_id: id, campaign_id: "camp_a11", profile_id: "prof_a11" });
  Object.assign(m, { variant_id: `var_${id.slice(4)}_${i + 1}`, hook_strategy: HOOKS[i] });
  Object.assign(m, { visual_archetype: i === 0 ? "app_demo" : "broll_kinetic" });
  m.audio.music_track = null;
  Object.assign(m.scenes[0], { caption_text: `Gancho ${HOOKS[i]}`, duration_sec: 6 });
  edit(m, i);
  writeFileSync(join(root, "workspace/batches", id, `${i + 1}.json`), JSON.stringify(m));
}

const rows = () => {
  const db = openDatabase(databasePath(root));
  try {
    return db.prepare("SELECT id, status, qa_failures FROM variants ORDER BY variant_slot").all();
  } finally {
    db.close();
  }
};
const batchStatus = () => {
  const db = openDatabase(databasePath(root));
  try {
    return db.prepare("SELECT status FROM content_batches").get()?.status;
  } finally {
    db.close();
  }
};

/** Stands for the render: says which variants pass, without a voice or a video. */
const fakeRender = (passes: (variant: string) => boolean) => {
  const rendered: string[] = [];
  const render = async (_root: string, raw: unknown) => {
    const { variant_id } = raw as { variant_id: string };
    rendered.push(variant_id.slice(-1));
    const verdict = passes(variant_id) ? "pass" : "fail";
    const checks = verdict === "pass" ? [] : [{ id: "silence", status: "fail", measured: 2 }];
    const report = { verdict, checks, mp4_sha256: HASH } as unknown as QAReport;
    return { mp4: `workspace/renders/${variant_id}/v1/master.mp4`, report };
  };
  return { rendered, render };
};

test("three different variants pass, and three identical ones are rejected", () => {
  expect(validateBatch(root, open())).toEqual([]);
  const same = open((m) => {
    Object.assign(m, { hook_strategy: "question", visual_archetype: "app_demo" });
    m.scenes[0].caption_text = "Igual";
  });
  const problems = validateBatch(root, same).join("\n");
  expect(problems).toContain("hook_strategy");
  expect(problems).toContain("visual_archetype");
  expect(problems).toContain("same opening");
});

test("another label on the same opening is not another hook", () => {
  const id = open((m) => {
    m.scenes[0].caption_text = "¡Hola,  mundo!";
  });
  expect(validateBatch(root, id)).toEqual([expect.stringContaining("same opening")]);
});

test("an unbacked claim is rejected, and a backed one is not", () => {
  const cite = (claim: string) =>
    open((m, i) => {
      if (i === 1) m.scenes[0].claim_ids = [claim];
    });
  expect(validateBatch(root, cite("claim_inventado"))).toEqual([
    expect.stringMatching(/^2: claims_backed.*claim_inventado/),
  ]);
  expect(validateBatch(root, cite("claim_gratis"))).toEqual([]);
});

test("each variant follows the brief and the identifiers of its batch", () => {
  const id = open((m, i) => {
    if (i === 0) m.visual_archetype = "hybrid";
    if (i === 1) m.scenes[0].duration_sec = 4;
    if (i === 2) m.variant_id = "var_other";
  });
  const problems = validateBatch(root, id);
  expect(problems).toEqual([
    expect.stringMatching(/^1: visual_archetype/),
    expect.stringMatching(/^2: .*4\.0 s/),
    expect.stringMatching(/^3: variant_id/),
  ]);
});

test("a missing or unreadable manifest is named, without hiding the other problems", () => {
  const id = open((m, i) => {
    if (i === 1) m.scenes[0].template = "made_up";
  });
  rmSync(join(root, "workspace/batches", id, "3.json"));
  const problems = validateBatch(root, id);
  expect(problems).toHaveLength(2);
  expect(problems[0]).toMatch(/^2: .*made_up/);
  expect(problems[1]).toMatch(/^3: /);
});

test("clips need two sections, and context when the video belongs to someone else", () => {
  const variants = (sections: [number, number][]) =>
    sections.map(([in_sec, out_sec], i) => {
      const m = clipManifest();
      m.hook_strategy = HOOKS[i];
      Object.assign(m.scenes[0], { in_sec, out_sec, hook_title: HOOKS[i] });
      return m;
    });
  const sameSection = variants([
    [0, 30],
    [1, 31],
    [2, 29],
  ]);
  expect(batchProblems(sameSection, "own")).toEqual([expect.stringContaining("section")]);
  const twoSections = variants([
    [0, 30],
    [1, 31],
    [100, 130],
  ]);
  expect(batchProblems(twoSections, "own")).toEqual([]);
  expect(batchProblems(twoSections, "permission")).toHaveLength(3);
  const card = { ...manifest().scenes[0], id: "sc_card" };
  for (const m of twoSections) m.scenes.push(card);
  expect(batchProblems(twoSections, "permission")).toEqual([]);
});

const ENDINGS = [
  "La última porción cae del pelo de Luna y la delata.",
  "Bruno recuerda que se la comió dormido y pide perdón.",
  "El repartidor vuelve: nunca llegó a entregarla.",
];
const storyBrief = (style?: string) => {
  const { source: _, ...base } = clipBrief();
  return {
    ...base,
    ...{ mode: "story", objective: "organic_growth", allowed_archetypes: ["story_3d"] },
    story: { premise: "Alguien se ha comido la pizza de Bruno", tone: "humor absurdo", style },
    duration_sec: { min: 5, max: 60 },
  };
};
const openStories = (edit: (story: any, i: number) => void = () => {}, style?: string) =>
  open((m, i) => {
    const { mode, visual_archetype, compliance, story, scenes } = storyManifest();
    Object.assign(m, { mode, visual_archetype, compliance, story, scenes });
    Object.assign(scenes[0], { caption_text: `Gancho ${HOOKS[i]}`, duration_sec: 6 });
    scenes[0].shot.beats = [];
    story.ending = ENDINGS[i];
    edit(story, i);
  }, storyBrief(style));

test("three stories from one premise need more than one plot", () => {
  expect(validateBatch(root, openStories())).toEqual([]);
  const reworded = [
    "La última porción cae del pelo de Luna y la delata.",
    "Del pelo de Luna cae la última porción, y eso la delata.",
    "Luna se delata: la última porción le cae del pelo.",
  ];
  const same = openStories((story, i) => {
    story.ending = reworded[i];
  });
  expect(validateBatch(root, same)).toEqual([expect.stringContaining("plot")]);
});

test("each story picks its style, unless the brief asks for one", () => {
  const mixed = (story: any, i: number) => {
    if (i === 1) story.style = "ink_toon";
  };
  expect(validateBatch(root, openStories(mixed))).toEqual([]);
  expect(validateBatch(root, openStories(mixed, "soft_blocks"))).toEqual([
    expect.stringMatching(/^2: style.*soft_blocks/),
  ]);
});

test("a batch does not start without quota, nor with a brief that can never pass", () => {
  const file = join(root, "brief.json");
  const start = (brief: object, fraction = 0.9) => {
    writeFileSync(file, JSON.stringify(brief));
    return () => startBatch(root, file, () => left(fraction), print);
  };
  expect(start(appBrief(), 0.26)).toThrow(/quota/);
  expect(start(appBrief({ allowed_archetypes: ["app_demo"] }))).toThrow(/two archetypes/);
  expect(start(appBrief({ allowed_claims: [] }))).toThrow(/verified claims/);
});

test("the same campaign can have several batches", () => {
  expect(open()).not.toBe(open());
});

test("three variants that pass QA go to review with their quota written down", async () => {
  const id = open();
  const { rendered, render } = fakeRender(() => true);
  expect(() => finishBatch(root, id, () => left(0.8), print)).toThrow(/1, 2, 3/);
  expect(await renderBatch(root, id, render, print)).toBe(true);
  expect(rendered).toEqual(["1", "2", "3"]);
  finishBatch(root, id, () => left(0.8), print);
  expect(batchStatus()).toBe("in_review");
  const db = openDatabase(databasePath(root));
  expect(batchHistory(db)).toEqual([{ before: left(0.9), after: left(0.8) }]);
  db.close();
  await expect(renderBatch(root, id, render, print)).rejects.toThrow("in_review");
});

test("an open batch, or one that ended without a reading, does not break the calculation of quota", async () => {
  const id = open();
  const history = () => {
    const db = openDatabase(databasePath(root));
    try {
      return batchHistory(db);
    } finally {
      db.close();
    }
  };
  expect(history()).toEqual([]);
  await renderBatch(root, id, fakeRender(() => true).render, print);
  const noAgy = () => {
    throw new Error("no agy");
  };
  finishBatch(root, id, noAgy, print);
  expect(batchStatus()).toBe("in_review");
  expect(lines.join("\n")).toContain("no agy");
  expect(history()).toEqual([]);
});

test("only what changed is rendered again, also when it had already passed", async () => {
  const id = open();
  await renderBatch(root, id, fakeRender(() => true).render, print);
  write(id, 1, (m) => {
    m.scenes[0].caption_text = "Un gancho mejor";
  });
  expect(() => finishBatch(root, id, () => left(0.8), print)).toThrow(/: 2$/);
  const { rendered, render } = fakeRender(() => true);
  expect(await renderBatch(root, id, render, print)).toBe(true);
  expect(rendered).toEqual(["2"]);
});

test("the third QA failure stops the batch", async () => {
  const id = open();
  const { rendered, render } = fakeRender((variant) => !variant.endsWith("2"));
  const fix = (text: string) =>
    write(id, 1, (m) => {
      m.scenes[0].caption_text = text;
    });
  expect(await renderBatch(root, id, render, print)).toBe(false);
  // Without a change it would fail again: it is neither rendered nor counted.
  expect(await renderBatch(root, id, render, print)).toBe(false);
  expect(rendered).toEqual(["1", "2", "3"]);
  fix("Segundo intento");
  await renderBatch(root, id, render, print);
  fix("Tercer intento");
  await expect(renderBatch(root, id, render, print)).rejects.toThrow(/3 QA failures/);
  expect(rows()).toMatchObject([
    { status: "ready_review", qa_failures: 0 },
    { status: "qa_failed", qa_failures: 3 },
    { status: "ready_review", qa_failures: 0 },
  ]);
  fix("Cuarto intento");
  const last = fakeRender(() => true);
  await expect(renderBatch(root, id, last.render, print)).rejects.toThrow(/3 QA failures/);
  expect(last.rendered).toEqual([]);
});

test("the failures of the three variants add up", async () => {
  const { rendered, render } = fakeRender(() => false);
  await expect(renderBatch(root, open(), render, print)).rejects.toThrow(/3 QA failures/);
  expect(rendered).toEqual(["1", "2", "3"]);
});

test("an error before QA does not count as a failure or stop the other variants", async () => {
  const id = open();
  const { render } = fakeRender(() => true);
  const broken: typeof render = (folder, raw) =>
    (raw as { variant_id: string }).variant_id.endsWith("1")
      ? Promise.reject(new Error("sc_hook: the narration needs duration_sec ≥ 7.0"))
      : render(folder, raw);
  expect(await renderBatch(root, id, broken, print)).toBe(false);
  expect(lines.join("\n")).toContain("1: sc_hook: the narration needs");
  expect(rows()).toHaveLength(2);
});

test("nothing is rendered if the batch is not valid", async () => {
  const id = open((m) => {
    m.hook_strategy = "question";
  });
  const { rendered, render } = fakeRender(() => true);
  await expect(renderBatch(root, id, render, print)).rejects.toThrow("hook_strategy");
  expect(rendered).toEqual([]);
});

test("an unknown batch and a path as an identifier are rejected", () => {
  mkdirSync(join(root, "workspace"), { recursive: true });
  expect(() => validateBatch(root, "bat_nope")).toThrow("bat_nope");
  expect(() => validateBatch(root, "../../etc")).toThrow();
});

test("a generating or in-review batch can be discarded and rejects pending variants", async () => {
  const blocked = open();
  await expect(renderBatch(root, blocked, fakeRender(() => false).render, print)).rejects.toThrow(
    /3 QA failures/,
  );
  discardBatch(root, blocked, print);
  expect(batchStatus()).toBe("discarded");
  expect(rows()).toMatchObject([{ status: "rejected" }, { status: "rejected" }, { status: "rejected" }]);
  await expect(renderBatch(root, blocked, fakeRender(() => true).render, print)).rejects.toThrow("discarded");
  expect(() => discardBatch(root, blocked, print)).toThrow(/transition not allowed/);

  const reviewed = open();
  await renderBatch(root, reviewed, fakeRender(() => true).render, print);
  finishBatch(root, reviewed, () => left(0.8), print);
  discardBatch(root, reviewed, print);
  expect(() => discardBatch(root, "bat_nope", print)).toThrow("bat_nope");
});

test("an approved batch cannot be discarded", async () => {
  const id = open();
  await renderBatch(root, id, fakeRender(() => true).render, print);
  finishBatch(root, id, () => left(0.8), print);
  const db = openDatabase(databasePath(root));
  const winner = String(db.prepare("SELECT id FROM variants WHERE batch_id = ?").get(id)?.id);
  db.prepare("UPDATE variants SET status = 'winner' WHERE id = ?").run(winner);
  db.prepare("UPDATE content_batches SET status = 'approved', winner_variant_id = ? WHERE id = ?").run(
    winner,
    id,
  );
  db.close();
  expect(() => discardBatch(root, id, print)).toThrow(/transition not allowed/);
});

test("pitch-first: render and finish accept --only to process only chosen slots", async () => {
  const id = open();
  const { rendered, render } = fakeRender(() => true);
  expect(await renderBatch(root, id, render, print, [2])).toBe(true);
  expect(rendered).toEqual(["2"]);
  expect(() => finishBatch(root, id, () => left(0.8), print)).toThrow(/1, 3/);
  finishBatch(root, id, () => left(0.8), print, [2]);
  expect(batchStatus()).toBe("in_review");

  expect(parseBatch(["render", id, "--only", "1,3"])).toEqual({
    action: "render",
    target: id,
    slots: [1, 3],
  });
  expect(parseBatch(["finish", id, "--only", "2"])).toEqual({ action: "finish", target: id, slots: [2] });
  expect(parseBatch(["render", id, "--only", "0"])).toBeNull();
  expect(parseBatch(["render", id, "--only", "2,2"])).toBeNull();
  expect(parseBatch(["start", id, "--only", "1"])).toBeNull();
});
